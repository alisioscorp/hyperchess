// Pure, topology-aware board geometry. No three.js dependency → unit-testable in Node.
// Files (f=0..7) run AROUND the loop (u direction, where the seam lives).
// Ranks (r=0..7) run ACROSS the width (v direction, the boundary edge).
//
// Seam behaviour is built into each surface so it matches the engine exactly:
//   mobius   : half-twist -> crossing the seam flips the rank (r -> 7-r)
//   cylinder : no twist    -> crossing the seam keeps the rank
//   normal   : flat plane   -> no seam at all
//
// 8x8 with files around the loop forces non-self-intersecting cells to be elongated
// (~3.5:1) once we require R > W (no pinch through the centre). Inherent to a wrapped
// 8-column board; pieces are scaled to the narrow (across) dimension.

const TAU = Math.PI * 2;

export function surfacePoint(u, v, topo, R, W) {
  if (topo === 'cylinder') {
    return { x: R * Math.cos(u), y: R * Math.sin(u), z: v * W };
  }
  const rad = R + v * W * Math.cos(u / 2);
  return { x: rad * Math.cos(u), y: rad * Math.sin(u), z: v * W * Math.sin(u / 2) };
}

export function flatPoint(fx, ry, s) {
  return { x: (fx - 4) * s, y: (ry - 4) * s, z: 0 };
}

export function cellToUV(f, r) {
  return { u: TAU * (f + 0.5) / 8, v: (r + 0.5) / 4 - 1 };
}
export function cellCornersUV(f, r) {
  return { u0: TAU * f / 8, u1: TAU * (f + 1) / 8, v0: r / 4 - 1, v1: (r + 1) / 4 - 1 };
}

export function normalAt(u, v, topo, R, W) {
  const e = 1e-4;
  const p  = surfacePoint(u, v, topo, R, W);
  const pu = surfacePoint(u + e, v, topo, R, W);
  const pv = surfacePoint(u, v + e, topo, R, W);
  const du = { x: pu.x - p.x, y: pu.y - p.y, z: pu.z - p.z };
  const dv = { x: pv.x - p.x, y: pv.y - p.y, z: pv.z - p.z };
  let nx = du.y * dv.z - du.z * dv.y;
  let ny = du.z * dv.x - du.x * dv.z;
  let nz = du.x * dv.y - du.y * dv.x;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export { TAU };
