// 3D view: renders the active topology as a real surface (Möbius strip / cylinder / flat plane),
// places lathe-turned pieces with readable glyph labels, and drives moves via raycast click-to-move.
// Reuses the engine through the Game controller — no game logic lives here.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { surfacePoint, flatPoint, normalAt, TAU } from './geometry.js';
import * as Game from './game.js';

const R = 3.6, W = 2.9, FLAT_S = 0.9;
const SU = 6, SV = 3;                 // surface subdivisions per cell
const COL_LIGHT = 0xc7c1d6, COL_DARK = 0x5b5470;
const COL_W = 0xeceaf2, COL_B = 0x2a2535;
const COL_TARGET = 0x5fd0c0, COL_SEAM = 0xe0a458, COL_SEL = 0xe0a458,
      COL_CHK = 0xe06a6a, COL_LAST = 0x9b94b4;

let scene, camera, renderer, controls, raycaster, pointer;
let boardMesh = null, faceCell = [], anchors = [], pieceGroup, markerGroup;
let currentTopo = null, active = false, inited = false, onError = null;

const SCALE_R = 0.85, SCALE_H = 0.42;
const PROFILES = {
  P:[[0,0],[0.20,0],[0.17,0.10],[0.09,0.18],[0.13,0.26],[0.08,0.40],[0.16,0.50],[0,0.58]],
  R:[[0,0],[0.22,0],[0.20,0.12],[0.14,0.18],[0.14,0.55],[0.20,0.62],[0.20,0.72],[0.10,0.72],[0.10,0.60],[0,0.60]],
  N:[[0,0],[0.22,0],[0.18,0.12],[0.12,0.22],[0.12,0.50],[0.18,0.66],[0,0.80]],
  B:[[0,0],[0.21,0],[0.17,0.12],[0.09,0.20],[0.12,0.45],[0.07,0.62],[0.12,0.72],[0.05,0.80],[0,0.88]],
  Q:[[0,0],[0.23,0],[0.18,0.12],[0.10,0.22],[0.14,0.50],[0.09,0.70],[0.16,0.82],[0.06,0.90],[0,0.98]],
  K:[[0,0],[0.24,0],[0.19,0.12],[0.10,0.22],[0.14,0.55],[0.09,0.78],[0.17,0.90],[0.07,0.98],[0.07,1.08],[0,1.08]],
};
const pieceGeoCache = {};
function pieceGeo(type){
  if(pieceGeoCache[type]) return pieceGeoCache[type];
  const pts = PROFILES[type].map(([x,y]) => new THREE.Vector2(x*SCALE_R, y*SCALE_H));
  const g = new THREE.LatheGeometry(pts, 24);
  pieceGeoCache[type] = g; return g;
}

function positionAt(fc, rc, topo){
  if(topo==='normal'){ const p=flatPoint(fc,rc,FLAT_S); return new THREE.Vector3(p.x,p.y,p.z); }
  const u=TAU*fc/8, v=rc/4-1, p=surfacePoint(u,v,topo,R,W);
  return new THREE.Vector3(p.x,p.y,p.z);
}
function normalAtCont(fc, rc, topo){
  if(topo==='normal') return new THREE.Vector3(0,0,1);
  const u=TAU*fc/8, v=rc/4-1, n=normalAt(u,v,topo,R,W);
  return new THREE.Vector3(n.x,n.y,n.z);
}

export function init(canvas, errCb){
  onError = errCb || null;
  try{
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if(!gl) throw new Error('WebGL is not available in this browser.');
    renderer = new THREE.WebGLRenderer({canvas, context: gl, antialias:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x14121f);
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    camera.position.set(0, -9.5, 7.5); camera.up.set(0,0,1);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1726, 0.95));
    const dir = new THREE.DirectionalLight(0xffffff, 0.85); dir.position.set(6,-7,10); scene.add(dir);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.minDistance = 5; controls.maxDistance = 40;
    raycaster = new THREE.Raycaster(); pointer = new THREE.Vector2();
    pieceGroup = new THREE.Group(); markerGroup = new THREE.Group(); scene.add(pieceGroup, markerGroup);
    setupPointer(canvas);
    rebuildSurface(Game.getTopo());
    refreshDynamic();
    Game.subscribe(() => {
      if(currentTopo !== Game.getTopo()) rebuildSurface(Game.getTopo());
      refreshDynamic();
    });
    window.addEventListener('resize', resize);
    if(typeof ResizeObserver !== 'undefined'){
      try{ new ResizeObserver(() => resize()).observe(canvas.parentElement || canvas); }catch(_){}
    }
    inited = true; active = true; resize(); animate();
  }catch(e){ if(onError) onError(e); else throw e; }
}

export function setActive(v){ active = v; if(v && inited){ resize(); } }
export function isInited(){ return inited; }

function disposeGroup(g){
  for(const c of [...g.children]){
    g.remove(c);
    if(c.geometry && !Object.values(pieceGeoCache).includes(c.geometry)) c.geometry.dispose?.();
    if(c.material){ c.material.map?.dispose?.(); c.material.dispose?.(); }
  }
}

function rebuildSurface(topo){
  currentTopo = topo;
  if(boardMesh){ scene.remove(boardMesh); boardMesh.geometry.dispose(); boardMesh.material.dispose(); boardMesh=null; }
  // seam line group cleanup: reuse markerGroup-independent; store on scene.userData
  if(scene.userData.seam){ scene.remove(scene.userData.seam); scene.userData.seam.geometry.dispose(); scene.userData.seam.material.dispose(); scene.userData.seam=null; }

  const positions=[], colors=[], normals=[]; faceCell=[];
  const cLight=new THREE.Color(COL_LIGHT), cDark=new THREE.Color(COL_DARK);
  const push=(arr,v)=>{ arr.push(v.x,v.y,v.z); };
  const pushTri=(a,b,c,na,nb,nc,col)=>{
    push(positions,a); push(positions,b); push(positions,c);
    push(normals,na); push(normals,nb); push(normals,nc);
    for(let k=0;k<3;k++) colors.push(col.r,col.g,col.b);
  };
  for(let f=0; f<8; f++) for(let r=0; r<8; r++){
    const col = ((f+r)%2) ? cLight : cDark;
    for(let i=0;i<SU;i++) for(let j=0;j<SV;j++){
      const f0=f+i/SU, f1=f+(i+1)/SU, r0=r+j/SV, r1=r+(j+1)/SV;
      const p00=positionAt(f0,r0,topo), p10=positionAt(f1,r0,topo),
            p11=positionAt(f1,r1,topo), p01=positionAt(f0,r1,topo);
      const n00=normalAtCont(f0,r0,topo), n10=normalAtCont(f1,r0,topo),
            n11=normalAtCont(f1,r1,topo), n01=normalAtCont(f0,r1,topo);
      pushTri(p00,p10,p11,n00,n10,n11,col); faceCell.push(r*8+f);
      pushTri(p00,p11,p01,n00,n11,n01,col); faceCell.push(r*8+f);
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('color',    new THREE.Float32BufferAttribute(colors,3));
  geom.setAttribute('normal',   new THREE.Float32BufferAttribute(normals,3));
  const mat=new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:0.85, metalness:0.0});
  boardMesh=new THREE.Mesh(geom,mat); boardMesh.userData.kind='board'; scene.add(boardMesh);

  anchors=[];
  for(let r=0;r<8;r++) for(let f=0;f<8;f++)
    anchors[r*8+f]={ pos:positionAt(f+0.5,r+0.5,topo), normal:normalAtCont(f+0.5,r+0.5,topo) };

  // seam accent line (mobius/cylinder): along u=0 from v=-1..1
  if(topo!=='normal'){
    const pts=[]; for(let k=0;k<=12;k++){ const v=-1+2*k/12; const p=surfacePoint(0,v,topo,R,W); pts.push(new THREE.Vector3(p.x,p.y,p.z)); }
    const lg=new THREE.BufferGeometry().setFromPoints(pts);
    const lm=new THREE.LineBasicMaterial({color:COL_SEAM});
    const line=new THREE.Line(lg,lm); scene.add(line); scene.userData.seam=line;
  }
}

const UP=new THREE.Vector3(0,1,0), ZAX=new THREE.Vector3(0,0,1);
function orientTo(obj, fromAxis, normal){ obj.quaternion.setFromUnitVectors(fromAxis, normal); }

function makeLabel(glyph, side){
  const s=128, cv=document.createElement('canvas'); cv.width=cv.height=s;
  const ctx=cv.getContext('2d');
  ctx.font='96px serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.lineWidth=8; ctx.strokeStyle = side==='w' ? '#1a1726' : '#d8d4e2';
  ctx.fillStyle = side==='w' ? '#f6f5fa' : '#15131d';
  ctx.strokeText(glyph, s/2, s/2+6); ctx.fillText(glyph, s/2, s/2+6);
  const tex=new THREE.CanvasTexture(cv); tex.anisotropy=4;
  const m=new THREE.SpriteMaterial({map:tex, depthTest:true, transparent:true});
  const sp=new THREE.Sprite(m); sp.scale.set(0.5,0.5,0.5); return sp;
}

function ringMesh(radius, tube, color){
  const g=new THREE.TorusGeometry(radius, tube, 8, 28);
  const m=new THREE.MeshBasicMaterial({color});
  return new THREE.Mesh(g,m);
}

function refreshDynamic(){
  if(!boardMesh) return;
  disposeGroup(pieceGroup); disposeGroup(markerGroup);
  const s=Game.snapshot();
  // pieces
  for(let i=0;i<64;i++){
    const p=s.board[i]; if(!p) continue;
    const side=p[0], type=p[1], a=anchors[i];
    const mat=new THREE.MeshStandardMaterial({color: side==='w'?COL_W:COL_B, roughness:0.5, metalness:0.12});
    const mesh=new THREE.Mesh(pieceGeo(type), mat);
    mesh.position.copy(a.pos).addScaledVector(a.normal, 0.012);
    orientTo(mesh, UP, a.normal);
    mesh.userData.cell=i; pieceGroup.add(mesh);
    const label=makeLabel(Game.GLYPH[p], side);
    label.position.copy(a.pos).addScaledVector(a.normal, 0.62);
    label.userData.cell=i; pieceGroup.add(label);
  }
  // legal-move rings
  for(const t of s.targets){
    const a=anchors[t.to];
    const ring=ringMesh(0.16, 0.035, t.seam?COL_SEAM:COL_TARGET);
    ring.position.copy(a.pos).addScaledVector(a.normal, 0.03);
    orientTo(ring, ZAX, a.normal); markerGroup.add(ring);
  }
  // selected / check / last-move accents
  if(s.selected!=null){ const a=anchors[s.selected]; const ring=ringMesh(0.24,0.03,COL_SEL);
    ring.position.copy(a.pos).addScaledVector(a.normal,0.03); orientTo(ring,ZAX,a.normal); markerGroup.add(ring); }
  if(s.checkSq>=0){ const a=anchors[s.checkSq]; const ring=ringMesh(0.27,0.035,COL_CHK);
    ring.position.copy(a.pos).addScaledVector(a.normal,0.03); orientTo(ring,ZAX,a.normal); markerGroup.add(ring); }
  if(s.lastMove){ for(const cell of [s.lastMove.from,s.lastMove.to]){ const a=anchors[cell];
    const ring=ringMesh(0.21,0.02,COL_LAST); ring.position.copy(a.pos).addScaledVector(a.normal,0.025);
    orientTo(ring,ZAX,a.normal); markerGroup.add(ring); } }
}

/* ---------- input: orbit drag vs click ---------- */
let down=null;
function setupPointer(canvas){
  canvas.addEventListener('pointerdown', e=>{ down={x:e.clientX,y:e.clientY,moved:false}; });
  canvas.addEventListener('pointermove', e=>{ if(down && Math.hypot(e.clientX-down.x,e.clientY-down.y)>6) down.moved=true; });
  canvas.addEventListener('pointerup', e=>{ if(down && !down.moved) handleClick(e); down=null; });
  canvas.addEventListener('pointercancel', ()=>{ down=null; });
}
function handleClick(e){
  const rect=renderer.domElement.getBoundingClientRect();
  pointer.x=((e.clientX-rect.left)/rect.width)*2-1;
  pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera(pointer, camera);
  const objs=[boardMesh, ...pieceGroup.children];
  const hits=raycaster.intersectObjects(objs, false);
  if(!hits.length) return;
  const h=hits[0];
  let cell=null;
  if(h.object.userData.cell!=null) cell=h.object.userData.cell;
  else if(h.object===boardMesh && h.faceIndex!=null) cell=faceCell[h.faceIndex];
  if(cell!=null) Game.onCell(cell);
}

function resize(){
  if(!renderer) return;
  const c=renderer.domElement;
  const w=c.clientWidth||c.parentElement?.clientWidth||1, hh=c.clientHeight||w;
  if(w===0||hh===0) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, hh, false);
  camera.aspect=w/hh; camera.updateProjectionMatrix();
}
function animate(){
  requestAnimationFrame(animate);
  if(!active) return;
  controls.update();
  renderer.render(scene, camera);
}
