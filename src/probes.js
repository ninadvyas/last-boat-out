// Asks the GPU how high the sea is at a handful of points, so things float on
// exactly the surface that is drawn. Results arrive a frame or two late and are
// extrapolated with their own rate of change.
import { Vector4 } from 'three/webgpu';
import { Fn, instanceIndex, uniformArray, attributeArray, texture, vec3, vec4, Loop } from 'three/tsl';
import { ampEnvelope } from './ocean/oceanSurfaceMaterial.js';
import { detailTex } from './ocean/sky.js';

export class WaterProbes {
  constructor(renderer, ocean, lengthScales, count) {
    this.renderer = renderer;
    this.count = count;
    this.points = Array.from({ length: count }, () => new Vector4());
    const pts = uniformArray(this.points);
    this.out = attributeArray(count, 'vec4');
    this.h = new Float32Array(count);
    this.rate = new Float32Array(count);
    this.time = -1;
    this.busy = false;

    const disp = (q) => {
      const env = ampEnvelope(detailTex, q);
      const d = vec3(0).toVar();
      ocean.cascades.forEach((c, i) => {
        if (i > 1) return; // the finest ripple cannot move a boat
        d.addAssign(texture(c.displacement, q.div(lengthScales[i])).level(0).xyz.mul(env));
      });
      return d;
    };
    this.kernel = Fn(() => {
      const target = pts.element(instanceIndex).xy.toVar();
      const q = target.toVar();
      // the sea also moves sideways: walk back to the patch that lands on target
      Loop(6, () => { q.addAssign(target.sub(q.add(disp(q).xz)).mul(0.7)); });
      this.out.element(instanceIndex).assign(vec4(disp(q).y, 0, 0, 1));
    })().compute(count);
  }

  set(i, x, z) { this.points[i].set(x, z, 0, 0); }

  async sample(now) {
    if (this.busy) return;
    this.busy = true;
    try {
      this.renderer.compute(this.kernel);
      const data = new Float32Array(await this.renderer.getArrayBufferAsync(this.out.value));
      const dt = now - this.time;
      const first = this.time < 0;
      for (let i = 0; i < this.count; i++) {
        const h = data[i * 4];
        if (first || dt <= 0) { this.h[i] = h; this.rate[i] = 0; continue; }
        const r = Math.max(Math.min((h - this.h[i]) / dt, 9), -9);
        this.rate[i] += (r - this.rate[i]) * Math.min(dt * 22, 1);
        this.h[i] = h;
      }
      this.time = now;
    } finally { this.busy = false; }
  }

  height(i, now) { return this.h[i] + this.rate[i] * Math.min(Math.max(now - this.time, 0), 0.06); }
}
