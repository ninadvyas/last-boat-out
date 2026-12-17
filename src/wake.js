// The boat's own water: a small wave-equation sim plus foam on a 160 m tile that
// wraps around the world and follows the boat. Wave speed 4 m/s gives the real
// wake angle (about 19 degrees) at cruising speed.
import { StorageTexture, HalfFloatType, RepeatWrapping, LinearFilter, Vector2 } from 'three/webgpu';
import {
  Fn, instanceIndex, uint, int, uvec2, vec2, vec4, float, uniform, attributeArray, textureStore,
  texture, max, abs, exp, smoothstep, saturate, length, mix, floor,
} from 'three/tsl';

const N = 1024;
const SIZE = 160;
const CELL = SIZE / N;

export class Wake {
  constructor(renderer) {
    this.renderer = renderer;
    this.u = {
      centre: uniform(new Vector2()), fwd: uniform(new Vector2(0, -1)), dt: uniform(1 / 60),
      speed: uniform(0), prop: uniform(0), contact: uniform(1), slam: uniform(0),
    };
    const u = this.u;
    const buf = [attributeArray(N * N, 'vec4'), attributeArray(N * N, 'vec4')]; // height, velocity, foam
    this.tex = new StorageTexture(N, N);
    this.tex.type = HalfFloatType;
    this.tex.wrapS = this.tex.wrapT = RepeatWrapping;
    this.tex.minFilter = this.tex.magFilter = LinearFilter;
    this.tex.generateMipmaps = false;

    const build = (src, dst) => Fn(() => {
      const x = int(instanceIndex.mod(uint(N))).toVar();
      const y = int(instanceIndex.div(uint(N))).toVar();
      const at = (ox, oy) => src.element(
        uint(y.add(oy + N).mod(int(N))).mul(uint(N)).add(uint(x.add(ox + N).mod(int(N)))),
      );
      const c = at(0, 0).toVar();
      const l = at(-1, 0).toVar(), r = at(1, 0).toVar(), d = at(0, -1).toVar(), t = at(0, 1).toVar();
      const lap = l.add(r).add(d).add(t).sub(c.mul(4)).toVar();

      const cell = vec2(float(x), float(y)).add(0.5).mul(CELL).toVar();
      const rel = cell.sub(u.centre).toVar();
      rel.subAssign(floor(rel.div(SIZE).add(0.5)).mul(SIZE)); // nearest wrapped copy
      const along = rel.dot(u.fwd).toVar(); // + ahead
      const across = rel.x.mul(u.fwd.y).sub(rel.y.mul(u.fwd.x)).toVar();
      const edge = max(abs(rel.x), abs(rel.y)).toVar();
      const keep = smoothstep(SIZE * 0.49, SIZE * 0.42, edge).toVar();

      const k = u.speed.div(12).clamp(0, 1.2).toVar();
      const hull = smoothstep(1.15, 0.55, length(vec2(across.div(1.05), along.div(2.6)))).toVar();
      const vel = c.y.add(lap.x.mul((4 * 4) / (CELL * CELL)).mul(u.dt)).add(lap.y.mul(0.035)).toVar();
      vel.subAssign(hull.mul(u.contact).mul(k.mul(0.13).add(u.slam.mul(0.25)).add(c.x)).mul(u.dt).mul(34));
      vel.mulAssign(exp(u.dt.mul(-0.55)));
      const h = c.x.add(vel.mul(u.dt)).mul(keep).clamp(-0.7, 0.7);

      // prop wash, bow shoulders, and slams all leave foam
      const wash = exp(across.mul(across).div(0.55).negate()).mul(exp(along.add(3.0).pow(2).div(0.9).negate()))
        .mul(u.prop).mul(7);
      const sideD = abs(across).sub(1.12);
      const sides = exp(sideD.mul(sideD).div(0.06).negate()).mul(smoothstep(-2.9, -2.2, along)).mul(smoothstep(1.3, 0.2, along))
        .mul(saturate(k.sub(0.22)).mul(6.5));
      const splash = exp(length(vec2(across.div(1.5), along.sub(1.2).div(1.7))).pow(2).negate()).mul(u.slam).mul(9);
      const spread = mix(c.z, c.z.add(lap.z.mul(0.25)), 0.22);
      const foam = spread.mul(exp(u.dt.mul(-0.15))).sub(u.dt.mul(0.012)).max(0)
        .add(wash.add(sides).add(splash).mul(u.contact).mul(u.dt)).min(1.25).mul(keep);

      dst.element(instanceIndex).assign(vec4(h, vel.mul(keep), foam, 0));
      textureStore(this.tex, uvec2(uint(x), uint(y)), vec4(
        h, r.x.sub(l.x).div(2 * CELL), t.x.sub(d.x).div(2 * CELL), foam,
      )).toWriteOnly();
    })().compute(N * N);
    this.kernels = [build(buf[0], buf[1]), build(buf[1], buf[0])];
    this.frame = 0;
  }

  step(dt) {
    this.u.dt.value = Math.min(dt, 1 / 45);
    this.renderer.compute(this.kernels[this.frame++ & 1]);
  }

  // (height, dh/dx, dh/dz, foam) at a world position, zero outside the tile
  sample(xz) {
    const rel = abs(xz.sub(this.u.centre));
    const inside = smoothstep(SIZE * 0.46, SIZE * 0.40, max(rel.x, rel.y));
    return texture(this.tex, xz.div(SIZE)).level(0).mul(inside);
  }
}
