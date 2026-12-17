// node tools/check-physics.mjs : floats level, drives, turns the right way, survives rough water
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BoatBody } from '../src/physics.js';

const p = new Vector3();
function run(boat, secs, input, sea = () => 0) {
  let worst = 1;
  for (let t = 0; t < secs; t += 1 / 60) {
    const at = (i) => {
      boat.probeWorld(i, p);
      const h = sea(p.x, p.z, t);
      return { h, rate: (sea(p.x, p.z, t + 0.01) - h) / 0.01 };
    };
    boat.update(1 / 60, input, at);
    worst = Math.min(worst, new Vector3(0, 1, 0).applyQuaternion(boat.quat).y);
    assert(Number.isFinite(boat.pos.x + boat.pos.y + boat.quat.w), 'state blew up');
  }
  return worst;
}
const still = new BoatBody();
run(still, 10, { throttle: 0, steer: 0 });
console.log('rest height', still.pos.y.toFixed(3), 'pitch', (still.quat.x * 115).toFixed(2));
assert(Math.abs(still.pos.y) < 0.15 && still.vel.length() < 0.05, 'should rest near its waterline');

const fast = new BoatBody();
run(fast, 15, { throttle: 1, steer: 0 });
console.log('top speed kn', (fast.speed * 1.944).toFixed(1), 'pitch', (fast.quat.x * 115).toFixed(2));
assert(fast.speed > 11 && fast.speed < 18 && fast.pos.z < -80);

const turn = new BoatBody();
run(turn, 6, { throttle: 1, steer: 0 });
run(turn, 1.5, { throttle: 1, steer: 1 });
const heel = new Vector3(1, 0, 0).applyQuaternion(turn.quat).y;
console.log('yaw rate', turn.omega.y.toFixed(2), 'heel', heel.toFixed(2));
assert(turn.omega.y < -0.3, 'steer right must turn right');
assert(heel < -0.03 && heel > -0.5, 'should bank into the turn');

const rough = new BoatBody();
const worst = run(rough, 60, { throttle: 1, steer: 0.2 }, (x, z, t) => 1.1 * Math.sin(0.16 * x + 0.1 * z - 1.35 * t) + 0.35 * Math.sin(0.6 * z - 2.4 * t));
console.log('worst upright', worst.toFixed(2));
assert(worst > 0.4, 'should not capsize');
console.log('ok');
