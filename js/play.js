// play.js -- the playground: renders playsim.js (a kinematic fake sim) with the page's robot rig.
import * as THREE from "three";
import { C } from "./constants.js";
import { loadModel, buildRobot, makeStage, lineObj, setLine } from "./rig.js";
import { createSim, GAITS, LEGS } from "./playsim.js";
import { makeGround } from "./groundmesh.js";
import { createCourse } from "./course.js?v=29";
import { $, bindRange, fit, setText, fmt } from "./ui.js";


export async function init() {
  try { localStorage.setItem("venomPlayed", "1"); } catch {}
  const el = $("#play-stage");
  const T = await loadModel();
  const sim = createSim();
  const stage = makeStage(el, { camPos: [-75, -85, 55], target: [0, 0, 10], size: 400, radius: 42, maxPR: 1.5 });
  stage.grid.visible = false; stage.throttleAmbient = true;
  Object.assign(stage.controls, { minDistance: 40, maxDistance: 230, maxPolarAngle: Math.PI * 0.47 });      // keep the camera close enough to read the scene, and above the ground
  const robot = buildRobot(T, LEGS);
  stage.scene.add(robot.root);
  const footMats = {};
  LEGS.forEach((n) => { const f = robot.legs[n].foot; f.material = f.material.clone(); footMats[n] = f.material; });

  const buildGround = makeGround(sim, stage, { x0: -730, x1: 730, y0: -730, y1: 730, cell: 5 });

  // ---- body path trail ----
  const TR = 400, trail = lineObj(TR, 0xff6a22, { opacity: 0.7 }); stage.scene.add(trail);
  let trailPts = []; trail.visible = false;                  // no path line on the course

  // ---- input: keys and the on-screen pad share one set ----
  const down = new Set();
  const press = (k, on) => { on ? down.add(k) : down.delete(k); document.querySelector(`.drive [data-key=${k}]`)?.classList.toggle("on", on); if (on) $("#play-hint").classList.add("gone"); };
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type === "text") return;
    const k = e.key.toLowerCase();
    if ("wasdqe".includes(k) && k.length === 1) { press(k, true); e.preventDefault(); }
    else if (k === " ") { down.clear(); document.querySelectorAll(".drive .on").forEach((b) => b.classList.remove("on")); e.preventDefault(); }
  });
  addEventListener("keyup", (e) => { const k = e.key.toLowerCase(); if ("wasdqe".includes(k) && k.length === 1) press(k, false); });
  addEventListener("blur", () => [...down].forEach((k) => press(k, false)));
  document.querySelectorAll(".drive button").forEach((b) => {
    const k = b.dataset.key;
    b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); press(k, true); e.preventDefault(); });
    b.addEventListener("pointerup", () => press(k, false)); b.addEventListener("pointercancel", () => press(k, false));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  });
  el.addEventListener("pointerdown", () => el.focus({ preventScroll: true }));

  // ---- obstacle course ----
  const hintEl = $("#play-hint");
  const restart = () => { sim.reset(); trailPts = []; sync(true); camSnap = true; course.reset(); el.focus({ preventScroll: true }); };
  const course = createCourse({ stage, sim, getRate: () => rate, onRestart: restart, robotNode: robot.root, squadCheer: (n, s) => (window.__pets || []).forEach((q, k) => setTimeout(() => q.cheer?.(s), k * 120)) });
  // the mini venoms roam the page around the game screen (never over it) and celebrate each pickup
  const area = () => { const a = $("#play-stage").getBoundingClientRect(), b = document.querySelector(".play-ctl")?.getBoundingClientRect() || a; return { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: a.top, bottom: Math.max(a.bottom, b.bottom) }; };
  import("./pet.js?v=149").then((m) => m.initPet({ avoid: area })).catch((e) => console.error("pet", e));

  // ---- wider view (like a video player's theatre mode; not fullscreen) ----
  const layout = document.querySelector(".play-layout"), wideBtn = $("#wide");
  const setWide = (on, keep) => {
    layout.classList.toggle("wide", on); wideBtn.setAttribute("aria-pressed", String(on)); wideBtn.title = on ? "Narrower view" : "Wider view";
    if (!keep) try { localStorage.setItem("venomWide", on ? "1" : "0"); } catch {}
    stage.invalidate(); if (on) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  wideBtn.addEventListener("click", () => setWide(!layout.classList.contains("wide")));
  let wasWide = false; try { wasWide = localStorage.getItem("venomWide") === "1"; } catch {}
  if (wasWide) setWide(true, true);

  // ---- controls ----
  const setTerrain = (kind) => {
    sim.setTerrain(kind, 0);
    $("#tall").checked = true; sim.tall = true;
    sim.reset(); trailPts = []; buildGround(); sync(true);
    course.enable(true);
    hintEl.innerHTML = `Find all ${course.N} samples · click here, <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> to drive`;
  };
  const rate = 2.5;                                       // fixed simulation speed
  document.querySelectorAll("input[name=gait]").forEach((r) => r.addEventListener("change", () => { if (r.checked) { sim.setGait(r.value); sync(true); } }));
  let settle = 0;                                       // keep stepping for a moment after a body setting changes, so a resting robot follows
  $("#lvl").addEventListener("change", (e) => { sim.level = e.target.checked; settle = 2; });
  $("#tall").addEventListener("change", (e) => { sim.tall = e.target.checked; settle = 2; });
  $("#reset").addEventListener("click", restart);

  // ---- gait diagram: swing windows over one cycle, with the playhead ----
  const diag = $("#play-gaitdiag");
  function drawDiag() {
    const { w, h, ctx } = fit(diag); ctx.clearRect(0, 0, w, h);
    const g = GAITS[sim.gait], sw = 1 - g.duty, pad = 22, rh = (h - 6) / 4;
    ctx.font = "10px system-ui, sans-serif"; ctx.textBaseline = "middle";
    LEGS.forEach((n, i) => {
      const y = 3 + i * rh;
      ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(pad, y + 2, w - pad - 4, rh - 4);
      ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.fillText(n, 4, y + rh / 2);
      const live = sim.legs[n].swing;
      ctx.fillStyle = live ? "#ff6a22" : "rgba(255,106,34,0.45)";
      const o = g.off[n], bw = w - pad - 4;
      const seg = (a, b) => ctx.fillRect(pad + a * bw, y + 2, (b - a) * bw, rh - 4);
      if (o + sw <= 1) seg(o, o + sw); else { seg(o, 1); seg(0, o + sw - 1); }
    });
    if (!sim.resting) { const x = pad + (sim.phase % 1) * (w - pad - 4); ctx.fillStyle = "#fff"; ctx.fillRect(x - 1, 0, 2, h); }
  }

  // ---- HUD ----
  const H = { gait: $("#h-gait"), speed: $("#h-speed"), head: $("#h-head"), pitch: $("#h-pitch"), roll: $("#h-roll"), down: $("#h-down") };
  const warn = $("#play-warn");
  let lastWarn = 0;
  function hud() {
    setText(H.gait, sim.gait === "creep" ? "Creep" : "Trot");
    setText(H.speed, fmt(Math.abs(sim.vel), 1));
    setText(H.head, fmt(((sim.yaw * 180 / Math.PI) % 360 + 540) % 360 - 180, 0));
    setText(H.pitch, fmt(sim.pitch * 180 / Math.PI, 0)); setText(H.roll, fmt(sim.roll * 180 / Math.PI, 0));
    setText(H.down, String(sim.feetDown()));
    const bad = LEGS.filter((n) => !sim.reach[n]);
    if (bad.length) lastWarn = performance.now();
    const show = performance.now() - lastWarn < 600 && lastWarn > 0;
    warn.hidden = !show; if (show) setText(warn, `Leg ${bad.join(", ") || "…"} at its joint limit`);
  }

  // ---- frame ----
  const m4 = new THREE.Matrix4(), tgt = new THREE.Vector3(), prevT = new THREE.Vector3();
  let camSnap = true;
  function sync(force) {
    robot.root.position.set(sim.x, sim.y, sim.z + (sim.hop || 0));
    const R = sim.R; m4.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
    robot.root.quaternion.setFromRotationMatrix(m4);
    LEGS.forEach((n) => { robot.setAngles(n, ...sim.angles[n], true); footMats[n].color.setHex(sim.reach[n] ? 0x1b1714 : 0xff3b3b); });
    tgt.set(sim.x, sim.y, sim.z + 6);                                           // look at the body itself, so it stays centred on hills
    if (camSnap || force) { stage.camera.position.add(tgt.clone().sub(stage.controls.target)); stage.controls.target.copy(tgt); camSnap = false; }
    else { prevT.copy(stage.controls.target); stage.controls.target.lerp(tgt, 0.3); stage.camera.position.add(stage.controls.target.clone().sub(prevT)); }
    const cp = stage.camera.position, floor = sim.height(cp.x, cp.y) + 14; if (cp.z < floor) cp.z += (floor - cp.z) * 0.5;   // never dip into the hillside
    const last = trailPts[trailPts.length - 1];
    if (!last || Math.hypot(last[0] - sim.x, last[1] - sim.y) > 2) { trailPts.push([sim.x, sim.y, sim.height(sim.x, sim.y) + 0.3]); if (trailPts.length > TR) trailPts.shift(); setLine(trail, trailPts.length > 1 ? trailPts : [[0, 0, 0], [0, 0, 0]]); }
    hud(); drawDiag(); stage.invalidate();
  }

  stage.animate = (dt) => {
    const v = (down.has("w") ? 1 : 0) - (down.has("s") ? 1 : 0), w = (down.has("a") || down.has("q") ? 1 : 0) - (down.has("d") || down.has("e") ? 1 : 0);
    sim.cmd.v = course.dead || course.cheering ? 0 : v; sim.cmd.w = course.dead ? 0 : course.cheering ? 1 : w;
    settle = Math.max(0, settle - dt);
    const busy = course.cheering || sim.hop > 0 || !sim.resting || Math.abs(sim.vel) > 0.01 || Math.abs(sim.wel) > 0.001 || v || w || settle > 0;
    if (!busy) return false;
    let t = Math.min(dt, 0.05) * rate;
    while (t > 1e-6) { const d = Math.min(t, 1 / 90); sim.step(d); t -= d; }
    sync(false);
    return true;
  };

  // ---- colourways: loaded on first use, so the default page stays light ----
  let skins = null, want = "stock";
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const setSkin = async (id) => {
    want = id;
    const need = id !== "stock" && !(skins && skins.isBuilt(id));
    if (need) { el.classList.add("loading"); await frame(); await frame(); }          // let the spinner paint before the (blocking) build
    try {
      if (id !== "stock" && !skins) { const m = await import("./venomskins.js?v=8"); skins ||= m.createSkins({ stage, robot, T, sim }); }
      skins?.apply(want);
    } catch (e) { console.error(e); }
    finally { if (want === id || !(skins && !skins.isBuilt(want))) el.classList.remove("loading"); }
  };
  document.querySelectorAll("input[name=venom]").forEach((r) => r.addEventListener("change", () => { if (r.checked) setSkin(r.value); }));
  stage.tickers.push((dt) => (skins ? skins.update(dt) : false));

  sim.setGait("trot");
  setTerrain("course");
  setSkin(document.querySelector("input[name=venom]:checked").value);                       // the picked (default) colourway
  new ResizeObserver(() => drawDiag()).observe(diag);
  window.__play = { sim, stage, robot, T, course };
}
