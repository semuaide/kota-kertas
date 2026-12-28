// Procedural Web Audio: engine purr, paper drift swoosh, wooden chime, lo-fi chords.
export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  private engOsc: OscillatorNode[] = [];
  private engGain: GainNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new C();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startEngine();
      this.startDrift();
    } catch { this.ctx = null; }
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }
  private startEngine() {
    const c = this.ctx!;
    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = "lowpass"; this.engFilter.frequency.value = 420; this.engFilter.Q.value = 1.2;
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.engFilter.connect(this.engGain).connect(this.master!);
    const mk = (type: OscillatorType, f: number, g: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f;
      const gg = c.createGain(); gg.gain.value = g;
      o.connect(gg).connect(this.engFilter!); o.start();
      this.engOsc.push(o);
    };
    mk("sawtooth", 48, 0.35); mk("triangle", 96.6, 0.5); mk("sine", 24, 0.6);
    const lfo = c.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 11;
    const lfoG = c.createGain(); lfoG.gain.value = 0.018;
    lfo.connect(lfoG).connect(this.engGain.gain); lfo.start();
  }
  private startDrift() {
    const c = this.ctx!;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    this.driftFilter = c.createBiquadFilter(); this.driftFilter.type = "bandpass"; this.driftFilter.frequency.value = 1800; this.driftFilter.Q.value = 0.9;
    this.driftGain = c.createGain(); this.driftGain.gain.value = 0;
    src.connect(this.driftFilter).connect(this.driftGain).connect(this.master!); src.start();
  }
  engine(speed01: number, on: boolean) {
    if (!this.ctx || !this.engGain) return;
    const t = this.ctx.currentTime;
    const base = 42 + speed01 * 70;
    this.engOsc[0]?.frequency.setTargetAtTime(base, t, 0.08);
    this.engOsc[1]?.frequency.setTargetAtTime(base * 2.01, t, 0.08);
    this.engOsc[2]?.frequency.setTargetAtTime(base * 0.5, t, 0.08);
    this.engFilter!.frequency.setTargetAtTime(320 + speed01 * 900, t, 0.1);
    this.engGain.gain.setTargetAtTime(on ? 0.07 + speed01 * 0.05 : 0, t, 0.15);
  }
  drift(amount: number) {
    if (!this.ctx || !this.driftGain) return;
    const t = this.ctx.currentTime;
    this.driftGain.gain.setTargetAtTime(Math.min(0.16, amount * 0.16), t, 0.06);
    this.driftFilter!.frequency.setTargetAtTime(1200 + amount * 2200, t, 0.08);
  }
  private tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType = "sine", dest?: AudioNode) {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(dest || this.master!);
    o.start(start); o.stop(start + dur + 0.05);
  }
  // soft paper-box "thump" as the parcel lands on the doorstep
  private drop(t: number) {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.16);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.master!); o.start(t); o.stop(t + 0.25);
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.12, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(f).connect(ng).connect(this.master!); src.start(t); src.stop(t + 0.1);
  }
  // wooden chime: package delivered
  deliver() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.drop(t);
    const notes = [659.25, 783.99, 987.77, 1318.5];
    notes.forEach((f, i) => {
      this.tone(f, t + i * 0.085, 0.55, 0.16, "triangle");
      this.tone(f * 2.76, t + i * 0.085, 0.18, 0.04, "sine");
    });
  }
  // gentle lo-fi chord on combo
  combo(level: number) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1600; lp.connect(this.master!);
    const roots = [261.63, 293.66, 329.63, 349.23, 392.0];
    const r = roots[Math.min(level, roots.length - 1)];
    [1, 1.26, 1.5, 1.89].forEach((m, i) => this.tone(r * m, t + i * 0.03, 1.3, 0.07, "triangle", lp));
    this.tone(r / 2, t, 1.1, 0.08, "sine", lp);
  }
  boost() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.5;
    f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(3800, t + 0.45);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(f).connect(g).connect(this.master!); src.start(t); src.stop(t + 0.6);
  }
  tap() { if (this.ctx) this.tone(880, this.ctx.currentTime, 0.12, 0.06, "triangle"); }
  finish(win: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const seq = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 329.63];
    seq.forEach((f, i) => this.tone(f, t + i * 0.16, 0.9, 0.12, "triangle"));
  }
}
export const audio = new AudioEngine();
