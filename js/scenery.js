// scenery.js -- the course's atmosphere and small touches: a horizon dome with a faint topographic grid, drifting dust in the light,
// soft contact shadows, dust puffs on loose ground, a flare when a sample is collected, and a camera that breathes with the robot.
import * as THREE from "three";
import { COURSE, LEGS } from "./playsim.js";
import { groundFx } from "./groundmesh.js";

const radial = (() => { let t; return () => t ||= (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.4, "rgba(255,255,255,.45)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const x = new THREE.CanvasTexture(c); x.colorSpace = THREE.SRGBColorSpace; return x; })(); })();

export function createScenery({ stage, sim, tod }) {
  const root = new THREE.Group(); root.visible = false; stage.scene.add(root);
  const cam = stage.camera, ctl = stage.controls;
  const fog = new THREE.Fog(0x2a1c1a, 260, 900);                                  // distance haze for every colourway: far things melt into the horizon

  // ---- horizon dome: a gradient with a glow at the horizon and a very faint latitude/longitude grid ----
  const domeU = { uTop: { value: new THREE.Color(0x26303c) }, uHor: { value: new THREE.Color(0x3a2a2a) }, uGrid: { value: new THREE.Color(0xff8a4a) } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({
    uniforms: domeU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: `varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uTop, uHor, uGrid; varying vec3 vD;
      float ln(float x, float w) { float aa = fwidth(x); w = max(w, aa); return smoothstep(0.5 - w, 0.5, abs(fract(x) - 0.5)); }
      void main() {
        float lat = asin(clamp(vD.z, -1.0, 1.0)), e = max(lat, 0.0) / 1.5708;
        vec3 c = mix(uHor, uTop, pow(e, 0.5));
        c = lat < 0.0 ? uHor * (1.0 - 0.45 * min(1.0, -lat * 3.0)) : c;
        c += uHor * 0.9 * exp(-pow(lat / 0.1, 2.0));                                   // glow low over the horizon
        float lon = atan(vD.y, vD.x);
        float g = max(ln(lat * 57.2958 / 7.5, 0.012), ln(lon * 57.2958 / 15.0, 0.01) * (1.0 - e));
        c = mix(c, uGrid, g * 0.0 * smoothstep(-0.02, 0.05, lat) * (1.0 - e * 0.8));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false; root.add(dome);

  // ---- drifting dust: world-fixed motes in the light, in a box that follows where the camera looks (GPU animated) ----
  const N = 520, BOX = [420, 420, 140], dp = new Float32Array(N * 3), ds = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { dp[i * 3] = Math.random() * BOX[0]; dp[i * 3 + 1] = Math.random() * BOX[1]; dp[i * 3 + 2] = Math.random() * BOX[2]; ds[i * 3] = 0.5 + Math.random() * 1.5; ds[i * 3 + 1] = Math.random() * 6.28; ds[i * 3 + 2] = 0.6 + Math.random() * 0.8; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(dp, 3)); dg.setAttribute("aS", new THREE.BufferAttribute(ds, 3));
  const du = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...BOX) }, uPx: { value: 400 }, uCol: { value: new THREE.Color(0xffc9a0) } };
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    uniforms: du, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uT, uPx; uniform vec3 uC, uBox; attribute vec3 aS; varying float vA;
      void main() { vec3 p = position; p.x += uT * aS.x * 1.4 + sin(uT * 0.3 + aS.y) * 6.0; p.y += cos(uT * 0.25 + aS.y) * 5.0; p.z += sin(uT * 0.4 + aS.y) * 4.0;
        vec3 o = uC - uBox * 0.5; vec3 w = o + mod(p - o, uBox); vec3 e = abs((w - uC) / uBox);
        vA = (1.0 - smoothstep(0.36, 0.5, e.x)) * (1.0 - smoothstep(0.36, 0.5, e.y)) * (1.0 - smoothstep(0.38, 0.5, e.z)) * (0.5 + 0.5 * sin(uT * 0.9 + aS.y * 3.0));
        vec4 mv = modelViewMatrix * vec4(w, 1.0); gl_PointSize = clamp(aS.z * uPx / max(1.0, -mv.z), 1.0, 5.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; void main() { float d = length(gl_PointCoord - 0.5); float a = vA * 0.5 * (1.0 - smoothstep(0.1, 0.5, d)); if (a < 0.01) discard; gl_FragColor = vec4(uCol * a, a); }`,
  }));
  dust.frustumCulled = false; root.add(dust);

  // ---- contact shadows under the feet and the body ----
  const shMat = new THREE.MeshBasicMaterial({ map: radial(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const shadows = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), shMat, 5); shadows.frustumCulled = false; shadows.renderOrder = 1; root.add(shadows);
  const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();

  // ---- puffs of dust on gravel and rocks, and a flare when a sample is collected ----
  const PN = 56, pp = new Float32Array(PN * 3), pc = new Float32Array(PN * 3), pv = new Float32Array(PN * 3), age = new Float32Array(PN).fill(9);
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pp, 3)); pg.setAttribute("color", new THREE.BufferAttribute(pc, 3));
  const puffs = new THREE.Points(pg, new THREE.PointsMaterial({ map: radial(), size: 3.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  puffs.frustumCulled = false; root.add(puffs); let pi = 0;
  const spawn = (x, y, z) => { for (let k = 0; k < 3; k++) { const i = pi++ % PN; pp[i * 3] = x; pp[i * 3 + 1] = y; pp[i * 3 + 2] = z; pv[i * 3] = (Math.random() - 0.5) * 9; pv[i * 3 + 1] = (Math.random() - 0.5) * 9; pv[i * 3 + 2] = 3 + Math.random() * 5; age[i] = 0; } };
  const flares = Array.from({ length: 3 }, () => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial(), color: 0xff8a4a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); sp.visible = false; sp.userData.t = 9; root.add(sp); return sp; });
  let fi = 0;
  const zoneAt = (x, y) => { for (const z of COURSE.zones) if (Math.hypot(x - z.x, y - z.y) < z.r) return z.id; return "ground"; };
  const prevSwing = {}; let lastInput = performance.now(), fovBase = cam.fov, pull = 1, clock = 0, on = false;
  for (const ev of ["pointerdown", "wheel", "keydown", "touchstart"]) addEventListener(ev, () => (lastInput = performance.now()), { passive: true });

  return {
    enable(v) { on = v; root.visible = v; stage.scene.fog = v ? fog : null; if (!v) { cam.fov = fovBase; cam.updateProjectionMatrix(); ctl.autoRotate = false; stage.ambientOnly = false; } },
    flare(x, y, z) { const s = flares[fi++ % flares.length]; s.position.set(x, y, z); s.userData.t = 0; s.visible = true; },
    update(dt) {
      if (!on) return;
      clock += dt;
      // light and colours follow the time of day
      domeU.uTop.value.copy(tod.top); domeU.uHor.value.copy(tod.hor); groundFx.uFadeCol.value.copy(tod.hor); du.uCol.value.copy(tod.hor).multiplyScalar(2.2).addScalar(0.15);
      fog.color.copy(tod.hor); dome.position.copy(cam.position);
      const c = ctl.target, px = stage.renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
      du.uT.value = clock; du.uC.value.set(c.x, c.y, c.z + 30); du.uPx.value = px * 0.7;
      // shadows
      const hp = (x, y) => sim.height(x, y) + 0.25;
      LEGS.forEach((n, i) => { const w = sim.legs[n].world; if (!w) return; m4.compose(v3.set(w[0], w[1], hp(w[0], w[1])), q0, s3.set(3.4, 3.4, 1)); shadows.setMatrixAt(i, m4); });
      m4.compose(v3.set(sim.x, sim.y, hp(sim.x, sim.y) + 0.05), q0, s3.set(17, 12, 1)); shadows.setMatrixAt(4, m4); shadows.instanceMatrix.needsUpdate = true;
      // dust puffs where a foot lands on loose ground
      for (const n of LEGS) { const sw = sim.legs[n].swing; if (prevSwing[n] && !sw && !sim.resting) { const w = sim.legs[n].world, z = zoneAt(w[0], w[1]); if (z === "gravel" || z === "rocks") spawn(w[0], w[1], w[2] + 0.5); } prevSwing[n] = sw; }
      for (let i = 0; i < PN; i++) { age[i] += dt; const a = Math.max(0, 1 - age[i] / 0.8), k = i * 3; pp[k] += pv[k] * dt; pp[k + 1] += pv[k + 1] * dt; pp[k + 2] += pv[k + 2] * dt; pv[k + 2] -= 6 * dt; const b = a * a * 0.35; pc[k] = b; pc[k + 1] = b * 0.85; pc[k + 2] = b * 0.7; }
      pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true;
      for (const s of flares) if (s.visible) { s.userData.t += dt; const t = s.userData.t / 0.5; if (t >= 1) { s.visible = false; continue; } s.scale.setScalar(10 + 55 * t); s.material.opacity = 0.9 * (1 - t) * (1 - t); }
      // camera: a little wider and further back while moving, and a slow orbit once idle
      const sp = Math.min(1, Math.abs(sim.vel) / 22), k = 1 - Math.exp(-dt * 2.5);
      const fov = fovBase + 6 * sp; if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * k; cam.updateProjectionMatrix(); }
      const f = 1 + 0.1 * sp, np = pull + (f - pull) * k, r = np / pull;
      if (Math.abs(r - 1) > 1e-4) { cam.position.sub(c).multiplyScalar(r).add(c); pull = np; }
      const idle = performance.now() - lastInput > 8000 && Math.abs(sim.vel) < 0.2 && !sim.cmd.v && !sim.cmd.w;
      ctl.autoRotate = idle; ctl.autoRotateSpeed = 0.5; stage.ambientOnly = idle;
    },
  };
}
