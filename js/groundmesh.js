// groundmesh.js -- the displaced, height-shaded ground grid shared by the play page and the terrain page.
import * as THREE from "three";
import { COURSE, fbm } from "./playsim.js";


const LOW = new THREE.Color(0x9aa3ad), HIGH = new THREE.Color(0xff9a50), tmp = new THREE.Color(), tint = new THREE.Color(), C_LOW = new THREE.Color(0x3a424d), C_HIGH = new THREE.Color(0x8b6a50);

/** Shared uniforms for the course ground: contour lines, a faint pattern per area, and a distance fade into the horizon colour. */
export const groundFx = {
  uOn: { value: 0 }, uGain: { value: 1 }, uCap: { value: 0 },          // uGain, uCap: set by a colourway's lighting (venomskins.js)
  uFadeCol: { value: new THREE.Color(0x2a1c1a) }, uFadeNear: { value: 260 }, uFadeFar: { value: 900 },
  uZ: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uZC: { value: Array.from({ length: 8 }, () => new THREE.Color()) },
};
const STOPS = [[-40, 0x34503f], [-5, 0x4a6b4a], [20, 0x5d7050], [42, 0x7d7a6c], [62, 0xa9acae], [80, 0xeef2f6]].map(([h, c]) => [h, new THREE.Color(c)]);
const ROCK = new THREE.Color(0x6a676b), L = [-0.5, -0.35, 0.8];
const PAT = { steps: 1, gravel: 0, bumps: 2, blocks: 3, hill: 4, ripple: 5, rocks: 6, cone: 4 };
COURSE.zones.forEach((z, i) => { groundFx.uZ.value[i].set(z.x, z.y, z.r, PAT[z.id] ?? 0); groundFx.uZC.value[i].set(z.c); });

const GLSL_PARS = `
varying vec3 vWPos; uniform float uOn, uGain, uCap, uFadeNear, uFadeFar; uniform vec3 uFadeCol; uniform vec4 uZ[8]; uniform vec3 uZC[8];
float ln(float x, float w) { float aa = fwidth(x); w = max(w, aa); return smoothstep(0.5 - w, 0.5, abs(fract(x) - 0.5)); }
float hexd(vec2 p) { const vec2 s = vec2(1.0, 1.7320508); vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5; vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
  vec2 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw; return max(dot(abs(q), vec2(0.5, 0.8660254)), abs(q).x); }
`;
const GLSL_MAIN = `
if (uOn > 0.5) {
  vec3 col = gl_FragColor.rgb;
  float dist = length(vViewPosition);
  vec3 fade = linearToOutputTexel(vec4(uFadeCol, 1.0)).rgb;
  gl_FragColor.rgb = mix(col, fade, smoothstep(uFadeNear, uFadeFar, dist));
}
// a colourway relights the scene and adds bloom: keep the ground as bright as under the stock lights, and below the bloom threshold
gl_FragColor.rgb *= uGain;
if (uCap > 0.0) { vec3 k = vec3(uCap * 0.6), o = max(gl_FragColor.rgb - k, 0.0); gl_FragColor.rgb = min(gl_FragColor.rgb, k) + (uCap - k) * (1.0 - exp(-o / (uCap - k))); }   // soft shoulder: shading survives, never above uCap
`;

export function makeGround(sim, stage, { x0 = -260, x1 = 760, y0 = -300, y1 = 300, cell = 2.5 } = {}) {
  const X0 = x0, X1 = x1, Y0 = y0, Y1 = y1, CELL = cell;
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  g.fillStyle = "#3b3631"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#4a443e"; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  tex.repeat.set((X1 - X0) / 40, (Y1 - Y0) / 40);                       // 20 cm squares
  const geo = new THREE.PlaneGeometry(X1 - X0, Y1 - Y0, Math.round((X1 - X0) / CELL), Math.round((Y1 - Y0) / CELL));
  geo.translate((X0 + X1) / 2, (Y0 + Y1) / 2, 0);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, flatShading: true, vertexColors: true }));
  ground.material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundFx);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWPos;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + GLSL_PARS.replace("varying vec3 vWPos;", "varying vec3 vWPos;")).replace("#include <dithering_fragment>", GLSL_MAIN + "\n#include <dithering_fragment>");
  };
  ground.frustumCulled = false; stage.scene.add(ground);
  const rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(X1 - X0, Y1 - Y0)), new THREE.LineBasicMaterial({ color: 0xff6a22, transparent: true, opacity: 0.35 }));
  rim.position.set((X0 + X1) / 2, (Y0 + Y1) / 2, 0.05); stage.scene.add(rim);
  /** Rebuild heights and the height shading (cool low, warm high, alternating contour bands) for sim.terrain / sim.tParam. */
  build.nodes = [ground, rim];                                       // so a page can swap in its own ground
  return build;
  function build() {
    const p = geo.attributes.position, col = geo.attributes.color, kind = sim.terrain, prm = sim.tParam;
    const band = kind === "slope" ? 5 : kind === "stairs" ? prm : kind === "hill" ? 3 : 1.5;
    const top = kind === "slope" ? Math.tan(prm * Math.PI / 180) * 170 : kind === "stairs" ? prm * 8 : kind === "hill" ? 40 : Math.max(prm, 1);
    groundFx.uOn.value = kind === "course" ? 1 : 0;
    const wantMap = kind === "course" ? null : tex; if (ground.material.map !== wantMap) { ground.material.map = wantMap; ground.material.needsUpdate = true; }
    const n = p.count, nx = Math.round((X1 - X0) / CELL) + 1, hs = new Float32Array(n);
    for (let i = 0; i < n; i++) { hs[i] = sim.height(p.getX(i), p.getY(i)); p.setZ(i, hs[i]); }
    if (kind === "course") { paintCourse(p, col, hs, nx); }
    else for (let i = 0; i < n; i++) {
      const h = hs[i];
      if (kind === "flat") { col.setXYZ(i, 1, 1, 1); continue; }
      tmp.copy(LOW).lerp(HIGH, Math.min(1, Math.max(0, h / top)));
      const k = 0.6 + 0.4 * ((Math.floor((h + 1e-3) / band)) & 1);
      col.setXYZ(i, tmp.r * k * 1.7, tmp.g * k * 1.7, tmp.b * k * 1.7);
    }
    p.needsUpdate = true; col.needsUpdate = true; geo.computeVertexNormals(); stage.invalidate();
  }

  // the course's colours: land tones by height (valley green, plains, earth, rock, pale peaks), noise patches, grey rock on steep faces,
  // each area's own colour blended in over a wide, ragged edge, and sun/shade from the slope
  function paintCourse(p, col, hs, nx) {
    const n = p.count, ny = n / nx, H = (i, dx, dy) => { const ix = Math.min(nx - 1, Math.max(0, (i % nx) + dx)), iy = Math.min(ny - 1, Math.max(0, Math.floor(i / nx) + dy)); return hs[iy * nx + ix]; };
    for (let i = 0; i < n; i++) {
      const x = p.getX(i), y = p.getY(i), h = hs[i];
      // PlaneGeometry rows run from +y down to -y, so a step in the row index is a step in -y
      const gx = (H(i, 1, 0) - H(i, -1, 0)) / (2 * CELL), gy = (H(i, 0, -1) - H(i, 0, 1)) / (2 * CELL), inv = 1 / Math.hypot(gx, gy, 1), slope = Math.hypot(gx, gy);
      const lap = (H(i, 1, 0) + H(i, -1, 0) + H(i, 0, 1) + H(i, 0, -1) - 4 * h) / (CELL * CELL);
      let a = 0; while (a < STOPS.length - 2 && h > STOPS[a + 1][0]) a++;
      const t = Math.min(1, Math.max(0, (h - STOPS[a][0]) / (STOPS[a + 1][0] - STOPS[a][0])));
      tmp.copy(STOPS[a][1]).lerp(STOPS[a + 1][1], t * t * (3 - 2 * t));
      const patch = fbm(x / 55, y / 55, 101, 3);                                                   // soft colour patches
      tmp.multiplyScalar(0.93 + 0.14 * patch);
      tmp.lerp(ROCK, Math.min(0.6, Math.max(0, (slope - 0.45) / 0.9)) * (h > 70 ? 0.5 : 1));                           // steep ground shows rock
      const warp = 16 * (fbm(x / 38, y / 38, 71, 1) - 0.5);
      for (const z of COURSE.zones) {
        const d = Math.hypot(x - z.x, y - z.y) + warp; if (d >= z.r) continue;
        const w = 1 - Math.min(1, Math.max(0, (d - (z.r - 40)) / 40)); tint.set(z.c); tmp.lerp(tint, 0.1 * w * w * (3 - 2 * w));
      }
      for (const l of COURSE.lakes) {                                                              // wet, dark bed and a pale sandy rim
        const d = Math.hypot(x - l.x, y - l.y);
        if (d < l.r + 24) { tint.set(h < COURSE.water ? 0x2b4d52 : 0x9a9275); tmp.lerp(tint, h < COURSE.water ? 0.85 : 0.7 * (1 - (d - l.r) / 24 > 0 ? 1 - Math.max(0, (d - l.r)) / 24 : 0)); }
      }
      const lam = Math.max(0, (-gx * L[0] - gy * L[1] + L[2]) * inv);
      const k = (0.5 + 0.75 * lam) * (1 + Math.max(-0.2, Math.min(0.35, -lap * 3.5))) * (0.95 + 0.1 * fbm(x / 6, y / 6, 111, 2));
      col.setXYZ(i, tmp.r * k * 1.15, tmp.g * k * 1.15, tmp.b * k * 1.15);
    }
  }
}
