// course.js -- the obstacle course on the Play page: collect every coin. Timer + best time in the browser.
import * as THREE from "three";
import { COURSE } from "./playsim.js";
import { $ } from "./ui.js";
import { createSfx } from "./sfx.js?v=3";
import { createTimeOfDay } from "./tod.js?v=2";
import { createScenery } from "./scenery.js?v=3";

const KEY = "venomCourse6", SND = "venomCourseSound";
const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} };

function checker(w, h, n, a, b) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
  const s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < Math.ceil(h / s); j++) { g.fillStyle = (i + j) & 1 ? a : b; g.fillRect(i * s, j * s, s, s); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
}

export function createCourse({ stage, sim, getRate, onRestart, squadCheer = () => {}, robotNode = null }) {
  const N = COURSE.coins.length;
  const root = new THREE.Group(); root.visible = false; stage.scene.add(root);

  // ---- coins: two instanced meshes (rim + face), spinning and bobbing ----
  const rimG = new THREE.TorusGeometry(3.9, 0.7, 10, 32).rotateY(Math.PI / 2);
  const faceG = new THREE.OctahedronGeometry(2.1);
  const rimM = new THREE.MeshStandardMaterial({ color: 0xff6a22, emissive: 0xff4a00, emissiveIntensity: 0.9, metalness: 0.5, roughness: 0.35 });
  const faceM = new THREE.MeshStandardMaterial({ color: 0xffe3c8, emissive: 0xffa060, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.4 });
  const rims = new THREE.InstancedMesh(rimG, rimM, N), faces = new THREE.InstancedMesh(faceG, faceM, N);
  rims.frustumCulled = faces.frustumCulled = false; root.add(rims, faces);
  const base = COURSE.coins.map(([x, y]) => [x, y, sim.height(x, y)]);           // refreshed when the ground is rebuilt
  const got = new Array(N).fill(false), pop = new Array(N).fill(0), mag = new Array(N).fill(false), cur = COURSE.coins.map(() => [0, 0, 0]);
  let collected = 0;

  // beacons: a short faint light column over each coin, so a coin can be spotted from a distance
  const beamM = new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
  const beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.9, 2.4, 70, 10, 1, true).rotateX(Math.PI / 2), beamM, N);
  beams.frustumCulled = false; root.add(beams);
  // a small ring on the ground under each beacon, so it looks planted; it swells and brightens as you come near
  const ringG = new THREE.RingGeometry(4.6, 5.8, 40);
  const rings = COURSE.coins.map(() => { const r = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); r.renderOrder = 1; root.add(r); return r; });
  // ---- the arena: a glowing edge ring and a faint wall ----
  const R = COURSE.R;
  const ringPts = (cx, cy, r, n, lift) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; return new THREE.Vector3(x, y, sim.height(x, y) + lift); });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 12, 128, 1, true).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff6a22, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
  wall.position.z = 6; root.add(wall);
  // lakes: still water over the basins (the robot is kept out of them)
  const waterM = new THREE.MeshStandardMaterial({ color: 0x3f8fa6, emissive: 0x0f3a48, emissiveIntensity: 0.6, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.82, depthWrite: false });
  for (const l of COURSE.lakes) { const w = new THREE.Mesh(new THREE.CircleGeometry(l.r + 16, 56), waterM); w.position.set(l.x, l.y, COURSE.water); w.renderOrder = 1; root.add(w); }

  // ---- enemies: dark spiked drones that roam the level; touch one and the robot blows up ----
  const NE = 7, ER = 15;                                                         // count, touch distance (cm)
  const eMat = new THREE.MeshStandardMaterial({ color: 0x1c0d0f, emissive: 0x7a0a10, emissiveIntensity: 0.9, roughness: 0.5, metalness: 0.6, flatShading: true });
  const eG1 = new THREE.IcosahedronGeometry(6.5, 0), eG2 = new THREE.OctahedronGeometry(10.5, 0), eGc = new THREE.SphereGeometry(3, 10, 6), eGh = new THREE.RingGeometry(9, 11, 28);
  const eMc = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const eMh = new THREE.MeshBasicMaterial({ color: 0xff2a20, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const enemies = Array.from({ length: NE }, () => {                              // shared geometry and materials: 4 draws a drone
    const g = new THREE.Group(), s2 = new THREE.Mesh(eG2, eMat); s2.rotation.set(0.6, 0.4, 0.2);
    g.add(new THREE.Mesh(eG1, eMat), s2, new THREE.Mesh(eGc, eMc)); root.add(g);
    const h = new THREE.Mesh(eGh, eMh); root.add(h);
    return { g, h, x: 0, y: 0, tx: 0, ty: 0, ph: Math.random() * 6, sp: 0 };
  });
  const inLake = (x, y, m = 14) => COURSE.lakes.some((l) => Math.hypot(x - l.x, y - l.y) < l.r + m);
  const rndPt = () => { for (let k = 0; k < 40; k++) { const a = Math.random() * 6.283, r = 230 + Math.random() * (R - 310), x = Math.cos(a) * r, y = Math.sin(a) * r; if (!inLake(x, y)) return [x, y]; } return [200, 200]; };
  const spawnEnemies = () => enemies.forEach((e) => { e.off = false; [e.x, e.y] = rndPt(); [e.tx, e.ty] = rndPt(); });
  // explosion: a burst of hot spark streaks (additive lines: bright head, fading tail) that arc and fall
  const NP = 140, sparkPos = new Float32Array(NP * 6), sparkCol = new Float32Array(NP * 6), sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3)); sparkGeo.setAttribute("color", new THREE.BufferAttribute(sparkCol, 3));
  const debris = new THREE.LineSegments(sparkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  debris.frustumCulled = false; debris.visible = false; root.add(debris);
  const headPos = new Float32Array(NP * 3), headCol = new Float32Array(NP * 3), headGeo = new THREE.BufferGeometry();       // a glowing head on every streak
  headGeo.setAttribute("position", new THREE.BufferAttribute(headPos, 3)); headGeo.setAttribute("color", new THREE.BufferAttribute(headCol, 3));
  const heads = new THREE.Points(headGeo, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  heads.frustumCulled = false; heads.visible = false; root.add(heads);
  const pv = Array.from({ length: NP }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color() })), HOT = [0xffffff, 0xffe9a8, 0xffc24a, 0xff8a2a, 0xff5a1a];
  let boom = 0;
  function explode(hitE) {
    dead = true; boom = 1.5; robotNode && (robotNode.visible = false);
    for (let i = 0; i < NP; i++) {
      const d = pv[i], a = Math.random() * 6.283, el = Math.random() * 1.4 - 0.1, sp = 70 + Math.random() * 190 * (0.4 + Math.random());
      d.p.set(sim.x, sim.y, sim.z + 6); d.v.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(a) * Math.cos(el) * sp, Math.sin(el) * sp + 25); d.c.setHex(HOT[Math.floor(Math.random() * HOT.length)]);
    }
    debris.visible = heads.visible = true; hitE && (hitE.off = true); scn.flare(sim.x, sim.y, sim.z + 6); scn.flare(sim.x, sim.y, sim.z + 14); sfx.boom(); setTimeout(() => { if (dead) dead$.hidden = false; }, 1100); paint();
  }
  const place = () => {                                                         // after the ground is (re)built: sit coins and outlines on it
    base.forEach((b, i) => { b[2] = sim.height(b[0], b[1]); rings[i].position.set(b[0], b[1], b[2] + 0.4); });
  };   // after the ground is (re)built

  // ---- ui ----
  const dead$ = $("#course-dead"); $("#cd-again").addEventListener("click", () => onRestart());
  const clk = $("#c-clk"), bar = $("#course"), nEl = $("#c-n"), tEl = $("#c-t"), bEl = $("#c-b"), msg = $("#c-msg"), win = $("#course-win"), snd = $("#c-snd");
  $("#c-N").textContent = String(N);
  let dead = false, best = load().best || 0, on = false, state = "ready", time = 0, flash = 0, lockMsg = 0, sound = false;
  try { sound = localStorage.getItem(SND) !== "0"; } catch { sound = true; }
  const paintSnd = () => { snd.setAttribute("aria-pressed", String(sound)); snd.title = sound ? "Sound on" : "Sound off"; snd.classList.toggle("off", !sound); };
  paintSnd();
  snd.addEventListener("click", () => { sound = !sound; try { localStorage.setItem(SND, sound ? "1" : "0"); } catch {} paintSnd(); if (sound) sfx.coin(0); else sfx.mute(); });
  const paintBest = () => { bEl.textContent = best ? fmtT(best) : "–"; };
  const say = (t, s = 2.4) => { msg.textContent = t; msg.hidden = !t; lockMsg = s; };

  // ---- sound, time of day, the robot's reactions ----
  const sfx = createSfx({ sim, stage, isOn: () => sound });
  const tod = createTimeOfDay({ stage });
  const scn = createScenery({ stage, sim, tod });
  const blip = (i) => (i < 0 ? sfx.win() : sfx.coin(collected));
  let hopZ = 0, hopV = 0, cheer = 0;
  const hop = (v) => { hopV = Math.max(hopV, v); };
  addEventListener("blur", () => sfx.mute());
  document.addEventListener("visibilitychange", () => { if (document.hidden) sfx.mute(); });

  function paint() {
    nEl.textContent = String(collected); tEl.textContent = fmtT(time); paintBest();
    bar.classList.toggle("done", state === "done");
  }
  function reset() {
    cheer = 0; hopZ = hopV = 0; sim.hop = 0;
    dead = false; boom = 0; debris.visible = heads.visible = false; dead$.hidden = true; if (robotNode) robotNode.visible = true; spawnEnemies();
    got.fill(false); pop.fill(0); mag.fill(false); collected = 0; time = 0; state = "ready"; flash = 0;
    win.hidden = true; say("");
    place(); paint();
  }
  function finish() {
    state = "done"; const rec = !best || time < best; if (rec) { best = time; save({ best }); }
    $("#cw-t").textContent = fmtT(time); $("#cw-b").textContent = rec ? "New best!" : `Best ${fmtT(best)}`;
    $("#cw-b").classList.toggle("rec", rec);
    win.hidden = false; blip(-1); cheer = 3.2; squadCheer(3, 3.8); paint();
  }
  $("#c-restart").addEventListener("click", () => onRestart());
  $("#cw-again").addEventListener("click", () => onRestart());

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1);
  const BODY = 8, MAGNET = 42;                                                 // pick-up radius, and the distance at which coins start flying in (cm)
  let clock = 0;

  function tick(dt) {
    if (!on) return false;
    clock += dt;
    sfx.update(dt); tod.update(dt); scn.update(dt); clk.textContent = tod.clock;
    if (cheer > 0) { cheer -= dt; if (hopZ <= 0) hop(34); }
    hopV -= 140 * dt; hopZ += hopV * dt; if (hopZ < 0) { hopZ = 0; hopV = 0; } sim.hop = hopZ;
    const rr = Math.hypot(sim.x, sim.y), lim = R - 8;                           // keep the robot inside the arena
    if (rr > lim) { sim.x *= lim / rr; sim.y *= lim / rr; }
    for (const l of COURSE.lakes) {                                             // lakes are off limits: slide back to the shore
      const dx = sim.x - l.x, dy = sim.y - l.y, d = Math.hypot(dx, dy), lr = l.r + 8;
      if (d < lr) { const k = lr / Math.max(d, 0.01); sim.x = l.x + dx * k; sim.y = l.y + dy * k; }
    }
    // timer (simulated seconds) and rules
    if (state === "ready" && (Math.abs(sim.vel) > 0.4 || Math.hypot(sim.x, sim.y) > 3)) state = "running";
    if (state === "running" && !dead) time += dt * getRate();
    // enemies roam: wander between random points, and drift toward the robot when it comes close (never near the start)
    for (const e of enemies) {
      if (e.off) { e.g.visible = e.h.visible = false; continue; } e.g.visible = e.h.visible = true;
      e.ph += dt; let tx = e.tx, ty = e.ty, v = 20;
      const dr = Math.hypot(sim.x - e.x, sim.y - e.y);
      if (!dead && dr < 85 && Math.hypot(e.x, e.y) > 70 && Math.hypot(sim.x, sim.y) > 60) { tx = sim.x; ty = sim.y; v = 26; }
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d < 8) { [e.tx, e.ty] = rndPt(); } else { const nx = e.x + dx / d * v * dt, ny = e.y + dy / d * v * dt; if (inLake(nx, ny, 10)) { [e.tx, e.ty] = rndPt(); } else { e.x = nx; e.y = ny; } }
      const z = sim.height(e.x, e.y) + 9 + 1.5 * Math.sin(e.ph * 3);
      e.g.position.set(e.x, e.y, z); e.g.rotation.z += dt * 2.2; e.g.rotation.x = 0.25 * Math.sin(e.ph * 1.7); e.h.position.set(e.x, e.y, sim.height(e.x, e.y) + 0.5); e.h.scale.setScalar(1 + 0.15 * Math.sin(e.ph * 5));
      if (!dead && state !== "done" && Math.hypot(sim.x - e.x, sim.y - e.y) < ER && Math.abs(sim.z + 4 + (sim.hop || 0) - z) < 22) explode(e);
    }
    if (boom > 0) {
      boom -= dt; const life = Math.max(0, Math.min(1, boom / 0.9));
      for (let i = 0; i < NP; i++) {
        const d = pv[i]; d.v.z -= 150 * dt; d.v.multiplyScalar(1 - 1.6 * dt); d.p.addScaledVector(d.v, dt);
        const gz = sim.height(d.p.x, d.p.y) + 0.3; if (d.p.z < gz) { d.p.z = gz; d.v.z = Math.abs(d.v.z) * 0.25; d.v.x *= 0.6; d.v.y *= 0.6; }
        const o = i * 6, k = 0.07, b = life * (0.6 + 0.4 * Math.sin(clock * 40 + i));      // streak length follows velocity; flicker as they cool
        sparkPos[o] = d.p.x; sparkPos[o + 1] = d.p.y; sparkPos[o + 2] = d.p.z; sparkPos[o + 3] = d.p.x - d.v.x * k; sparkPos[o + 4] = d.p.y - d.v.y * k; sparkPos[o + 5] = d.p.z - d.v.z * k;
        sparkCol[o] = d.c.r * b * 1.6; sparkCol[o + 1] = d.c.g * b * 1.6 * (0.5 + 0.5 * life); sparkCol[o + 2] = d.c.b * b * 1.6 * life;
        headPos[i * 3] = d.p.x; headPos[i * 3 + 1] = d.p.y; headPos[i * 3 + 2] = d.p.z; headCol[i * 3] = d.c.r * b * 1.4; headCol[i * 3 + 1] = d.c.g * b * 1.2 * life; headCol[i * 3 + 2] = d.c.b * b * 0.7 * life * life; sparkCol[o + 3] = d.c.r * b * 0.1; sparkCol[o + 4] = d.c.g * b * 0.03; sparkCol[o + 5] = 0;
      }
      sparkGeo.attributes.position.needsUpdate = sparkGeo.attributes.color.needsUpdate = headGeo.attributes.position.needsUpdate = headGeo.attributes.color.needsUpdate = true; if (boom <= 0) debris.visible = heads.visible = false;
    }
    if (state !== "done" && !dead) {
      for (let i = 0; i < N; i++) {
        if (got[i]) continue; const b = base[i];
        if (!mag[i]) { if (Math.hypot(sim.x - b[0], sim.y - b[1]) < MAGNET && Math.abs(sim.z - b[2]) < 30) { mag[i] = true; cur[i][0] = b[0]; cur[i][1] = b[1]; cur[i][2] = b[2] + 9; } else continue; }
        const c = cur[i], k = 1 - Math.exp(-dt * 7), tz = sim.z + 2;                   // magnetised: fly to the body
        c[0] += (sim.x - c[0]) * k; c[1] += (sim.y - c[1]) * k; c[2] += (tz - c[2]) * k;
        if (Math.hypot(sim.x - c[0], sim.y - c[1], tz - c[2]) < BODY) { got[i] = true; pop[i] = 0.001; collected++; flash = 0.25; blip(i); hop(40); squadCheer(1, 1.9); scn.flare(sim.x, sim.y, sim.z + 4); say(`SAMPLE ${collected}/${N} · ${COURSE.coins[i][2]} · ${Math.round(b[2])} cm`, 3); }
      }
      if (collected === N) finish();
      if (lockMsg > 0) { lockMsg -= dt; if (lockMsg <= 0) say(""); }
      paint();
    }
    // coins
    for (let i = 0; i < N; i++) {
      const b = base[i];
      let s = 1;
      if (got[i]) { pop[i] += dt; s = pop[i] > 0.35 ? 0 : 1 + 1.6 * (pop[i] / 0.35); if (s) s *= 1 - (pop[i] / 0.35) ** 2; }
      const near = got[i] ? 0 : Math.max(0, 1 - Math.hypot(sim.x - b[0], sim.y - b[1]) / 110), rg = rings[i];
      rg.visible = !got[i]; rg.scale.setScalar(1 + 0.12 * Math.sin(clock * 3 + i) + near * 0.7); rg.material.opacity = 0.22 + 0.7 * near * near;
      const c = cur[i]; if (!mag[i]) { c[0] = b[0]; c[1] = b[1]; c[2] = b[2] + 9 + 1.2 * Math.sin(clock * 2.4 + i); }
      const z = c[2] + (got[i] ? pop[i] * 10 : 0);
      q.setFromAxisAngle(zAxis, clock * 3.2 + i * 0.6); p.set(c[0], c[1], z); sc.set(s, s, s);
      m.compose(p, q, sc); rims.setMatrixAt(i, m); faces.setMatrixAt(i, m);
      p.z = b[2] + 35; sc.set(got[i] ? 0 : 1, got[i] ? 0 : 1, 1); p.x = b[0]; p.y = b[1]; m.compose(p, q.identity(), sc); beams.setMatrixAt(i, m);
    }
    rims.instanceMatrix.needsUpdate = faces.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
    return true;
  }

  stage.tickers.push(tick);
  return {
    N,
    enable(v) { on = v; tod.enable(v); scn.enable(v); root.visible = v; bar.hidden = !v; if (!v) win.hidden = true; if (v) reset(); stage.invalidate(); },
    reset, place,
    get active() { return on; },
    get dead() { return dead; }, get enemies() { return enemies; },
    get cheering() { return cheer > 0; },
  };
}
