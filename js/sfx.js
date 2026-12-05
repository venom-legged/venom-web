// sfx.js -- soft, synthesised sound for the course: a data-beacon ping per sample and a short flourish at the end. Quiet by design; silent unless the page is in front.
import { COURSE } from "./playsim.js";

export function createSfx({ sim, stage, isOn }) {
  let ac = null, master = null, noiseBuf = null;
  const live = () => isOn() && !document.hidden && document.hasFocus() && stage.visible;
  function ctx() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  function tone(f, t0, dur, gain, type = "sine", f2 = 0) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function burst(freq, q, dur, gain, t0) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(master); s.start(t0, Math.random() * 0.05, dur + 0.02);
  }
  return {
    update() {},                                                                 // no hum and no footfalls: only the sample pings and the flourish
    coin(n) { if (!live()) return; ctx(); const t = ac.currentTime, f = 880 * Math.pow(1.0595, n * 2); tone(f, t, 0.22, 0.03); tone(f * 1.5, t + 0.07, 0.3, 0.022); burst(6000, 3, 0.04, 0.012, t); },
    win() { if (!live()) return; ctx(); const t = ac.currentTime; [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, t + k * 0.1, 0.5, 0.035)); },
    boom() { if (!live()) return; ctx(); const t = ac.currentTime; burst(500, 0.7, 0.55, 0.12, t); burst(160, 0.8, 0.7, 0.14, t); tone(90, t, 0.6, 0.08, "sine", 35); },
    mute() { if (ac && ac.state === "running") ac.suspend(); },
  };
}
