// Moonlit night sky, fully procedural. Every consumer (dome, water reflection,
// haze, boat fog) samples skyColor(), so they can never disagree.
import { Mesh, SphereGeometry, MeshBasicNodeMaterial, BackSide } from 'three/webgpu';
import {
  Fn, positionWorld, cameraPosition, normalize, texture, vec2, vec3, float, fog,
  max, pow, saturate, mix, smoothstep, dot, length, fract, sin, floor,
} from 'three/tsl';
import { makeDetailTexture } from './detailTexture.js';

export const detailTex = makeDetailTexture();

const ZENITH = vec3(0.0046, 0.0080, 0.0160);
const HORIZON = vec3(0.0225, 0.0310, 0.0450);
const MOON_RADIUS = 0.0125; // radians; about 2.7x the real moon, as a long lens would show it

// Broken cloud deck: x = cover 0..1, y = thickness 0..1
const clouds = (d, t) => {
  const inv = float(1).div(d.y.max(0).add(0.14)).toVar();
  const uv = d.xz.mul(inv).mul(0.085).add(vec2(t.mul(0.0011), t.mul(0.0006))).toVar();
  const lod = inv.log2().max(0);
  const a = texture(detailTex, uv).level(lod).b;
  const b = texture(detailTex, uv.mul(2.7).add(0.31)).level(lod.add(1)).b;
  const c = texture(detailTex, uv.mul(7.9).add(0.77)).level(lod.add(2)).a;
  const n = a.mul(0.58).add(b.mul(0.28)).add(c.mul(0.14)).toVar();
  return vec2(smoothstep(0.385, 0.47, n), smoothstep(0.42, 0.56, n));
};

export const skyColor = (dir, u, { disc = false } = {}) => {
  const d = normalize(dir).toVar();
  const up = d.y.max(0).toVar();
  const base = mix(HORIZON, ZENITH, pow(saturate(up.mul(1.9)), float(0.55))).toVar();
  const toMoon = dot(d, u.sunDir).toVar();
  const near = saturate(toMoon).toVar();
  const halo = pow(near, float(420)).mul(0.22).add(pow(near, float(40)).mul(0.045)).add(pow(near, float(5)).mul(0.012)).toVar();
  const moon = vec3(0.80, 0.90, 1.0);
  const cl = clouds(d, u.time).toVar();
  const col = base.add(moon.mul(halo)).toVar();

  if (disc) {
    // stars: one hashed candidate per cell, hidden by haze, cloud and moon glare
    const g = vec2(d.x.atan(d.z).mul(95), d.y.asin().mul(95)).toVar();
    const id = floor(g);
    const h = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5453)).toVar();
    const o = vec2(fract(h.mul(57.3)), fract(h.mul(191.7))).mul(0.7).add(0.15);
    const s = smoothstep(0.075, 0.0, length(fract(g).sub(o))).mul(smoothstep(0.93, 1.0, h));
    col.addAssign(vec3(0.75, 0.85, 1).mul(s).mul(smoothstep(0.08, 0.4, up)).mul(0.32));

    const ang = toMoon.clamp(-1, 1).acos().toVar();
    const inDisc = smoothstep(MOON_RADIUS, MOON_RADIUS * 0.93, ang).toVar();
    const side = normalize(u.sunDir.cross(vec3(0, 1, 0))).toVar();
    const muv = vec2(dot(d, side), dot(d, side.cross(u.sunDir))).div(MOON_RADIUS).toVar();
    const maria = texture(detailTex, muv.mul(0.11).add(0.42)).level(1).b;
    const limb = float(1).sub(ang.div(MOON_RADIUS).pow(4).mul(0.35));
    col.addAssign(vec3(1, 0.97, 0.9).mul(inDisc).mul(limb).mul(mix(float(0.75), float(1.9), smoothstep(0.28, 0.5, maria))));
  }
  // clouds take the moon's light at their thin edges and go black where thick
  const lit = moon.mul(halo.mul(0.75)).add(base.mul(mix(float(1.2), float(0.30), cl.y)));
  return mix(col, lit, cl.x.mul(mix(float(0.55), float(0.96), cl.y)).mul(smoothstep(0.0, 0.16, up)));
};

export function createSkyDome(u, radius = 16000) {
  const mat = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false });
  mat.fog = false;
  mat.colorNode = Fn(() => skyColor(normalize(positionWorld.sub(cameraPosition)), u, { disc: true }))();
  const m = new Mesh(new SphereGeometry(radius, 48, 32), mat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}

export function createSeaMist(u) {
  const toFrag = positionWorld.sub(cameraPosition);
  return fog(
    Fn(() => skyColor(max(normalize(toFrag), vec3(-1, 0.01, -1)), u))(),
    length(toFrag).mul(u.hazeAir).negate().exp().oneMinus(),
  );
}
