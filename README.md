# Night Boat

A rescue RIB you can drive at night on a real-time sea, in the browser. Needs WebGPU (current Chrome, Edge or Safari on a computer).

Play: https://night-boat.vercel.app

    npm install
    npm run dev      # http://localhost:5174

W S throttle, A D steer, drag to look, C view, L searchlight, M sound, R right the boat.

## Where things are

- `src/physics.js` boat handling (mass, thrust, buoyancy, drag). Check with `node tools/check-physics.mjs`
- `src/ocean/params.js` sea state (`local.scale` is wave height), moon position, colours
- `src/ocean/sky.js` night sky, `src/boat.js` boat and buoy models, `src/wake.js` wake, `src/lens.js` camera look, `src/sound.js` audio
- `tools/shot.mjs` scripted still, `tools/play.mjs` live run with real key presses and a frame-rate reading

## Credit

`src/ocean` is adapted from [Poseidon](https://github.com/owenyuwono/poseidon) by owenyuwono (MIT, licence kept in that folder). The boat, sky, physics, wake, spray, lens and sound are original.
