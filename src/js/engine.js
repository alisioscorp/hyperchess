// Möbius / Cylinder / Normal chess core engine (no castling, no en passant; auto-queen promotion)
// Coordinates: file f in 0..7 (a..h), rank r in 0..7 (1..8). idx = r*8 + f.
// Piece encoding: two chars, e.g. 'wP','bK'. Empty square = null.

const FILES = 8, RANKS = 8;
const mod = (a, n) => ((a % n) + n) % n;

// Fold an extended coordinate (cf can be any int; cr must be a real vertical level)
// back onto the board under the chosen topology.
// Vertical (rank) direction NEVER wraps — it is the board's single boundary.
// Horizontal (file) direction is the seam: 'cylinder' wraps with no flip,
// 'mobius' wraps with a vertical flip on each crossing.
function fold(cf, cr, topo) {
  if (cr < 0 || cr > 7) return null;           // hit the boundary edge
  if (topo === 'normal') {
    if (cf < 0 || cf > 7) return null;
    return { f: cf, r: cr };
  }
  const k = Math.floor(cf / FILES);            // number of seam crossings (signed)
  const rf = mod(cf, FILES);
  let rr = cr;
  if (topo === 'mobius' && mod(k, 2) === 1) rr = 7 - cr;
  return { f: rf, r: rr };
}

const colorOf = p => (p ? p[0] : null);
const typeOf  = p => (p ? p[1] : null);

const ORTHO = [[1,0],[-1,0],[0,1],[0,-1]];
const DIAG  = [[1,1],[1,-1],[-1,1],[-1,-1]];
const KNIGHT = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];

function sliderTargets(board, f0, r0, dirs, topo) {
  const me = colorOf(board[r0*8+f0]);
  const out = new Set();
  for (const [df, dr] of dirs) {
    for (let t = 1; t < 64; t++) {              // safety cap for wrapping rays
      const cf = f0 + t*df, cr = r0 + t*dr;
      const sq = fold(cf, cr, topo);
      if (!sq) break;                            // off the board / boundary
      if (sq.f === f0 && sq.r === r0) break;     // looped back to start
      const i = sq.r*8 + sq.f;
      if (out.has(i)) break;                     // re-entered a square already on this ray
      const occ = board[i];
      if (!occ) { out.add(i); continue; }
      if (colorOf(occ) !== me) out.add(i);       // capture
      break;                                     // blocked
    }
  }
  return out;
}

function stepTargets(board, f0, r0, deltas, topo) {
  const me = colorOf(board[r0*8+f0]);
  const out = new Set();
  for (const [df, dr] of deltas) {
    const sq = fold(f0 + df, r0 + dr, topo);
    if (!sq) continue;
    const i = sq.r*8 + sq.f;
    const occ = board[i];
    if (!occ || colorOf(occ) !== me) out.add(i);
  }
  return out;
}

// Squares a pawn ATTACKS (diagonals only), regardless of occupancy.
function pawnAttackSquares(f0, r0, color, topo) {
  const dir = color === 'w' ? 1 : -1;
  const out = [];
  for (const df of [-1, 1]) {
    const sq = fold(f0 + df, r0 + dir, topo);
    if (sq) out.push(sq.r*8 + sq.f);
  }
  return out;
}

// Pseudo-legal MOVES for the piece on (f0,r0). Returns array of {from,to,promo?}.
function pieceMoves(board, f0, r0, topo) {
  const p = board[r0*8+f0];
  if (!p) return [];
  const me = colorOf(p), t = typeOf(p);
  const from = r0*8+f0;
  const mk = to => ({ from, to });
  let tos = new Set();
  if (t === 'R') tos = sliderTargets(board, f0, r0, ORTHO, topo);
  else if (t === 'B') tos = sliderTargets(board, f0, r0, DIAG, topo);
  else if (t === 'Q') tos = sliderTargets(board, f0, r0, [...ORTHO, ...DIAG], topo);
  else if (t === 'N') tos = stepTargets(board, f0, r0, KNIGHT, topo);
  else if (t === 'K') tos = stepTargets(board, f0, r0, [...ORTHO, ...DIAG], topo);
  else if (t === 'P') {
    const moves = [];
    const dir = me === 'w' ? 1 : -1;
    const startRank = me === 'w' ? 1 : 6;
    const lastRank  = me === 'w' ? 7 : 0;
    // forward 1 (file never wraps because df=0)
    const one = fold(f0, r0 + dir, topo);
    if (one && !board[one.r*8+one.f]) {
      pushPawn(moves, from, one.r*8+one.f, one.r === lastRank);
      // forward 2 from start rank
      if (r0 === startRank) {
        const two = fold(f0, r0 + 2*dir, topo);
        if (two && !board[two.r*8+two.f]) pushPawn(moves, from, two.r*8+two.f, false);
      }
    }
    // captures
    for (const df of [-1, 1]) {
      const c = fold(f0 + df, r0 + dir, topo);
      if (!c) continue;
      const occ = board[c.r*8+c.f];
      if (occ && colorOf(occ) !== me) pushPawn(moves, from, c.r*8+c.f, c.r === lastRank);
    }
    return moves;
  }
  return [...tos].map(mk);
}

function pushPawn(arr, from, to, promo) {
  if (promo) arr.push({ from, to, promo: 'Q' });
  else arr.push({ from, to });
}

function attacksBy(board, color, topo) {
  // Set of square indices attacked by `color`.
  const atk = new Set();
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p || colorOf(p) !== color) continue;
    const f0 = i % 8, r0 = (i - f0) / 8, ty = typeOf(p);
    if (ty === 'P') { for (const s of pawnAttackSquares(f0, r0, color, topo)) atk.add(s); }
    else if (ty === 'R') sliderTargets(board, f0, r0, ORTHO, topo).forEach(s => atk.add(s));
    else if (ty === 'B') sliderTargets(board, f0, r0, DIAG, topo).forEach(s => atk.add(s));
    else if (ty === 'Q') sliderTargets(board, f0, r0, [...ORTHO,...DIAG], topo).forEach(s => atk.add(s));
    else if (ty === 'N') stepTargets(board, f0, r0, KNIGHT, topo).forEach(s => atk.add(s));
    else if (ty === 'K') stepTargets(board, f0, r0, [...ORTHO,...DIAG], topo).forEach(s => atk.add(s));
  }
  return atk;
}

function kingSquare(board, color) {
  for (let i = 0; i < 64; i++) if (board[i] === color + 'K') return i;
  return -1;
}

function inCheck(board, color, topo) {
  const ks = kingSquare(board, color);
  if (ks < 0) return false;
  return attacksBy(board, color === 'w' ? 'b' : 'w', topo).has(ks);
}

function applyMove(board, mv) {
  const nb = board.slice();
  const p = nb[mv.from];
  nb[mv.from] = null;
  nb[mv.to] = mv.promo ? colorOf(p) + mv.promo : p;
  return nb;
}

function legalMoves(board, color, topo) {
  const out = [];
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p || colorOf(p) !== color) continue;
    const f0 = i % 8, r0 = (i - f0) / 8;
    for (const mv of pieceMoves(board, f0, r0, topo)) {
      const nb = applyMove(board, mv);
      if (!inCheck(nb, color, topo)) out.push(mv);
    }
  }
  return out;
}

function statusOf(board, color, topo) {
  const legal = legalMoves(board, color, topo);
  const chk = inCheck(board, color, topo);
  if (legal.length === 0) return chk ? 'checkmate' : 'stalemate';
  return chk ? 'check' : 'ok';
}

function startPosition() {
  const b = new Array(64).fill(null);
  const back = ['R','N','B','Q','K','B','N','R'];
  for (let f = 0; f < 8; f++) {
    b[0*8+f] = 'w' + back[f];
    b[1*8+f] = 'wP';
    b[6*8+f] = 'bP';
    b[7*8+f] = 'b' + back[f];
  }
  return b;
}

export { startPosition, legalMoves, statusOf, applyMove, pieceMoves, inCheck, kingSquare, fold, colorOf, typeOf };
