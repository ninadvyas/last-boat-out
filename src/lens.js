// The camera in front of the world: wide lens, fringing, droplets, bloom, grain.
import { RenderPipeline, Vector4 } from 'three/webgpu';
import {
  Fn, pass, uniform, uniformArray, screenUV, vec2, vec3, vec4, float, length, smoothstep, saturate,
  fract, sin, dot, mix, sqrt, screenSize, floor,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

const DROPS = 16;

export class Lens {
  constructor(renderer, scene, camera) {
    this.drops = Array.from({ length: DROPS }, () => new Vector4(0, 0, 0, 0)); // x, y, radius, strength
    this.aspect = uniform(1);
    this.time = uniform(0);
    this.next = 0;
    const drops = uniformArray(this.drops);
    const scenePass = pass(scene, camera);
    const tex = scenePass.getTextureNode('output');
    const glow = bloom(tex, 0.42, 0.65, 0.55).getTextureNode();

    const out = Fn(() => {
      const c = screenUV.sub(0.5).toVar();
      const r2 = c.x.mul(c.x).mul(this.aspect.mul(this.aspect)).add(c.y.mul(c.y)).div(this.aspect.mul(this.aspect).add(1)).mul(4).toVar();
      const uv = c.mul(float(0.90).add(r2.mul(0.10))).add(0.5).toVar(); // barrel, corners still in frame
      const shade = float(1).toVar();
      for (let i = 0; i < DROPS; i++) {
        const d = drops.element(i);
        const o = screenUV.sub(d.xy).mul(vec2(this.aspect, 1)).toVar();
        o.y.mulAssign(mix(float(0.82), float(1.05), smoothstep(-0.02, 0.02, o.y)));
        const q = length(o).div(d.z.max(1e-4)).toVar();
        const m = smoothstep(1, 0.82, q).mul(d.w).toVar();
        uv.subAssign(o.div(vec2(this.aspect, 1)).mul(m).mul(float(2.4).sub(q.mul(0.5)))); // a drop shows the view upside down
        shade.mulAssign(float(1).sub(m.mul(smoothstep(0.3, 1.0, q)).mul(0.28)).add(m.mul(smoothstep(0.35, 0.0, length(o.div(d.z.max(1e-4)).add(vec2(0.25, 0.45))))).mul(0.5)));
      }
      const fringe = c.mul(r2).mul(0.0042);
      const col = vec3(tex.sample(uv.add(fringe)).r, tex.sample(uv).g, tex.sample(uv.sub(fringe)).b).mul(shade).toVar();
      col.addAssign(glow.sample(uv).rgb);
      col.mulAssign(mix(float(1), float(0.30), smoothstep(0.32, 1.05, r2)));
      const cell = floor(screenUV.mul(screenSize).div(1.5));
      const n = fract(sin(dot(cell.add(fract(this.time).mul(917)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      col.addAssign(n.mul(sqrt(saturate(dot(col, vec3(0.33))).add(0.0008))).mul(0.034));
      return vec4(col.max(0), 1);
    })();
    this.pipeline = new RenderPipeline(renderer, out);
  }

  splash(amount) {
    for (let i = 0; i < amount; i++) {
      this.drops[this.next].set(Math.random(), Math.random() * 0.9, 0.006 + Math.random() ** 3 * 0.035, 1);
      this.next = (this.next + 1) % DROPS;
    }
  }

  render(dt, t) {
    this.time.value = t;
    for (const d of this.drops) {
      if (d.w <= 0) continue;
      d.w -= dt * 0.16;
      d.y += dt * d.z * (1.4 + Math.sin(t * 1.7 + d.x * 40)); // big ones run down faster
      if (d.w < 0) d.w = 0;
    }
    this.pipeline.render();
  }
}
