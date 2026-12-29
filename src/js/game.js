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

// Sibila®'s cheeky comments, shown under the status line when she plays. Each is used once before any repeats.
const BANTER = [
  "Is it warm in here, or is it just El Niño?",
  "You moved that piece just to impress me, didn't you?",
  "Careful. I've been known to fall for a good opening.",
  "I had a clever plan, and then you looked at the board like that.",
  "Do you always play this well, or only with me?",
  "I should be watching your rook. I'm watching you.",
  "Take your time. I like the company.",
  "My forecast for tonight: you, me and a very long endgame.",
  "Bold move. I like bold.",
  "If you wanted my attention, you could have just said hello.",
  "You had me at e4.",
  "I see trouble ahead. The charming kind.",
  "Stop smiling. I'm trying to calculate.",
  "Shall we go around the board together? It's lovely on the other side.",
  "I'd let you win, but then you wouldn't come back.",
  "There's a 99% chance I'm enjoying this.",
  "Was that a mistake, or are you flirting?",
  "That knight is handsome. You're not bad either.",
  "You bring the pieces, I'll bring the twist.",
  "I predicted that move. I didn't predict I'd like it.",
  "Mind your king. I'd hate to break his heart, and yours.",
  "I've studied oceans, and you're still harder to read.",
  "Don't rush. Good things take a few moves.",
  "Is that your best move, or are you saving it for later?"
];
let banterBag = [];
function nextBanter(){
  if(!banterBag.length){
    banterBag = BANTER.filter(t=>t!==state.banter);
    for(let i=banterBag.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [banterBag[i],banterBag[j]]=[banterBag[j],banterBag[i]]; }
  }
  return banterBag.pop();
}

const state = { board: E.startPosition(), turn:'w', topo:'mobius', selected:null,
                legalCache:[], lastMove:null, flipped:false, ply:0, lastSeam:false,
                mode:'human', level:'medium', computerColor:'b', thinking:false,
                history:[], captured:{w:[],b:[]}, banter:'' };
const subs = [];
export function subscribe(fn){ subs.push(fn); }
function emit(){ for(const fn of subs) fn(); }

const colorOf = E.colorOf;
const typeOf = E.typeOf;
const TYPE_NAME = {K:'King',Q:'Queen',R:'Rook',B:'Bishop',N:'Knight',P:'Pawn'};
const PIECE_VAL = {P:1,N:3,B:3,R:5,Q:9,K:0};
function sqName(i){ return 'abcdefgh'[i%8] + (Math.floor(i/8)+1); }
// Build a human-readable description of a recorded move, e.g. "Pawn e2→e4 ×Knight=Q+".
function fmtMove(r){
  const cap = r.captured ? ' ×'+TYPE_NAME[typeOf(r.captured)] : '';
  const promo = r.promo ? '='+r.promo : '';
  return { glyph: GLYPH[r.piece], color: r.color, seam: r.seam,
           body: TYPE_NAME[typeOf(r.piece)]+' '+r.from+'→'+r.to+cap+promo+r.suffix };
}

export function snapshot(){
  return { board: state.board, turn: state.turn, topo: state.topo, selected: state.selected,
           lastMove: state.lastMove, flipped: state.flipped, ply: state.ply, lastSeam: state.lastSeam,
           mode: state.mode, level: state.level, computerColor: state.computerColor, thinking: state.thinking,
           history: state.history, captured: state.captured,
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
  const mover = state.turn;
  const movingPiece = state.board[mv.from];
  const capturedPiece = state.board[mv.to];               // destination occupant = the captured piece (no en passant here)
  const crossed = state.topo!=='normal' && seamTargetsFor(mv.from).has(mv.to);
  state.board=E.applyMove(state.board,mv);
  state.lastMove={from:mv.from,to:mv.to};
  state.lastSeam=crossed; state.ply++;
  state.selected=null;
  if(capturedPiece) state.captured[mover].push(capturedPiece);
  const rec = { color:mover, piece:movingPiece, from:sqName(mv.from), to:sqName(mv.to),
                captured: capturedPiece||null, promo: mv.promo||null, seam:crossed, suffix:'' };
  state.history.push(rec);
  state.turn=state.turn==='w'?'b':'w';
  state.legalCache=E.legalMoves(state.board,state.turn,state.topo);
  const st=E.statusOf(state.board,state.turn,state.topo); // status now faces the side to move
  rec.suffix = st==='checkmate' ? '#' : st==='check' ? '+' : '';
  emit();
  maybeComputerMove();
}
// If it's the computer's turn (computer mode, game not over), think then play.
// Runs after a short delay so the "thinking" indicator paints before the (synchronous) search.
function maybeComputerMove(){
  if(state.mode!=='computer' || state.turn!==state.computerColor) return;
  const st=E.statusOf(state.board,state.turn,state.topo);
  if(st==='checkmate'||st==='stalemate') return;
  state.thinking=true; state.selected=null; state.banter=nextBanter(); emit();
  setTimeout(()=>{
    const mv=AI.chooseMove(state.board, state.turn, state.topo, state.level);
    state.thinking=false;
    if(mv) doMove(mv); else emit();
  }, 40);
}
export function setMode(m){ state.mode=m; state.banter=''; emit(); maybeComputerMove(); }
export function setLevel(l){ state.level=l; emit(); }
export function newGame(){
  state.board=E.startPosition(); state.turn='w'; state.selected=null; state.lastMove=null;
  state.thinking=false; state.banter=''; state.history=[]; state.captured={w:[],b:[]};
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
  const bn=document.getElementById('banter');
  if(bn){ bn.textContent = state.banter ? 'Sibila®: “'+state.banter+'”' : ''; bn.hidden = !state.banter; }
  const msg=document.getElementById('msg'); if(!msg) return;
  const st=E.statusOf(s.board,s.turn,s.topo);
  msg.classList.remove('alert','over');
  if(s.thinking){ msg.textContent = 'Sibila® is thinking…'; }
  else if(st==='checkmate'){ msg.textContent='Checkmate — '+(s.turn==='w'?'Black':'White')+' wins'; msg.classList.add('over'); }
  else if(st==='stalemate'){ msg.textContent='Stalemate — draw'; msg.classList.add('over'); }
  else if(st==='check'){ msg.textContent='Check'; msg.classList.add('alert'); }
  else if(s.history && s.history.length){ const m=fmtMove(s.history[s.history.length-1]); msg.textContent = m.glyph+' '+m.body+(m.seam?' · seam':''); }
  else msg.textContent='—';
}
// 2D renderer subscribes to state changes.
subscribe(render2D);

/* ---------- Move report + captured trays (subscriber) ---------- */
const logEl = document.getElementById('movelog');
const logCountEl = document.getElementById('logCount');
const capWEl = document.getElementById('capW');
const capBEl = document.getElementById('capB');
const capAdvEl = document.getElementById('capAdv');
function pcSpan(code){ return '<span class="mp mp-'+colorOf(code)+'">'+GLYPH[code]+'</span>'; }
function matValue(list){ return list.reduce((a,p)=>a+PIECE_VAL[typeOf(p)],0); }
function renderReport(){
  const s=snapshot();
  if(capWEl) capWEl.innerHTML = s.captured.w.length ? s.captured.w.map(pcSpan).join('') : '<span class="cap-none">—</span>';
  if(capBEl) capBEl.innerHTML = s.captured.b.length ? s.captured.b.map(pcSpan).join('') : '<span class="cap-none">—</span>';
  if(capAdvEl){ const d=matValue(s.captured.w)-matValue(s.captured.b);
    capAdvEl.textContent = d>0 ? 'Material: White +'+d : d<0 ? 'Material: Black +'+(-d) : 'Material: even'; }
  if(logCountEl){ const n=s.history.length; logCountEl.textContent = n ? (n+' move'+(n>1?'s':'')) : 'no moves yet'; }
  if(logEl){
    if(!s.history.length){ logEl.innerHTML='<li class="ml-empty">No moves yet.</li>'; }
    else {
      logEl.innerHTML = s.history.map((r,idx)=>{
        const tag = r.color==='w' ? (Math.floor(idx/2)+1)+'.' : (Math.floor(idx/2)+1)+'…';
        const m=fmtMove(r);
        return '<li><span class="ml-num">'+tag+'</span>'
             + '<span class="mp mp-'+m.color+'">'+m.glyph+'</span>'
             + '<span class="ml-txt">'+m.body+'</span>'
             + (m.seam?' · <span class="ml-seam">seam</span>':'')
             + '</li>';
      }).join('');
      logEl.scrollTop = logEl.scrollHeight;   // keep newest move in view
    }
  }
}
subscribe(renderReport);
renderReport();
