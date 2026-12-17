// A 5 m rescue RIB, built in code. Boat space: forward -z, up +y, metres.
import {
  Group, Mesh, BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Vector3, Shape, ShapeGeometry, CatmullRomCurve3,
  TubeGeometry, TorusGeometry, CylinderGeometry, SphereGeometry, BoxGeometry, MeshPhysicalMaterial, MeshStandardMaterial,
  MeshBasicMaterial, CanvasTexture, RepeatWrapping, SRGBColorSpace, Color, DoubleSide, SpotLight, PointLight, LatheGeometry, Vector2,
} from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSkipper } from './skipper.js';
import { HALF_BEAM, BOW_START, BOW_LEN, STERN, TUBE_R, halfWidth, sheer, keelAt, chineAt } from './hull.js';

export const BEAM = 1500; // searchlight, candela

// ---------- textures ----------
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

function canvasTex(size, draw, repeat, srgb = false) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

// Hypalon under pressure: woven grain, long soft creases, scuffs
const rubberBump = () => canvasTex(1024, (g, s) => {
  const r = rand(7);
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 60000; i++) {
    const v = 110 + r() * 40;
    g.fillStyle = `rgba(${v},${v},${v},0.35)`;
    g.fillRect(r() * s, r() * s, 1.5, 1.5);
  }
  for (let i = 0; i < 90; i++) {
    const y = r() * s, x = r() * s, l = 40 + r() * 190, dark = r() > 0.5;
    g.strokeStyle = dark ? 'rgba(40,40,40,0.20)' : 'rgba(215,215,215,0.16)';
    g.lineWidth = 2 + r() * 7;
    g.beginPath(); g.moveTo(x, y);
    g.bezierCurveTo(x + (r() - 0.5) * 30, y + l * 0.3, x + (r() - 0.5) * 50, y + l * 0.6, x + (r() - 0.5) * 30, y + l);
    g.stroke();
  }
}, [9, 1]);

const rubberRough = () => canvasTex(1024, (g, s) => {
  const r = rand(21);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 700; i++) { // standing water and salt, seen only in the gloss
    const x = r() * s, y = r() * s, rad = 4 + r() ** 3 * 90, wet = r() > 0.4;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, wet ? 'rgba(45,45,45,0.65)' : 'rgba(225,225,225,0.28)');
    gr.addColorStop(1, 'rgba(120,120,120,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}, [5, 1]);

const plateBump = () => canvasTex(512, (g, s) => {
  g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, s, s);
  const n = 8, c = s / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    g.save();
    g.translate((x + 0.5) * c, (y + 0.5) * c);
    g.rotate((x + y) % 2 ? Math.PI / 4 : -Math.PI / 4);
    const gr = g.createLinearGradient(0, -c * 0.13, 0, c * 0.13);
    gr.addColorStop(0, '#6a6a6a'); gr.addColorStop(0.5, '#f4f4f4'); gr.addColorStop(1, '#6a6a6a');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(0, 0, c * 0.42, c * 0.11, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
}, [2.4, 2.4]);

const deckRough = () => canvasTex(1024, (g, s) => {
  const r = rand(5);
  g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 120; i++) { // puddles
    const x = r() * s, y = r() * s, rad = 20 + r() * 130;
    const gr = g.createRadialGradient(x, y, rad * 0.5, x, y, rad);
    gr.addColorStop(0, 'rgba(22,22,22,0.55)'); gr.addColorStop(1, 'rgba(22,22,22,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}, [0.4, 0.4]);

const ringColor = () => canvasTex(512, (g, s) => {
  const r = rand(11);
  g.fillStyle = '#c9410c'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#d9d6cb';
  for (let i = 0; i < 4; i++) g.fillRect((i / 4) * s + s * 0.09, 0, s * 0.07, s);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(25,14,8,${r() * 0.16})`; g.fillRect(r() * s, r() * s, 1 + r() * 14, 1 + r() * 3); }
}, [1, 1], true);

// ---------- geometry ----------
// Closed U of the inflatable collar, stern-port round the bow to stern-starboard.
function collarPoint(u, out = new Vector3()) {
  const zEnd = STERN + 0.42;
  const straight = zEnd - BOW_START;
  const arc = 2.75; // approximate half-bow length, only sets point spacing
  const total = (straight + arc) * 2;
  let d = u * total;
  const side = d < total / 2 ? -1 : 1;
  if (side > 0) d = total - d;
  let x, z;
  if (d <= straight) { z = zEnd - d; x = HALF_BEAM; } else {
    const a = ((d - straight) / arc) * (Math.PI / 2);
    z = BOW_START - BOW_LEN * Math.sin(a);
    x = halfWidth(z);
  }
  return out.set(side * x, sheer(z), z);
}

function sweep(point, radius, { nu = 360, nv = 40, offset = null, squash = 1 } = {}) {
  const pos = [], uv = [], idx = [];
  const p = new Vector3(), a = new Vector3(), b = new Vector3(), t = new Vector3(), n = new Vector3(), bn = new Vector3();
  const Y = new Vector3(0, 1, 0);
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    point(u, p);
    point(Math.max(u - 0.004, 0), a); point(Math.min(u + 0.004, 1), b);
    t.copy(b).sub(a).normalize();
    n.copy(t).cross(Y).normalize(); // horizontal, outboard side
    bn.copy(n).cross(t).normalize();
    if (offset) p.addScaledVector(n, offset[0]).addScaledVector(bn, offset[1]);
    const r = typeof radius === 'function' ? radius(u) : radius;
    for (let j = 0; j <= nv; j++) {
      const an = (j / nv) * Math.PI * 2;
      const c = Math.cos(an) * r * squash, s = Math.sin(an) * r;
      pos.push(p.x + n.x * c + bn.x * s, p.y + n.y * c + bn.y * s, p.z + n.z * c + bn.z * s);
      uv.push(u, j / nv);
    }
  }
  const w = nv + 1;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const q = i * w + j;
    idx.push(q, q + w, q + 1, q + 1, q + w, q + w + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const SEAMS = [0.07, 0.155, 0.24, 0.33, 0.415, 0.5, 0.585, 0.67, 0.76, 0.845, 0.93];

function collarRadius(u) {
  const end = Math.min(u, 1 - u);
  const cone = Math.min(end / 0.045, 1);
  let r = TUBE_R * (0.02 + 0.98 * Math.sqrt(Math.max(1 - (1 - cone) ** 2, 0)));
  for (const s of SEAMS) r -= 0.007 * Math.exp(-(((u - s) / 0.006) ** 2)); // pinched at each join
  return r;
}

function hullBottom() {
  const pos = [], idx = [], rows = 48, cols = 16;
  for (let i = 0; i <= rows; i++) {
    const z = STERN - (i / rows) * (STERN - (BOW_START - BOW_LEN * 0.985));
    const w = halfWidth(z);
    const keel = keelAt(z), chine = chineAt(z);
    for (let j = 0; j <= cols; j++) {
      const s = (j / cols) * 2 - 1;
      pos.push(s * w, keel + (chine - keel) * Math.abs(s) ** 1.15, z);
    }
  }
  const n = cols + 1;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const q = i * n + j;
    idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const DECK_Y = 0.1;

function deckGeometry() {
  const s = new Shape();
  const pts = [];
  for (let i = 0; i <= 40; i++) { const z = STERN - (i / 40) * (STERN - (BOW_START - BOW_LEN * 0.93)); 
    const k = keelAt(z), f = Math.min(Math.max((DECK_Y - k) / (chineAt(z) - k), 0), 1); // stop where the hull skin rises past the deck
    pts.push([halfWidth(z) * (chineAt(z) < DECK_Y ? 1 : f ** (1 / 1.15)), z]);
  }
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, z] of pts) s.lineTo(x, z);
  for (const [x, z] of pts.reverse()) s.lineTo(-x, z);
  const g = new ShapeGeometry(s);
  g.rotateX(Math.PI / 2); // shape y becomes +z
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

const rope = (pts, r, seg = 90) => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), seg, r, 8);

export function createBoat() {
  const boat = new Group();
  const rb = rubberBump(), rr = rubberRough();
  const M = {
    tube: new MeshPhysicalMaterial({ color: 0x1b1d20, roughness: 0.62, roughnessMap: rr, bumpMap: rb, bumpScale: 2.2, clearcoat: 0.35, clearcoatRoughness: 0.32 }),
    patch: new MeshPhysicalMaterial({ color: 0x0c0d0e, roughness: 0.75, bumpMap: rb, bumpScale: 1.4 }),
    deck: new MeshStandardMaterial({ color: 0x3d4144, metalness: 0.85, roughness: 0.75, roughnessMap: deckRough(), bumpMap: plateBump(), bumpScale: 3.0, side: DoubleSide }),
    hull: new MeshPhysicalMaterial({ color: 0x2a2d31, roughness: 0.38, clearcoat: 0.6, side: DoubleSide }),
    gel: new MeshPhysicalMaterial({ color: 0x23282c, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
    steel: new MeshStandardMaterial({ color: 0x9aa0a6, metalness: 1, roughness: 0.28 }),
    black: new MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.55 }),
    seat: new MeshPhysicalMaterial({ color: 0x141517, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.4 }),
    rope: new MeshStandardMaterial({ color: 0x8a8472, roughness: 0.95 }),
    ring: new MeshPhysicalMaterial({ map: ringColor(), roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.35 }),
    can: new MeshPhysicalMaterial({ color: 0x8d1509, roughness: 0.42, clearcoat: 0.3 }),
    glass: new MeshPhysicalMaterial({ color: 0x0b1114, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.32, clearcoat: 1, side: DoubleSide }),
  };
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = boat) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // collar: main tube, glued seam tapes, rub strake, non-slip pads
  add(sweep(collarPoint, collarRadius, { nu: 520, nv: 48 }), M.tube);
  const tapes = SEAMS.map((s) => sweep((u, o) => collarPoint(s - 0.0052 + u * 0.0104, o), TUBE_R + 0.0015, { nu: 4, nv: 48 }));
  add(mergeGeometries(tapes), M.patch);
  add(sweep((u, o) => collarPoint(0.045 + u * 0.91, o), 0.052, { nu: 300, nv: 12, offset: [TUBE_R - 0.004, -0.02], squash: 0.45 }), M.black);
  for (const [a, b] of [[0.10, 0.145], [0.18, 0.228], [0.772, 0.82], [0.855, 0.90]]) {
    const g = sweep((u, o) => collarPoint(a + u * (b - a), o), TUBE_R + 0.003, { nu: 16, nv: 48 });
    const keep = [];
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) { const j = Math.floor(i / 6) % 48; if (j >= 7 && j < 18) keep.push(ix[i]); } // whole quads, top of the tube
    g.setIndex(keep);
    add(g, M.patch);
  }

  add(hullBottom(), M.hull);
  const deck = deckGeometry();
  add(deck, M.deck, 0, DECK_Y, 0);
  // transom
  const tr = new Shape();
  tr.moveTo(-HALF_BEAM, 0.44); tr.lineTo(HALF_BEAM, 0.44);
  for (let i = 0; i <= 24; i++) { const s = 1 - i / 12; tr.lineTo(s * HALF_BEAM, keelAt(STERN) + (chineAt(STERN) - keelAt(STERN)) * Math.abs(s) ** 1.15); }
  tr.closePath();
  add(new ExtrudeGeometry(tr, { depth: 0.05, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }), M.hull, 0, 0, STERN - 0.055);

  // lifelines: rope sagging between rings on the collar's outer shoulder
  const rings = [0.085, 0.13, 0.175, 0.22, 0.265, 0.31, 0.355, 0.40, 0.445, 0.555, 0.60, 0.645, 0.69, 0.735, 0.78, 0.825, 0.87, 0.915];
  const q = new Vector3(), q2 = new Vector3(), tg = new Vector3(), nrm = new Vector3();
  const shoulder = (u, o, sag = 0) => {
    collarPoint(u, o); collarPoint(u + 0.003, q2);
    tg.copy(q2).sub(o).normalize(); nrm.copy(tg).cross(new Vector3(0, 1, 0)).normalize();
    const an = 0.72 - sag;
    return o.addScaledVector(nrm, Math.cos(an) * (TUBE_R + 0.02)).add(new Vector3(0, Math.sin(an) * (TUBE_R + 0.02), 0));
  };
  const line = [[], []];
  rings.forEach((u, i) => {
    const side = u < 0.5 ? 0 : 1;
    shoulder(u, q);
    line[side].push(q.toArray());
    add(new TorusGeometry(0.03, 0.006, 8, 18), M.steel, q.x, q.y, q.z, 0.4, u * 5, 0);
    add(new CylinderGeometry(0.055, 0.06, 0.012, 20), M.patch, q.x, q.y - 0.012, q.z, 0, 0, u < 0.5 ? 0.85 : -0.85);
    if (i < rings.length - 1 && (rings[i + 1] < 0.5) === (u < 0.5)) {
      for (const f of [0.33, 0.67]) { shoulder(u + (rings[i + 1] - u) * f, q, 0.30); line[side].push(q.toArray()); }
    }
  });
  for (const l of line) add(rope(l, 0.0085, 260), M.rope);
  // rubber grab handles, inside top
  for (const z of [-1.1, -0.2]) for (const s of [-1, 1]) {
    const x = s * (halfWidth(z) - 0.1), y = sheer(z) + TUBE_R - 0.015;
    add(rope([[x, y - 0.02, z + 0.13], [x, y + 0.045, z + 0.08], [x, y + 0.045, z - 0.08], [x, y - 0.02, z - 0.13]], 0.013, 30), M.black);
  }

  // console
  const con = new Group(); con.position.set(0, 0.1, 0.18); boat.add(con);
  add(new RoundedBoxGeometry(0.62, 0.74, 0.40, 4, 0.05), M.gel, 0, 0.37, 0, 0, 0, 0, con);
  add(new RoundedBoxGeometry(0.66, 0.07, 0.34, 4, 0.03), M.black, 0, 0.76, 0.05, 0.42, 0, 0, con);
  const screen = document.createElement('canvas'); screen.width = 512; screen.height = 224;
  const screenTex = new CanvasTexture(screen); screenTex.colorSpace = SRGBColorSpace;
  const screenMat = new MeshBasicMaterial({ map: screenTex, color: new Color(0.55, 0.55, 0.55) });
  const scr = new Mesh(new BoxGeometry(0.30, 0.002, 0.131), [M.black, M.black, screenMat, M.black, M.black, M.black]);
  scr.position.set(-0.11, 0.797, 0.052); scr.rotation.x = 0.42; con.add(scr);
  for (let i = 0; i < 4; i++) add(new CylinderGeometry(0.011, 0.013, 0.03, 12), M.steel, 0.12 + i * 0.045, 0.80, 0.02, 0.42, 0, 0, con);
  // windscreen and its rail
  const ws = new Shape(); ws.moveTo(-0.29, 0); ws.lineTo(0.29, 0); ws.lineTo(0.24, 0.21); ws.quadraticCurveTo(0, 0.25, -0.24, 0.21); ws.closePath();
  add(new ShapeGeometry(ws, 12), M.glass, 0, 0.79, -0.15, -0.35, 0, 0, con).castShadow = false;
  add(rope([[-0.33, 0.1, -0.22], [-0.33, 0.72, -0.2], [-0.27, 1.0, -0.23], [0, 1.045, -0.25], [0.27, 1.0, -0.23], [0.33, 0.72, -0.2], [0.33, 0.1, -0.22]], 0.014, 90), M.steel, 0, 0, 0, 0, 0, 0, con);
  // wheel
  const wheel = new Group(); wheel.position.set(-0.02, 0.69, 0.30); wheel.rotation.x = -0.5; con.add(wheel);
  add(new TorusGeometry(0.155, 0.014, 12, 48), M.black, 0, 0, 0, 0, 0, 0, wheel);
  for (let i = 0; i < 3; i++) add(new CylinderGeometry(0.008, 0.008, 0.15, 8), M.steel, Math.sin(i * 2.094) * 0.075, Math.cos(i * 2.094) * 0.075, 0, 0, 0, -i * 2.094, wheel);
  add(new CylinderGeometry(0.035, 0.035, 0.03, 20), M.steel, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
  // throttle lever
  const lever = new Group(); lever.position.set(0.35, 0.66, 0.1); con.add(lever);
  add(new CylinderGeometry(0.05, 0.05, 0.035, 20), M.black, 0, 0, 0, 0, 0, Math.PI / 2, lever);
  add(new CylinderGeometry(0.009, 0.009, 0.17, 10), M.steel, 0.02, 0.085, 0, 0, 0, 0, lever);
  add(new SphereGeometry(0.026, 16, 12), M.black, 0.02, 0.18, 0, 0, 0, 0, lever);

  // jockey seat
  add(new RoundedBoxGeometry(0.40, 0.42, 0.78, 4, 0.06), M.gel, 0, 0.31, 1.12);
  add(new RoundedBoxGeometry(0.38, 0.14, 0.82, 5, 0.065), M.seat, 0, 0.57, 1.12);
  add(new RoundedBoxGeometry(0.36, 0.26, 0.10, 5, 0.045), M.seat, 0, 0.73, 1.52, -0.15);

  // kit on the foredeck: radio case, life ring, fuel can, coiled line
  const kit = new Group(); boat.add(kit);
  const box = new Group(); box.position.set(-0.16, 0.1, -1.0); box.rotation.y = 0.12; kit.add(box);
  add(new RoundedBoxGeometry(0.56, 0.27, 0.38, 3, 0.025), new MeshStandardMaterial({ color: 0x20271c, roughness: 0.6, bumpMap: rb, bumpScale: 0.6 }), 0, 0.14, 0, 0, 0, 0, box);
  add(new RoundedBoxGeometry(0.58, 0.035, 0.40, 2, 0.012), M.black, 0, 0.21, 0, 0, 0, 0, box);
  for (const x of [-0.17, 0.17]) add(new BoxGeometry(0.05, 0.07, 0.014), M.steel, x, 0.2, 0.197, 0, 0, 0, box);
  add(rope([[-0.09, 0.28, 0], [-0.07, 0.325, 0], [0.07, 0.325, 0], [0.09, 0.28, 0]], 0.011, 24), M.black, 0, 0, 0, 0, 0, 0, box);
  add(new TorusGeometry(0.235, 0.062, 20, 72), M.ring, 0.44, 0.42, -0.72, 0.18, -1.12, 0);
  const rg = []; for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2; const r = 0.302 + 0.018 * Math.cos(a * 4 + Math.PI); rg.push([Math.cos(a) * r, Math.sin(a) * r, 0]); }
  add(rope(rg, 0.007, 160), M.rope, 0.44, 0.42, -0.72, 0.18, -1.12, 0);
  add(new RoundedBoxGeometry(0.17, 0.34, 0.30, 4, 0.035), M.can, -0.56, 0.27, 0.92, 0, 0.1);
  add(new CylinderGeometry(0.024, 0.024, 0.05, 14), M.black, -0.56, 0.46, 0.83, 0.3);
  const coil = []; for (let i = 0; i <= 150; i++) { const a = i * 0.42; const r = 0.10 + 0.075 * Math.abs(Math.sin(i * 0.083)); coil.push([Math.cos(a) * r, 0.015 + i * 0.00042, Math.sin(a) * r]); }
  coil.push([0.05, 0.10, -0.25], [0, 0.22, -0.42], [0, 0.46, -0.62]);
  add(rope(coil, 0.011, 700), M.rope, 0.05, 0.1, -1.68);
  add(new CylinderGeometry(0.028, 0.034, 0.16, 16), M.steel, 0.05, 0.60, -2.30);
  add(new CylinderGeometry(0.014, 0.014, 0.2, 12), M.steel, 0.05, 0.62, -2.30, 0, 0, Math.PI / 2);

  // A-frame with lamps
  add(rope([[-0.74, 0.35, 1.9], [-0.70, 1.0, 1.96], [-0.55, 1.55, 2.0], [0, 1.64, 2.02], [0.55, 1.55, 2.0], [0.70, 1.0, 1.96], [0.74, 0.35, 1.9]], 0.021, 140), M.steel);
  add(rope([[-0.67, 1.1, 1.97], [0.67, 1.1, 1.97]], 0.013, 10), M.steel);
  add(new CylinderGeometry(0.004, 0.006, 1.1, 8), M.black, 0.42, 2.12, 2.01, 0.07);

  const lamp = (color, k) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k) });
  add(new SphereGeometry(0.028, 16, 12), lamp(0xfff2d8, 3), 0, 1.71, 2.02).castShadow = false;
  add(new SphereGeometry(0.022, 14, 10), lamp(0xff1408, 5), -0.30, 0.86, -0.02).castShadow = false;
  add(new SphereGeometry(0.022, 14, 10), lamp(0x10ff58, 2.2), 0.30, 0.86, -0.02).castShadow = false;
  const head = new Group(); head.position.set(0.22, 1.78, 1.96); boat.add(head);
  add(new CylinderGeometry(0.085, 0.06, 0.13, 24), M.black, 0, 0, 0, Math.PI / 2, 0, 0, head);
  const lens = add(new CylinderGeometry(0.074, 0.074, 0.006, 24), lamp(0xfff0d0, 0.05), 0, 0, -0.068, Math.PI / 2, 0, 0, head);
  lens.castShadow = false;

  const beam = new SpotLight(0xfff0d8, BEAM, 160, 0.20, 1, 2);
  beam.position.set(0.22, 1.80, 1.78);
  beam.target.position.set(0.1, 1.0, -24); // clears the bow, lands 12 to 40 m out
  beam.intensity = 0;
  boat.add(beam, beam.target);
  const glow = new PointLight(0xffa258, 0.10, 3.2, 2); // instrument spill on the deck
  glow.position.set(0, 0.62, -0.28);
  const dash = new PointLight(0x8fc6d8, 0.05, 1.4, 2);
  dash.position.set(-0.1, 1.06, 0.42);
  boat.add(glow, dash);

  // outboard, pivots about the transom
  const motor = new Group(); motor.position.set(0, 0.30, STERN + 0.17); boat.add(motor);
  const cowl = [[0, 0.52], [0.10, 0.515], [0.165, 0.47], [0.185, 0.36], [0.19, 0.16], [0.17, 0.02], [0.12, -0.03], [0, -0.03]].map((p) => new Vector2(...p));
  const cg = new LatheGeometry(cowl, 40); cg.scale(0.92, 1, 1.42);
  add(cg, M.hull, 0, 0.14, 0.06, 0, 0, 0, motor);
  add(new RoundedBoxGeometry(0.10, 0.84, 0.20, 3, 0.04), M.gel, 0, -0.28, 0.06, 0, 0, 0, motor);
  add(new RoundedBoxGeometry(0.22, 0.02, 0.36, 2, 0.008), M.gel, 0, -0.66, 0.12, 0, 0, 0, motor);
  add(new SphereGeometry(0.06, 20, 14).scale(1, 1, 3), M.gel, 0, -0.82, 0.04, 0, 0, 0, motor);
  add(new RoundedBoxGeometry(0.05, 0.2, 0.16, 2, 0.02), M.gel, 0, -0.74, 0.05, 0, 0, 0, motor);
  add(new RoundedBoxGeometry(0.26, 0.24, 0.10, 3, 0.02), M.steel, 0, -0.10, -0.12, 0, 0, 0, motor);
  const prop = new Group(); prop.position.set(0, -0.82, 0.25); motor.add(prop);
  for (let i = 0; i < 3; i++) {
    const b = add(new SphereGeometry(0.1, 12, 8).scale(0.62, 1, 0.08), M.steel, Math.sin(i * 2.094) * 0.09, Math.cos(i * 2.094) * 0.09, 0, 0, 0.5, -i * 2.094, prop);
    b.castShadow = false;
  }

  const skipper = createSkipper(rb);
  boat.add(skipper.group);

  const ctx = screen.getContext('2d');
  let shown = '';
  function drawScreen(knots, heading) {
    const key = `${Math.round(knots)}|${Math.round(heading)}`;
    if (key === shown) return;
    shown = key;
    ctx.fillStyle = '#04100f'; ctx.fillRect(0, 0, 512, 224);
    ctx.fillStyle = '#bfeae0';
    ctx.font = '600 148px "Barlow Semi Condensed", sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(Math.round(Math.abs(knots))), 214, 150);
    ctx.font = '500 44px "Barlow Semi Condensed", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('knots', 232, 150);
    ctx.save(); ctx.beginPath(); ctx.rect(340, 30, 150, 130); ctx.clip(); ctx.restore();
    ctx.textAlign = 'right'; ctx.font = '600 64px "Barlow Semi Condensed", sans-serif';
    ctx.fillText(`${String(Math.round(heading) % 360).padStart(3, '0')}°`, 492, 80);
    for (let d = -60; d <= 60; d += 10) { // compass strip
      const h = Math.round(heading / 10) * 10 + d, x = 256 + (h - heading) * 4;
      ctx.fillRect(x - 1.5, 182, 3, h % 30 === 0 ? 26 : 14);
    }
    ctx.fillStyle = '#ff7a3c'; ctx.fillRect(253, 174, 6, 40);
    screenTex.needsUpdate = true;
  }

  let light = false;
  return {
    group: boat, beam, skipper,
    get light() { return light; },
    setLight(on) { light = on; beam.intensity = on ? BEAM : 0; lens.material.color.set(0xfff0d0).multiplyScalar(on ? 8 : 0.05); },
    // yaw and pitch relative to the boat; never low enough to light its own bow
    aim(yaw, pitch) {
      const floor = -0.075 - 0.25 * Math.min(Math.abs(yaw) / 1.2, 1);
      const p = Math.min(Math.max(pitch, floor), 0.12);
      beam.target.position.set(-Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p)).multiplyScalar(24).add(beam.position);
      head.rotation.set(p, yaw, 0, 'YXZ');
    },
    animate(dt, body, knots, heading) {
      wheel.rotation.z = -body.steer * 1.9;
      lever.rotation.x = -body.throttle * 0.75;
      motor.rotation.y = -body.steer * 0.5; // prop pushes the stern the other way
      prop.rotation.z += dt * (6 + Math.abs(body.throttle) * 60);
      drawScreen(knots, heading);
    },
  };
}

export function createBuoy() {
  const g = new Group();
  const paint = new MeshPhysicalMaterial({ color: 0x8c1a10, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.4 });
  const steel = new MeshStandardMaterial({ color: 0x5c6064, metalness: 0.8, roughness: 0.5 });
  const prof = [[0, -0.7], [0.7, -0.6], [0.95, -0.25], [0.98, 0.2], [0.85, 0.42], [0.3, 0.5], [0, 0.5]].map((p) => new Vector2(...p));
  g.add(new Mesh(new LatheGeometry(prof, 36), paint));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    g.add(new Mesh(rope([[Math.cos(a) * 0.6, 0.4, Math.sin(a) * 0.6], [Math.cos(a) * 0.2, 2.5, Math.sin(a) * 0.2]], 0.03, 2), steel));
  }
  for (const [y, r] of [[1.1, 0.46], [1.8, 0.33], [2.5, 0.21]]) {
    const t = new Mesh(new TorusGeometry(r, 0.02, 8, 28), steel); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t);
  }
  const lampMat = new MeshBasicMaterial({ color: 0xff1a08 });
  const l = new Mesh(new SphereGeometry(0.12, 16, 12), lampMat); l.position.y = 2.68; g.add(l);
  return { group: g, lampMat };
}
