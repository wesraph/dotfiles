#!/usr/bin/env node
// GLB orientation/scale check. Parses a GLB, rebuilds each mesh node's world-space
// bounding box from the POSITION accessor min/max, and compares the overall centre with a
// Blender report. Coordinates printed are glTF (= game) coordinates: +Y up, north = -Z.
// Usage: node glb_inspect.mjs file.glb [--expect report.json] [--tol 0.05] [--json]
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const file = args[0];
if (!file) {
  console.error("usage: glb_inspect.mjs file.glb [--expect report.json] [--tol 0.05] [--json]");
  process.exit(2);
}
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const expectPath = opt("--expect", null);
const tol = parseFloat(opt("--tol", "0.05"));
const asJson = args.includes("--json");

const buf = readFileSync(file);
if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) {
  console.error("not a GLB file");
  process.exit(2);
}
let off = 12;
let gltf = null;
let extensionsUsed = [];
while (off < buf.length) {
  const len = buf.readUInt32LE(off);
  const type = buf.readUInt32LE(off + 4);
  if (type === 0x4e4f534a) {
    gltf = JSON.parse(buf.subarray(off + 8, off + 8 + len).toString("utf8"));
    extensionsUsed = gltf.extensionsUsed || [];
  }
  off += 8 + len;
}
if (!gltf) {
  console.error("no JSON chunk");
  process.exit(2);
}

// Column-major 4x4 helpers (glTF convention).
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const trs = (t, q, s) => {
  const [x, y, z, w] = q || [0, 0, 0, 1];
  const [sx, sy, sz] = s || [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
};
const xform = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];
const IDENT = trs([0, 0, 0]);

const nodes = gltf.nodes || [];
const parentOf = new Map();
nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
const worldCache = new Map();
const world = (i) => {
  if (worldCache.has(i)) return worldCache.get(i);
  const n = nodes[i];
  const local = n.matrix ? n.matrix : trs(n.translation || [0, 0, 0], n.rotation, n.scale);
  const p = parentOf.has(i) ? world(parentOf.get(i)) : IDENT;
  const w = mul(p, local);
  worldCache.set(i, w);
  return w;
};
const isIdentityQuat = (q) => !q || (Math.abs(q[3] - 1) < 1e-6 && q[0] === 0 && q[1] === 0 && q[2] === 0);

const acc = gltf.accessors || [];
const mats = gltf.materials || [];
const lo = [Infinity, Infinity, Infinity];
const hi = [-Infinity, -Infinity, -Infinity];
const rows = [];
let rotated = 0;
let totalVerts = 0;
let totalTris = 0;
let meshNodes = 0;

nodes.forEach((n, i) => {
  if (n.mesh === undefined) return;
  meshNodes++;
  if (!isIdentityQuat(n.rotation) && !n.matrix) rotated++;
  const w = world(i);
  const nlo = [Infinity, Infinity, Infinity];
  const nhi = [-Infinity, -Infinity, -Infinity];
  let verts = 0;
  let tris = 0;
  const matNames = new Set();
  for (const prim of gltf.meshes[n.mesh].primitives) {
    const pa = acc[prim.attributes.POSITION];
    verts += pa.count;
    tris += prim.indices !== undefined ? acc[prim.indices].count / 3 : pa.count / 3;
    if (prim.material !== undefined && mats[prim.material]) matNames.add(mats[prim.material].name);
    for (const cx of [pa.min[0], pa.max[0]])
      for (const cy of [pa.min[1], pa.max[1]])
        for (const cz of [pa.min[2], pa.max[2]]) {
          const p = xform(w, [cx, cy, cz]);
          for (let k = 0; k < 3; k++) {
            nlo[k] = Math.min(nlo[k], p[k]);
            nhi[k] = Math.max(nhi[k], p[k]);
          }
        }
  }
  for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], nlo[k]);
    hi[k] = Math.max(hi[k], nhi[k]);
  }
  totalVerts += verts;
  totalTris += tris;
  const c = nlo.map((v, k) => (v + nhi[k]) / 2);
  rows.push({ name: n.name, verts, tris, min: nlo.map((v) => +v.toFixed(3)), max: nhi.map((v) => +v.toFixed(3)), center: c.map((v) => +v.toFixed(3)), materials: [...matNames] });
});

const center = lo.map((v, k) => (v + hi[k]) / 2);
const size = hi.map((v, k) => v - lo[k]);
let verdict = null;
if (expectPath) {
  const rep = JSON.parse(readFileSync(expectPath, "utf8"));
  const rc = rep.bbox ? rep.bbox.center : rep.center;
  const axes = ["x", "y", "z"];
  const d = rc ? Math.max(...axes.map((k, i) => Math.abs((rc[k] !== undefined ? rc[k] : rc[i]) - center[i]))) : NaN;
  verdict = { expected: rc, maxDelta: +d.toFixed(4), tol, ok: d <= tol };
}

const emissiveStrength = mats.filter((m) => m.extensions && m.extensions.KHR_materials_emissive_strength).length;
const summary = {
  file, meshNodes, rotatedNodes: rotated, totalVerts, totalTris,
  min: lo.map((v) => +v.toFixed(3)), max: hi.map((v) => +v.toFixed(3)),
  center: center.map((v) => +v.toFixed(3)), size: size.map((v) => +v.toFixed(3)),
  materials: mats.length, materialsWithEmissiveStrength: emissiveStrength, extensionsUsed, verdict, nodes: rows,
};
if (asJson) {
  console.log(JSON.stringify(summary, null, 1));
} else {
  for (const r of rows)
    console.log(`${r.name}  verts=${r.verts} tris=${r.tris}  min=[${r.min}] max=[${r.max}]  center=[${r.center}]  mats=${r.materials.join(",")}`);
  console.log(`TOTAL meshNodes=${meshNodes} rotated=${rotated} verts=${totalVerts} tris=${totalTris}`);
  console.log(`TOTAL min=[${summary.min}] max=[${summary.max}] center=[${summary.center}] size=[${summary.size}]`);
  console.log(`MATERIALS ${mats.length} (emissive-strength ext on ${emissiveStrength}); extensions: ${extensionsUsed.join(",") || "none"}`);
  if (verdict) console.log(`${verdict.ok ? "MATCH" : "MISMATCH"} expected center ${JSON.stringify(verdict.expected)} maxDelta=${verdict.maxDelta} tol=${verdict.tol}`);
  process.exitCode = verdict && !verdict.ok ? 1 : 0;
}
