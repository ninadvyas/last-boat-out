// Thrown water: CPU-integrated droplets and mist, drawn as instanced sprites.
import { Sprite, SpriteNodeMaterial, InstancedBufferAttribute, DynamicDrawUsage, Vector3 } from 'three/webgpu';
import { instancedDynamicBufferAttribute, uv, float, vec2, vec3, smoothstep, length, texture, uniform } from 'three/tsl';
import { detailTex } from './ocean/sky.js';

const MAX = 2600;

export class Spray {
  constructor(scene) {
    this.p = new Float32Array(MAX * 4); // xyz, size
    this.q = new Float32Array(MAX * 4); // alpha, seed, -, -
    this.v = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX); this.span = new Float32Array(MAX).fill(1);
    this.size = new Float32Array(MAX); this.mist = new Uint8Array(MAX);
    this.next = 0;
    this.aP = new InstancedBufferAttribute(this.p, 4).setUsage(DynamicDrawUsage);
    this.aQ = new InstancedBufferAttribute(this.q, 4).setUsage(DynamicDrawUsage);
    this.tint = uniform(new Vector3(0.10, 0.125, 0.155));
    const P = instancedDynamicBufferAttribute(this.aP, 'vec4');
    const Q = instancedDynamicBufferAttribute(this.aQ, 'vec4');
    const mat = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
    mat.fog = false;
    mat.positionNode = P.xyz;
    mat.scaleNode = P.w;
    const c = uv().sub(0.5);
    const at = uv().add(vec2(Q.y.mul(31), Q.y.mul(7.3)));
    const tex = texture(detailTex, at.mul(0.22)).b.mul(0.6).add(texture(detailTex, at.mul(0.55)).a.mul(0.4));
    mat.colorNode = vec3(this.tint);
    mat.opacityNode = smoothstep(0.5, 0.0, length(c).add(tex.sub(0.4).mul(0.5).mul(float(1).sub(Q.z)))).mul(smoothstep(0.30, 0.55, tex).max(Q.z)).mul(Q.x).mul(float(1.3));
    this.mesh = new Sprite(mat);
    this.mesh.count = MAX;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  emit(pos, vel, spread, size, life, mist = false) {
    const i = this.next; this.next = (i + 1) % MAX;
    const rnd = () => (Math.random() + Math.random() - 1) * spread;
    this.p.set([pos.x, pos.y, pos.z, size], i * 4);
    this.v.set([vel.x + rnd(), vel.y + rnd() * 0.8, vel.z + rnd()], i * 3);
    this.q[i * 4 + 1] = Math.random();
    this.q[i * 4 + 2] = mist ? 0 : 1; // droplets are solid, mist is torn
    this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.8);
    this.size[i] = size * (0.5 + Math.random());
    this.mist[i] = mist ? 1 : 0;
  }

  update(dt) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { this.q[i * 4] = 0; this.p[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(this.life[i] / this.span[i], 0), m = this.mist[i];
      const drag = Math.exp(-dt * (m ? 2.4 : 0.5));
      this.v[i * 3] = this.v[i * 3] * drag + (m ? 1.6 * dt : 0); // mist blows downwind
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * drag - (m ? 1.2 : 9.4) * dt;
      this.v[i * 3 + 2] = this.v[i * 3 + 2] * drag + (m ? 1.6 * dt : 0);
      for (let a = 0; a < 3; a++) this.p[i * 4 + a] += this.v[i * 3 + a] * dt;
      this.p[i * 4 + 3] = this.size[i] * (m ? 1 + (1 - k) * 2.2 : 1);
      this.q[i * 4] = (m ? 0.13 : 0.9) * Math.min(k * 2.2, 1);
    }
    this.aP.needsUpdate = true; this.aQ.needsUpdate = true;
  }
}
