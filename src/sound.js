// Everything synthesised: outboard, wash, wind, hull slaps. Starts on first input.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; }

  start() {
    if (this.ctx) return;
    const A = (this.ctx = new AudioContext());
    this.master = A.createGain(); this.master.gain.value = 0;
    const comp = A.createDynamicsCompressor();
    this.master.connect(comp).connect(A.destination);

    const len = A.sampleRate * 4;
    const noise = A.createBuffer(1, len, A.sampleRate);
    const d = noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.12; d[i] = b * 1.6 + (Math.random() * 2 - 1) * 0.25; }
    this.noise = noise;
    const bed = (type, freq, q) => {
      const s = A.createBufferSource(); s.buffer = noise; s.loop = true; s.loopStart = Math.random();
      const f = A.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = A.createGain(); g.gain.value = 0;
      s.connect(f).connect(g).connect(this.master); s.start();
      return { f, g };
    };
    this.sea = bed('lowpass', 420, 0.3);
    this.wind = bed('bandpass', 620, 0.8);
    this.wash = bed('bandpass', 1500, 0.4);

    this.eng = A.createGain(); this.eng.gain.value = 0;
    this.engF = A.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 400; this.engF.Q.value = 1.2;
    this.osc = [1, 0.5, 2.01, 3.02].map((m, i) => {
      const o = A.createOscillator(); o.type = i === 1 ? 'square' : 'sawtooth';
      const g = A.createGain(); g.gain.value = [0.5, 0.35, 0.22, 0.1][i];
      o.connect(g).connect(this.engF); o.start();
      return { o, m };
    });
    this.engF.connect(this.eng).connect(this.master);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, A.currentTime, 0.8);
  }

  toggle() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.1);
    return this.muted;
  }

  slam(v) {
    if (!this.ctx) return;
    const A = this.ctx, t = A.currentTime;
    const s = A.createBufferSource(); s.buffer = this.noise;
    const f = A.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900 + v * 260, t); f.frequency.exponentialRampToValueAtTime(110, t + 0.5);
    const g = A.createGain();
    g.gain.setValueAtTime(Math.min(v * 0.16, 0.9), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 3, 0.9);
  }

  update(body, t) {
    if (!this.ctx) return;
    const n = this.ctx.currentTime, set = (p, v, k = 0.08) => p.setTargetAtTime(v, n, k);
    const th = Math.abs(body.throttle), sp = Math.min(Math.abs(body.speed) / 13, 1);
    const rpm = 34 + th * 78 + sp * 26 + (1 - body.propWet) * th * 55; // races when the prop comes out
    for (const { o, m } of this.osc) set(o.frequency, rpm * m * (1 + Math.sin(t * 23 + m) * 0.006), 0.05);
    set(this.engF.frequency, 240 + th * 1150 + (1 - body.propWet) * 500);
    set(this.eng.gain, 0.10 + th * 0.17);
    set(this.sea.g.gain, 0.30 + Math.sin(t * 0.55) * 0.07, 0.3);
    set(this.wind.g.gain, 0.05 + sp * 0.16 + Math.sin(t * 0.31) * 0.02, 0.3);
    set(this.wind.f.frequency, 480 + sp * 420 + Math.sin(t * 0.7) * 90, 0.3);
    set(this.wash.g.gain, sp * 0.24 * body.wet, 0.12);
  }
}
