// Game controller: owns shared state, renders the 2D board, and broadcasts changes.
// Both the 2D grid and the 3D view drive moves through onCell() and re-render via subscribe().
import * as E from './engine.js';
import * as AI from './ai.js';

export const GLYPH = {wK:'♔',wQ:'♕',wR:'♖',wB:'♗',wN:'♘',wP:'♙',bK:'♚',bQ:'♛',bR:'♜',bB:'♝',bN:'♞',bP:'♟'};
const RULES = {
  normal:'Standard board. Edges are walls — no wrapping.',
  cylinder:'The h-file and a-file are glued. Slide off the right edge, reappear on the left, same rank.',
  mobius:'The h-file and a-file are glued with a half-twist. Cross the seam and the ranks flip: h1↔a8.'
};
const LEGEND = {
  normal:'No castling or en passant in this build · pawns auto-promote to queen.',
  cylinder:'<b>Cylinder:</b> rooks and queens can circle the board horizontally. No castling / en passant · auto-queen.',
  mobius:'<b>Möbius:</b> amber targets are moves that only exist <b>because of the twist</b> — a piece reaching them crosses the seam and flips rank. No castling / en passant · auto-queen.'
};

const state = { board: E.startPosition(), turn:'w', topo:'mobius', selected:null,
                legalCache:[], lastMove:null, flipped:false, ply:0, lastSeam:false,
                mode:'human', level:'medium', computerColor:'b', thinking:false };
const subs = [];
export function subscribe(fn){ subs.push(fn); }
function emit(){ for(const fn of subs) fn(); }

const colorOf = E.colorOf;

export function snapshot(){
  return { board: state.board, turn: state.turn, topo: state.topo, selected: state.selected,
           lastMove: state.lastMove, flipped: state.flipped, ply: state.ply, lastSeam: state.lastSeam,
           mode: state.mode, level: state.level, computerColor: state.computerColor, thinking: state.thinking,
           targets: targetsForSelected(), checkSq: checkSquare() };
}
export function getTopo(){ return state.topo; }

export function seamTargetsFor(from){
  if(state.topo==='normal') return new Set();
  const f0=from%8, r0=(from-f0)/8;
  const normalTos=new Set(E.pieceMoves(state.board,f0,r0,'normal').map(m=>m.to));
  const s=new Set();
  for(const m of E.pieceMoves(state.board,f0,r0,state.topo)) if(!normalTos.has(m.to)) s.add(m.to);
  return s;
}
function targetsForSelected(){
  if(state.selected==null) return [];
  const seam=seamTargetsFor(state.selected);
  return state.legalCache.filter(m=>m.from===state.selected)
    .map(m=>({to:m.to, seam:seam.has(m.to), capture: !!state.board[m.to]}));
}
function checkSquare(){
  return E.inCheck(state.board,state.turn,state.topo) ? E.kingSquare(state.board,state.turn) : -1;
}

export function onCell(i){
  if(state.thinking) return;
  if(state.mode==='computer' && state.turn===state.computerColor) return;
  const st=E.statusOf(state.board,state.turn,state.topo);
  if(st==='checkmate'||st==='stalemate') return;
  const p=state.board[i];
  if(state.selected!=null){
    const mv=state.legalCache.find(m=>m.from===state.selected&&m.to===i);
    if(mv){ doMove(mv); return; }
  }
  if(p&&colorOf(p)===state.turn){ state.selected=i; emit(); return; }
  state.selected=null; emit();
}
function doMove(mv){
  const crossed = state.topo!=='normal' && seamTargetsFor(mv.from).has(mv.to);
  state.board=E.applyMove(state.board,mv);
  state.lastMove={from:mv.from,to:mv.to};
  state.lastSeam=crossed; state.ply++;
  state.selected=null;
  state.turn=state.turn==='w'?'b':'w';
  state.legalCache=E.legalMoves(state.board,state.turn,state.topo);
  emit();
  maybeComputerMove();
}
// If it's the computer's turn (computer mode, game not over), think then play.
// Runs after a short delay so the "thinking" indicator paints before the (synchronous) search.
function maybeComputerMove(){
  if(state.mode!=='computer' || state.turn!==state.computerColor) return;
  const st=E.statusOf(state.board,state.turn,state.topo);
  if(st==='checkmate'||st==='stalemate') return;
  state.thinking=true; state.selected=null; emit();
  setTimeout(()=>{
    const mv=AI.chooseMove(state.board, state.turn, state.topo, state.level);
    state.thinking=false;
    if(mv) doMove(mv); else emit();
  }, 40);
}
export function setMode(m){ state.mode=m; emit(); maybeComputerMove(); }
export function setLevel(l){ state.level=l; emit(); }
export function newGame(){
  state.board=E.startPosition(); state.turn='w'; state.selected=null; state.lastMove=null;
  state.thinking=false;
  state.legalCache=E.legalMoves(state.board,state.turn,state.topo); emit();
  maybeComputerMove();
}
export function setTopo(t){
  state.topo=t; newGame();
  const badge=document.getElementById('topoBadge'); if(badge) badge.textContent=t.toUpperCase();
  const rule=document.getElementById('rule'); if(rule) rule.textContent=RULES[t];
  const legend=document.getElementById('legend'); if(legend) legend.innerHTML=LEGEND[t];
  document.querySelectorAll('.seg [data-topo]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.topo===t)));
  const seam=t!=='normal';
  for(const id of ['edgeL','edgeR']){ const e=document.getElementById(id); if(e) e.classList.toggle('seam',seam); }
  const capL=document.getElementById('capL'); if(capL) capL.textContent=seam?'GLUED EDGE':'';
  const capR=document.getElementById('capR'); if(capR) capR.textContent=seam?(t==='mobius'?'½-TWIST SEAM':'SEAM'):'';
  emit();
}
export function flipView(){ state.flipped=!state.flipped; emit(); }
export function pulseSeam(){
  for(const id of ['edgeL','edgeR']){ const e=document.getElementById(id); if(!e) continue;
    e.classList.add('seam-pulse'); setTimeout(()=>e.classList.remove('seam-pulse'),1900); }
}

/* ---------- 2D renderer (subscriber) ---------- */
const boardEl = document.getElementById('board');
function render2D(){
  if(!boardEl) return;
  boardEl.innerHTML='';
  const s=snapshot();
  const targetMap=new Map(s.targets.map(t=>[t.to,t]));
  const rows=s.flipped?[...Array(8).keys()]:[...Array(8).keys()].reverse();
  const cols=s.flipped?[...Array(8).keys()].reverse():[...Array(8).keys()];
  for(const rr of rows) for(const f of cols){
    const i=rr*8+f;
    const sq=document.createElement('div');
    sq.className='sq '+(((rr+f)%2)?'light':'dark');
    sq.tabIndex=0; sq.setAttribute('role','button');
    if(s.selected===i) sq.classList.add('sel');
    if(s.lastMove&&(s.lastMove.from===i||s.lastMove.to===i)) sq.classList.add('last');
    if(i===s.checkSq) sq.classList.add('chk');
    const p=s.board[i];
    if(p){ const span=document.createElement('span'); span.className=colorOf(p)==='w'?'pw':'pb';
      span.textContent=GLYPH[p]; sq.appendChild(span); }
    if(targetMap.has(i)){ const t=targetMap.get(i);
      const el=document.createElement('div');
      el.className=(p?'ring':'dot')+(t.seam?' seam':''); sq.appendChild(el); }
    if(f===(s.flipped?7:0)){ const c=document.createElement('span'); c.className='coord rank-c'; c.textContent=rr+1; sq.appendChild(c); }
    if(rr===(s.flipped?7:0)){ const c=document.createElement('span'); c.className='coord file-c'; c.textContent='abcdefgh'[f]; sq.appendChild(c); }
    sq.addEventListener('click',()=>onCell(i));
    sq.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){e.preventDefault();onCell(i);} });
    boardEl.appendChild(sq);
  }
  updateStatus(s);
}
function updateStatus(s){
  const pip=document.getElementById('pip'); if(pip) pip.className='pip '+s.turn;
  const tt=document.getElementById('turnTxt'); if(tt) tt.textContent=(s.turn==='w'?'White':'Black')+' to move';
  const msg=document.getElementById('msg'); if(!msg) return;
  const st=E.statusOf(s.board,s.turn,s.topo);
  msg.classList.remove('alert','over');
  if(s.thinking){ msg.textContent = 'Sibila® is thinking…'; }
  else if(st==='checkmate'){ msg.textContent='Checkmate — '+(s.turn==='w'?'Black':'White')+' wins'; msg.classList.add('over'); }
  else if(st==='stalemate'){ msg.textContent='Stalemate — draw'; msg.classList.add('over'); }
  else if(st==='check'){ msg.textContent='Check'; msg.classList.add('alert'); }
  else msg.textContent='—';
}
// 2D renderer subscribes to state changes.
subscribe(render2D);
