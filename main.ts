// Rubik's cube solver for make.fun rubiks-cube-solver-01.
// Kociemba two-phase search, strengthened: phase-1 solutions are enumerated by
// increasing depth, each completed with an optimal phase-2 search, and the
// inverse cube is searched as well; the shortest solution found wins. Search
// effort is budgeted by node count (never the clock), so output is
// deterministic. Cubie model and facelet conventions follow the kit's
// cube.mjs (derived from cubejs 1.3.2, MIT; see NOTICE).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dbgLog = () => {};

// ---- cubie model (corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR)
const FACES = 'URFDLB';
const BASIC = [
  { cp: [3,0,1,2,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // U
  { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2], ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // R
  { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0], ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] }, // F
  { cp: [0,1,2,3,5,6,7,4], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // D
  { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0], ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // L
  { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1], ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] }, // B
];

function applyFace(st, face) {
  const m = BASIC[face];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = m.cp[i]; cp[i] = st.cp[f]; co[i] = (st.co[f] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = m.ep[i]; ep[i] = st.ep[f]; eo[i] = (st.eo[f] + m.eo[i]) & 1; }
  return { cp, co, ep, eo };
}
function applyMove(st, mid) {
  const face = (mid / 3) | 0;
  for (let k = 0; k <= mid % 3; k++) st = applyFace(st, face);
  return st;
}
function solved() { return { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }; }
function isSolved(st) {
  for (let i = 0; i < 8; i++) if (st.cp[i] !== i || st.co[i]) return false;
  for (let i = 0; i < 12; i++) if (st.ep[i] !== i || st.eo[i]) return false;
  return true;
}
function inverse(st) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[st.cp[i]] = i; co[st.cp[i]] = (3 - st.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[st.ep[i]] = i; eo[st.ep[i]] = st.eo[i]; }
  return { cp, co, ep, eo };
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m) => ((m / 3) | 0) * 3 + (2 - (m % 3)) % 3;

// ---- facelets (kit cube.mjs conventions)
const fIdx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fIdx('U',9),fIdx('R',1),fIdx('F',3)],[fIdx('U',7),fIdx('F',1),fIdx('L',3)],
  [fIdx('U',1),fIdx('L',1),fIdx('B',3)],[fIdx('U',3),fIdx('B',1),fIdx('R',3)],
  [fIdx('D',3),fIdx('F',9),fIdx('R',7)],[fIdx('D',1),fIdx('L',9),fIdx('F',7)],
  [fIdx('D',7),fIdx('B',9),fIdx('L',7)],[fIdx('D',9),fIdx('R',9),fIdx('B',7)]];
const EDGE_FACELET = [
  [fIdx('U',6),fIdx('R',2)],[fIdx('U',8),fIdx('F',2)],[fIdx('U',4),fIdx('L',2)],[fIdx('U',2),fIdx('B',2)],
  [fIdx('D',6),fIdx('R',8)],[fIdx('D',2),fIdx('F',8)],[fIdx('D',4),fIdx('L',8)],[fIdx('D',8),fIdx('B',8)],
  [fIdx('F',6),fIdx('R',4)],[fIdx('F',4),fIdx('L',6)],[fIdx('B',6),fIdx('L',4)],[fIdx('B',4),fIdx('R',6)]];
const CORNER_COLOR = ['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];
const EDGE_COLOR = ['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];
function fromFacelets(s) {
  const c = solved();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const a = s[CORNER_FACELET[i][ori]], b = s[CORNER_FACELET[i][(ori+1)%3]], d = s[CORNER_FACELET[i][(ori+2)%3]];
    c.cp[i] = CORNER_COLOR.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === d);
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    if (j >= 0) { c.ep[i] = j; c.eo[i] = 0; }
    else { c.ep[i] = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); c.eo[i] = 1; }
  }
  return c;
}
function toFacelets(st) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9*i+4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n+st.co[i])%3]] = CORNER_COLOR[st.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n+st.eo[i])%2]] = EDGE_COLOR[st.ep[i]][n];
  return out.join('');
}

// ---- coordinates
const Cnk = [];
for (let n = 0; n < 13; n++) { Cnk[n] = new Array(13).fill(0); Cnk[n][0] = 1; for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n-1][k-1] + Cnk[n-1][k]; }
function getTwist(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function getFlip(eo) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; }
function getSlice(ep) { let a = 0, k = 0; for (let i = 0; i < 12; i++) if (ep[i] >= 8) { k++; a += Cnk[i][k]; } return a; }
function permCoord(p) {
  let c = 0; const n = p.length;
  for (let i = 0; i < n; i++) { let cnt = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++; c = c * (n - i) + cnt; }
  return c;
}
function permFromCoord(coord, n) {
  const p = Array.from({ length: n }, (_, i) => i), out = new Array(n);
  for (let i = 0; i < n; i++) {
    let f = 1; for (let j = 2; j < n - i; j++) f *= j;
    const idx = (coord / f) | 0; coord -= idx * f; out[i] = p.splice(idx, 1)[0];
  }
  return out;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const POP16 = new Int8Array(65536);
for (let i = 1; i < 65536; i++) POP16[i] = POP16[i >> 1] + (i & 1);
function permCoordFast(p, n) {
  let c = 0, seen = 0;
  for (let i = 0; i < n; i++) { const v = p[i]; c = c * (n - i) + v - POP16[seen & ((1 << v) - 1)]; seen |= 1 << v; }
  return c;
}
function permFromCoordFast(coord, n, out) {
  let avail = (1 << n) - 1;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (coord / f) | 0; coord -= idx * f;
    let bit = avail;
    for (let k = 0; k < idx; k++) bit &= bit - 1;
    const b = bit & -bit;
    out[i] = 31 - Math.clz32(b);
    avail ^= b;
  }
}
function cubieFromTwist(t) {
  const c = solved(); let s = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; s += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (s % 3)) % 3; return c;
}
function cubieFromFlip(f) {
  const c = solved(); let s = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = f & 1; s += c.eo[i]; f >>= 1; }
  c.eo[11] = s & 1; return c;
}
function cubieFromSlice(s) {
  const c = solved(); const pos = []; let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) if (s >= Cnk[i][k]) { s -= Cnk[i][k]; pos.push(i); k--; }
  const pset = new Set(pos); let a = 0, b = 8;
  for (let i = 0; i < 12; i++) c.ep[i] = pset.has(i) ? b++ : a++;
  return c;
}
function cubieFromCornerPerm(c) { const x = solved(); x.cp = permFromCoord(c, 8); return x; }
function cubieFromEdgePerm(c) { const x = solved(); x.ep = permFromCoord(c, 8).concat([8,9,10,11]); return x; }
function cubieFromSlicePerm(c) { const x = solved(); x.ep = [0,1,2,3,4,5,6,7].concat(permFromCoord(c, 4).map((e) => e + 8)); return x; }

const P2 = [0,1,2,4,7,9,10,11,13,16]; // U U2 U' R2 F2 D D2 D' L2 B2
function moveTable(size, cubieFn, coordFn, moves) {
  const t = new Int32Array(size * moves.length);
  for (let c = 0; c < size; c++) {
    const st = cubieFn(c);
    for (let i = 0; i < moves.length; i++) t[c * moves.length + i] = coordFn(applyMove(st, moves[i]));
  }
  return t;
}
function pruneTable(sizeA, sizeB, moveA, moveB, width, goalA, goalB) {
  const dist = new Int8Array(sizeA * sizeB).fill(-1);
  const q = new Int32Array(sizeA * sizeB); let qh = 0, qt = 0;
  const start = goalA * sizeB + goalB; dist[start] = 0; q[qt++] = start;
  while (qh < qt) {
    const cur = q[qh++], d = dist[cur] + 1, a = (cur / sizeB) | 0, b = cur % sizeB;
    for (let i = 0; i < width; i++) {
      const nxt = moveA[a * width + i] * sizeB + moveB[b * width + i];
      if (dist[nxt] < 0) { dist[nxt] = d; q[qt++] = nxt; }
    }
  }
  return dist;
}

let T = null;
function initTables() {
  if (T) return T;
  const all = Array.from({ length: 18 }, (_, i) => i);
  // fast table builders (typed arrays, no allocation in inner loops)
  const perm8 = new Int8Array(40320 * 8);
  { const tmp = new Int8Array(8); for (let c = 0; c < 40320; c++) { permFromCoordFast(c, 8, tmp); perm8.set(tmp, c * 8); } }
  const perm4 = new Int8Array(24 * 4);
  { const tmp = new Int8Array(4); for (let c = 0; c < 24; c++) { permFromCoordFast(c, 4, tmp); perm4.set(tmp, c * 4); } }
  const movePerm = (basic, mid, n) => {
    const face = (mid / 3) | 0, B = basic[face];
    let perm = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k <= mid % 3; k++) { const np = new Array(n); for (let i = 0; i < n; i++) np[i] = perm[B[i]]; perm = np; }
    return perm;
  };
  const cpPerm18 = all.map((m) => movePerm(BASIC.map((b) => b.cp), m, 8));
  const epPerm18 = all.map((m) => movePerm(BASIC.map((b) => b.ep), m, 12));
  const cornerMove = new Int32Array(40320 * 10), cornerMove18 = new Int32Array(40320 * 18);
  { const np = new Int8Array(8);
    for (let c = 0; c < 40320; c++) {
      const base = c * 8;
      for (let i = 0; i < 18; i++) { const mp = cpPerm18[i]; for (let k = 0; k < 8; k++) np[k] = perm8[base + mp[k]]; cornerMove18[c * 18 + i] = permCoordFast(np, 8); }
      for (let i = 0; i < 10; i++) cornerMove[c * 10 + i] = cornerMove18[c * 18 + P2[i]];
    } }
  const edgeMove = new Int32Array(40320 * 10);
  { const ep = new Int8Array(12), np = new Int8Array(12), ud = new Int8Array(8);
    for (let c = 0; c < 40320; c++) {
      for (let k = 0; k < 8; k++) ep[k] = perm8[c * 8 + k];
      ep[8] = 8; ep[9] = 9; ep[10] = 10; ep[11] = 11;
      for (let i = 0; i < 10; i++) { const mp = epPerm18[P2[i]]; for (let k = 0; k < 12; k++) np[k] = ep[mp[k]]; for (let k = 0; k < 8; k++) ud[k] = np[k]; edgeMove[c * 10 + i] = permCoordFast(ud, 8); }
    } }
  const slicePermMove = new Int32Array(24 * 10);
  { const ep = new Int8Array(12), np = new Int8Array(12), sp = new Int8Array(4);
    for (let c = 0; c < 24; c++) {
      for (let k = 0; k < 8; k++) ep[k] = k;
      for (let k = 0; k < 4; k++) ep[8 + k] = perm4[c * 4 + k] + 8;
      for (let i = 0; i < 10; i++) { const mp = epPerm18[P2[i]]; for (let k = 0; k < 12; k++) np[k] = ep[mp[k]]; for (let k = 0; k < 4; k++) sp[k] = np[8 + k] - 8; slicePermMove[c * 10 + i] = permCoordFast(sp, 4); }
    } }
  const twistMove = new Int32Array(2187 * 18);
  { const coT = new Int8Array(2187 * 8), co = new Int8Array(8), nc = new Int8Array(8);
    for (let t = 0; t < 2187; t++) { let x = t, sum = 0; for (let i = 6; i >= 0; i--) { coT[t * 8 + i] = x % 3; sum += coT[t * 8 + i]; x = (x / 3) | 0; } coT[t * 8 + 7] = (3 - (sum % 3)) % 3; }
    for (let t = 0; t < 2187; t++) {
      for (let mid = 0; mid < 18; mid++) {
        for (let k = 0; k < 8; k++) co[k] = coT[t * 8 + k];
        const face = (mid / 3) | 0, B = BASIC[face];
        let src = co, dst = nc;
        for (let r = 0; r <= mid % 3; r++) { for (let k = 0; k < 8; k++) dst[k] = (src[B.cp[k]] + B.co[k]) % 3; const t2 = src; src = dst; dst = t2; }
        let v = 0; for (let k = 0; k < 7; k++) v = v * 3 + src[k];
        twistMove[t * 18 + mid] = v;
      }
    } }
  const flipMove = new Int32Array(2048 * 18);
  { const eoT = new Int8Array(2048 * 12), eo = new Int8Array(12), ne = new Int8Array(12);
    for (let f = 0; f < 2048; f++) { let x = f, sum = 0; for (let i = 10; i >= 0; i--) { eoT[f * 12 + i] = x & 1; sum += eoT[f * 12 + i]; x >>= 1; } eoT[f * 12 + 11] = sum & 1; }
    for (let f = 0; f < 2048; f++) {
      for (let mid = 0; mid < 18; mid++) {
        for (let k = 0; k < 12; k++) eo[k] = eoT[f * 12 + k];
        const face = (mid / 3) | 0, B = BASIC[face];
        let src = eo, dst = ne;
        for (let r = 0; r <= mid % 3; r++) { for (let k = 0; k < 12; k++) dst[k] = (src[B.ep[k]] + B.eo[k]) & 1; const t2 = src; src = dst; dst = t2; }
        let v = 0; for (let k = 0; k < 11; k++) v = v * 2 + src[k];
        flipMove[f * 18 + mid] = v;
      }
    } }
  const sliceMove = new Int32Array(495 * 18);
  { const ep = new Int8Array(12), np = new Int8Array(12);
    for (let sl = 0; sl < 495; sl++) {
      const c = cubieFromSlice(sl);
      for (let k = 0; k < 12; k++) ep[k] = c.ep[k];
      for (let mid = 0; mid < 18; mid++) { const mp = epPerm18[mid]; for (let k = 0; k < 12; k++) np[k] = ep[mp[k]]; sliceMove[sl * 18 + mid] = getSlice(np); }
    } }
  const SOLVED_SLICE = getSlice([0,1,2,3,4,5,6,7,8,9,10,11]);
  const cornerDist = new Int8Array(40320).fill(-1);
  { const q = new Int32Array(40320); let qh = 0, qt = 0; cornerDist[0] = 0; q[qt++] = 0;
    while (qh < qt) { const cur = q[qh++], d = cornerDist[cur] + 1;
      for (let i = 0; i < 18; i++) { const nxt = cornerMove18[cur * 18 + i]; if (cornerDist[nxt] < 0) { cornerDist[nxt] = d; q[qt++] = nxt; } } } }
  T = {
    _perm8: perm8, _perm4: perm4,
    cornerDist, cornerMove18,
    twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove, SOLVED_SLICE,
    twistSlicePrun: pruneTable(2187, 495, twistMove, sliceMove, 18, 0, SOLVED_SLICE),
    flipSlicePrun: pruneTable(2048, 495, flipMove, sliceMove, 18, 0, SOLVED_SLICE),
    twistFlipPrun: pruneTable(2187, 2048, twistMove, flipMove, 18, 0, 0),
    cornerSlicePermPrun: pruneTable(40320, 24, cornerMove, slicePermMove, 10, 0, 0),
    edgeSlicePermPrun: pruneTable(40320, 24, edgeMove, slicePermMove, 10, 0, 0),
  };
  buildSymmetryTables(T);
  buildBounds(T);
  buildSymMoves(T);
  buildMitm1(T);
  buildSmallH1(T);
  buildP2Mitm(T);
  buildFlatBounds(T);

  _twSlice = T.twistSlicePrun; _flSlice = T.flipSlicePrun; _twFlip = T.twistFlipPrun;
  _cpSp = T.cornerSlicePermPrun; _epSp = T.edgeSlicePermPrun;
  _spCp = T.spCornerSym; _spEp = T.spEdgeSym; _spCls = T.spCls; _spSidx = T.spSidx;
  _symCorner = T.symCorner; _symEdge = T.symEdge;
  return T;
}

// ---- symmetry-reduced pruning tables (16 symmetries preserving the UD axis) ----
function buildSymmetries() {
  const geom = faceletGeom();
  const key = (a) => a.join(',');
  const idx = new Map(geom.map((v, i) => [key(v), i]));
  const normals = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
  const xz = [
    (x, z) => [x, z], (x, z) => [z, -x], (x, z) => [-x, -z], (x, z) => [-z, x],
    (x, z) => [z, x], (x, z) => [x, -z], (x, z) => [-z, -x], (x, z) => [-x, z],
  ];
  const syms = [];
  for (const sy of [1, -1]) for (const f of xz) {
    const S = (x, y, z) => { const [a, b] = f(x, z); return [a, sy * y, b]; };
    const sigma = new Array(54);
    for (let i = 0; i < 54; i++) {
      const [x, y, z, nx, ny, nz] = geom[i];
      const p = S(x, y, z), n = S(nx, ny, nz);
      sigma[i] = idx.get(key([p[0], p[1], p[2], n[0], n[1], n[2]]));
    }
    const pi = normals.map((n) => { const rn = S(n[0], n[1], n[2]); return normals.findIndex((m) => m[0] === rn[0] && m[1] === rn[1] && m[2] === rn[2]); });
    const cornerPos = [], cornerCo = [], edgePos = [], edgeEo = [];
    for (let i = 0; i < 8; i++) {
      const tgt = CORNER_FACELET[i].map((f) => sigma[f]);
      const j = CORNER_FACELET.findIndex((cf) => cf.every((f) => tgt.includes(f)));
      cornerPos.push(j);
      cornerCo.push([0, 1, 2].map((co) => CORNER_FACELET[j].indexOf(sigma[CORNER_FACELET[i][co]])));
    }
    for (let i = 0; i < 12; i++) {
      const tgt = EDGE_FACELET[i].map((f) => sigma[f]);
      const j = EDGE_FACELET.findIndex((ef) => ef.every((f) => tgt.includes(f)));
      edgePos.push(j);
      edgeEo.push([0, 1].map((eo) => EDGE_FACELET[j].indexOf(sigma[EDGE_FACELET[i][eo]])));
    }
    const cornerId = CORNER_COLOR.map((cc) => {
      const set = cc.split('').map((ch) => pi[FACES.indexOf(ch)]).sort().join(',');
      return CORNER_COLOR.findIndex((c2) => c2.split('').map((ch) => FACES.indexOf(ch)).sort().join(',') === set);
    });
    const edgeId = EDGE_COLOR.map((ec) => {
      const set = ec.split('').map((ch) => pi[FACES.indexOf(ch)]).sort().join(',');
      return EDGE_COLOR.findIndex((e2) => e2.split('').map((ch) => FACES.indexOf(ch)).sort().join(',') === set);
    });
    syms.push({ cornerPos, cornerCo, edgePos, edgeEo, cornerId, edgeId, sigma, pi });
  }
  return syms;
}
function applySym(st, s) {
  const fl = toFacelets(st);
  const out = new Array(54);
  for (let f = 0; f < 54; f++) out[s.sigma[f]] = FACES[s.pi[FACES.indexOf(fl[f])]];
  return fromFacelets(out.join(''));
}
function applySymFast(st, s) {
  // cubie-formula symmetry transform; exact for perms/twist/slice under all 16
  // symmetries, and for flip only under the 8 symmetries preserving the F/B faces
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const j = s.cornerPos[i]; cp[j] = s.cornerId[st.cp[i]]; co[j] = s.cornerCo[i][st.co[i]]; }
  for (let i = 0; i < 12; i++) { const j = s.edgePos[i]; ep[j] = s.edgeId[st.ep[i]]; eo[j] = s.edgeEo[i][st.eo[i]]; }
  return { cp, co, ep, eo };
}
function symCoordTables(syms, size, cubieFn, coordFn) {
  const tab = new Int32Array(16 * size);
  for (let s = 0; s < 16; s++) for (let c = 0; c < size; c++) tab[s * size + c] = coordFn(applySymFast(cubieFn(c), syms[s]));
  return tab;
}
function symClasses(tab, size) {
  const cls = new Int32Array(size), sidx = new Int32Array(size), rep = [];
  const idOf = new Map();
  for (let c = 0; c < size; c++) {
    let best = Infinity, bs = 0;
    for (let s = 0; s < 16; s++) { const v = tab[s * size + c]; if (v < best) { best = v; bs = s; } }
    if (!idOf.has(best)) { idOf.set(best, rep.length); rep.push(best); }
    cls[c] = idOf.get(best); sidx[c] = bs;
  }
  return { cls, sidx, rep, n: rep.length };
}
function symPruneTable(nA, repA, clsA, sidxA, moveA, widthA, sizeB, moveB, symB, goalA, goalB) {
  // BFS over (classA, B) states; transition canonicalises A via its symmetry and applies it to B
  const dist = new Int8Array(nA * sizeB).fill(-1);
  const q = new Int32Array(nA * sizeB); let qh = 0, qt = 0;
  const start = goalA * sizeB + goalB; dist[start] = 0; q[qt++] = start;
  while (qh < qt) {
    const cur = q[qh++], d = dist[cur] + 1, a = (cur / sizeB) | 0, b = cur % sizeB;
    const ra = repA[a];
    for (let i = 0; i < widthA; i++) {
      const a2 = moveA[ra * widthA + i];
      const s = sidxA[a2];
      const nxt = clsA[a2] * sizeB + symB[s * sizeB + moveB[b * widthA + i]];
      if (dist[nxt] < 0) { dist[nxt] = d; q[qt++] = nxt; }
    }
  }
  return dist;
}
function buildSymmetryTables(T) {
  const syms = buildSymmetries();
  T._syms = syms;
  const perm8 = T._perm8, perm4 = T._perm4;
  const symTwist = new Int32Array(16 * 2187), symFlip = new Int32Array(16 * 2048), symSlice = new Int32Array(16 * 495);
  const symCorner = new Int32Array(16 * 40320), symEdge = new Int32Array(16 * 40320), symSlicePerm = new Int32Array(16 * 24);
  { const co = new Int8Array(8), nc = new Int8Array(8);
    for (let t = 0; t < 2187; t++) { let x = t, sum = 0; for (let i = 6; i >= 0; i--) { co[i] = x % 3; sum += co[i]; x = (x / 3) | 0; } co[7] = (3 - (sum % 3)) % 3;
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 8; i++) nc[sy.cornerPos[i]] = sy.cornerCo[i][co[i]]; let v = 0; for (let k = 0; k < 7; k++) v = v * 3 + nc[k]; symTwist[s * 2187 + t] = v; } } }
  { const eo = new Int8Array(12), ne = new Int8Array(12);
    for (let f = 0; f < 2048; f++) { let x = f, sum = 0; for (let i = 10; i >= 0; i--) { eo[i] = x & 1; sum += eo[i]; x >>= 1; } eo[11] = sum & 1;
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 12; i++) ne[sy.edgePos[i]] = sy.edgeEo[i][eo[i]]; let v = 0; for (let k = 0; k < 11; k++) v = v * 2 + ne[k]; symFlip[s * 2048 + f] = v; } } }
  { const ep = new Int8Array(12), np = new Int8Array(12);
    for (let sl = 0; sl < 495; sl++) { const c = cubieFromSlice(sl); for (let k = 0; k < 12; k++) ep[k] = c.ep[k];
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 12; i++) np[sy.edgePos[i]] = sy.edgeId[ep[i]]; symSlice[s * 495 + sl] = getSlice(np); } } }
  { const np = new Int8Array(8);
    for (let c = 0; c < 40320; c++) {
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 8; i++) np[sy.cornerPos[i]] = sy.cornerId[perm8[c * 8 + i]]; symCorner[s * 40320 + c] = permCoordFast(np, 8); }
    } }
  { const ep = new Int8Array(12), np = new Int8Array(12), ud = new Int8Array(8);
    for (let c = 0; c < 40320; c++) {
      for (let k = 0; k < 8; k++) ep[k] = perm8[c * 8 + k];
      ep[8] = 8; ep[9] = 9; ep[10] = 10; ep[11] = 11;
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 12; i++) np[sy.edgePos[i]] = sy.edgeId[ep[i]]; for (let k = 0; k < 8; k++) ud[k] = np[k]; symEdge[s * 40320 + c] = permCoordFast(ud, 8); }
    } }
  { const ep = new Int8Array(12), np = new Int8Array(12), sp = new Int8Array(4);
    for (let c = 0; c < 24; c++) {
      for (let k = 0; k < 8; k++) ep[k] = k;
      for (let k = 0; k < 4; k++) ep[8 + k] = perm4[c * 4 + k] + 8;
      for (let s = 0; s < 16; s++) { const sy = syms[s]; for (let i = 0; i < 12; i++) np[sy.edgePos[i]] = sy.edgeId[ep[i]]; for (let k = 0; k < 4; k++) sp[k] = np[8 + k] - 8; symSlicePerm[s * 24 + c] = permCoordFast(sp, 4); }
    } }
  const cp = symClasses(symCorner, 40320), ep = symClasses(symEdge, 40320), sp = symClasses(symSlicePerm, 24);
  Object.assign(T, {
    symTwist, symFlip, symSlice, symCorner, symEdge, symSlicePerm,
    cpCls: cp.cls, cpSidx: cp.sidx, epCls: ep.cls, epSidx: ep.sidx, spCls: sp.cls, spSidx: sp.sidx,
    cpRep: cp.rep, epRep: ep.rep, spRep: sp.rep,
    nCp: cp.n, nEp: ep.n, nSp: sp.n,
    cpSlicePermSym: symPruneTable(cp.n, cp.rep, cp.cls, cp.sidx, T.cornerMove, 10, 24, T.slicePermMove, symSlicePerm, cp.cls[0], 0),
    epSlicePermSym: symPruneTable(ep.n, ep.rep, ep.cls, ep.sidx, T.edgeMove, 10, 24, T.slicePermMove, symSlicePerm, ep.cls[0], 0),
    spCornerSym: symPruneTable(sp.n, sp.rep, sp.cls, sp.sidx, T.slicePermMove, 10, 40320, T.cornerMove, symCorner, sp.cls[0], 0),
    spEdgeSym: symPruneTable(sp.n, sp.rep, sp.cls, sp.sidx, T.slicePermMove, 10, 40320, T.edgeMove, symEdge, sp.cls[0], 0),
  });
}
let _twSlice, _flSlice, _twFlip, _cpSp, _epSp, _spCp, _spEp, _spCls, _spSidx, _symCorner, _symEdge;
let _distCpSlS, _distCpTw, _symTwist, _symSlice, _stab1, _clsB495, _clsB2187, _clsB967680;
function h1Sym(tw, fl, sl) {
  const a = _twSlice[tw * 495 + sl], b = _flSlice[fl * 495 + sl], c = _twFlip[tw * 2048 + fl];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}

let _symMove, _symInv;
function buildSymMoves(T) {
  const syms = T._syms;
  const test = applyMove(applyMove(applyMove(solved(), 0), 4), 7);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  _symInv = new Int32Array(16);
  for (let s = 0; s < 16; s++) {
    const t1 = applySym(test, syms[s]);
    for (let s2 = 0; s2 < 16; s2++) if (same(applySym(t1, syms[s2]), test)) { _symInv[s] = s2; break; }
  }
  const moveCubies = [];
  for (let m = 0; m < 18; m++) moveCubies.push(applyMove(solved(), m));
  _symMove = new Int32Array(16 * 18);
  for (let s = 0; s < 16; s++) for (let m = 0; m < 18; m++) {
    const conj = applySym(moveCubies[m], syms[s]);
    _symMove[s * 18 + m] = moveCubies.findIndex((mc) => same(mc, conj));
  }
}
function h2Sym(cp, ep, sp) {
  const a = _cpSp[cp * 24 + sp], b = _epSp[ep * 24 + sp];
  const sSp = _spSidx[sp], base = _spCls[sp] * 40320;
  const c = _spCp[base + _symCorner[sSp * 40320 + cp]], d = _spEp[base + _symEdge[sSp * 40320 + ep]];
  const ab = a > b ? a : b, cd = c > d ? c : d;
  return ab > cd ? ab : cd;
}



// ---- canonical total-length bounds (pattern databases over corner projections) ----
// distCpSlS: (cornerClass, slice) ; distCpTw: (cornerClass, twist) ;
// distCpFl: (cornerClass8, flip) under the 8-symmetry subgroup preserving F/B.
// Each is the exact distance of its projection in the 18-move metric, hence an
// admissible bound on total remaining length from any state.
function buildBounds(T) {
  _symTwist = T.symTwist; _symSlice = T.symSlice;
  _cpCls = T.cpCls; _cpRep = T.cpRep;
  // stabilizer lists (16 syms) per corner perm
  _stabOff = new Int32Array(40321);
  const lists = [];
  for (let cp = 0; cp < 40320; cp++) {
    const rep = _cpRep[_cpCls[cp]], list = [];
    for (let s = 0; s < 16; s++) if (T.symCorner[s * 40320 + cp] === rep) list.push(s);
    lists.push(list); _stabOff[cp + 1] = _stabOff[cp] + list.length;
  }
  _stabList = new Int32Array(_stabOff[40320]);
  for (let cp = 0; cp < 40320; cp++) _stabList.set(lists[cp], _stabOff[cp]);
  _stab1 = new Int32Array(40320); _clsB495 = new Int32Array(40320); _clsB2187 = new Int32Array(40320); _clsB967680 = new Float64Array(40320);
  for (let cp = 0; cp < 40320; cp++) {
    _stab1[cp] = _stabOff[cp + 1] - _stabOff[cp] === 1 ? _stabList[_stabOff[cp]] : -1;
    _clsB495[cp] = _cpCls[cp] * 495; _clsB2187[cp] = _cpCls[cp] * 2187; _clsB967680[cp] = _cpCls[cp] * 967680;
  }
  const bfsCanon = (sizeV, moveV, symTab, goalV) => {
    const n = T.nCp * sizeV;
    const dist = new Int8Array(n).fill(-1);
    const clsBase = new Int32Array(40320), stab1 = new Int32Array(40320);
    for (let cp = 0; cp < 40320; cp++) {
      clsBase[cp] = _cpCls[cp] * sizeV;
      stab1[cp] = _stabOff[cp + 1] - _stabOff[cp] === 1 ? _stabList[_stabOff[cp]] : -1;
    }
    const canonSlow = (cp, v) => {
      let best = Infinity;
      for (let i = _stabOff[cp]; i < _stabOff[cp + 1]; i++) { const x = symTab[_stabList[i] * sizeV + v]; if (x < best) best = x; }
      return clsBase[cp] + best;
    };
    const queue = new Int32Array(n);
    let qh = 0, qt = 0;
    const start = canonSlow(0, goalV);
    dist[start] = 0; queue[qt++] = start;
    const cm18 = T.cornerMove18;
    const trBase = new Int32Array(T.nCp * 18), trSym = new Int32Array(T.nCp * 18), trCp = new Int32Array(T.nCp * 18);
    for (let cc = 0; cc < T.nCp; cc++) {
      const cp = _cpRep[cc], cpb = cp * 18;
      for (let m = 0; m < 18; m++) {
        const cp2 = cm18[cpb + m];
        trBase[cc * 18 + m] = clsBase[cp2]; trSym[cc * 18 + m] = stab1[cp2]; trCp[cc * 18 + m] = cp2;
      }
    }
    while (qh < qt) {
      const cur = queue[qh++], d = dist[cur] + 1, cc = (cur / sizeV) | 0, v = cur % sizeV;
      const ccb = cc * 18, vb = v * 18;
      for (let m = 0; m < 18; m++) {
        const v2 = moveV[vb + m];
        const s1 = trSym[ccb + m];
        const nxt = s1 >= 0 ? trBase[ccb + m] + symTab[s1 * sizeV + v2] : canonSlow(trCp[ccb + m], v2);
        if (dist[nxt] < 0) { dist[nxt] = d; queue[qt++] = nxt; }
      }
    }
    return dist;
  };
  _distCpSlS = bfsCanon(495, T.sliceMove, T.symSlice, 494);
  _distCpTw = bfsCanon(2187, T.twistMove, T.symTwist, 0);
}
function boundCpSl(cp, sl) {
  const s1 = _stab1[cp];
  if (s1 >= 0) return _distCpSlS[_clsB495[cp] + _symSlice[s1 * 495 + sl]];
  let best = Infinity;
  for (let i = _stabOff[cp]; i < _stabOff[cp + 1]; i++) { const x = _symSlice[_stabList[i] * 495 + sl]; if (x < best) best = x; }
  return _distCpSlS[_clsB495[cp] + best];
}
let _distCpFl, _stab8Off, _stab8List, _stab8one, _cls8B2048;
function boundCpFl(cp, fl) {
  const s1 = _stab8one[cp];
  if (s1 >= 0) return _distCpFl[_cls8B2048[cp] + _symFlip[s1 * 2048 + fl]];
  let best = Infinity;
  for (let i = _stab8Off[cp]; i < _stab8Off[cp + 1]; i++) { const x = _symFlip[_stab8List[i] * 2048 + fl]; if (x < best) best = x; }
  return _distCpFl[_cls8B2048[cp] + best];
}
function boundCpTw(cp, tw) {
  const s1 = _stab1[cp];
  if (s1 >= 0) return _distCpTw[_clsB2187[cp] + _symTwist[s1 * 2187 + tw]];
  let best = Infinity;
  for (let i = _stabOff[cp]; i < _stabOff[cp + 1]; i++) { const x = _symTwist[_stabList[i] * 2187 + tw]; if (x < best) best = x; }
  return _distCpTw[_clsB2187[cp] + best];
}
// ---- v9 additions: flat bound table, 6-edge PDB, canonical-TT tables ----
let _bCpSl; // flat boundCpSl[cp*495+sl]
function buildFlatBounds(T) {
  _bCpSl = new Int8Array(40320 * 495);
  for (let cp = 0; cp < 40320; cp++) {
    const base = cp * 495, s1 = _stab1[cp];
    if (s1 >= 0) {
      const cb = _clsB495[cp], sb = s1 * 495;
      for (let sl = 0; sl < 495; sl++) _bCpSl[base + sl] = _distCpSlS[cb + _symSlice[sb + sl]];
    } else {
      for (let sl = 0; sl < 495; sl++) _bCpSl[base + sl] = boundCpSl(cp, sl);
    }
  }
}

// 6-edge pattern database over tracked edges 0..5 (UR UF UL UB DR DF):
// coord = perm6 * 64 + orient6, perm6 = ranking of the 6 edges' positions.
let _epdb, _p6Move, _p6Flip;
const P6_RADIX = [12, 11, 10, 9, 8, 7];
function perm6Rank(p) {
  let c = 0, used = 0;
  for (let i = 0; i < 6; i++) {
    const pi = p[i];
    let cnt = pi;
    let m = used & ((1 << pi) - 1);
    while (m) { cnt--; m &= m - 1; }
    c = c * P6_RADIX[i] + cnt;
    used |= 1 << pi;
  }
  return c;
}
function perm6Unrank(c, p) {
  const d = [0, 0, 0, 0, 0, 0];
  for (let i = 5; i >= 0; i--) { d[i] = c % P6_RADIX[i]; c = (c / P6_RADIX[i]) | 0; }
  let used = 0;
  for (let i = 0; i < 6; i++) {
    let k = d[i], pos = 0;
    for (;;) { if (!(used & (1 << pos))) { if (k === 0) break; k--; } pos++; }
    p[i] = pos; used |= 1 << pos;
  }
}
function buildEdgePdb(T) {
  // per-move position permutation and orientation delta (tracked-edge frame)
  const posPerm = [], flipAt = [];
  for (let m = 0; m < 18; m++) {
    const st = applyMove(solved(), m);
    const pp = new Array(12), fa = new Array(12);
    for (let i = 0; i < 12; i++) { pp[st.ep[i]] = i; fa[i] = st.eo[i]; }
    posPerm.push(pp); flipAt.push(fa);
  }
  _p6Move = new Int32Array(665280 * 18);
  _p6Flip = new Uint8Array(665280 * 18);
  const p = new Int8Array(6), p2 = new Int8Array(6);
  const rank6 = (pp) => {
    let c = 0, used = 0;
    for (let i = 0; i < 6; i++) {
      const pi = pp[i];
      c = c * P6_RADIX[i] + pi - POP16[used & ((1 << pi) - 1)];
      used |= 1 << pi;
    }
    return c;
  };
  for (let c = 0; c < 665280; c++) {
    perm6Unrank(c, p);
    for (let m = 0; m < 18; m++) {
      const pp = posPerm[m], fa = flipAt[m];
      let mask = 0;
      for (let i = 0; i < 6; i++) { p2[i] = pp[p[i]]; if (fa[p2[i]]) mask |= 1 << i; }
      _p6Move[c * 18 + m] = rank6(p2);
      _p6Flip[c * 18 + m] = mask;
    }
  }
  // bitset BFS: per perm6, two Uint32 holding the 64 orientation bits.
  // XOR-permute tables: for mask m (0..63) and byte value v at byte position
  // k (0..7), output bits (lo32, hi32) after permuting bit j -> j^m.
  const xlo = new Uint32Array(64 * 8 * 256), xhi = new Uint32Array(64 * 8 * 256);
  for (let m = 0; m < 64; m++) {
    for (let k = 0; k < 8; k++) {
      const base = (m * 8 + k) * 256;
      for (let v = 0; v < 256; v++) {
        let lo = 0, hi = 0, x = v;
        while (x) {
          const b = 31 - Math.clz32(x & -x);
          const j = (k * 8 + b) ^ m;
          if (j < 32) lo |= 1 << j; else hi |= 1 << (j - 32);
          x &= x - 1;
        }
        xlo[base + v] = lo; xhi[base + v] = hi;
      }
    }
  }
  _epdb = new Int8Array(665280 * 64).fill(-1);
  _epdb[0] = 0;
  const visLo = new Uint32Array(665280), visHi = new Uint32Array(665280);
  let fLo = new Uint32Array(665280), fHi = new Uint32Array(665280);
  let nLo = new Uint32Array(665280), nHi = new Uint32Array(665280);
  visLo[0] = 1; fLo[0] = 1;
  let fList = new Int32Array(665280), nList = new Int32Array(665280);
  fList[0] = 0;
  let fn = 1, dist = 0, total = 1;
  const hist = [1];
  while (fn > 0) {
    dist++;
    let nn = 0, layerCount = 0;
    for (let i = 0; i < fn; i++) {
      const p6 = fList[i], lo = fLo[p6], hi = fHi[p6], base = p6 * 18;
      const c0 = lo & 255, c1 = (lo >>> 8) & 255, c2 = (lo >>> 16) & 255, c3 = (lo >>> 24) & 255;
      const c4 = hi & 255, c5 = (hi >>> 8) & 255, c6 = (hi >>> 16) & 255, c7 = (hi >>> 24) & 255;
      for (let m = 0; m < 18; m++) {
        const p6n = _p6Move[base + m], mask = _p6Flip[base + m];
        const xb = mask * 2048;
        let nlo = xlo[xb + c0] | xlo[xb + 256 + c1] | xlo[xb + 512 + c2] | xlo[xb + 768 + c3] | xlo[xb + 1024 + c4] | xlo[xb + 1280 + c5] | xlo[xb + 1536 + c6] | xlo[xb + 1792 + c7];
        let nhi = xhi[xb + c0] | xhi[xb + 256 + c1] | xhi[xb + 512 + c2] | xhi[xb + 768 + c3] | xhi[xb + 1024 + c4] | xhi[xb + 1280 + c5] | xhi[xb + 1536 + c6] | xhi[xb + 1792 + c7];
        nlo &= ~visLo[p6n]; nhi &= ~visHi[p6n];
        if (nlo || nhi) {
          if (nLo[p6n] === 0 && nHi[p6n] === 0) nList[nn++] = p6n;
          nLo[p6n] |= nlo; nHi[p6n] |= nhi;
          visLo[p6n] |= nlo; visHi[p6n] |= nhi;
        }
      }
    }
    for (let i = 0; i < nn; i++) {
      const p6 = nList[i];
      let lo = nLo[p6], hi = nHi[p6];
      const base = p6 * 64;
      while (lo) { const b = 31 - Math.clz32(lo & -lo); _epdb[base + b] = dist; layerCount++; lo &= lo - 1; }
      while (hi) { const b = 31 - Math.clz32(hi & -hi); _epdb[base + 32 + b] = dist; layerCount++; hi &= hi - 1; }
    }
    hist.push(layerCount); total += layerCount;
    const tL = fList; fList = nList; nList = tL;
    const tLo = fLo; fLo = nLo; nLo = tLo;
    const tHi = fHi; fHi = nHi; nHi = tHi;
    nLo.fill(0); nHi.fill(0);
    fn = nn;
  }
}
function edgePdbCoord(ep, eo) {
  const pos = new Int8Array(12);
  for (let i = 0; i < 12; i++) pos[ep[i]] = i;
  const p = new Int8Array(6);
  let o6 = 0;
  for (let i = 0; i < 6; i++) { p[i] = pos[i]; if (eo[pos[i]]) o6 |= 1 << i; }
  return [perm6Rank(p), o6];
}

// canonical transposition-table support: 8-subgroup symmetries, ep transform
let _sub8, _symEpChunk, _symPi;
let _ttK1, _ttK2, _ttV, _ttMask, _ttShift;
function buildTtTables(T) {
  _symFlip = T.symFlip;
  _sub8 = [];
  for (let s = 0; s < 16; s++) if (T._syms[s].pi[2] === 2 || T._syms[s].pi[2] === 5) _sub8.push(s);
  _symPi = T._syms.map((sy) => sy.pi);
  const pow12 = [1, 12, 144, 1728, 20736, 248832, 2985984, 35831808, 429981696, 5159780352, 61917364224, 743008370688];
  _symEpChunk = new Float64Array(8 * 3 * 20736);
  for (let si = 0; si < 8; si++) {
    const sy = T._syms[_sub8[si]];
    for (let c = 0; c < 3; c++) {
      for (let v = 0; v < 20736; v++) {
        let x = v, sum = 0;
        for (let j = 3; j >= 0; j--) {
          const d = x % 12; x = (x / 12) | 0;
          const pos = c * 4 + j;
          sum += sy.edgeId[d] * pow12[11 - sy.edgePos[pos]];
        }
        _symEpChunk[(si * 3 + c) * 20736 + v] = sum;
      }
    }
  }
  const TT_CAP = 1 << 22;
  _ttMask = TT_CAP - 1; _ttShift = 32 - 22;
  _ttK1 = new Float64Array(TT_CAP);
  _ttK2 = new Float64Array(TT_CAP);
  _ttV = new Uint32Array(TT_CAP);
}

let _symFlip;
const MITM1_DEPTH = 8;
let _m1Keys, _m1Dist, _m1Cap, _m1Shift, _twCanonS, _twCanonMulti, _canonS1;
function canonKey1(tw, fl, sl) {
  const multi = _twCanonMulti[tw];
  if (!multi) {
    const s = _twCanonS[tw]; _canonS1 = s;
    return (_symTwist[s * 2187 + tw] * 2048 + _symFlip[s * 2048 + fl]) * 495 + _symSlice[s * 495 + sl];
  }
  let bestKey = Infinity, bestS = 0;
  for (const s of multi) {
    const k = (_symTwist[s * 2187 + tw] * 2048 + _symFlip[s * 2048 + fl]) * 495 + _symSlice[s * 495 + sl];
    if (k < bestKey) { bestKey = k; bestS = s; }
  }
  _canonS1 = bestS;
  return bestKey;
}
function m1DistOnly(key) {
  let h = Math.imul(key + 1, 2654435761) >>> 7 & 33554431;
  for (;;) {
    const v = _m1KeysH[h];
    if (v === 0) return -1;
    if (v === key + 1) return (_m1DistP[h >> 3] >> ((h & 7) * 4)) & 15;
    h = (h + 1) & 33554431;
  }
}
function canonKeyFast(tw, fl, sl) {
  const v = _canonSTF[tw * 2048 + fl];
  if (v < 16) {
    const s = _sub8[v];
    return (_symTwist[s * 2187 + tw] * 2048 + _symFlip[s * 2048 + fl]) * 495 + _symSlice[s * 495 + sl];
  }
  return canonKey1(tw, fl, sl);
}
function buildMitm1(T) {
  _symFlip = T.symFlip;
  const sub = [];
  for (let s = 0; s < 16; s++) if (T._syms[s].pi[2] === 2 || T._syms[s].pi[2] === 5) sub.push(s);
  _sub8 = sub;
  _twCanonS = new Int8Array(2187); _twCanonMulti = new Array(2187);
  for (let t = 0; t < 2187; t++) {
    let best = Infinity; const list = [];
    for (const s of sub) { const v = _symTwist[s * 2187 + t]; if (v < best) { best = v; list.length = 0; list.push(s); } else if (v === best) list.push(s); }
    _twCanonS[t] = list[0];
    if (list.length > 1) _twCanonMulti[t] = list;
  }
  _canonSTF = new Int8Array(2187 * 2048);
  for (let tw = 0; tw < 2187; tw++) {
    const multi = _twCanonMulti[tw];
    const list = multi || [_twCanonS[tw]];
    for (let fl = 0; fl < 2048; fl++) {
      let best = Infinity, bs = 0, tie = false;
      for (let li = 0; li < list.length; li++) {
        const s = list[li];
        const v = _symTwist[s * 2187 + tw] * 2048 + _symFlip[s * 2048 + fl];
        if (v < best) { best = v; bs = li; tie = false; } else if (v === best) tie = true;
      }
      _canonSTF[tw * 2048 + fl] = (tie ? 16 : 0) + sub.indexOf(list[bs]);
    }
  }
  const { twistMove, flipMove, sliceMove } = T;
  const CAP = 1 << 25, MASK = CAP - 1;
  _m1KeysH = new Uint32Array(CAP);
  _m1DistP = new Uint32Array(CAP >> 3);
  const KH = _m1KeysH, DP = _m1DistP;
  const STF = _canonSTF, STw = _symTwist, SFl = _symFlip, SSl = _symSlice;
  { const h0 = Math.imul(495, 2654435761) >>> 7 & MASK; KH[h0] = 495; }
  let frontier = new Uint32Array([494]);
  const hist = [1];
  let total = 1;
  for (let d = 1; d <= MITM1_DEPTH; d++) {
    let next = new Uint32Array(1 << 20);
    let nn = 0;
    for (let i = 0; i < frontier.length; i++) {
      const key = frontier[i];
      const sl = key % 495, fl = ((key / 495) | 0) % 2048, tw = (key / (495 * 2048)) | 0;
      const twb = tw * 18, flb = fl * 18, slb = sl * 18;
      for (let m = 0; m < 18; m++) {
        const ntw = twistMove[twb + m], nfl = flipMove[flb + m], nsl = sliceMove[slb + m];
        const cv = STF[ntw * 2048 + nfl];
        let ck;
        if (cv < 16) {
          const s = _sub8[cv];
          ck = (STw[s * 2187 + ntw] * 2048 + SFl[s * 2048 + nfl]) * 495 + SSl[s * 495 + nsl];
        } else ck = canonKey1(ntw, nfl, nsl);
        let h = Math.imul(ck + 1, 2654435761) >>> 7 & MASK;
        for (;;) {
          const v = KH[h];
          if (v === 0) {
            KH[h] = ck + 1; DP[h >> 3] |= d << ((h & 7) * 4);
            if (nn >= next.length) { const grown = new Uint32Array(next.length * 2); grown.set(next); next = grown; }
            next[nn++] = ck;
            break;
          }
          if (v === ck + 1) break;
          h = (h + 1) & MASK;
        }
      }
    }
    hist.push(nn); total += nn;
    frontier = next.subarray(0, nn);
    if (nn === 0) break;
  }
}
let _m1KeysH, _m1DistP, _canonSTF;

function exactH1(tw, fl, sl) {
  const d = m1DistOnly(canonKeyFast(tw, fl, sl));
  return d >= 0 ? d : MITM1_DEPTH + 1;
}
let _h1Small;
function buildSmallH1(T) {
  const { twistMove, flipMove, sliceMove } = T;
  const CAP = 1 << 21, MASK = CAP - 1;
  _h1Small = new Float64Array(CAP);
  const queue = new Uint32Array(2500000);
  let qh = 0, qt = 0;
  const start = 494;
  _h1Small[Math.imul(start, 2654435761) >>> 11 & MASK] = start * 16;
  queue[qt++] = start;
  const distOf = (key) => {
    let h = Math.imul(key, 2654435761) >>> 11 & MASK;
    for (;;) {
      const v = _h1Small[h];
      if (v === 0) return -1;
      if (Math.floor(v / 16) === key) return v % 16;
      h = (h + 1) & MASK;
    }
  };
  while (qh < qt) {
    const key = queue[qh++];
    const d = distOf(key);
    if (d >= 6) continue;
    const sl = key % 495, fl = ((key / 495) | 0) % 2048, tw = (key / (495 * 2048)) | 0;
    const twb = tw * 18, flb = fl * 18, slb = sl * 18;
    for (let m = 0; m < 18; m++) {
      const nk = (twistMove[twb + m] * 2048 + flipMove[flb + m]) * 495 + sliceMove[slb + m];
      let h = Math.imul(nk, 2654435761) >>> 11 & MASK;
      for (;;) {
        const v = _h1Small[h];
        if (v === 0) { _h1Small[h] = nk * 16 + d + 1; queue[qt++] = nk; break; }
        if (Math.floor(v / 16) === nk) break;
        h = (h + 1) & MASK;
      }
    }
  }
}
function smallH1(tw, fl, sl) {
  const key = (tw * 2048 + fl) * 495 + sl;
  let h = Math.imul(key, 2654435761) >>> 11 & 2097151;
  for (;;) {
    const v = _h1Small[h];
    if (v === 0) return -1;
    if (Math.floor(v / 16) === key) return v % 16;
    h = (h + 1) & 2097151;
  }
}

// ---- phase-2 meet-in-the-middle: exact G1 distances up to depth 8 over
// symmetry-canonical (cornerPerm, edgePerm, slicePerm) coordinates ----
const P2M_DEPTH = 9;
let _p2mKeys, _p2mDist, _p2mMove, _p2mCap, _p2mShift, _stabOff, _stabList, _cpCls, _cpRep, _symSlicePerm;
function buildP2Mitm(T) {
  _symEdge = T.symEdge;
  _cpCls = T.cpCls; _cpRep = T.cpRep; _symSlicePerm = T.symSlicePerm;
  // _stabOff/_stabList built by buildBounds
  _p2mCap = 1 << 23; _p2mShift = 32 - 23;
  _p2mKeys = new Uint32Array(_p2mCap);
  _p2mDist = new Int8Array(_p2mCap);
  _p2mMove = new Int8Array(_p2mCap);
  const { cornerMove, edgeMove, slicePermMove } = T;
  const queue = new Uint32Array(_p2mCap);
  let qh = 0, qt = 0;
  const [gk] = canonP2(0, 0, 0);
  p2mPut(gk, 0, -1); queue[qt++] = gk;
  const _hist = new Array(P2M_DEPTH + 1).fill(0); _hist[0] = 1;
  while (qh < qt) {
    const key = queue[qh++];
    const d = p2mGet(key).dist;
    if (d >= P2M_DEPTH) continue;
    const sp = key % 24, ep = ((key / 24) | 0) % 40320, cc = (key / (24 * 40320)) | 0;
    const cp = _cpRep[cc];
    const cpb = cp * 10, epb = ep * 10, spb = sp * 10;
    for (let i = 0; i < 10; i++) {
      const [k2, cs] = canonP2(cornerMove[cpb + i], edgeMove[epb + i], slicePermMove[spb + i]);
      if (p2mGet(k2) === null) { p2mPut(k2, d + 1, _symMove[cs * 18 + invMove(P2[i])]); queue[qt++] = k2; _hist[d + 1]++; }
    }
  }
}
function canonP2(cp, ep, sp) {
  const s1 = _stab1[cp];
  if (s1 >= 0) return [_clsB967680[cp] + _symEdge[s1 * 40320 + ep] * 24 + _symSlicePerm[s1 * 24 + sp], s1];
  let bestKey = Infinity, bestS = 0;
  for (let i = _stabOff[cp]; i < _stabOff[cp + 1]; i++) {
    const s = _stabList[i];
    const k = _clsB967680[cp] + _symEdge[s * 40320 + ep] * 24 + _symSlicePerm[s * 24 + sp];
    if (k < bestKey) { bestKey = k; bestS = s; }
  }
  return [bestKey, bestS];
}
function p2mSlot(key) {
  let h = Math.imul(key + 1, 2654435761) >>> _p2mShift;
  while (_p2mKeys[h] !== 0 && _p2mKeys[h] !== key + 1) h = (h + 1) & (_p2mCap - 1);
  return h;
}
function p2mPut(key, dist, move) { const h = p2mSlot(key); _p2mKeys[h] = key + 1; _p2mDist[h] = dist; _p2mMove[h] = move; }
function p2mGet(key) { const h = p2mSlot(key); return _p2mKeys[h] === key + 1 ? { dist: _p2mDist[h], move: _p2mMove[h] } : null; }
function p2mLookup(cp, ep, sp) {
  const [k, s] = canonP2(cp, ep, sp);
  const e = p2mGet(k);
  return e ? { dist: e.dist, move: e.move, sym: s } : null;
}
function p2mReconstruct(cp, ep, sp) {
  const { cornerMove, edgeMove, slicePermMove } = T;
  const moves = [];
  while (cp !== 0 || ep !== 0 || sp !== 0) {
    const lk = p2mLookup(cp, ep, sp);
    if (!lk) return null;
    const mid = _symMove[_symInv[lk.sym] * 18 + lk.move];
    moves.push(mid);
    const i = P2.indexOf(mid);
    cp = cornerMove[cp * 10 + i]; ep = edgeMove[ep * 10 + i]; sp = slicePermMove[sp * 10 + i];
  }
  return moves;
}
function h2Exact(cp, ep, sp) {
  const lk = p2mLookup(cp, ep, sp);
  if (lk) return lk.dist;
  const a = h2Sym(cp, ep, sp), b = _distCpSlS[_clsB495[cp] + 494];
  const m = a > b ? a : b;
  return m > P2M_DEPTH + 1 ? m : P2M_DEPTH + 1;
}
function h2Info(cp, ep, sp) {
  const lk = p2mLookup(cp, ep, sp);
  if (lk) return [lk.dist, true];
  const a = h2Sym(cp, ep, sp), b = _distCpSlS[_clsB495[cp] + 494];
  const m = a > b ? a : b;
  return [m > P2M_DEPTH + 1 ? m : P2M_DEPTH + 1, false];
}

// ---- search (in-place cubie state, node-budgeted, deterministic)
const _cp = new Int8Array(8), _co = new Int8Array(8), _ep = new Int8Array(12), _eo = new Int8Array(12);
const _tcp = new Int8Array(8), _tco = new Int8Array(8), _tep = new Int8Array(12), _teo = new Int8Array(12);
function setState(st) { _cp.set(st.cp); _co.set(st.co); _ep.set(st.ep); _eo.set(st.eo); }
function applyFaceIP(face) {
  const m = BASIC[face];
  for (let i = 0; i < 8; i++) { const f = m.cp[i]; _tcp[i] = _cp[f]; _tco[i] = (_co[f] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = m.ep[i]; _tep[i] = _ep[f]; _teo[i] = (_eo[f] + m.eo[i]) & 1; }
  _cp.set(_tcp); _co.set(_tco); _ep.set(_tep); _eo.set(_teo);
}
function applyMoveIP(mid) { const f = (mid / 3) | 0; for (let k = 0; k <= mid % 3; k++) applyFaceIP(f); }
function permCoordRange(arr, start, n, sub) {
  let c = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0; const v = arr[start + i] - sub;
    for (let j = i + 1; j < n; j++) if (arr[start + j] - sub < v) cnt++;
    c = c * (n - i) + cnt;
  }
  return c;
}

const p2Cache = new Map(); // key -> {sol} optimal found, or {lb} proven lower bound
const _p2ChH = [], _p2ChMid = [], _p2ChCp = [], _p2ChEp = [], _p2ChSp = [];
for (let i = 0; i < 24; i++) { _p2ChH.push(new Int32Array(10)); _p2ChMid.push(new Int32Array(10)); _p2ChCp.push(new Int32Array(10)); _p2ChEp.push(new Int32Array(10)); _p2ChSp.push(new Int32Array(10)); }
function phase2Optimal(cpC, epC, spC, maxDepth, budget) {
  const { cornerMove, edgeMove, slicePermMove } = T;
  const lk0 = p2mLookup(cpC, epC, spC);
  if (lk0) return lk0.dist <= maxDepth ? p2mReconstruct(cpC, epC, spC) : null;
  const key0 = (cpC * 40320 + epC) * 24 + spC;
  const hit0 = p2Cache.get(key0);
  if (hit0) {
    if (hit0.sol) return hit0.sol.length <= maxDepth ? hit0.sol : null;
    if (hit0.lb > maxDepth) return null;
  }
  const h0 = Math.max(h2Exact(cpC, epC, spC), hit0 && hit0.lb ? hit0.lb : 0);
  const path = [];
  const stCp = [], stEp = [], stSp = []; // state before path[i]
  let aborted = false, found = null;
  const cacheSolSuffixes = () => {
    for (let i = 0; i < stCp.length; i++) {
      const k = (stCp[i] * 40320 + stEp[i]) * 24 + stSp[i];
      const ex = p2Cache.get(k);
      if (!ex || !ex.sol) p2Cache.set(k, { sol: found.slice(i) });
    }
  };
  const dfs = (cp, ep, sp, depth, lastFace, level) => {
    if (cp === 0 && ep === 0 && sp === 0) { found = path.slice(); return true; }
    if (depth === 0) return false;
    if (depth <= P2M_DEPTH) {
      const lk = p2mLookup(cp, ep, sp);
      if (!lk) return false; // distance >= P2M_DEPTH+1 > depth
      if (lk.dist <= depth) {
        const suffix = p2mReconstruct(cp, ep, sp);
        p2Cache.set((cp * 40320 + ep) * 24 + sp, { sol: suffix });
        found = path.concat(suffix);
        return true;
      }
      return false;
    }
    const key = (cp * 40320 + ep) * 24 + sp;
    const hit = p2Cache.get(key);
    if (hit) {
      if (hit.sol) {
        if (hit.sol.length <= depth) { found = path.concat(hit.sol); return true; }
        return false;
      }
      if (hit.lb > depth) return false;
    }
    if (--budget.n < 0) { aborted = true; return true; }
    const chH = _p2ChH[level], chMid = _p2ChMid[level], chCp = _p2ChCp[level], chEp = _p2ChEp[level], chSp = _p2ChSp[level];
    let nc = 0;
    const cpb = cp * 10, epb = ep * 10, spb = sp * 10;
    for (let i = 0; i < 10; i++) {
      const mid = P2[i], face = (mid / 3) | 0;
      if (face === lastFace) continue;
      if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
      const ncp = cornerMove[cpb + i], nep = edgeMove[epb + i], nsp = slicePermMove[spb + i];
      const hh = h2Sym(ncp, nep, nsp);
      if (hh > depth - 1) continue;
      chH[nc] = hh; chMid[nc] = mid; chCp[nc] = ncp; chEp[nc] = nep; chSp[nc] = nsp; nc++;
    }
    for (let i = 1; i < nc; i++) {
      const h = chH[i], m = chMid[i], a = chCp[i], b = chEp[i], c = chSp[i];
      let j = i - 1;
      while (j >= 0 && (chH[j] > h || (chH[j] === h && chMid[j] > m))) { chH[j + 1] = chH[j]; chMid[j + 1] = chMid[j]; chCp[j + 1] = chCp[j]; chEp[j + 1] = chEp[j]; chSp[j + 1] = chSp[j]; j--; }
      chH[j + 1] = h; chMid[j + 1] = m; chCp[j + 1] = a; chEp[j + 1] = b; chSp[j + 1] = c;
    }
    stCp.push(cp); stEp.push(ep); stSp.push(sp);
    for (let i = 0; i < nc; i++) {
      path.push(chMid[i]);
      if (dfs(chCp[i], chEp[i], chSp[i], depth - 1, (chMid[i] / 3) | 0, level + 1)) return true;
      path.pop();
    }
    stCp.pop(); stEp.pop(); stSp.pop();
    if (!aborted) {
      // subtree completed without a solution: dist > depth is proven for this state
      const ex = p2Cache.get(key);
      if (!ex || (!ex.sol && ex.lb < depth + 1)) p2Cache.set(key, { lb: depth + 1 });
    }
    return false;
  };
  for (let limit = h0; limit <= maxDepth; limit++) {
    found = null; aborted = false;
    path.length = 0; stCp.length = 0; stEp.length = 0; stSp.length = 0;
    dfs(cpC, epC, spC, limit, -1, 0);
    if (found) { cacheSolSuffixes(); return found; }
    if (aborted) return null; // aborted mid-limit: root bound unproven (completed subtrees kept their lbs)
    // this limit completed without a solution: distance > limit is proven
    const ex = p2Cache.get(key0);
    if (!ex || (!ex.sol && ex.lb < limit + 1)) p2Cache.set(key0, { lb: limit + 1 });
  }
  return null;
}

// whole-cube rotations (for axis variants), built from a 3D facelet model
function faceletGeom() {
  // returns array of [x,y,z,nx,ny,nz] per facelet index, from the kit net layout
  const g = [];
  const push = (x, y, z, nx, ny, nz) => g.push([x, y, z, nx, ny, nz]);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(c - 1, 1, r - 1, 0, 1, 0);        // U
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(1, 1 - r, 1 - c, 1, 0, 0);       // R
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(c - 1, 1 - r, 1, 0, 0, 1);       // F
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(c - 1, -1, 1 - r, 0, -1, 0);     // D
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(-1, 1 - r, c - 1, -1, 0, 0);     // L
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push(1 - c, 1 - r, -1, 0, 0, -1);     // B
  return g;
}
function rotationVariant(rot) {
  // rot: (x,y,z)->[x,y,z]; returns {src: destIndex->srcIndex, faceBack: rotatedFace->originalFace}
  const g = faceletGeom();
  const key = (a) => a.join(',');
  const idx = new Map(g.map((v, i) => [key(v), i]));
  const src = new Array(54);
  for (let i = 0; i < 54; i++) {
    const [x, y, z, nx, ny, nz] = g[i];
    const p = rot(x, y, z), n = rot(nx, ny, nz);
    src[idx.get(key([p[0], p[1], p[2], n[0], n[1], n[2]]))] = i;
  }
  const normals = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
  const faceBack = new Array(6), pi = new Array(6);
  for (let f = 0; f < 6; f++) {
    const rn = rot(...normals[f]);
    pi[f] = normals.findIndex((n) => n[0] === rn[0] && n[1] === rn[1] && n[2] === rn[2]);
    faceBack[pi[f]] = f;
  }
  return { src, faceBack, pi };
}
const ROTATIONS = [
  null, // identity
  rotationVariant((x, y, z) => [x, -z, y]),   // about R-L axis
  rotationVariant((x, y, z) => [-y, x, z]),   // about F-B axis
];
function rotatedState(st, variant) {
  if (!variant) return st;
  const fl = toFacelets(st);
  const out = new Array(54);
  // permute stickers by the rotation, then relabel colours so centres are standard again (conjugation)
  for (let i = 0; i < 54; i++) out[i] = FACES[variant.pi[FACES.indexOf(fl[variant.src[i]])]];
  return fromFacelets(out.join(''));
}

// epPacked: edge perm packed base-12 (digit 0 most significant). Child packed
// values come from per-move chunk tables (3 chunks of 4 digits, 12^4 each):
// EP_CHUNK[mid][c][chunkDigits] = sum of digit * 12^(11 - outputPos).
let _epChunk = null;
function epChunkTables() {
  if (_epChunk) return _epChunk;
  const POW12 = [1, 12, 144, 1728, 20736, 248832, 2985984, 35831808, 429981696, 5159780352, 61917364224, 743008370688];
  const out = [];
  for (let mid = 0; mid < 18; mid++) {
    const face = (mid / 3) | 0, B = BASIC[face].ep;
    let perm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let k = 0; k <= mid % 3; k++) { const np = new Array(12); for (let i = 0; i < 12; i++) np[i] = perm[B[i]]; perm = np; }
    const q = new Array(12); // input position -> output position
    for (let k = 0; k < 12; k++) q[perm[k]] = k;
    const tabs = [];
    for (let c = 0; c < 3; c++) {
      const tab = new Float64Array(20736);
      for (let idx = 0; idx < 20736; idx++) {
        const d0 = (idx / 1728) | 0, d1 = ((idx / 144) | 0) % 12, d2 = ((idx / 12) | 0) % 12, d3 = idx % 12;
        tab[idx] = d0 * POW12[11 - q[4 * c]] + d1 * POW12[11 - q[4 * c + 1]] + d2 * POW12[11 - q[4 * c + 2]] + d3 * POW12[11 - q[4 * c + 3]];
      }
      tabs.push(tab);
    }
    out.push(tabs);
  }
  _epChunk = out;
  return out;
}
let EP_FLAT = null, KID_MOVES = null;
function initEpFlat() {
  if (EP_FLAT) return;
  const tabs = epChunkTables();
  EP_FLAT = new Float64Array(18 * 3 * 20736);
  for (let mid = 0; mid < 18; mid++) { EP_FLAT.set(tabs[mid][0], mid * 62208); EP_FLAT.set(tabs[mid][1], mid * 62208 + 20736); EP_FLAT.set(tabs[mid][2], mid * 62208 + 41472); }
  const FACE_OF = [0,0,0,1,1,1,2,2,2,3,3,3,4,4,4,5,5,5];
  KID_MOVES = [];
  for (let lf = -1; lf < 6; lf++) {
    const arr = [];
    for (let mid = 0; mid < 18; mid++) { const face = FACE_OF[mid]; if (face === lf) continue; if (lf >= 0 && face % 3 === lf % 3 && face < lf) continue; arr.push(mid); }
    KID_MOVES.push(Int8Array.from(arr));
  }
}

let _cubeTag = -1;
function makeSolver(st) {
  initTables();
  const cubeTag = ++_cubeTag;
  if (isSolved(st)) return { best: [], bestLen: 0, run: () => 0, finalBest: () => [] };
  let best = plainSolve(st), bestLen = best.length;
  const { twistMove, flipMove, sliceMove, SOLVED_SLICE } = T;
  const h1 = h1Sym;
  const path = [];
  const FACE_OF = [0,0,0,1,1,1,2,2,2,3,3,3,4,4,4,5,5,5];
  const kidScratch = new Int32Array(24 * 18 * 6);
  const kidPacked = new Float64Array(24 * 18);
  initEpFlat();
  const epDigits = new Int8Array(12);
  const _ord = new Int32Array(24 * 18);
  const _cnt = new Int32Array(32);
  const searchVariant = (cube, budget, mapFn, d1From, d1To, vs, viewIdx) => {
    const tw0 = getTwist(cube.co), fl0 = getFlip(cube.eo), sl0 = getSlice(cube.ep), cp0 = permCoord(cube.cp);
    const cornerMove18 = T.cornerMove18;
    const lb1 = h1(tw0, fl0, sl0);
    const candSeen = vs.candSeen;
    let minEst = vs.minEst, minEstExact = vs.minEstExact, nextD1 = Math.max(lb1, d1From);
    const twS = _twSlice, flS = _flSlice, twF = _twFlip;
    const bSl = _bCpSl;
    let packed0 = 0;
    for (let i = 0; i < 12; i++) packed0 = packed0 * 12 + cube.ep[i];
    const proven = (ckey, g) => {
      const hit = p2Cache.get(ckey);
      if (!hit) return false;
      if (hit.sol) return g + hit.sol.length >= bestLen;
      return hit.lb > bestLen - 1 - g;
    };
    // root total-length bound: if it already meets bestLen, nothing to gain
    let kb0 = h1(tw0, fl0, sl0);
    { const d = bSl[cp0 * 495 + sl0]; if (d > kb0) kb0 = d; }
    { const d = boundCpTw(cp0, tw0); if (d > kb0) kb0 = d; }
    if (kb0 >= bestLen) { vs.minEst = minEst; vs.minEstExact = minEstExact; vs.nextD1 = 99; return 99; }
    for (let D1 = Math.max(lb1, d1From); D1 <= Math.min(19, d1To) && D1 < bestLen && budget.n > 0 && bestLen > 14; D1++) {
      nextD1 = D1;
      const cands = vs.carry.slice();
      const inCands = new Set(cands.map((c) => (c[2] * 40320 + c[3]) * 24 + c[4]));
      const eb = D1 >= 13 ? { n: Math.floor(budget.n * 0.9) } : budget;
      const ebAlloc = eb.n;
      const dfs = (tw, fl, sl, cp, g, lastFace, hhIn, epPacked) => {
        if (eb.n <= 0) return;
        eb.n--;
        if (tw === 0 && fl === 0 && sl === 494) {
          eb.n -= 10;
          let pp = epPacked;
          for (let i = 11; i >= 0; i--) { epDigits[i] = pp % 12; pp = Math.floor(pp / 12); }
          const epC = permCoordRange(epDigits, 0, 8, 0), spC = permCoordRange(epDigits, 8, 4, 8);
          const ckey = (cp * 40320 + epC) * 24 + spC;
          if (!candSeen.has(ckey)) {
            candSeen.add(ckey);
            const hi = h2Info(cp, epC, spC);
            const est = g + hi[0];
            if (est < minEst) minEst = est;
            if (hi[1] && est < minEstExact) minEstExact = est;
            if (est < bestLen) {
              if (hi[1]) {
                const sol2 = p2mReconstruct(cp, epC, spC);
                if (sol2) {
                  const mapped = mapFn(path.concat(sol2));
                  if (mapped.length < bestLen) { best = mapped; bestLen = mapped.length; }
                }
              } else if (!inCands.has(ckey)) { cands.push([est, path.slice(), cp, epC, spC]); inCands.add(ckey); }
            }
          } else if (!inCands.has(ckey) && !proven(ckey, g)) {
            const hi = h2Info(cp, epC, spC);
            const est = g + hi[0];
            if (est < bestLen && !hi[1]) { cands.push([est, path.slice(), cp, epC, spC]); inCands.add(ckey); }
          }
          return;
        }
        if (g >= D1) return;
        if (g + hhIn >= bestLen) return;
        const bl = bestLen;
        const twb = tw * 18, flb = fl * 18, slb = sl * 18, cpb = cp * 18;
        const q = Math.floor(epPacked / 20736), kc2 = epPacked - q * 20736, kc0 = Math.floor(q / 20736), kc1 = q - kc0 * 20736;
        const ordB = g * 18;
        const base = g * 108;
        let nk = 0;
        const kidMoves = KID_MOVES[lastFace + 1];
        for (let mi = 0; mi < kidMoves.length; mi++) {
          const mid = kidMoves[mi];
          const ntw = twistMove[twb + mid], nfl = flipMove[flb + mid], nsl = sliceMove[slb + mid];
          const a = twS[ntw * 495 + nsl], b = flS[nfl * 495 + nsl], c = twF[ntw * 2048 + nfl];
          const hh = a > b ? (a > c ? a : c) : (b > c ? b : c);
          if (g + 1 + hh > D1) continue;
          let kb = hh;
          if (hh > 0 && hh < 9 && hh >= D1 - g - 2) {
            let dE = -1;
            if (hh <= 6) {
              dE = smallH1(ntw, nfl, nsl);
              if (dE < 0) { if (g + 8 > D1) continue; dE = exactH1(ntw, nfl, nsl); }
            } else dE = exactH1(ntw, nfl, nsl);
            if (dE > kb) kb = dE;
            if (g + 1 + kb > D1) continue;
          }
          const ncp = cornerMove18[cpb + mid];
          const dc = bSl[ncp * 495 + nsl];
          if (dc > kb) kb = dc;
          if (g + 1 + kb >= bl) continue;
          if (g + 1 + kb >= bl - 4) {
            const b1 = boundCpTw(ncp, ntw);
            if (b1 > kb) kb = b1;
            if (g + 1 + kb >= bl) continue;
          }
          const o = base + nk * 6;
          kidScratch[o] = kb; kidScratch[o + 1] = mid;
          kidScratch[o + 2] = ntw; kidScratch[o + 3] = nfl; kidScratch[o + 4] = nsl;
          kidScratch[o + 5] = ncp;
          const eb18 = mid * 62208;
          kidPacked[ordB + nk] = EP_FLAT[eb18 + kc0] + EP_FLAT[eb18 + 20736 + kc1] + EP_FLAT[eb18 + 41472 + kc2];
          nk++;
        }
        // counting sort kids by kb ascending
        _cnt.fill(0);
        for (let i2 = 0; i2 < nk; i2++) _cnt[kidScratch[base + i2 * 6] > 31 ? 31 : kidScratch[base + i2 * 6]]++;
        let acc = 0;
        for (let i2 = 0; i2 < 32; i2++) { const t = _cnt[i2]; _cnt[i2] = acc; acc += t; }
        for (let i2 = 0; i2 < nk; i2++) {
          const kbv = kidScratch[base + i2 * 6];
          _ord[ordB + _cnt[kbv > 31 ? 31 : kbv]++] = i2;
        }
        for (let j = 0; j < nk; j++) {
          const i2 = _ord[ordB + j];
          const o = base + i2 * 6;
          const mid = kidScratch[o + 1];
          path.push(mid);
          dfs(kidScratch[o + 2], kidScratch[o + 3], kidScratch[o + 4], kidScratch[o + 5], g + 1, FACE_OF[mid], kidScratch[o], kidPacked[ordB + i2]);
          path.pop();
          if (eb.n <= 0) return;
        }
      };
      path.length = 0;
      dfs(tw0, fl0, sl0, cp0, 0, -1, kb0, packed0);
      const enumDone = eb.n > 0;
      if (eb !== budget) budget.n -= ebAlloc - Math.max(0, eb.n);
      if (enumDone) nextD1 = D1 + 1;
      cands.sort((a, b) => a[0] - b[0]);
      const newCarry = [];
      for (const cand of cands) {
        const [est, p1, cpC, epC, spC] = cand;
        if (est >= bestLen) continue;
        const ckey = (cpC * 40320 + epC) * 24 + spC;
        if (proven(ckey, p1.length)) continue;
        if (budget.n <= 0 || bestLen <= 14) { newCarry.push(cand); continue; }
        const cap = Math.min(300000, budget.n);
        const sub = { n: cap };
        const sol2 = phase2Optimal(cpC, epC, spC, bestLen - 1 - p1.length, sub);
        budget.n -= cap - Math.max(0, sub.n);
        if (sol2) {
          const mapped = mapFn(p1.concat(sol2));
          if (mapped.length < bestLen) { best = mapped; bestLen = mapped.length; }
        } else if (!proven(ckey, p1.length)) newCarry.push(cand);
      }
      vs.carry = newCarry;
      if (!enumDone) break;
    }
    vs.minEst = minEst; vs.minEstExact = minEstExact; vs.nextD1 = nextD1;
    return nextD1;
  };

  const variants = [];
  for (const rot of ROTATIONS) {
    variants.push({ cube: rotatedState(st, rot), map: (mv) => rot ? mv.map((m) => rot.faceBack[(m / 3) | 0] * 3 + (m % 3)) : mv });
    variants.push({ cube: inverse(rotatedState(st, rot)), map: (mv) => { const inv = mv.slice().reverse().map(invMove); return rot ? inv.map((m) => rot.faceBack[(m / 3) | 0] * 3 + (m % 3)) : inv; } });
  }
  const viewState = variants.map(() => ({ minEst: Infinity, minEstExact: Infinity, nextD1: 0, candSeen: new Set(), carry: [] }));
  const runRound = (D1, pool, vlim, cap) => {
    let spent = 0, ran = 0;
    const mx = (v) => viewState[v].minEstExact === Infinity ? 21 : viewState[v].minEstExact;
    const order = variants.map((_, i2) => i2).sort((a, b) => (mx(a) - mx(b)) || (viewState[a].nextD1 - viewState[b].nextD1) || (viewState[a].minEst - viewState[b].minEst) || (a - b));
    for (const v of order) {
      if (bestLen <= 14 || pool.n <= 0) break;
      if (viewState[v].nextD1 > D1) continue;
      if (ran >= vlim) break;
      ran++;
      const budget = { n: Math.min(cap, pool.n) };
      const a0 = budget.n;
      searchVariant(variants[v].cube, budget, variants[v].map, viewState[v].nextD1, D1, viewState[v], v);
      const used = a0 - Math.max(0, budget.n);
      pool.n -= used; spent += used;
    }
    return spent;
  };
  const finalBest = () => {
    let chk = st;
    for (const m of best) chk = applyMove(chk, m);
    if (!isSolved(chk)) best = plainSolve(st);
    return best;
  };
  return {
    get best() { return best; },
    get bestLen() { return bestLen; },
    get minEstX() { let m = Infinity; for (const v of viewState) if (v.minEstExact < m) m = v.minEstExact; return m; },
    get minEstAll() { let m = Infinity; for (const v of viewState) if (v.minEst < m) m = v.minEst; return m; },
    runRound, finalBest,
  };
}

function solveOne(st, nodeBudget) {
  const s = makeSolver(st);
  const pool = { n: nodeBudget };
  for (const [D1, vlim, cap] of [[11,6,120000],[12,3,1500000],[13,2,4000000],[14,1,1000000],[13,3,4000000],[14,2,1000000],[15,1,2000000]]) { if (pool.n <= 0) break; s.runRound(D1, pool, vlim, cap); }
  return s.finalBest();
}
function plainSolve(st) {
  // first two-phase solution of at most 22 moves: phase-1 depth increases,
  // phase-2 completes within the remaining budget (cubejs-style)
  initTables();
  const { twistMove, flipMove, sliceMove, SOLVED_SLICE } = T;
  const h1 = h1Sym;
  const tw0 = getTwist(st.co), fl0 = getFlip(st.eo), sl0 = getSlice(st.ep);
  const path = [];
  for (let d1 = h1(tw0, fl0, sl0); d1 <= 12; d1++) {
    let out = null;
    const dfs = (tw, fl, sl, depth, lastFace) => {
      if (out) return;
      if (tw === 0 && fl === 0 && sl === SOLVED_SLICE) {
        if (path.length === d1) {
          setState(st);
          for (const m of path) applyMoveIP(m);
          const sol2 = phase2Optimal(permCoordRange(_cp, 0, 8, 0), permCoordRange(_ep, 0, 8, 0), permCoordRange(_ep, 8, 4, 8), 22 - d1, { n: Infinity });
          if (sol2) out = path.concat(sol2);
        }
        return;
      }
      if (depth === 0 || h1(tw, fl, sl) > depth) return;
      for (let mid = 0; mid < 18; mid++) {
        const face = (mid / 3) | 0;
        if (face === lastFace) continue;
        if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
        const ntw = twistMove[tw * 18 + mid], nfl = flipMove[fl * 18 + mid], nsl = sliceMove[sl * 18 + mid];
        if (h1(ntw, nfl, nsl) > depth - 1) continue;
        path.push(mid);
        dfs(ntw, nfl, nsl, depth - 1, face);
        path.pop();
        if (out) return;
      }
    };
    path.length = 0;
    dfs(tw0, fl0, sl0, d1, -1);
    if (out) return out;
  }
  return [];
}

// ---- main
const TOTAL_NODE_POOL = 14000000;
function main() {
  initTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const entries = [];
  for (const id of readdirSync(I).sort()) {
    let text;
    try { text = readFileSync(join(I, id, 'cube.txt'), 'utf8'); } catch { continue; }
    entries.push({ id, solver: makeSolver(fromFacelets(text.trim())) });
  }
  const pool = { n: TOTAL_NODE_POOL };
  const ROUNDS = [[11, 6, 120000, 14], [12, 3, 1500000, 14], [13, 2, 4000000, 18], [14, 1, 2800000, 17], [13, 3, 4000000, 14], [14, 2, 2800000, 16], [15, 1, 4000000, 16], [16, 1, 5000000, 16]];
  for (const [D1, vlim, cap, skipLE] of ROUNDS) {
    const order = entries.map((e, i3) => i3).sort((a, b) =>
      (entries[b].solver.bestLen - entries[a].solver.bestLen) ||
      (entries[a].solver.minEstX - entries[b].solver.minEstX) ||
      (entries[a].solver.minEstAll - entries[b].solver.minEstAll) || (a - b));
    for (const i3 of order) {
      if (pool.n <= 0) break;
      if (entries[i3].solver.bestLen <= skipLE) continue;
      entries[i3].solver.runRound(D1, pool, vlim, cap);
    }
    if (pool.n <= 0) break;
  }
  for (const e of entries) {
    const moves = e.solver.finalBest();
    mkdirSync(join(O, e.id), { recursive: true });
    writeFileSync(join(O, e.id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}
main();
