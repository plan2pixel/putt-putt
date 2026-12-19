import { store } from "./store";

// Tiny synthesised sounds. Nothing plays until the player has tapped once.
let ac: AudioContext | null = null;
let muted = store.get("muted") === "1";

export function unlockAudio() {
  if (ac) { if (ac.state === "suspended") void ac.resume(); return; }
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ac = new Ctor();
  } catch { ac = null; }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; store.set("muted", m ? "1" : "0"); }

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.15, delay = 0, slideTo?: number) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  putt(power: number) { tone(180 + power * 220, 0.08, "triangle", 0.12); },
  bounce(v: number) { tone(500 + Math.random() * 120, 0.04, "sine", Math.min(0.08, v * 0.01)); },
  bumper() { tone(700, 0.1, "square", 0.06, 0, 1100); },
  splash() { tone(400, 0.35, "sawtooth", 0.05, 0, 80); },
  cup() { [660, 880, 1320].forEach((f, i) => tone(f, 0.14, "triangle", 0.1, i * 0.08)); },
  tick() { tone(660, 0.08, "square", 0.06); },
  over() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, "triangle", 0.12, i * 0.1)); },
};
