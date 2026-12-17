// Dinghy rigid body: nine buoyancy columns, an outboard, and hull drag.
import { Vector3, Quaternion } from 'three';

export const PROBES = [];
for (const z of [2.0, 0.85, -0.35, -1.45]) for (const x of [-0.8, 0.8]) PROBES.push(new Vector3(x * (z < -1 ? 0.78 : 1), z < -1 ? -0.19 : -0.22, z));
PROBES.push(new Vector3(0, -0.08, -2.4));

const MASS = 700;
const G = 9.81;
const K = 3900; // N per metre of immersion, per column
const C = 520; // N per m/s of relative vertical speed, per column
const MAX_DEPTH = 0.85;
const THRUST = 5400;
const INERTIA = new Vector3(1500, 1650, 560); // pitch, yaw, roll
const H = 1 / 120;

const f = new Vector3(), r = new Vector3(), tau = new Vector3(), force = new Vector3();
const fwd = new Vector3(), right = new Vector3(), up = new Vector3(), v = new Vector3();
const qi = new Quaternion(), dq = new Quaternion();

export class BoatBody {
  constructor() {
    this.pos = new Vector3(0, 0.2, 0);
    this.quat = new Quaternion();
    this.vel = new Vector3();
    this.omega = new Vector3(); // world space
    this.throttle = 0; // smoothed, -1..1
    this.steer = 0; // smoothed, -1..1 (positive = right)
    this.slam = 0; // strongest downward hit this frame, m/s
    this.wet = 0; // fraction of columns in the water
    this.propWet = 0;
    this.acc = 0;
  }

  get speed() { return this.vel.dot(fwd.set(0, 0, -1).applyQuaternion(this.quat)); }

  probeWorld(i, out) { return out.copy(PROBES[i]).applyQuaternion(this.quat).add(this.pos); }

  // water(i) -> { h, rate }: surface height at column i and its rate of change
  update(dt, input, water) {
    this.slam = 0;
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= H) { this.step(H, input, water); this.acc -= H; }
  }

  step(h, input, water) {
    this.throttle += (input.throttle - this.throttle) * (1 - Math.exp(-h * 2.6));
    this.steer += (input.steer - this.steer) * (1 - Math.exp(-h * 5));

    fwd.set(0, 0, -1).applyQuaternion(this.quat);
    right.set(1, 0, 0).applyQuaternion(this.quat);
    up.set(0, 1, 0).applyQuaternion(this.quat);
    force.set(0, -MASS * G, 0);
    tau.set(0, 0, 0);

    // water plane under the hull, so the boat slides down faces and surfs
    const w = PROBES.map((_, i) => water(i));
    const slopeF = ((w[6].h + w[7].h) - (w[0].h + w[1].h)) / 2 / 3.45;
    const slopeR = ((w[1].h + w[3].h + w[5].h) - (w[0].h + w[2].h + w[4].h)) / 3 / 1.6;

    let wet = 0;
    for (let i = 0; i < PROBES.length; i++) {
      r.copy(PROBES[i]).applyQuaternion(this.quat);
      const depth = w[i].h - (this.pos.y + r.y);
      if (depth <= 0) continue;
      wet++;
      v.copy(this.omega).cross(r).add(this.vel);
      const rel = v.y - w[i].rate;
      if (-rel > this.slam && depth < 0.35) this.slam = -rel;
      const lift = Math.max(K * Math.min(depth, MAX_DEPTH) - C * rel, 0);
      f.set(0, lift, 0);
      force.add(f);
      tau.add(r.clone().cross(f));
    }
    this.wet = wet / PROBES.length;

    const vF = this.vel.dot(fwd);
    const vR = this.vel.dot(right);
    force.addScaledVector(fwd, -slopeF * MASS * G * 0.55 * this.wet);
    force.addScaledVector(right, -slopeR * MASS * G * 0.35 * this.wet);

    // outboard: bites only while the prop is under
    r.set(0, -0.35, 2.45).applyQuaternion(this.quat);
    const stern = (w[0].h + w[1].h) / 2;
    this.propWet = Math.min(Math.max((stern - (this.pos.y + r.y)) / 0.25, 0), 1);
    const thrust = THRUST * (this.throttle > 0 ? this.throttle : this.throttle * 0.35) * this.propWet;
    const a = this.steer * 0.55;
    f.set(0, 0, 0).addScaledVector(fwd, Math.cos(a) * thrust).addScaledVector(right, -Math.sin(a) * thrust);
    force.add(f);
    r.y *= 0.25; // trim tabs take most of the pitch-up couple
    tau.add(r.clone().cross(f));

    const s = Math.abs(vF);
    force.addScaledVector(fwd, -Math.sign(vF) * (110 * s + 21 * s * s) * this.wet);
    force.addScaledVector(right, -(1500 * vR + 260 * vR * Math.abs(vR)) * this.wet);

    // planing lifts the hull; a turning RIB banks into the corner
    const plane = Math.min((vF * vF) / 150, 1) * (vF > 0 ? 1 : 0) * this.wet;
    force.y += MASS * G * 0.28 * plane;
    const yaw = this.omega.dot(up);
    tau.addScaledVector(fwd, -yaw * vF * MASS * 0.42 * this.wet);
    tau.addScaledVector(right, MASS * (0.6 * plane + 1.5 * Math.max(this.throttle, 0) * Math.exp(-(((s - 4.5) / 3) ** 2))) * this.wet);
    // hull keeps steering while coasting
    tau.addScaledVector(up, -this.steer * vF * 260 * this.wet);

    // angular damping, body axes
    qi.copy(this.quat).invert();
    tau.applyQuaternion(qi);
    const o = this.omega.clone().applyQuaternion(qi);
    tau.x -= o.x * (350 + 1500 * this.wet);
    tau.y -= o.y * (500 + (4200 + 330 * s) * this.wet);
    tau.z -= o.z * (150 + 700 * this.wet);
    o.x += (tau.x / INERTIA.x) * h;
    o.y += (tau.y / INERTIA.y) * h;
    o.z += (tau.z / INERTIA.z) * h;
    this.omega.copy(o).applyQuaternion(this.quat);

    this.vel.addScaledVector(force, h / MASS);
    this.pos.addScaledVector(this.vel, h);
    const ang = this.omega.length();
    if (ang > 1e-6) this.quat.premultiply(dq.setFromAxisAngle(r.copy(this.omega).divideScalar(ang), ang * h)).normalize();
  }
}
