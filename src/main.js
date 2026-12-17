import {
  Scene, PerspectiveCamera, WebGPURenderer, Color, Vector2, Vector3, Vector4, Matrix4, Quaternion, Mesh, MathUtils,
  ACESFilmicToneMapping, DirectionalLight, PMREMGenerator, PCFSoftShadowMap,
} from 'three/webgpu';
import { uniform, uniformArray } from 'three/tsl';
import { params } from './ocean/params.js';
import { Ocean } from './ocean/Ocean.js';
import { createOceanSurfaceMaterial } from './ocean/oceanSurfaceMaterial.js';
import { createSkyDome, createSeaMist, detailTex } from './ocean/sky.js';
import { createRadialGrid } from './ocean/oceanGrid.js';
import { WaterProbes } from './probes.js';
import { Wake } from './wake.js';
import { BoatBody, PROBES } from './physics.js';
import { BEAM, createBoat, createBuoy } from './boat.js';
import { Spray } from './spray.js';
import { Lens } from './lens.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const fail = (msg) => { $('loading').hidden = true; $('error').hidden = false; $('error').textContent = msg; };
const q = new URLSearchParams(location.search);
const SHOT = q.has('shot'); // tools/shot.mjs: fixed steps, scripted input, then one still
const BUOYS = 6;
const KN = 1.944;

async function main() {
  if (!navigator.gpu) {
    fail('This sea needs WebGPU, which this browser does not have. Open it in a current version of Chrome, Edge or Safari on a computer.');
    return;
  }
  await document.fonts.load('600 40px "Barlow Semi Condensed"').catch(() => {});
  const renderer = new WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.8;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  $('stage').appendChild(renderer.domElement);
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) { fail('This browser could not start WebGPU. Turn on hardware acceleration in its settings, then reload.'); return; }
  renderer.backend.device.addEventListener('uncapturederror', (e) => console.error('WebGPU: ' + e.error?.message));

  const scene = new Scene();
  const camera = new PerspectiveCamera(72, innerWidth / innerHeight, 0.08, 30000);
  const c = params.colors;
  const shading = {
    sunDir: uniform(new Vector3()), sunColor: uniform(new Color(c.sun).multiplyScalar(params.sunIntensity)),
    ambient: uniform(new Color(c.ambient)), deepColor: uniform(new Color(c.deep)), scatterColor: uniform(new Color(c.scatter)),
    palette: uniform(1), night: uniform(0.085), sssStrength: uniform(params.sssStrength),
    foamColor: uniform(new Color(c.foam)), foamThreshold: uniform(params.foamThreshold), foamScale: uniform(params.foamScale),
    foamBright: uniform(params.foamBright), foamRelief: uniform(params.foamRelief), foamMilk: uniform(params.foamMilk),
    detail: uniform(params.detailStrength), time: uniform(0), originXZ: uniform(new Vector2()),
    hazeWater: uniform(1 / 900), hazeAir: uniform(1 / 700), specBoost: uniform(3),
  };
  const az = MathUtils.degToRad(params.sunAzimuth), el = MathUtils.degToRad(params.sunElevation);
  shading.sunDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));

  const dome = createSkyDome(shading);
  const skyOnly = new Scene();
  skyOnly.add(dome);
  const env = new PMREMGenerator(renderer).fromScene(skyOnly, 0, 0.1, 30000);
  scene.environment = env.texture;
  scene.environmentIntensity = 4;
  scene.add(dome);
  scene.fogNode = createSeaMist(shading);

  const moon = new DirectionalLight(0xbcd0ee, 2.6);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 40 });
  moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.02;
  scene.add(moon, moon.target);

  // sea
  const ocean = new Ocean(renderer, params);
  await ocean.updateInitialSpectrum();
  const wake = new Wake(renderer);
  const lights = {
    count: BUOYS + 2,
    p: Array.from({ length: BUOYS + 2 }, () => new Vector4()),
    c: Array.from({ length: BUOYS + 2 }, () => new Vector4(1, 0.05, 0.02, 0)),
    d: Array.from({ length: BUOYS + 2 }, () => new Vector4(0, -1, 0, 0)),
  };
  lights.position = uniformArray(lights.p); lights.color = uniformArray(lights.c); lights.direction = uniformArray(lights.d);
  const boatInverse = uniform(new Matrix4());
  const sea = createOceanSurfaceMaterial(ocean.cascades, { lengthScales: params.lengthScales, shading, detailTex, wake, lights, boat: { inverse: boatInverse } });
  const grid = createRadialGrid({ rings: 560, sectors: 1024, spacing: 0.22, soften: 38 });
  const seaMesh = new Mesh(grid.geometry, sea);
  seaMesh.frustumCulled = false;
  scene.add(seaMesh);

  // boat and marks
  const body = new BoatBody();
  const boat = createBoat();
  scene.add(boat.group);
  const CAM = PROBES.length, FIRST_BUOY = CAM + 1;
  const probes = new WaterProbes(renderer, ocean, params.lengthScales, FIRST_BUOY + BUOYS);
  const buoys = Array.from({ length: BUOYS }, (_, i) => {
    const a = -Math.PI / 2 + (i % 2 ? 1 : -1) * (0.22 + i * 0.42), r = [58, 92, 140, 185, 230, 120][i];
    const b = createBuoy();
    scene.add(b.group);
    return { ...b, x: Math.cos(a) * r, z: Math.sin(a) * r, phase: i * 0.83 };
  });
  const spray = new Spray(scene);
  const lens = new Lens(renderer, scene, camera);
  const sound = new Sound();

  // ---- input ----
  const keys = new Set();
  const input = { throttle: 0, steer: 0 };
  let view = q.get('view') || 'helm';
  const showView = () => { $('gauge').hidden = view === 'helm'; }; // the console already shows speed
  showView();
  const look = { yaw: 0, pitch: 0, idle: 9 };
  const begin = () => { sound.start(); document.body.classList.add('under-way'); };
  const actions = {
    KeyC: () => { view = view === 'helm' ? 'chase' : 'helm'; look.yaw = look.pitch = 0; chaseReady = false; showView(); },
    KeyL: () => boat.setLight(!boat.light),
    KeyM: () => { $('mute').hidden = !sound.toggle(); },
    KeyR: () => { body.vel.set(0, 0, 0); body.omega.set(0, 0, 0); body.quat.setFromAxisAngle(new Vector3(0, 1, 0), yawOf()); body.pos.y = probes.h[8] + 0.6; },
  };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
    if (!e.repeat) actions[e.code]?.();
    keys.add(e.code);
    if (/^(Key[WASD]|Arrow)/.test(e.code)) begin();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const el3 = renderer.domElement;
  el3.addEventListener('pointerdown', (e) => { el3.setPointerCapture(e.pointerId); sound.start(); });
  el3.addEventListener('pointermove', (e) => {
    if (!e.buttons) return;
    look.yaw -= e.movementX * 0.0042;
    look.pitch = MathUtils.clamp(look.pitch - e.movementY * 0.0032, -0.6, 0.6);
    look.idle = 0;
  });
  const readKeys = () => {
    const on = (...k) => (k.some((x) => keys.has(x)) ? 1 : 0);
    input.throttle = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown');
    input.steer = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft');
  };
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight);
    lens.aspect.value = camera.aspect;
  };
  addEventListener('resize', resize); resize();

  // ---- per frame ----
  const fwd = new Vector3(), v = new Vector3(), v2 = new Vector3(), p = new Vector3(), up = new Vector3();
  const qc = new Quaternion(), qLook = new Quaternion(), camQ = new Quaternion();
  const chase = new Vector3(); let chaseReady = false, helmReady = false, shake = 0, time = 0, sinceSlam = 1, aimYaw = 0, aimPitch = 0, exposure = 1.8;
  const yawOf = () => { fwd.set(0, 0, -1).applyQuaternion(body.quat); return Math.atan2(-fwd.x, -fwd.z); };

  function placeProbes() {
    const lead = 0.02;
    for (let i = 0; i < PROBES.length; i++) {
      body.probeWorld(i, p);
      probes.set(i, p.x + body.vel.x * lead, p.z + body.vel.z * lead);
    }
    probes.set(CAM, camera.position.x, camera.position.z);
    buoys.forEach((b, i) => probes.set(FIRST_BUOY + i, b.x, b.z));
  }

  function stepSea(dt) {
    time += dt;
    ocean.evolve(time, dt);
    shading.time.value = time;
  }

  function stepBoat(dt) {
    body.update(dt, input, (i) => ({ h: probes.height(i, time), rate: probes.rate[i] }));
    for (const b of buoys) { // bump off the marks
      const dx = body.pos.x - b.x, dz = body.pos.z - b.z, d = Math.hypot(dx, dz);
      if (d < 2.2 && d > 0.01) {
        const into = Math.min((body.vel.x * dx + body.vel.z * dz) / d, 0);
        body.vel.x -= (1.35 * into * dx) / d; body.vel.z -= (1.35 * into * dz) / d;
        body.pos.x += (dx / d) * (2.2 - d); body.pos.z += (dz / d) * (2.2 - d);
        if (into < -1.5) { sound.slam(-into * 0.6); shake = Math.min(shake - into * 0.05, 0.5); }
      }
      if (d > 420) { b.x = body.pos.x + dx * 0.95; b.z = body.pos.z + dz * 0.95; } // reappears ahead, out in the mist
    }
    boat.group.position.copy(body.pos);
    boat.group.quaternion.copy(body.quat);
    boat.group.updateMatrixWorld();
    boatInverse.value.copy(boat.group.matrixWorld).invert();
    fwd.set(0, 0, -1).applyQuaternion(body.quat);
    const speed = body.speed, heading = (MathUtils.radToDeg(-yawOf()) + 360) % 360;
    boat.animate(dt, body, speed * KN, heading);
    boat.skipper.group.visible = view !== 'helm'; // the driver view is through their eyes
    boat.skipper.update(dt, Math.asin(v.set(1, 0, 0).applyQuaternion(body.quat).y), body.steer);
    $('speed').textContent = Math.round(Math.abs(speed * KN));

    moon.target.position.copy(body.pos);
    moon.position.copy(body.pos).addScaledVector(shading.sunDir.value, 18);

    // wake
    const u = wake.u;
    u.centre.value.set(body.pos.x, body.pos.z);
    u.fwd.value.set(fwd.x, fwd.z).normalize();
    u.speed.value = Math.max(speed, 0);
    u.contact.value = Math.min(body.wet * 2, 1);
    u.prop.value = Math.abs(body.throttle) * body.propWet * (0.35 + Math.min(Math.abs(speed) / 9, 1) * 0.65);
    sinceSlam += dt;
    const hit = body.slam > 1.9 && sinceSlam > 0.28 ? body.slam : 0;
    u.slam.value += ((hit ? Math.min(hit / 4, 1.4) : 0) - u.slam.value) * (hit ? 1 : Math.min(dt * 9, 1));
    wake.step(dt);

    // spray: steady sheets off the bow shoulders, bursts on impact, rooster at the prop
    const k = Math.max(speed - 4, 0) / 9;
    const throwSide = (n, boost) => {
      for (let i = 0; i < n; i++) {
        const s = Math.random() < 0.5 ? -1 : 1, z = -1.5 + Math.random() * 1.5;
        v.set(s * 1.02, -0.05, z).applyQuaternion(body.quat).add(body.pos);
        v2.set(s * (1.8 + Math.random() * 2.6 + boost), 1.0 + Math.random() * 1.7 + boost * 0.9, -speed * 0.62 - boost * 0.4).applyQuaternion(body.quat);
        const mist = Math.random() < 0.22;
        spray.emit(v, v2, 0.9 + boost * 0.4, mist ? 0.55 + boost * 0.25 : 0.014 + Math.random() ** 3 * 0.06, mist ? 0.8 : 0.7, mist);
      }
    };
    const n = k * body.wet * dt * 900;
    throwSide(Math.floor(n) + (Math.random() < n % 1 ? 1 : 0), 0);
    if (Math.random() < body.throttle * body.propWet * dt * 70) {
      v.set((Math.random() - 0.5) * 0.4, -0.1, 2.75).applyQuaternion(body.quat).add(body.pos);
      v2.set(0, 1.5 + k * 1.6, 1.8 - speed * 0.5).applyQuaternion(body.quat);
      spray.emit(v, v2, 1.0, 0.5, 0.7, true);
    }
    if (hit) {
      sinceSlam = 0;
      throwSide(Math.min(Math.round(hit * 55), 320), Math.min(hit * 0.35, 1.8));
      sound.slam(hit);
      shake = Math.min(shake + hit * 0.035, 0.4);
      if (hit > 2.6 && speed > 5) lens.splash(Math.min(Math.round(hit * 1.3), 8));
    }
    spray.update(dt);

    // lamps
    const beam = boat.beam;
    aimYaw += (look.yaw - aimYaw) * (1 - Math.exp(-dt * 7)); aimPitch += (look.pitch - aimPitch) * (1 - Math.exp(-dt * 7));
    boat.aim(aimYaw, aimPitch * 0.6 - 0.05);
    boat.group.updateMatrixWorld();
    beam.getWorldPosition(p); beam.target.getWorldPosition(v);
    lights.p[0].set(p.x, p.y, p.z, boat.light ? BEAM : 0);
    lights.c[0].set(1, 0.89, 0.72, 0);
    v.sub(p).normalize(); lights.d[0].set(v.x, v.y, v.z, 1);
    v.set(0, 1.71, 2.02).applyQuaternion(body.quat).add(body.pos);
    lights.p[1].set(v.x, v.y, v.z, 0.22); lights.c[1].set(1, 0.95, 0.88, 0);
    buoys.forEach((b, i) => {
      const at = FIRST_BUOY + i, h = probes.height(at, time);
      b.group.position.set(b.x, h - 0.05, b.z);
      b.group.rotation.set(Math.sin(time * 0.9 + b.phase * 5) * 0.12, 0, Math.cos(time * 0.73 + b.phase * 3) * 0.14);
      const d = Math.hypot(b.x - body.pos.x, b.z - body.pos.z);
      const t = (time * 0.42 + b.phase) % 1;
      const on = MathUtils.smoothstep(t, 0, 0.04) * (1 - MathUtils.smoothstep(t, 0.45, 0.62)) * (1 - MathUtils.smoothstep(d, 300, 390));
      b.lampMat.color.setRGB(0.12 + 14 * on, 0.01 + 0.55 * on, 0.005 + 0.2 * on);
      v.set(0, 2.68, 0).applyQuaternion(b.group.quaternion).add(b.group.position);
      lights.p[i + 2].set(v.x, v.y, v.z, 240 * on);
    });
  }

  function stepCamera(dt) {
    look.idle += dt;
    if (look.idle > 1.6 && Math.abs(body.speed) > 1) { const k = Math.exp(-dt * 2); look.yaw *= k; look.pitch *= k; }
    shake *= Math.exp(-dt * 5);
    const j = (f, a) => Math.sin(time * f + a) * shake * 0.09 + Math.sin(time * f * 0.037 + a) * 0.0035;
    if (view === 'helm') {
      // strapped to the skipper: most of the hull's motion, a beat late
      qc.setFromAxisAngle(up.set(0, 1, 0), yawOf());
      qLook.copy(qc).slerp(body.quat, 0.62);
      if (!helmReady) { camQ.copy(qLook); helmReady = true; }
      camQ.slerp(qLook, 1 - Math.exp(-dt * 11));
      camera.position.set(0.02, 1.52, 1.20).applyQuaternion(body.quat).add(body.pos);
      camera.quaternion.copy(camQ)
        .multiply(qc.setFromAxisAngle(up.set(0, 1, 0), look.yaw + j(57, 0)))
        .multiply(qc.setFromAxisAngle(up.set(1, 0, 0), look.pitch - 0.13 + j(71, 2)));
      camera.fov = 70;
    } else {
      helmReady = false;
      const a = yawOf() + look.yaw;
      v.set(Math.sin(a) * 6.6, 2.35 + look.pitch * -5, Math.cos(a) * 6.6).add(body.pos);
      if (!chaseReady) { chase.copy(v); chaseReady = true; }
      const k = 1 - Math.exp(-dt * 5.5);
      chase.x += (v.x - chase.x) * k + body.vel.x * dt * (1 - k); chase.z += (v.z - chase.z) * k + body.vel.z * dt * (1 - k);
      chase.y += (v.y - chase.y) * (1 - Math.exp(-dt * 2.6));
      chase.y = Math.max(chase.y, probes.height(CAM, time) + 0.55);
      camera.position.copy(chase);
      camera.lookAt(v2.copy(body.pos).add(v.set(-Math.sin(a) * 3, 0.75, -Math.cos(a) * 3)));
      camera.rotateX(j(57, 0)); camera.rotateZ(j(49, 1));
      camera.fov = 58;
    }
    // auto-exposure: open up when the moon is behind the lens
    camera.getWorldDirection(v);
    const away = 1 - MathUtils.smoothstep(v.dot(shading.sunDir.value), -0.2, 0.75);
    exposure += (1.8 + 1.5 * away - exposure) * (1 - Math.exp(-dt * 1.4));
    renderer.toneMappingExposure = exposure;
    camera.fov += Math.min(Math.max(body.speed, 0) * 0.45, 6);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const cell = grid.innerSpacing;
    const ox = Math.round(camera.position.x / cell) * cell, oz = Math.round(camera.position.z / cell) * cell;
    seaMesh.position.set(ox, 0, oz);
    shading.originXZ.value.set(ox, oz);
    dome.position.copy(camera.position);
  }

  // settle onto the water before the first frame is shown
  for (let i = 0; i < 40; i++) { stepSea(1 / 60); placeProbes(); await probes.sample(time); if (i === 2) body.pos.y = probes.h[8]; if (i > 2) stepBoat(1 / 60); stepCamera(1 / 60); }

  if (SHOT) {
    const steps = Number(q.get('t') || 5) * 60;
    input.throttle = Number(q.get('throttle') || 0); input.steer = Number(q.get('steer') || 0);
    if (q.has('light')) boat.setLight(true);
    look.yaw = Number(q.get('yaw') || 0); look.pitch = Number(q.get('pitch') || 0); look.idle = -1e9;
    let top = 0; const hs = [];
    for (let i = 0; i < steps; i++) { stepSea(1 / 60); placeProbes(); await probes.sample(time); stepBoat(1 / 60); stepCamera(1 / 60); top = Math.max(top, body.slam); for (const b of [0, 9, 10, 11, 12, 13, 14, 15]) hs.push(probes.h[b]); }
    $('loading').hidden = true;
    document.body.classList.toggle('under-way', !q.has('hud'));
    let frames = 0;
    const t0 = performance.now();
    renderer.setAnimationLoop(() => {
      lens.render(0, time);
      if (++frames === 4) window.__state = { pos: body.pos.toArray().map((x) => +x.toFixed(2)), knots: +(body.speed * KN).toFixed(1), wet: body.wet, water: +probes.h[8].toFixed(2), slam: +top.toFixed(1), sea: [Math.min(...hs).toFixed(2), Math.max(...hs).toFixed(2), 'sd ' + Math.sqrt(hs.reduce((a, b) => a + b * b, 0) / hs.length).toFixed(2)], ms: (performance.now() - t0) / 4 };
      if (frames === 5) renderer.setAnimationLoop(null);
    });
    return;
  }

  $('loading').hidden = true;
  let last = performance.now(), slow = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now(), raw = (now - last) / 1000, dt = Math.min(raw, 0.05);
    last = now;
    readKeys();
    stepSea(dt);
    placeProbes();
    probes.sample(time).catch((e) => console.error(e));
    stepBoat(dt);
    stepCamera(dt);
    sound.update(body, time);
    lens.render(dt, time);
    // hold frame rate by giving up pixels, never the sea
    if (raw < 0.2) { if (raw > 0.024) slow++; else if (slow > 0) slow -= 0.5; }
    if (slow > 50 && ratio > 0.75) { ratio = Math.max(ratio - 0.25, 0.75); slow = 0; resize(); }
  });
}

main().catch((e) => { console.error(e); fail('The sea could not start. Reload the page to try again.'); });
