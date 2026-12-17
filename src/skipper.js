// The person at the wheel: helmet, lifejacket and drysuit, standing astride the seat.
import {
  Group, Mesh, Vector3, CylinderGeometry, SphereGeometry, LatheGeometry, Vector2, TorusGeometry,
  MeshPhysicalMaterial, MeshStandardMaterial,
} from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const Y = new Vector3(0, 1, 0);

export function createSkipper(cloth) {
  const body = new Group();
  const suit = new MeshStandardMaterial({ color: 0x14181d, roughness: 0.72, bumpMap: cloth, bumpScale: 3 });
  const jacket = new MeshPhysicalMaterial({ color: 0xb8330a, roughness: 0.6, bumpMap: cloth, bumpScale: 1.6, clearcoat: 0.2, clearcoatRoughness: 0.5 });
  const shell = new MeshPhysicalMaterial({ color: 0xb9bdbb, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const dark = new MeshStandardMaterial({ color: 0x08090a, roughness: 0.6 });
  const tape = new MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.35, metalness: 0.2 });

  const put = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = body) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const limb = (a, b, ra, rb, mat) => { // tapered, with rounded ends
    const A = new Vector3(...a), B = new Vector3(...b), d = B.clone().sub(A);
    const m = put(new CylinderGeometry(rb, ra, d.length(), 18, 1), mat);
    m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(Y, d.normalize());
    put(new SphereGeometry(ra, 18, 12), mat, ...a);
    put(new SphereGeometry(rb, 18, 12), mat, ...b);
  };

  for (const s of [-1, 1]) {
    limb([s * 0.11, 0.80, 1.02], [s * 0.25, 0.50, 0.84], 0.098, 0.072, suit); // thigh, astride the seat
    limb([s * 0.25, 0.50, 0.84], [s * 0.27, 0.17, 1.00], 0.070, 0.056, suit);
    put(new RoundedBoxGeometry(0.105, 0.10, 0.27, 3, 0.035), dark, s * 0.27, 0.152, 0.95);
  }
  put(new SphereGeometry(0.16, 24, 16).scale(1.08, 0.82, 0.85), suit, 0, 0.83, 1.03);

  // upper body leans into the wheel
  const torso = new Group(); torso.position.set(0, 0.84, 1.03); torso.rotation.x = -0.20; body.add(torso);
  const lathe = (pts, sx, sz, mat) => put(new LatheGeometry(pts.map((p) => new Vector2(...p)), 32).scale(sx, 1, sz), mat, 0, 0, 0, 0, 0, 0, torso);
  lathe([[0.135, -0.06], [0.15, 0.06], [0.175, 0.24], [0.185, 0.38], [0.15, 0.47], [0.07, 0.52], [0, 0.525]], 1.06, 0.74, suit);
  lathe([[0.168, 0.07], [0.196, 0.09], [0.212, 0.22], [0.212, 0.36], [0.178, 0.45], [0.10, 0.475]], 1.02, 0.86, jacket);
  for (const y of [0.15, 0.30]) put(new TorusGeometry(0.209, 0.010, 8, 48).scale(1.02, 0.86, 1.5), tape, 0, y, 0, Math.PI / 2, 0, 0, torso);
  put(new TorusGeometry(0.092, 0.038, 14, 32), jacket, 0, 0.485, 0.005, Math.PI / 2 - 0.15, 0, 0, torso); // collar
  // helmet
  const head = new Group(); head.position.set(0, 0.665, -0.03); head.rotation.x = 0.16; torso.add(head);
  put(new SphereGeometry(0.094, 24, 18).scale(0.92, 1.12, 1), suit, 0, -0.015, 0, 0, 0, 0, head);
  put(new SphereGeometry(0.134, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.94, 1.02, 1.1), shell, 0, 0.012, 0.008, 0.10, 0, 0, head);
  put(new TorusGeometry(0.131, 0.010, 8, 40).scale(0.94, 1.1, 1), dark, 0, -0.012, 0.010, Math.PI / 2 + 0.10, 0, 0, head);
  for (const s of [-1, 1]) put(new SphereGeometry(0.042, 16, 12).scale(0.5, 1.15, 0.9), dark, s * 0.118, -0.035, 0.01, 0, 0, 0, head);
  put(new SphereGeometry(0.1, 24, 12, Math.PI * 1.1, Math.PI * 0.8, Math.PI * 0.40, Math.PI * 0.2).scale(1.08, 1.1, 1.22), dark, 0, 0.0, 0.002, 0, Math.PI, 0, head);

  // left hand on the wheel, right on the throttle
  limb([-0.205, 1.22, 0.96], [-0.30, 0.99, 0.80], 0.064, 0.050, suit);
  limb([-0.30, 0.99, 0.80], [-0.165, 0.89, 0.53], 0.050, 0.037, suit);
  put(new SphereGeometry(0.045, 16, 12).scale(0.9, 1, 1.2), dark, -0.155, 0.885, 0.505);
  limb([0.205, 1.22, 0.96], [0.36, 1.02, 0.76], 0.064, 0.050, suit);
  limb([0.36, 1.02, 0.76], [0.372, 0.95, 0.36], 0.050, 0.037, suit);
  put(new SphereGeometry(0.045, 16, 12).scale(0.9, 1, 1.2), dark, 0.37, 0.95, 0.32);

  let lean = 0;
  return {
    group: body,
    update(dt, roll, steer) { // stays more upright than the boat, and looks into the turn
      lean += (-roll * 0.45 - lean) * (1 - Math.exp(-dt * 6));
      torso.rotation.z = lean;
      head.rotation.y += (-steer * 0.5 - head.rotation.y) * (1 - Math.exp(-dt * 4));
    },
  };
}
