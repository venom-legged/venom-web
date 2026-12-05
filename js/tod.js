// tod.js -- a slow day: the light warms at dawn, whitens by day, glows at dusk and cools at night.
// It only tints the scene's lights and background (never their strength), so every colourway keeps its own look.
import * as THREE from "three";

const KEYS = [                                                                   // t (0..1), light tint, background
  [0.00, [1.00, 0.74, 0.58], 0x2b1c1a],
  [0.20, [1.00, 1.00, 1.00], 0x26303c],
  [0.50, [1.00, 0.62, 0.50], 0x2a1a30],
  [0.75, [0.38, 0.48, 0.90], 0x070a14],
  [1.00, [1.00, 0.74, 0.58], 0x2b1c1a],
];
const CYCLE = 300;                                                               // seconds for a full day

export function createTimeOfDay({ stage }) {
  let t = 0.1, lights = [], rescan = 0;
  const tint = new THREE.Color(), bgA = new THREE.Color(), bgB = new THREE.Color(), bg = new THREE.Color(), hor = new THREE.Color();
  let active = false;
  function apply() {
    let i = 0; while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = (t - a[0]) / (b[0] - a[0]);
    tint.setRGB(a[1][0] + (b[1][0] - a[1][0]) * k, a[1][1] + (b[1][1] - a[1][1]) * k, a[1][2] + (b[1][2] - a[1][2]) * k);
    bgA.setHex(a[2]); bgB.setHex(b[2]); bg.copy(bgA).lerp(bgB, k);
    for (const l of lights) { l.userData.tod0 ||= l.color.clone(); l.color.copy(l.userData.tod0).multiply(tint); }
    hor.copy(bg); hor.r += tint.r * 0.2; hor.g += tint.g * 0.14; hor.b += tint.b * 0.12;
  }
  return {
    enable(v) {
      active = v; if (!v) { for (const l of lights) if (l.userData.tod0) l.color.copy(l.userData.tod0); }
    },
    update(dt) {
      if (!active) return false;
      t = (t + dt / CYCLE) % 1;
      if ((rescan -= dt) <= 0) { rescan = 2; lights = []; stage.scene.traverse((o) => { if (o.isLight && (o.isDirectionalLight || o.isHemisphereLight || o.isAmbientLight)) lights.push(o); }); }
      apply(); return false;
    },
    get top() { return bg; }, get hor() { return hor; },
    get clock() { const h = (5 + t * 24) % 24, hh = Math.floor(h), mm = Math.floor((h - hh) * 60); return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`; },
  };
}
