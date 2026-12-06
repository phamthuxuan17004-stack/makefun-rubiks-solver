// Rubik's cube solver for make.fun rubiks-cube-solver-01.
// Kociemba two-phase search, strengthened: phase-1 solutions are enumerated by
// increasing depth, each completed with an optimal phase-2 search, and the
// inverse cube is searched as well; the shortest solution found wins. Search
// effort is budgeted by node count (never the clock), so output is
// deterministic. Cubie model and facelet conventions follow the kit's
// cube.mjs (derived from cubejs 1.3.2, MIT; see NOTICE).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
  const twistMove = moveTable(2187, cubieFromTwist, (s) => getTwist(s.co), all);
  const flipMove = moveTable(2048, cubieFromFlip, (s) => getFlip(s.eo), all);
  const sliceMove = moveTable(495, cubieFromSlice, (s) => getSlice(s.ep), all);
  const cornerMove = moveTable(40320, cubieFromCornerPerm, (s) => permCoord(s.cp), P2);
  const edgeMove = moveTable(40320, cubieFromEdgePerm, (s) => permCoord(s.ep.slice(0, 8)), P2);
  const slicePermMove = moveTable(24, cubieFromSlicePerm, (s) => permCoord(s.ep.slice(8).map((e) => e - 8)), P2);
  const SOLVED_SLICE = getSlice([0,1,2,3,4,5,6,7,8,9,10,11]);
  const cornerMove18 = moveTable(40320, cubieFromCornerPerm, (s) => permCoord(s.cp), all);
  const cornerDist = new Int8Array(40320).fill(-1);
  { const q = new Int32Array(40320); let qh = 0, qt = 0; cornerDist[0] = 0; q[qt++] = 0;
    while (qh < qt) { const cur = q[qh++], d = cornerDist[cur] + 1;
      for (let i = 0; i < 18; i++) { const nxt = cornerMove18[cur * 18 + i]; if (cornerDist[nxt] < 0) { cornerDist[nxt] = d; q[qt++] = nxt; } } } }
  T = {
    cornerDist, cornerMove18,
    twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove, SOLVED_SLICE,
    twistSlicePrun: pruneTable(2187, 495, twistMove, sliceMove, 18, 0, SOLVED_SLICE),
    flipSlicePrun: pruneTable(2048, 495, flipMove, sliceMove, 18, 0, SOLVED_SLICE),
    twistFlipPrun: pruneTable(2187, 2048, twistMove, flipMove, 18, 0, 0),
    cornerSlicePermPrun: pruneTable(40320, 24, cornerMove, slicePermMove, 10, 0, 0),
    edgeSlicePermPrun: pruneTable(40320, 24, edgeMove, slicePermMove, 10, 0, 0),
  };
  buildSymmetryTables(T);
  buildMitm(T);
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
  const symTwist = symCoordTables(syms, 2187, cubieFromTwist, (s) => getTwist(s.co));
  const symFlip = symCoordTables(syms, 2048, cubieFromFlip, (s) => getFlip(s.eo));
  const symSlice = symCoordTables(syms, 495, cubieFromSlice, (s) => getSlice(s.ep));
  const symCorner = symCoordTables(syms, 40320, cubieFromCornerPerm, (s) => permCoord(s.cp));
  const symEdge = symCoordTables(syms, 40320, cubieFromEdgePerm, (s) => permCoord(s.ep.slice(0, 8)));
  const symSlicePerm = symCoordTables(syms, 24, cubieFromSlicePerm, (s) => permCoord(s.ep.slice(8).map((e) => e - 8)));
  const cp = symClasses(symCorner, 40320), ep = symClasses(symEdge, 40320), sp = symClasses(symSlicePerm, 24);
  Object.assign(T, {
    symTwist, symFlip, symSlice, symCorner, symEdge, symSlicePerm,
    cpCls: cp.cls, cpSidx: cp.sidx, epCls: ep.cls, epSidx: ep.sidx, spCls: sp.cls, spSidx: sp.sidx,
    nCp: cp.n, nEp: ep.n, nSp: sp.n,
    cpSlicePermSym: symPruneTable(cp.n, cp.rep, cp.cls, cp.sidx, T.cornerMove, 10, 24, T.slicePermMove, symSlicePerm, cp.cls[0], 0),
    epSlicePermSym: symPruneTable(ep.n, ep.rep, ep.cls, ep.sidx, T.edgeMove, 10, 24, T.slicePermMove, symSlicePerm, ep.cls[0], 0),
    spCornerSym: symPruneTable(sp.n, sp.rep, sp.cls, sp.sidx, T.slicePermMove, 10, 40320, T.cornerMove, symCorner, sp.cls[0], 0),
    spEdgeSym: symPruneTable(sp.n, sp.rep, sp.cls, sp.sidx, T.slicePermMove, 10, 40320, T.edgeMove, symEdge, sp.cls[0], 0),
  });
}
let _twSlice, _flSlice, _twFlip, _cpSp, _epSp, _spCp, _spEp, _spCls, _spSidx, _symCorner, _symEdge;
function h1Sym(tw, fl, sl) {
  const a = _twSlice[tw * 495 + sl], b = _flSlice[fl * 495 + sl], c = _twFlip[tw * 2048 + fl];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}

// ---- meet-in-the-middle phase-1 table: exact distances to G1 up to depth 7,
// over symmetry-canonical (twist, flip, slice) coordinates ----
let _symMove, _symInv, _twMinSyms, _mitmKeys, _mitmDist, _mitmMove, _mitmCap, _mitmShift;
const MITM_DEPTH = 7;
function buildMitm(T) {
  const syms = T._syms;
  // symmetry inverses and move conjugation, derived from cubie transforms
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
  // canonicalisation subgroup: symmetries preserving the F/B faces, under which
  // the flip coordinate transforms as a function of flip alone
  const subSyms = [];
  for (let s = 0; s < 16; s++) if (syms[s].pi[2] === 2 || syms[s].pi[2] === 5) subSyms.push(s);
  _twMinSyms = [];
  for (let t = 0; t < 2187; t++) {
    let best = Infinity; const list = [];
    for (const s of subSyms) { const v = T.symTwist[s * 2187 + t]; if (v < best) { best = v; list.length = 0; list.push(s); } else if (v === best) list.push(s); }
    _twMinSyms.push(list);
  }
  _mitmCap = 1 << 24; _mitmShift = 32 - 24;
  _mitmKeys = new Uint32Array(_mitmCap);
  _mitmDist = new Int8Array(_mitmCap);
  _mitmMove = new Int8Array(_mitmCap);
  const { twistMove, flipMove, sliceMove } = T;
  const queue = new Uint32Array(_mitmCap);
  let qh = 0, qt = 0;
  const goalKey = 494;
  mitmPut(goalKey, 0, -1);
  queue[qt++] = goalKey;
  while (qh < qt) {
    const key = queue[qh++];
    const d = mitmGet(key).dist;
    if (d >= MITM_DEPTH) continue;
    const sl = key % 495, fl = ((key / 495) | 0) % 2048, tw = (key / (495 * 2048)) | 0;
    const twb = tw * 18, flb = fl * 18, slb = sl * 18;
    for (let m = 0; m < 18; m++) {
      const ntw = twistMove[twb + m], nfl = flipMove[flb + m], nsl = sliceMove[slb + m];
      const [ck, cs] = canonKey(ntw, nfl, nsl);
      if (mitmGet(ck) === null) {
        mitmPut(ck, d + 1, _symMove[cs * 18 + invMove(m)]);
        queue[qt++] = ck;
      }
    }
  }
}
function canonKey(tw, fl, sl) {
  let bestKey = Infinity, bestS = 0;
  for (const s of _twMinSyms[tw]) {
    const k = (T.symTwist[s * 2187 + tw] * 2048 + T.symFlip[s * 2048 + fl]) * 495 + T.symSlice[s * 495 + sl];
    if (k < bestKey) { bestKey = k; bestS = s; }
  }
  return [bestKey, bestS];
}
function mitmSlot(key) {
  let h = Math.imul(key + 1, 2654435761) >>> _mitmShift;
  while (_mitmKeys[h] !== 0 && _mitmKeys[h] !== key + 1) h = (h + 1) & (_mitmCap - 1);
  return h;
}
function mitmPut(key, dist, move) {
  const h = mitmSlot(key);
  _mitmKeys[h] = key + 1; _mitmDist[h] = dist; _mitmMove[h] = move;
}
function mitmGet(key) {
  const h = mitmSlot(key);
  return _mitmKeys[h] === key + 1 ? { dist: _mitmDist[h], move: _mitmMove[h] } : null;
}
function mitmReconstruct(tw, fl, sl, sym, dist) {
  // returns move list taking (tw,fl,sl) to G1 in exactly dist moves
  const moves = [];
  const { twistMove, flipMove, sliceMove } = T;
  let s = sym;
  for (let i = 0; i < dist; i++) {
    const [ck] = canonKey(tw, fl, sl);
    const entry = mitmGet(ck);
    const mA = _symMove[_symInv[s] * 18 + entry.move];
    moves.push(mA);
    tw = twistMove[tw * 18 + mA]; fl = flipMove[fl * 18 + mA]; sl = sliceMove[sl * 18 + mA];
    s = canonKey(tw, fl, sl)[1];
  }
  return moves;
}
function h2Sym(cp, ep, sp) {
  const a = _cpSp[cp * 24 + sp], b = _epSp[ep * 24 + sp];
  const sSp = _spSidx[sp], base = _spCls[sp] * 40320;
  const c = _spCp[base + _symCorner[sSp * 40320 + cp]], d = _spEp[base + _symEdge[sSp * 40320 + ep]];
  const ab = a > b ? a : b, cd = c > d ? c : d;
  return ab > cd ? ab : cd;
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
  const key0 = (cpC * 40320 + epC) * 24 + spC;
  const hit0 = p2Cache.get(key0);
  if (hit0) {
    if (hit0.sol) return hit0.sol.length <= maxDepth ? hit0.sol : null;
    if (hit0.lb > maxDepth) return null;
  }
  const h0 = Math.max(h2Sym(cpC, epC, spC), hit0 && hit0.lb ? hit0.lb : 0);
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

function solveOne(st, nodeBudget) {
  initTables();
  if (isSolved(st)) return [];
  let best = plainSolve(st), bestLen = best.length;
  const { twistMove, flipMove, sliceMove, SOLVED_SLICE } = T;
  const h1 = h1Sym;
  const path = [];

  // Optimal two-phase search on one cube view: total bound T increases; for each
  // phase-1 depth d1 <= T, phase-1 paths of exactly d1 moves ending in G1 are
  // completed with an optimal phase-2 of at most T-d1 moves. First success at
  // bound T is optimal for this view. Phase-1 DFS carries coordinates only;
  // the cubie state is replayed from the path when G1 is reached.
  const FACE_OF = [0,0,0,1,1,1,2,2,2,3,3,3,4,4,4,5,5,5];
  // Enumerate phase-1 depths d1 upward; at each depth collect the G1
  // candidates reached in exactly d1 moves, then complete the most promising
  // ones (lowest estimated total) with optimal phase-2 searches.
  const kidScratch = new Int32Array(24 * 18 * 7);
  const kidPacked = new Float64Array(24 * 18);
  const EP_CHUNK = epChunkTables();
  const epDigits = new Int8Array(12);
  const TT_CAP = 1 << 22, TT_MASK = TT_CAP - 1;
  const ttA = new Uint32Array(TT_CAP), ttB = new Float64Array(TT_CAP), ttC = new Uint32Array(TT_CAP);
  const searchVariant = (cube, budget, mapFn, d1From, d1To) => {
    const tw0 = getTwist(cube.co), fl0 = getFlip(cube.eo), sl0 = getSlice(cube.ep), cp0 = permCoord(cube.cp);
    const cornerMove18 = T.cornerMove18, cornerDist = T.cornerDist;
    const lb1 = h1(tw0, fl0, sl0);
    const candSeen = new Set();
    let minEst = Infinity, nextD1 = Math.max(lb1, d1From);
    let rd = -1, rs = 0;
    if (lb1 <= MITM_DEPTH) {
      const [rk, rcs] = canonKey(tw0, fl0, sl0);
      const rEntry = mitmGet(rk);
      if (rEntry) { rd = rEntry.dist; rs = rcs; }
    }
    const twS = _twSlice, flS = _flSlice, twF = _twFlip;
    const h1i = (tw, fl, sl) => {
      const a = twS[tw * 495 + sl], b = flS[fl * 495 + sl], c = twF[tw * 2048 + fl];
      return a > b ? (a > c ? a : c) : (b > c ? b : c);
    };
    let packed0 = 0;
    for (let i = 0; i < 12; i++) packed0 = packed0 * 12 + cube.ep[i];
    for (let D1 = Math.max(lb1, d1From); D1 <= Math.min(16, d1To) && D1 < bestLen && budget.n > 0 && bestLen > 14; D1++) {
      nextD1 = D1;
      const cands = [];
      ttA.fill(0);
      // reserve part of the budget for candidate evaluation at large D1
      const eb = D1 >= 13 ? { n: Math.floor(budget.n * 0.65) } : budget;
      const ebAlloc = eb.n;
      const dfs = (tw, fl, sl, cp, epPacked, g, lastFace) => {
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
            const est = g + h2Sym(cp, epC, spC);
            if (est < minEst) minEst = est;
            if (est <= bestLen - 1 && budget.n > 0) {
              // promising: evaluate now so a better incumbent prunes the rest
              const cap = Math.min(30000, budget.n);
              const sub = { n: cap };
              const sol2 = phase2Optimal(cp, epC, spC, bestLen - 1 - g, sub);
              budget.n -= cap - Math.max(0, sub.n);
              if (sol2) {
                const mapped = mapFn(path.concat(sol2));
                if (mapped.length < bestLen) { best = mapped; bestLen = mapped.length; }
              } else if (est < bestLen) cands.push([est, path.slice(), cp, epC, spC]);
            } else if (est < bestLen) cands.push([est, path.slice(), cp, epC, spC]);
          }
          return;
        }
        if (g >= D1) return;
        if (g + cornerDist[cp] >= bestLen) return;
        // sound transposition on the full state (coords + cp + ep + lastFace)
        const coordsKey = (tw * 2048 + fl) * 495 + sl;
        let h = (Math.imul(coordsKey + 1, 2654435761) ^ Math.imul(cp * 8 + lastFace + 1, 40503) ^ (epPacked % 2147483647)) & TT_MASK;
        let prune = false;
        for (let probe = 0; probe < 64; probe++) {
          const a = ttA[h];
          if (a === 0) { ttA[h] = coordsKey + 1; ttB[h] = epPacked; ttC[h] = cp | ((lastFace + 1) << 17) | (g << 21); break; }
          if (a === coordsKey + 1 && ttB[h] === epPacked && (ttC[h] & 0x1ffff) === cp && ((ttC[h] >> 17) & 7) === lastFace + 1) {
            if ((ttC[h] >> 21) <= g) prune = true;
            else ttC[h] = cp | ((lastFace + 1) << 17) | (g << 21);
            break;
          }
          h = (h + 1) & TT_MASK;
        }
        if (prune) return;
        const twb = tw * 18, flb = fl * 18, slb = sl * 18, cpb = cp * 18;
        const base = g * 18 * 7;
        let nk = 0;
        for (let mid = 0; mid < 18; mid++) {
          const face = FACE_OF[mid];
          if (face === lastFace) continue;
          if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
          const ntw = twistMove[twb + mid], nfl = flipMove[flb + mid], nsl = sliceMove[slb + mid];
          const hh = h1i(ntw, nfl, nsl);
          if (g + 1 + hh > D1) continue;
          if (hh <= MITM_DEPTH) {
            const [ck] = canonKey(ntw, nfl, nsl);
            const entry = mitmGet(ck);
            if (entry && g + 1 + entry.dist > D1) continue;
          }
          const o = base + nk * 7;
          kidScratch[o] = hh; kidScratch[o + 1] = mid;
          kidScratch[o + 2] = ntw; kidScratch[o + 3] = nfl; kidScratch[o + 4] = nsl; kidScratch[o + 5] = cornerMove18[cpb + mid];
          const tabs = EP_CHUNK[mid];
          kidPacked[g * 18 + nk] = tabs[0][Math.floor(epPacked / 429981696)] + tabs[1][Math.floor(epPacked / 20736) % 20736] + tabs[2][epPacked % 20736];
          nk++;
        }
        const pkBase = g * 18;
        for (let i = 1; i < nk; i++) {
          const o = base + i * 7;
          const s0 = kidScratch[o], s1 = kidScratch[o + 1], s2 = kidScratch[o + 2], s3 = kidScratch[o + 3], s4 = kidScratch[o + 4], s5 = kidScratch[o + 5], spk = kidPacked[pkBase + i];
          let j = i - 1;
          while (j >= 0) {
            const jo = base + j * 7;
            if (kidScratch[jo] < s0 || (kidScratch[jo] === s0 && kidScratch[jo + 1] < s1)) break;
            for (let k = 0; k < 6; k++) kidScratch[jo + 7 + k] = kidScratch[jo + k];
            kidPacked[pkBase + j + 1] = kidPacked[pkBase + j];
            j--;
          }
          const jo = base + (j + 1) * 7;
          kidScratch[jo] = s0; kidScratch[jo + 1] = s1; kidScratch[jo + 2] = s2; kidScratch[jo + 3] = s3; kidScratch[jo + 4] = s4; kidScratch[jo + 5] = s5;
          kidPacked[pkBase + j + 1] = spk;
        }
        for (let i = 0; i < nk; i++) {
          const o = base + i * 7;
          const mid = kidScratch[o + 1];
          path.push(mid);
          dfs(kidScratch[o + 2], kidScratch[o + 3], kidScratch[o + 4], kidScratch[o + 5], kidPacked[pkBase + i], g + 1, FACE_OF[mid]);
          path.pop();
          if (eb.n <= 0) return;
        }
      };
      path.length = 0;
      dfs(tw0, fl0, sl0, cp0, packed0, 0, -1);
      const enumDone = eb.n > 0;
      if (eb !== budget) budget.n -= ebAlloc - Math.max(0, eb.n);
      if (enumDone) nextD1 = D1 + 1;
      cands.sort((a, b) => a[0] - b[0]);
      for (const [est, p1, cpC, epC, spC] of cands) {
        if (budget.n <= 0 || bestLen <= 14) break;
        if (est >= bestLen) break;
        const sol2 = phase2Optimal(cpC, epC, spC, bestLen - 1 - p1.length, budget);
        if (sol2) {
          const mapped = mapFn(p1.concat(sol2));
          if (mapped.length < bestLen) { best = mapped; bestLen = mapped.length; }
        }
      }
    }
    return { minEst, nextD1 };
  };

  const variants = [];
  for (const rot of ROTATIONS) {
    variants.push({ cube: rotatedState(st, rot), map: (mv) => rot ? mv.map((m) => rot.faceBack[(m / 3) | 0] * 3 + (m % 3)) : mv });
    variants.push({ cube: inverse(rotatedState(st, rot)), map: (mv) => { const inv = mv.slice().reverse().map(invMove); return rot ? inv.map((m) => rot.faceBack[(m / 3) | 0] * 3 + (m % 3)) : inv; } });
  }
  // Two-pass scheduling: pass A runs shallow phase-1 depths (<=12) for every
  // view so a strong incumbent is found cheaply; pass B spends the remaining
  // budget on deep depths (13..16), most promising views first (lowest
  // candidate estimate seen in pass A).
  const viewState = variants.map(() => ({ minEst: Infinity, nextD1: 0 }));
  let spent = 0;
  for (let v = 0; v < variants.length && bestLen > 14; v++) {
    const alloc = Math.floor(nodeBudget * 0.05);
    const budget = { n: alloc };
    viewState[v] = searchVariant(variants[v].cube, budget, variants[v].map, 0, 11);
    spent += alloc - Math.max(0, budget.n);
  }
  const runRound = (d1To, weights) => {
    const order = variants.map((_, i) => i).sort((a, b) => (viewState[a].minEst - viewState[b].minEst) || (a - b));
    let wLeft = 1;
    for (let k = 0; k < order.length && bestLen > 14; k++) {
      const v = order[k];
      const pool = nodeBudget - spent;
      if (pool <= 0) break;
      const alloc = k === order.length - 1 ? pool : Math.floor(pool * (weights[k] / wLeft));
      wLeft -= weights[k];
      const budget = { n: alloc };
      const r = searchVariant(variants[v].cube, budget, variants[v].map, viewState[v].nextD1, d1To);
      if (r.minEst < viewState[v].minEst) viewState[v].minEst = r.minEst;
      viewState[v].nextD1 = r.nextD1;
      spent += alloc - Math.max(0, budget.n);
    }
  };
  runRound(13, [0.24, 0.20, 0.17, 0.15, 0.13, 0.11]);
  runRound(16, [0.30, 0.24, 0.18, 0.12, 0.09, 0.07]);
  let chk = st;
  for (const m of best) chk = applyMove(chk, m);
  if (!isSolved(chk)) best = plainSolve(st);
  return best;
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
const NODE_BUDGET_PER_CUBE = 2600000;
function main() {
  initTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    let text;
    try { text = readFileSync(join(I, id, 'cube.txt'), 'utf8'); } catch { continue; }
    const cube = fromFacelets(text.trim());
    const moves = solveOne(cube, NODE_BUDGET_PER_CUBE);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}
main();
