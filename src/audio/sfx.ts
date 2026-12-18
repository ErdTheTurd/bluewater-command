/** Procedural WebAudio SFX — distinct per branch. */

type BranchTone = 'sea' | 'air' | 'land' | 'ui';

export interface Sfx {
  resume(): void;
  setMuted(m: boolean): void;
  fire(branch: BranchTone): void;
  hit(): void;
  capture(): void;
  jump(): void;
  splash(): void;
  seeker(): void;
}

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let muted = false;

  const ensure = () => {
    if (!ctx) ctx = new AudioContext();
    return ctx;
  };

  const beep = (
    freq: number,
    dur: number,
    type: OscillatorType,
    gain = 0.04,
    freqEnd?: number,
  ) => {
    if (muted) return;
    const ac = ensure();
    const t0 = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g);
    g.connect(ac.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  };

  const noiseBurst = (dur: number, gain = 0.03) => {
    if (muted) return;
    const ac = ensure();
    const n = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, n, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 800;
    g.gain.value = gain;
    src.connect(f);
    f.connect(g);
    g.connect(ac.destination);
    src.start();
  };

  return {
    resume() {
      void ensure().resume();
    },
    setMuted(m) {
      muted = m;
    },
    fire(branch) {
      if (branch === 'sea') {
        noiseBurst(0.08, 0.045);
        beep(120, 0.12, 'square', 0.03, 60);
      } else if (branch === 'air') {
        beep(880, 0.06, 'sawtooth', 0.025, 420);
        beep(1400, 0.04, 'triangle', 0.015, 600);
      } else if (branch === 'land') {
        noiseBurst(0.05, 0.05);
        beep(90, 0.1, 'square', 0.035, 50);
      } else {
        beep(440, 0.05, 'triangle', 0.02);
      }
    },
    hit() {
      noiseBurst(0.1, 0.04);
      beep(180, 0.08, 'square', 0.025, 70);
    },
    capture() {
      beep(330, 0.08, 'triangle', 0.03);
      beep(495, 0.12, 'triangle', 0.025);
    },
    jump() {
      beep(520, 0.05, 'sine', 0.02, 780);
    },
    seeker() {
      // Launch thump, then a rising hiss as the motor lights.
      noiseBurst(0.22, 0.05);
      beep(240, 0.28, 'sawtooth', 0.022, 920);
      beep(1500, 0.05, 'square', 0.012, 1900);
    },
    splash() {
      noiseBurst(0.12, 0.025);
    },
  };
}
