// Topology-aware opponent. Plays through the same engine, so Möbius/cylinder/flat are all correct.
// Negamax + alpha-beta, MVV-LVA move ordering, iterative deepening with a per-move time budget,
// and a capture-only quiescence search at the top level. Levels trade depth/time and randomness.
import * as E from './engine.js';

const VAL = { P:100, N:320, B:330, R:500, Q:900, K:20000 };
const MATE = 100000;
const opp = c => (c === 'w' ? 'b' : 'w');
const typeOf = E.typeOf, colorOf = E.colorOf;

function material(board){
  let s = 0;
  for(const p of board){ if(!p) continue; const v = VAL[typeOf(p)]; s += colorOf(p)==='w' ? v : -v; }
  return s;
}
const evalForColor = (board, color) => (color === 'w' ? material(board) : -material(board));
const capVal = (board, mv) => { const t = board[mv.to]; return t ? VAL[typeOf(t)] : 0; };
function ordered(moves, board){ return moves.sort((a,b) => capVal(board,b) - capVal(board,a)); }

let deadline = 0;

function qsearch(board, color, topo, alpha, beta){
  if(Date.now() > deadline) throw { timeout:true };
  const standpat = evalForColor(board, color);
  if(standpat >= beta) return beta;
  if(standpat > alpha) alpha = standpat;
  const caps = E.legalMoves(board, color, topo).filter(mv => board[mv.to]);
  ordered(caps, board);
  for(const mv of caps){
    const sc = -qsearch(E.applyMove(board, mv), opp(color), topo, -beta, -alpha);
    if(sc >= beta) return beta;
    if(sc > alpha) alpha = sc;
  }
  return alpha;
}

function search(board, color, topo, depth, alpha, beta, ply, useQ){
  if(Date.now() > deadline) throw { timeout:true };
  const legal = E.legalMoves(board, color, topo);
  if(legal.length === 0) return E.inCheck(board, color, topo) ? -(MATE - ply) : 0; // mate / stalemate
  if(depth === 0) return useQ ? qsearch(board, color, topo, alpha, beta) : evalForColor(board, color);
  ordered(legal, board);
  let best = -Infinity;
  for(const mv of legal){
    const sc = -search(E.applyMove(board, mv), opp(color), topo, depth-1, -beta, -alpha, ply+1, useQ);
    if(sc > best) best = sc;
    if(best > alpha) alpha = best;
    if(alpha >= beta) break;
  }
  return best;
}

const CFG = {
  easy:   { depth:1, time:200,  noise:140, fullRandom:0.35, useQ:false },
  medium: { depth:2, time:700,  noise:40,  fullRandom:0.08, useQ:false },
  hard:   { depth:4, time:1500, noise:0,   fullRandom:0,    useQ:true  },
};

// Returns a legal move {from,to,promo?} for `color`, or null if none.
export function chooseMove(board, color, topo, level){
  const legal = E.legalMoves(board, color, topo);
  if(legal.length === 0) return null;
  if(legal.length === 1) return legal[0];
  const cfg = CFG[level] || CFG.medium;

  if(cfg.fullRandom > 0 && Math.random() < cfg.fullRandom)
    return legal[Math.floor(Math.random() * legal.length)];

  deadline = Date.now() + cfg.time;
  ordered(legal, board);
  let bestMove = legal[0], scored = [];
  try {
    for(let d = 1; d <= cfg.depth; d++){           // iterative deepening
      let alpha = -Infinity, localBest = legal[0], localScore = -Infinity, sc = [];
      for(const mv of legal){
        const s = -search(E.applyMove(board, mv), opp(color), topo, d-1, -Infinity, -alpha, 1, cfg.useQ);
        sc.push({ mv, s });
        if(s > localScore){ localScore = s; localBest = mv; }
        if(s > alpha) alpha = s;
      }
      bestMove = localBest; scored = sc;
    }
  } catch(e){ if(!e || !e.timeout) throw e; }       // timeout → keep last completed depth

  if(cfg.noise > 0 && scored.length){
    const best = Math.max(...scored.map(x => x.s));
    const pool = scored.filter(x => x.s >= best - cfg.noise);
    return pool[Math.floor(Math.random() * pool.length)].mv;
  }
  return bestMove;
}
