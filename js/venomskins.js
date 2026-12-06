// venomskins.js -- optional colourways for the Play page. Loaded on demand; swaps the rig's materials and hangs extra detail on the robot.
import * as THREE from "three";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { toCreasedNormals, mergeGeometries } from "../vendor/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "../vendor/addons/environments/RoomEnvironment.js";
import { C } from "./constants.js";
import { LEGS } from "./playsim.js";
import { groundFx } from "./groundmesh.js";

const M = C.model;
// ---------------------------------------------------------------- part classes (from the CAD colours)
function classify(c) {
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (c.g > 0.7 && c.r < 0.3 && c.b < 0.4) return "pcb";
  if (c.r > 0.7 && c.g < 0.25) return "red";
  if (lum < 0.05) return "dark";
  if (c.r > c.b * 1.2 && lum < 0.1) return "brown";
  if (lum < 0.5) return "darkmetal";
  if (lum < 0.78) return "metal";
  return "white";
}

// ---------------------------------------------------------------- shader helpers
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

/** MeshPhysicalMaterial with a snippet injected into the fragment shader. `vSP` is the position in the robot's own frame. */
function patched(params, frag, uniforms, key) {
  const m = new THREE.MeshPhysicalMaterial({ flatShading: true, ...params });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform mat4 uRootInv;\nvarying vec3 vSP;\nvarying vec3 vLP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSP = (uRootInv * modelMatrix * vec4(position, 1.0)).xyz;\nvLP = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uSurge;\nvarying vec3 vSP;\nvarying vec3 vLP;\n" + NOISE)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + frag.emissive)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + (frag.color || ""));
  };
  m.customProgramCacheKey = () => key;
  return m;
}


// ---------------------------------------------------------------- imperfections
// Real surfaces are never mirror-perfect: smudges, orange-peel, fine scratches and slightly wobbly clearcoat.
// Everything is driven by the part's local position (stable on the part as it moves), since the CAD has no UVs.
function imperfect(m, amt) {
  if (!amt || m.userData.imp) return m;
  m.userData.imp = true;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.() ?? "";
  const A = amt.toFixed(3);
  const rough = /* glsl */ `
    {
      float low = snoise(vLP * 0.35 + 11.0);
      float mid = snoise(vLP * 1.7);
      float fine = snoise(vLP * 9.0);
      float sc = abs(sin(dot(vLP, normalize(vec3(0.8, 0.5, 0.3))) * 38.0 + snoise(vLP * 0.9) * 5.0));
      float scratch = (1.0 - smoothstep(0.0, 0.07, sc)) * smoothstep(0.05, 0.5, snoise(vLP * 0.6 + 3.0));
      float imp = ${A} * (0.4 * smoothstep(0.0, 0.8, low) + 0.08 * mid + 0.04 * fine) + scratch * ${A} * 3.0;
      material.roughness = clamp(material.roughness + imp, 0.04, 1.0);
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = clamp(material.clearcoatRoughness + imp * 1.3, 0.0, 1.0);
      #endif
    }`;
  const wobT = (k, T) => `normalize(mat3(viewMatrix) * vec3(snoise(vLP * ${k} + ${T}), snoise(vLP * ${k} + 5.0 + ${T}), snoise(vLP * ${k} + 9.0 - ${T})))`;
  m.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    if (!sh.vertexShader.includes("varying vec3 vLP")) {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLP = position;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vLP;");
    }
    const T = sh.fragmentShader.includes("uniform float uTime") ? "vec3(0.0, 0.0, uTime * 0.25)" : "vec3(0.0)";
    const wob = (k) => wobT(k, T);
    if (!sh.fragmentShader.includes("float snoise")) sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + NOISE);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n normal = normalize(normal + ${wob(2.3)} * ${(amt * 0.12).toFixed(3)});`)
      .replace("#include <clearcoat_normal_fragment_begin>", `#include <clearcoat_normal_fragment_begin>\n #ifdef USE_CLEARCOAT\n clearcoatNormal = normalize(clearcoatNormal + ${wob(1.1)} * ${(amt * 0.3).toFixed(3)});\n #endif`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n" + rough);
  };
  m.customProgramCacheKey = () => prevKey + "|imp" + A;
  return m;
}

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...o });
const phys = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, flatShading: true, ...o });

// ---------------------------------------------------------------- small builders
function glowTexture(inner = "rgba(255,255,255,1)", outer = "rgba(255,255,255,0)") {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, inner); r.addColorStop(0.4, "rgba(255,255,255,.35)"); r.addColorStop(1, outer);
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function spiderTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d"); g.translate(256, 256); g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = "round"; g.lineJoin = "round";
  // body: a tall slim abdomen and a small head
  g.beginPath(); g.moveTo(0, -150); g.bezierCurveTo(46, -80, 38, 20, 0, 150); g.bezierCurveTo(-38, 20, -46, -80, 0, -150); g.fill();
  g.beginPath(); g.ellipse(0, -165, 18, 24, 0, 0, Math.PI * 2); g.fill();
  // four pairs of long angular legs
  const legs = [[-120, -70, -210, -120, -240, -30], [-130, -15, -240, -20, -255, 90], [-125, 40, -220, 85, -215, 190], [-110, 90, -170, 160, -140, 235]];
  g.lineWidth = 15;
  for (const s of [-1, 1]) for (const [a, b, c1, d, e, f] of legs) {
    g.beginPath(); g.moveTo(0, b * 0.5); g.lineTo(s * -a, b); g.lineTo(s * -c1, d); g.lineTo(s * -e, f); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function tube(points, radius, mat, closed = false, segs = 64) {
  const curve = new THREE.CatmullRomCurve3(points, closed);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 6, closed), mat);
}


// ---------------------------------------------------------------- fine details shared by every skin
function labelTexture(l1, l2, color) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 108;
  const g = c.getContext("2d"); g.clearRect(0, 0, 256, 108);
  g.strokeStyle = color; g.fillStyle = color; g.globalAlpha = 0.85; g.lineWidth = 3;
  g.beginPath(); g.roundRect(6, 6, 244, 96, 14); g.stroke();
  g.font = "700 40px ui-monospace, Menlo, monospace"; g.textAlign = "center"; g.fillText(l1, 128, 52);
  g.font = "500 24px ui-monospace, Menlo, monospace"; g.fillText(l2, 128, 86);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function decalTexture(kind) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const rad = (stops) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col]) => r.addColorStop(o, col)); g.fillStyle = r; g.fillRect(0, 0, 128, 128); };
  if (kind === "ao") rad([[0, "rgba(0,0,0,.6)"], [0.5, "rgba(0,0,0,.3)"], [1, "rgba(0,0,0,0)"]]);
  else if (kind === "glow") { rad([[0, "rgba(120,235,255,.85)"], [0.35, "rgba(70,190,255,.35)"], [1, "rgba(40,120,255,0)"]]); g.strokeStyle = "rgba(160,245,255,.55)"; g.lineWidth = 2; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.stroke(); g.beginPath(); g.arc(64, 64, 50, 0, 7); g.stroke(); }
  else if (kind === "ooze") {
    g.fillStyle = "#020204"; g.beginPath();
    for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2, r = 36 + 12 * Math.sin(a * 5 + 1) + 6 * Math.sin(a * 11 + 2) + 4 * Math.sin(a * 3); g[i ? "lineTo" : "moveTo"](64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
    g.closePath(); g.shadowColor = "rgba(70,120,255,.9)"; g.shadowBlur = 10; g.fill();
  } else { rad([[0, "rgba(255,255,255,.95)"], [0.55, "rgba(235,244,255,.7)"], [1, "rgba(235,244,255,0)"]]); for (let i = 0; i < 40; i++) { g.fillStyle = "rgba(255,255,255,.9)"; g.fillRect(64 + (Math.random() - 0.5) * 70, 64 + (Math.random() - 0.5) * 70, 2, 2); } }
  return new THREE.CanvasTexture(c);
}

function makeDetails({ legs, feet, trunk, sim }, st) {
  const g = new THREE.Group(), nodes = [], sceneObjs = [], ups = [];
  const cableMat = phys(st.cable, { roughness: 0.5, flatShading: false });
  const wire2 = phys(st.accent, { roughness: 0.4, metalness: st.metalAccent ? 1 : 0, flatShading: false });
  const metal = phys(st.accent, { metalness: 1, roughness: 0.28, flatShading: false });
  const conn = phys(0x0e0f12, { roughness: 0.6, flatShading: false });
  // servo cables from every hip to the central block, with a little slack, plus a connector at the hip end
  let li = 0;
  for (const n of LEGS) {
    const m = M.legMount[n], sx = Math.sign(m.hx_cm), sy = Math.sign(m.hy_cm), hx = m.hx_cm, hy = m.hy_cm;
    const P = (k, z, w = 0) => new THREE.Vector3(hx * k + sx * w * 0.3, hy * k - sy * w * 0.3, z);
    for (const [w, mat, r] of [[-0.5, cableMat, 0.17], [0.5, wire2, 0.12]]) {
      const pts = [P(0.84, 0.35, w), P(0.72, 0.85, w), P(0.56, 0.45, w), P(0.4, 0.95, w), new THREE.Vector3(sx * 3.7, sy * (1.4 - w * 0.7), 1.6)];
      g.add(tube(pts, r, mat, false, 40));
    }
    const cn = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.5, 0.6), conn); cn.position.set(hx * 0.84, hy * 0.84, 0.35); cn.rotation.z = Math.atan2(hy, hx); g.add(cn);
    // AX-12A label and status LED on the femur servo (they move with the joint)
    const L = legs[n], id = li * 3 + 2;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 1.65), new THREE.MeshStandardMaterial({ map: labelTexture("AX-12A", "ID " + String(id).padStart(2, "0"), st.label), transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    lab.position.set(3.7, 0, 2.03); L.femur.add(lab); nodes.push(lab);
    const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.led).multiplyScalar(2), toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), ledMat); led.position.set(7.7, 1.0, 2.05); L.femur.add(led); nodes.push(led);
    const o = { prev: null, sm: 0, li };
    ups.push((t, dt) => { const a = L.cur?.[1] ?? 0, v = o.prev == null || !dt ? 0 : Math.abs(a - o.prev) / dt; o.prev = a; o.sm += (Math.min(v, 150) - o.sm) * Math.min(1, dt * 10); ledMat.color.set(st.led).multiplyScalar(0.5 + 1.8 * Math.min(1, o.sm / 40) + 0.35 * Math.sin(t * 2 + li * 1.5)); });
    li++;
  }
  // four hex screws on the top of the central block
  const bolt = new THREE.CylinderGeometry(0.3, 0.3, 0.14, 6), slot = new THREE.BoxGeometry(0.5, 0.06, 0.07);
  for (const [x, y] of [[-3.3, -1.85], [-3.3, 1.85], [3.9, -1.85], [3.9, 1.85]]) {
    const b = new THREE.Mesh(bolt, metal); b.rotation.x = Math.PI / 2; b.position.set(x, y, 3.25); const s = new THREE.Mesh(slot, conn); s.position.y = 0.075; s.rotation.y = x * 7; b.add(s); g.add(b);
  }
  // contact patches on the floor under every foot, strongest when the foot is planted
  const tex = decalTexture(st.decal), additive = st.decal === "glow", R = st.decal === "glow" ? 8 : st.decal === "ooze" ? 4.6 : st.decal === "snow" ? 4.4 : 4.2;
  const v = new THREE.Vector3(), fr = M.footRadius_cm, decals = feet.map(() => {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !additive, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    d.renderOrder = 1; sceneObjs.push(d); return d;
  });
  ups.push(() => feet.forEach((f, i) => { f.getWorldPosition(v); const h = sim.height ? sim.height(v.x, v.y) : 0, c = Math.max(0, Math.min(1, 1 - (v.z - fr - h) / 3)); const d = decals[i]; d.position.set(v.x, v.y, h + 0.08); d.scale.setScalar(0.7 + 0.45 * c); d.material.opacity = (additive ? 0.25 : 0.18) + (additive ? 0.65 : 0.82) * c; }));
  return { group: g, nodes, scene: sceneObjs, update(t, dt) { ups.forEach((u) => u(t, dt)); } };
}

function merge(list) {
  list = list.filter(Boolean);
  const group = new THREE.Group(); list.forEach((e) => group.add(e.group));
  return { group, nodes: list.flatMap((e) => e.nodes || []), scene: list.flatMap((e) => e.scene || []), update(t, dt) { list.forEach((e) => e.update?.(t, dt)); }, dispose() {} };
}


// Collapse the hundreds of tiny static meshes a skin adds (on the body, and on each leg joint) into a few draw calls. Meshes that move,
// or whose material is animated, are detected by sampling the skin's update at two times and are left alone.
function mergeStatic(ex, scopes) {
  // scopes: [{ root: Object3D the merged meshes are expressed in, subs: [objects whose descendant meshes are candidates], track: array to push merged meshes to }]
  ex.update(5.0, 0.016);
  const items = [];
  for (const sc of scopes) {
    sc.root.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(sc.root.matrixWorld).invert();
    sc.inv = inv; sc.list = [];
    for (const sub of sc.subs) sub.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry && o.visible) sc.list.push(o); });
    sc.A = sc.list.map((o) => [inv.clone().multiply(o.matrixWorld), msig(o.material)]);
  }
  ex.update(5.9, 0.016);
  const animatedMat = new Set();
  for (const sc of scopes) {
    sc.root.updateWorldMatrix(true, true);
    sc.list.forEach((o, i) => { if (msig(o.material) !== sc.A[i][1]) animatedMat.add(o.material); });
  }
  for (const sc of scopes) {
    const snap = (o) => sc.inv.clone().multiply(o.matrixWorld);
    const stat = sc.list.filter((o, i) => sc.A[i][0].elements.every((v, k) => Math.abs(v - snap(o).elements[k]) < 1e-5));
    const groups = new Map();
    for (const o of stat) {
      const m = o.material; if (animatedMat.has(m) || Object.prototype.hasOwnProperty.call(m, "onBeforeCompile") || m.map || m.alphaMap) continue;
      let p = o.parent, ok = true; while (p && p !== sc.root) { if (!p.visible) ok = false; p = p.parent; } if (!ok) continue;
      const k = msigStatic(m) + "#" + o.castShadow + o.receiveShadow + o.renderOrder; (groups.get(k) || groups.set(k, []).get(k)).push(o);
    }
    for (const objs of groups.values()) {
      if (objs.length < 3) continue;
      const geos = objs.map((o) => { let g = o.geometry.clone(); if (g.index) g = g.toNonIndexed(); if (!g.attributes.normal) g.computeVertexNormals(); for (const n of Object.keys(g.attributes)) if (n !== "position" && n !== "normal") g.deleteAttribute(n); g.groups = []; g.applyMatrix4(snap(o)); return g; });
      const m = new THREE.Mesh(mergeGeometries(geos), objs[0].material); m.castShadow = objs[0].castShadow; m.receiveShadow = objs[0].receiveShadow; m.renderOrder = objs[0].renderOrder; m.matrixAutoUpdate = false;
      sc.root.add(m); sc.track?.push(m); objs.forEach((o) => o.parent.remove(o)); geos.forEach((g) => g.dispose());
    }
  }
}
const msig = (m) => [m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.opacity, m.visible].join();
const msigStatic = (m) => [m.type, m.color.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.metalness, m.roughness, m.clearcoat, m.clearcoatRoughness, m.opacity, m.transparent, m.side, m.flatShading, m.toneMapped, m.depthWrite].join("|");

const crossTex = (() => { let t; return () => (t ??= (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); const r = g.createRadialGradient(32, 32, 0, 32, 32, 10); r.addColorStop(0, "#fff"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.fillStyle = "#fff"; g.fillRect(31, 4, 2, 56); g.fillRect(4, 31, 56, 2); return new THREE.CanvasTexture(c); })()); })();


// ---------------------------------------------------------------- skins
// ---------------------------------------------------------------- body deck details (the chassis plate itself)
function makeDeck(kind) {
  return () => {
    const g = new THREE.Group(), Z = -0.42, ZC = -0.05, ups = [];
    let sd = kind === "iron" ? 3 : kind === "symbiote" ? 7 : 11;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const arms = LEGS.map((n) => Math.atan2(M.legMount[n].hy_cm, M.legMount[n].hx_cm));
    const arm = (a, fn) => { const o = new THREE.Group(); o.rotation.z = a; g.add(o); fn(o); return o; };
    const put = (par, geo, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; par.add(m); return m; };
    const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
    // ---- solid core block filling the gap between the two chassis plates (plates: top bottom-face z -1.65, lower top-face z -4.05)
    {
      const H = 2.36, CZ = -2.85, W = 11.4, core = new THREE.Group(); g.add(core);
      const cm = (c, o = {}) => phys(c, { flatShading: false, ...o });
      const glowM = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
      if (kind === "iron") {
        const red = cm(0x8a0a10, { metalness: 0.85, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
        const gold = cm(GOLD, { metalness: 1, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.06 });
        const dark = cm(0x0d0e11, { roughness: 0.5, metalness: 0.6 });
        put(core, box(W, W, H), red, 0, 0, CZ);
        for (const z of [CZ - H / 2 + 0.1, CZ + H / 2 - 0.1]) put(core, box(W + 0.25, W + 0.25, 0.2), gold, 0, 0, z);
        for (let q = 0; q < 4; q++) { const o = new THREE.Group(); o.rotation.z = q * Math.PI / 2; core.add(o);
          put(o, box(0.1, 6.2, 0.3), glowM(0x7eeeff, 1.4), W / 2 + 0.02, 0, CZ);
          for (let i = 0; i < 4; i++) put(o, box(0.12, 6.2, 0.1), dark, W / 2 + 0.02, 0, CZ + 0.62 - i * 0.0 + (i - 1.5) * 0.0 + 0.0 + (i < 2 ? 0.45 + i * 0.2 : -0.45 - (i - 2) * 0.2));
          for (const y of [-3.9, 3.9]) { const r = put(o, new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10), gold, W / 2 + 0.03, y, CZ); r.rotation.z = Math.PI / 2; }
        }
      } else if (kind === "symbiote") {
        const wet = cm(0x050507, { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05, metalness: 0.25 });
        const vm = glowM(0x58c8ff, 1.4);
        put(core, box(W, W, H), wet, 0, 0, CZ);
        const veins = [];
        for (let q = 0; q < 4; q++) { const o = new THREE.Group(); o.rotation.z = q * Math.PI / 2; core.add(o);
          for (let k = 0; k < 3; k++) { const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(W / 2 + 0.05 + (i % 2) * 0.05, -5 + i * 1.25 + (rnd() - 0.5) * 0.5, CZ + (k - 1) * 0.7 + Math.sin(i * 1.7 + k) * 0.25)); const t = tube(pts, 0.045, vm, false, 30); o.add(t); veins.push(t); }
          for (let i = 0; i < 3; i++) { const b = put(o, new THREE.SphereGeometry(0.4 + rnd() * 0.3, 12, 8), wet, W / 2 + 0.05, (rnd() - 0.5) * 8, CZ + (rnd() - 0.5) * 1.2); b.scale.x = 0.35; }
        }
        ups.push((t) => { vm.color.set(0x58c8ff).multiplyScalar(0.7 + 0.8 * Math.max(0, Math.sin(t * 2.2))); });
      } else {
        const red = cm(0xc4121c, { roughness: 0.4, clearcoat: 0.6 }), white = cm(0xb9bec6, { roughness: 0.85 }), gold = cm(GOLD, { metalness: 1, roughness: 0.3 });
        put(core, box(W, W, H), red, 0, 0, CZ);
        put(core, box(W + 0.14, 1.5, H + 0.1), white, 0, 0, CZ); put(core, box(1.5, W + 0.14, H + 0.1), white, 0, 0, CZ);
        for (let q = 0; q < 4; q++) { const o = new THREE.Group(); o.rotation.z = q * Math.PI / 2; core.add(o);
          for (const s of [1, -1]) { const lp = put(o, new THREE.SphereGeometry(0.55, 12, 8), red, W / 2 + 0.3, s * 0.65, CZ); lp.scale.set(0.5, 1.0, 0.9); lp.rotation.z = s * 0.3; }
          put(o, new THREE.SphereGeometry(0.28, 10, 8), gold, W / 2 + 0.35, 0, CZ);
        }
      }
    }
    if (kind === "iron") {
      const gold = phys(GOLD, { metalness: 1, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.06, flatShading: false });
      const red = phys(0x980b12, { metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, flatShading: false });
      const dark = phys(0x0d0e11, { roughness: 0.5, metalness: 0.6, flatShading: false });
      const cy = (k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7eeeff).multiplyScalar(k), toneMapped: false });
      const rivet = new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10);
      arms.forEach((a) => arm(a, (o) => {
        put(o, box(6.2, 3.2, 0.3), dark, 9.3, 0, Z + 0.15);
        put(o, box(5.6, 2.6, 0.14), gold, 9.3, 0, Z + 0.33);
        put(o, box(4.2, 1.5, 0.06), red, 9.3, 0, Z + 0.43);
        put(o, box(3.8, 0.16, 0.05), cy(1.4), 9.3, 0, Z + 0.49);
        for (const dx of [-2.6, 2.6]) for (const dy of [-1.3, 1.3]) { const r = put(o, rivet, gold, 9.3 + dx, dy, Z + 0.42); r.rotation.x = Math.PI / 2; }
      }));
      arm(0, (o) => {
        put(o, box(3.8, 3.2, 0.04), cy(0.55), 8.3, 0, ZC + 0.03);
        for (let i = 0; i < 5; i++) put(o, box(0.38, 3.4, 0.2), dark, 6.9 + i * 0.7, 0, ZC + 0.1);
      });
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 1.65), new THREE.MeshBasicMaterial({ map: labelTexture("MK-III", "VENOM-01", "#ffd98a"), transparent: true, depthWrite: false, toneMapped: false }));
      lab.position.set(-8.3, 0, ZC + 0.06); lab.rotation.z = Math.PI / 2; g.add(lab);
      const leds = [];
      for (let k = 0; k < 4; k++) for (const d of [-0.26, 0.26]) {
        const m = new THREE.MeshBasicMaterial({ color: 0x7eeeff, toneMapped: false }); const a = k * Math.PI / 2 + Math.PI / 4 * 0 + d + (k % 2 ? 0 : 0);
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), m); s.position.set(Math.cos(a) * 7.9, Math.sin(a) * 7.9, ZC + 0.12); g.add(s); leds.push(m);
      }
      ups.push((t) => leds.forEach((m, i) => m.color.set(0x7eeeff).multiplyScalar(0.35 + 1.4 * Math.max(0, Math.sin(t * 3 - i * 0.8)))));
    } else if (kind === "symbiote") {
      const wet = phys(0x050507, { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05, metalness: 0.25, flatShading: false });
      const vm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x58c8ff).multiplyScalar(1.3), toneMapped: false });
      const cores = [];
      arms.forEach((a) => arm(a, (o) => {
        for (let k = -1; k <= 1; k++) {
          const w = (r) => k * 1.05 + Math.sin(r * 1.1 + k * 2) * 0.35;
          const pts = []; for (let r = 5.4; r <= 13.8; r += 1.2) pts.push(new THREE.Vector3(r, w(r), Z + 0.28 + 0.12 * Math.sin(r * 0.9 + k)));
          o.add(tube(pts, 0.3 - Math.abs(k) * 0.06, wet, false, 40));
          o.add(tube(pts.map((p) => p.clone().add(new THREE.Vector3(0, 0, 0.2))), 0.05, vm, false, 40));
        }
        for (let i = 0; i < 3; i++) {
          const r = 7.4 + rnd() * 5.2, y = (rnd() - 0.5) * 2.4, s = 0.35 + rnd() * 0.3;
          const bl = put(o, new THREE.SphereGeometry(s, 14, 10), wet, r, y, Z + 0.32); bl.scale.z = 0.7;
          const c = new THREE.Mesh(new THREE.SphereGeometry(s * 0.42, 10, 8), new THREE.MeshBasicMaterial({ color: 0x58c8ff, toneMapped: false })); c.position.set(r, y, Z + 0.3 + s * 0.45); o.add(c); cores.push([c, rnd() * 6]);
        }
      }));
      ups.push((t) => cores.forEach(([c, p]) => { const k = 0.6 + 0.4 * Math.sin(t * 2.2 + p); c.scale.setScalar(0.7 + 0.5 * k); c.material.color.set(0x58c8ff).multiplyScalar(0.5 + 1.2 * k); }));
    } else {
      const green = phys(0x0f6a2a, { roughness: 0.85, flatShading: false });
      const redM = phys(0xc4121c, { roughness: 0.4, clearcoat: 0.6, flatShading: false });
      const white = phys(0xf4f7fb, { roughness: 0.9, flatShading: false });
      const gold = phys(GOLD, { metalness: 1, roughness: 0.3, flatShading: false });
      const R = 7.9, ring = [];
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, ZC + 0.55 + 0.18 * Math.sin(a * 8))); }
      g.add(tube(ring, 0.5, green, true, 160));
      for (let i = 0; i < 90; i++) { const a = rnd() * Math.PI * 2, rr = R + (rnd() - 0.5) * 0.9, n = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55, 5), green); n.position.set(Math.cos(a) * rr, Math.sin(a) * rr, ZC + 0.7 + rnd() * 0.3); n.rotation.set(rnd() * 2, rnd() * 2, rnd() * 3); g.add(n); }
      const cols = [0xc4121c, 0xd9a63a, 0x2a6fd6, 0xc4121c, 0xf4f7fb];
      for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * Math.PI * 2; if (Math.abs(Math.sin(a * 2)) < 0.25 && Math.cos(a) > 0.9) continue; const m = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), phys(cols[i % 5], { metalness: i % 2 ? 0.9 : 0.2, roughness: 0.18, clearcoat: 1, flatShading: false })); m.position.set(Math.cos(a) * (R + 0.15), Math.sin(a) * (R + 0.15), ZC + 1.0); g.add(m); }
      const bulbs = [];
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + 0.1, m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }); const b = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), m); b.position.set(Math.cos(a) * (R - 0.35), Math.sin(a) * (R - 0.35), ZC + 0.95); g.add(b); bulbs.push(m); }
      const P = [0xff2d2d, 0xffb425, 0x35e36c, 0x3da5ff];
      ups.push((t) => bulbs.forEach((m, i) => m.color.set(P[(i + Math.floor(t * 2)) % 4]).multiplyScalar(0.7 + 0.9 * (0.5 + 0.5 * Math.sin(t * 5 + i)))));
      // bow at the front
      const bow = new THREE.Group(); bow.position.set(R + 0.1, 0, ZC + 1.2); g.add(bow);
      for (const s of [1, -1]) { const lp = put(bow, new THREE.SphereGeometry(0.7, 14, 10), redM, 0, s * 0.8, 0); lp.scale.set(0.8, 1.1, 0.45); lp.rotation.z = s * 0.4; put(bow, box(0.5, 1.2, 0.08), redM, -0.1, s * 0.9, -0.55, s * 0.35); }
      put(bow, new THREE.SphereGeometry(0.32, 10, 8), redM, 0, 0, 0.05);
      // ribbons along the arms
      arms.forEach((a) => arm(a, (o) => {
        put(o, box(7.6, 1.0, 0.1), redM, 9.5, 0, Z + 0.08);
        put(o, box(7.6, 0.16, 0.12), white, 9.5, 0, Z + 0.09);
        put(o, box(0.9, 1.3, 0.14), gold, 12.8, 0, Z + 0.11);
        for (let i = 0; i < 4; i++) { const s = put(o, new THREE.SphereGeometry(0.5, 10, 8), white, 6.5 + rnd() * 6, (rnd() - 0.5) * 2.2, Z + 0.1); s.scale.set(1.3, 0.9, 0.3); }
      }));
    }
    return { group: g, nodes: [], scene: [], update(t, dt) { ups.forEach((u) => u(t, dt)); } };
  };
}

// A skin gives: material per part class, foot material, optional `extras(ctx)` that adds meshes/lights and returns an update(t, dt).

// light snowfall around the robot (Christmas)
function snowFall({ stage }) {
  // world-fixed snow, animated on the GPU: flakes live in a big box around where the camera looks, so zooming out still shows snow
  // and driving does not carry the snow along (a flake only moves when it falls or drifts)
  const N = 1400, BOX = [640, 640, 200], pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = Math.random() * BOX[0]; pos[i * 3 + 1] = Math.random() * BOX[1]; pos[i * 3 + 2] = Math.random() * BOX[2];
    seed[i * 3] = 5 + Math.random() * 7; seed[i * 3 + 1] = Math.random() * 6.28; seed[i * 3 + 2] = 0.7 + Math.random() * 0.9;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aS", new THREE.BufferAttribute(seed, 3));
  const u = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...BOX) }, uPx: { value: 400 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `uniform float uT, uPx; uniform vec3 uC, uBox; attribute vec3 aS; varying float vA;
      void main() {
        vec3 p = position; p.z -= uT * aS.x; p.x += sin(uT * 0.8 + aS.y) * 4.0; p.y += cos(uT * 0.6 + aS.y) * 3.0;
        vec3 o = uC - uBox * 0.5; vec3 w = o + mod(p - o, uBox);
        vec3 e = abs((w - uC) / uBox);
        vA = (1.0 - smoothstep(0.38, 0.5, e.x)) * (1.0 - smoothstep(0.38, 0.5, e.y)) * (1.0 - smoothstep(0.4, 0.5, e.z));
        vec4 mv = modelViewMatrix * vec4(w, 1.0);
        gl_PointSize = clamp(aS.z * uPx / max(1.0, -mv.z), 1.0, 6.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(0.92, 0.95, 1.0, vA * 0.85 * (1.0 - smoothstep(0.2, 0.5, d))); if (gl_FragColor.a < 0.01) discard; }`,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false;
  let tt = 0;
  return { group: new THREE.Group(), nodes: [], scene: [pts], update(t, dt) {
    tt += dt; u.uT.value = tt;
    const c = stage.controls.target; u.uC.value.set(c.x, c.y, c.z + 50);
    u.uPx.value = stage.renderer.domElement.height / (2 * Math.tan(stage.camera.fov * Math.PI / 360)) * 0.8;
  } };
}

const GOLD = 0xd9a63a;

const SKINS = {
  // the CAD colours as built: white acrylic, black servos, grey electronics box and brackets, red foot brackets. A plain material swap on the site's own lighting.
  white: {
    plain: true,
    parts: {
      white: () => std(0xf1f1ee, { roughness: 0.55 }),
      metal: () => std(0x8f9398, { roughness: 0.5, metalness: 0.1 }),
      darkmetal: () => std(0x33353a, { roughness: 0.6 }),
      dark: () => std(0x1c1d20, { roughness: 0.6 }),
      pcb: () => std(0x1f9a3e, { roughness: 0.5 }),
      red: () => std(0xe5342a, { roughness: 0.5 }),
      brown: () => std(0x5a4636, { roughness: 0.7 }),
    },
    foot: () => std(0xf6f6f3, { roughness: 0.5 }),
  },
  iron: {
    deck: makeDeck("iron"),
    smooth: true, envLights: [[0, -5, 15, 16, 11, 0.4, 0xffe6c4, 60], [13, 12, 9, 0.3, 11, 1.4, 0xffc77a, 48], [-14, 12, -6, 0.3, 10, 1.2, 0x40e0ff, 34], [-3, -15, 4, 14, 0.3, 0.8, 0xcbeaff, 42], [0, 2, -9, 18, 8, 0.3, 0x3a1a10, 14]],
    det: { cable: 0x13161b, accent: GOLD, metalAccent: true, led: 0x58e6ff, label: "#e8c15a", decal: "glow" },
    imp: 0.14,
    name: "Iron Venom", desc: "Hot-rod red and gold clearcoat over gunmetal, an arc reactor in the chest and repulsors in the feet.",
    swatch: "linear-gradient(135deg,#b3141a,#e3b04a)", bg: 0x070a12, fog: 0x070a12, floor: 0x0c1119, grid: 0x1c8aa6, exposure: 0.98, env: 1.1, bloom: 0.55, groundGain: 0.35, key: 0xffecd0, rim: 0x6cc8ff,
    parts: {
      white: () => phys(0x980b12, { metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
      metal: () => phys(GOLD, { metalness: 1, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.06 }),
      darkmetal: () => phys(0x6a5524, { metalness: 1, roughness: 0.3 }),
      dark: () => phys(0x23262c, { metalness: 0.95, roughness: 0.3, clearcoat: 0.4 }),
      pcb: () => phys(0x04151a, { roughness: 0.4, emissive: 0x28dcff, emissiveIntensity: 0.9 }),
      red: () => phys(GOLD, { metalness: 1, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04 }),
      brown: () => phys(0x5b3d1c, { metalness: 0.9, roughness: 0.35 }),
    },
    foot: () => phys(0x151a20, { metalness: 1, roughness: 0.25, emissive: 0x58e6ff, emissiveIntensity: 3.5 }),
    extras({ trunkBox, feet, legs, THREE }) {
      const g = new THREE.Group(), top = trunkBox.max.z, nodes = [];
      const red = phys(0x980b12, { metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide, flatShading: false });
      const gold = phys(GOLD, { metalness: 1, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.06, flatShading: false });
      const cyan = (k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7eeeff).multiplyScalar(k), toneMapped: false });
      const ringMat = gold;
      const core = cyan(1.5);
      // ---- arc reactor on the chest
      const reactor = new THREE.Group(); reactor.position.set(0, 0, top + 0.35); g.add(reactor);
      reactor.add(new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.5, 20, 64), ringMat));
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.3, 48), core); disc.position.z = 0.2; reactor.add(disc);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 12, 48), ringMat); ring2.position.z = 0.35; reactor.add(ring2);
      for (let i = 0; i < 10; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, 0.5), ringMat); const a = i / 10 * Math.PI * 2; s.position.set(Math.cos(a) * 3.35, Math.sin(a) * 3.35, 0); s.rotation.z = a; reactor.add(s); }
      const rl = new THREE.PointLight(0x6fe9ff, 90, 90, 2); rl.position.set(0, 0, top + 5); g.add(rl);
      // ---- chest armour: raked front and rear plates with light slits
      for (const sx of [1, -1]) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 6.6, 3.0), red); plate.position.set(sx * 5.5, 0, 1.55); plate.rotation.y = -sx * 0.32; g.add(plate);
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.8, 0.35), cyan(2.2)); slit.position.set(sx * (5.5 + 0.42), 0, 1.9); slit.rotation.y = -sx * 0.32; g.add(slit);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.9, 0.3), gold); edge.position.set(sx * (5.5 + 0.2), 0, 3.15); edge.rotation.y = -sx * 0.32; g.add(edge);
      }
      // ---- legs: joint lights, thigh guards, hip domes, shin light strips
      const joints = [];
      const joint = (host, axis, pos, r, jIdx, L, side = 1) => {
        const mat = cyan(2), grp = new THREE.Group(); grp.position.set(...pos);
        if (axis === "y") grp.rotation.x = -side * Math.PI / 2;
        grp.add(new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 28), mat));
        const bez = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.2, 12, 32), gold); bez.position.z = 0.02; grp.add(bez);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.32, 14, 10), cyan(4)); dot.position.z = 0.12; grp.add(dot);
        host.add(grp); nodes.push(grp); joints.push({ mat, L, j: jIdx, prev: null, k: 0.7 });
      };
      const shell = new THREE.CylinderGeometry(2.35, 2.35, 7.2, 28, 1, true, -Math.PI * 0.46, Math.PI * 0.92); shell.rotateZ(Math.PI / 2);
      for (const L of Object.values(legs)) {
        joint(L.hip, "z", [0, 0, 0.42], 1.35, 0, L);
        for (const s of [1, -1]) joint(L.femur, "y", [0, s * 1.78, 0], 1.0, 1, L, s);
        for (const s of [1, -1]) joint(L.tibia, "y", [0, s * 2.36, 0], 0.95, 2, L, s);
        // hip dome with a glowing seam
        const dome = new THREE.Mesh(new THREE.SphereGeometry(3.0, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), red); dome.scale.set(1.05, 0.85, 0.5); dome.position.set(2.0, 0, 0.32);
        const seam = new THREE.Mesh(new THREE.TorusGeometry(3.0, 0.09, 8, 48), cyan(2)); seam.scale.set(1.05, 0.85, 1); seam.position.set(2.0, 0, 0.34);
        const hipG = new THREE.Group(); hipG.add(dome, seam); L.hip.add(hipG); nodes.push(hipG); joints.push({ mat: seam.material, L, j: 0, prev: null, k: 0.55 });
        // thigh guard
        const thigh = new THREE.Group(); thigh.position.set(4.3, 0, 0.1);
        thigh.add(new THREE.Mesh(shell, red));
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.45, 0.2), gold); ridge.position.set(0, 0, 2.5); thigh.add(ridge);
        for (let i = 0; i < 3; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), cyan(3.2)); d.position.set(-2.2 + i * 2.2, 1.2, 2.2); thigh.add(d); const d2 = d.clone(); d2.position.y = -1.2; thigh.add(d2); }
        L.femur.add(thigh); nodes.push(thigh);
        // shin light strip
        const strip = new THREE.Group();
        for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.14), cyan(2.4)); b.position.set(3 + i * 1.55, 0, 2.08); strip.add(b); }
        L.tibia.add(strip); nodes.push(strip);
      }
      // ---- repulsor halos under each foot
      const halo = glowTexture("rgba(120,235,255,1)"), sprites = [];
      for (const f of feet) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0x66e6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
        s.scale.setScalar(3.6); f.add(s); sprites.push(s); nodes.push(s);
      }
      return {
        group: g, nodes,
        update(t, dt) {
          const p = 0.8 + 0.2 * Math.sin(t * 3); core.color.set(0x9ff3ff).multiplyScalar(1.2 + 0.5 * p); rl.intensity = 70 + 25 * p; reactor.rotation.z = t * 0.4;
          sprites.forEach((s, i) => (s.material.opacity = 0.55 + 0.25 * Math.sin(t * 4 + i)));
          // joint lights brighten while their joint turns
          for (const J of joints) {
            const a = J.L.cur?.[J.j] ?? 0, v = J.prev == null || !dt ? 0 : Math.abs(a - J.prev) / dt; J.prev = a;
            J.sm = (J.sm ?? 0) + (Math.min(v, 220) - (J.sm ?? 0)) * Math.min(1, dt * 12);
            J.mat.color.set(0x7eeeff).multiplyScalar(J.k * (0.9 + 0.5 * Math.sin(t * 2.4 + J.j) * 0.3) + J.sm * 0.012 * J.k);
          }
        },
        dispose() {},
      };
    },
    fine({ legs, feet, sim, THREE }) {
      const nodes = [], sceneObjs = [], ups = [];
      const gold = phys(GOLD, { metalness: 1, roughness: 0.22, clearcoat: 0.6, flatShading: false });
      const cy = (k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7eeeff).multiplyScalar(k), toneMapped: false });
      // rivets around every hip dome, and a repulsor ring on every foot
      const gunM = phys(0x2a2d33, { metalness: 1, roughness: 0.3, flatShading: false }), chrome = phys(0xdfe3ea, { metalness: 1, roughness: 0.08, flatShading: false });
      const redM = phys(0x980b12, { metalness: 0.85, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, flatShading: false });
      const rr = new THREE.Shape(), W = 2.7, H = 2.8, RC = 0.45; rr.moveTo(-W / 2 + RC, -H / 2); rr.lineTo(W / 2 - RC, -H / 2); rr.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + RC); rr.lineTo(W / 2, H / 2 - RC); rr.quadraticCurveTo(W / 2, H / 2, W / 2 - RC, H / 2); rr.lineTo(-W / 2 + RC, H / 2); rr.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - RC); rr.lineTo(-W / 2, -H / 2 + RC); rr.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + RC, -H / 2);
      const plateG = new THREE.ExtrudeGeometry(rr, { depth: 0.22, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 3 });
      const rv = new THREE.SphereGeometry(0.14, 10, 8), ringG = new THREE.TorusGeometry(M.footRadius_cm * 1.45, 0.13, 10, 28);
      for (const L of Object.values(legs)) {
        const grp = new THREE.Group();
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = new THREE.Mesh(rv, gold); r.position.set(2.0 + Math.cos(a) * 3.1, Math.sin(a) * 2.5, 0.42); grp.add(r); }
        L.hip.add(grp); nodes.push(grp);
        // hydraulic piston from thigh to shin: it lengthens and shortens with the knee
        {
          const A = new THREE.Vector3(1.6, 0, 2.95), Bt = new THREE.Vector3(3.2, 0, 2.5), Bf = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
          const pg = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1, 16), gunM), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1, 12), chrome);
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), gold); cap.position.copy(A); pg.add(body, rod, cap); L.femur.add(pg); nodes.push(pg);
          ups.push(() => { Bf.copy(Bt); L.tibia.localToWorld(Bf); L.femur.worldToLocal(Bf); d.copy(Bf).sub(A); const len = d.length(); d.normalize(); q.setFromUnitVectors(up, d);
            const bl = Math.min(len * 0.52, 4.2), rl = Math.max(len - bl + 0.2, 0.1);
            body.quaternion.copy(q); body.scale.set(1, bl, 1); body.position.copy(A).addScaledVector(d, bl / 2);
            rod.quaternion.copy(q); rod.scale.set(1, rl, 1); rod.position.copy(A).addScaledVector(d, bl + rl / 2 - 0.1); });
          // light pipes along both edges of the thigh
          for (const sy of [1, -1]) { const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 6.2, 8), cy(1.8)); lp.rotation.z = Math.PI / 2; lp.position.set(4.3, sy * 2.07, 1.36); L.femur.add(lp); nodes.push(lp); }
          // overlapping armour plates on both flanks of the shin
          for (const sy of [1, -1]) for (const cx of [3.7, 6.7, 9.7]) {
            const pl = new THREE.Mesh(plateG, redM); pl.rotation.x = sy * -Math.PI / 2; pl.position.set(cx, sy * 2.34, 0.1); L.tibia.add(pl); nodes.push(pl);
            for (const bz of [-0.9, 0.9]) { const bt = new THREE.Mesh(rv, gold); bt.scale.setScalar(1.3); bt.position.set(cx + 0.9, sy * 2.76, bz); L.tibia.add(bt); nodes.push(bt); }
          }
        }
        const f = L.foot, ring = new THREE.Mesh(ringG, gold); ring.rotation.y = Math.PI / 2; f.add(ring); nodes.push(ring);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, d = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.18), cy(2.2)); d.position.set(0.05, Math.cos(a) * M.footRadius_cm * 1.45, Math.sin(a) * M.footRadius_cm * 1.45); d.rotation.x = a; f.add(d); nodes.push(d); }
      }
      // reactor details: counter-rotating tick ring and an inner triangle
      const top = 3.2, ticks = new THREE.Group(); ticks.position.set(0, 0, top + 0.6);
      const tk = new THREE.BoxGeometry(0.16, 0.5, 0.12), tm = cy(1.4);
      for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, b = new THREE.Mesh(tk, tm); b.position.set(Math.cos(a) * 4.1, Math.sin(a) * 4.1, 0); b.rotation.z = a; ticks.add(b); }
      const tri = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 3), cy(2.6)); tri.position.z = 0.15; ticks.add(tri);
      nodes.push(ticks);
      ups.push((t) => { ticks.rotation.z = -t * 0.6; });
      // hologram arcs hovering over the reactor
      const holo = new THREE.Group(); holo.position.z = top + 3.3; const arcs = [];
      for (const [r, n, sp] of [[5.4, 3, 0.7], [6.2, 4, -0.5], [7.0, 2, 0.35]]) {
        const rg = new THREE.Group();
        for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI * 2, mesh = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.07, 64, 1, a0, (Math.PI * 2 / n) * 0.62), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7eeeff).multiplyScalar(1.4), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); rg.add(mesh); }
        holo.add(rg); arcs.push([rg, sp]);
      }
      const G = new THREE.Group(); G.add(ticks, holo); ups.push((t) => arcs.forEach(([r, sp]) => (r.rotation.z = t * sp)));
      return { group: G, nodes, scene: sceneObjs, update(t, dt) { ups.forEach((u) => u(t, dt)); } };
    },
  },

  symbiote: {
    deck: makeDeck("symbiote"),
    smooth: true, envLights: [[-14, 13, 6, 0.3, 11, 1.4, 0x3a6bff, 80], [14, 13, -5, 0.3, 11, 1.4, 0x3a6bff, 80], [0, 25, 0, 6, 0.2, 6, 0x2a46ff, 14]],
    det: { cable: 0x040406, accent: 0x1d3fd0, led: 0x6fa0ff, label: "#8fb0ff", decal: "ooze" },
    imp: 0.1,
    name: "Symbiote Venom", desc: "Wet black skin laced with glowing veins that crawl over the plates, with writhing tendrils and the white spider on its back.",
    swatch: "linear-gradient(135deg,#050507,#4f86ff)", bg: 0x040508, fog: 0x040508, floor: 0x07080d, grid: 0x14213c, exposure: 1.05, env: 0.6, bloom: 0.4, key: 0xc7d8ff, rim: 0x5b8cff,
    makeParts(u) {
      const sk = (extra = {}) => patched({ color: 0x040406, roughness: 0.16, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.3, sheenColor: new THREE.Color(0x1d3fd0), sheenRoughness: 0.5, ...extra }, {
        emissive: /* glsl */ `
          float n1 = snoise(vSP * 0.14 + vec3(0.0, 0.0, uTime * 0.12));
          float n2 = snoise(vSP * 0.55 - vec3(uTime * 0.11, 0.0, 0.0));
          float ridge = 1.0 - abs(n1 + 0.4 * n2);
          float veins = smoothstep(0.9, 0.975, ridge);
          float glow = smoothstep(0.8, 0.99, ridge) * 0.25;
          float bt = fract(uTime * 0.85 - length(vSP.xy) * 0.012);
          float heart = smoothstep(0.0, 0.06, bt) * (1.0 - smoothstep(0.06, 0.2, bt)) + 0.65 * smoothstep(0.27, 0.32, bt) * (1.0 - smoothstep(0.32, 0.5, bt));
          float pulse = 0.38 + 0.18 * sin(uTime * 2.1 + vSP.x * 0.25 + vSP.y * 0.2 + n1 * 3.0) + 1.0 * heart;
          totalEmissiveRadiance += vec3(0.32, 0.62, 1.0) * (veins * 1.7 + glow) * pulse * (1.0 + uSurge * 2.4) + vec3(0.2, 0.4, 0.9) * veins * uSurge * 2.0;`,
      }, u, "symb");
      const out = {};
      for (const k of ["white", "metal", "darkmetal", "dark", "pcb", "red", "brown"]) out[k] = sk;
      return out;
    },
    foot: (u) => patched({ color: 0x030304, roughness: 0.1, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 }, { emissive: "totalEmissiveRadiance += vec3(0.25,0.5,1.0) * 0.35;" }, u, "symb-foot"),
    extras({ trunkBox, THREE, trunk }) {
      const g = new THREE.Group();
      const skinMat = new THREE.MeshPhysicalMaterial({ color: 0x020203, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.3, sheenColor: new THREE.Color(0x2a52ff) });
      // spider emblem: printed flat on the top of the central block (z of that block's top face), subtle glow
      const emblem = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial({ map: spiderTexture(), transparent: true, color: new THREE.Color(0xcfe0ff).multiplyScalar(0.9), toneMapped: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      emblem.position.set(0.2, 0, 3.24); emblem.rotation.z = -Math.PI / 2; g.add(emblem);
      // tendrils rooted on real surfaces: the top plate beside the block, and the block's flanks. Each has a small blob where it leaves the skin.
      const roots = [
        [7.2, 5.4, 0.1], [7.2, -5.4, 0.1], [-7.2, 5.4, 0.1], [-7.2, -5.4, 0.1],
        [0.0, 8.4, 0.1], [0.0, -8.4, 0.1], [4.8, 2.6, 2.6], [4.8, -2.6, 2.6], [-4.8, 2.6, 2.6], [-4.8, -2.6, 2.6],
      ];
      const tend = roots.map(([x, y, z], i) => {
        const base = new THREE.Vector3(x, y, z), out = new THREE.Vector3(x, y, 0).normalize().multiplyScalar(0.9).setZ(0);
        const blob = new THREE.Mesh(new THREE.SphereGeometry(0.65, 14, 10), skinMat); blob.scale.set(1, 1, 0.55); blob.position.copy(base); g.add(blob);
        const m = new THREE.Mesh(new THREE.BufferGeometry(), skinMat); m.frustumCulled = false; g.add(m);
        return { m, base, out, len: 4.5 + (i % 4) * 1.4, ph: i * 1.7, r: 0.42 };
      });
      for (const [i, j] of [[0, 4], [4, 2], [2, 3], [3, 5], [5, 1], [1, 0]]) { // slime strands between the roots
        const a = new THREE.Vector3(...roots[i]), b = new THREE.Vector3(...roots[j]);
        const pts = [a.clone().setZ(0.3), a.clone().lerp(b, 0.33).setZ(0.95), a.clone().lerp(b, 0.66).setZ(0.95), b.clone().setZ(0.3)];
        g.add(tube(pts, 0.08, skinMat, false, 24));
      }
      const P = new THREE.Vector3(), TUB = 20, RAD = 6, tips = tend.map(() => new THREE.Vector3());
      const drops = Array.from({ length: 7 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), skinMat); m.visible = false; g.add(m); return { m, p: new THREE.Vector3(), v: 0, state: 0, wait: Math.random() * 3 }; });
      const rebuild = (t, dt = 0.016) => {
        for (const d of drops) {
          if (d.state === 0) { d.wait -= dt; if (d.wait <= 0) { d.state = 1; d.v = 0; d.p.copy(tips[Math.floor(Math.random() * tips.length)]); d.m.visible = true; } }
          else { d.v += 70 * dt; d.p.z -= d.v * dt; d.m.position.copy(d.p); d.m.scale.set(1, 1, 1 + Math.min(d.v / 40, 1.2)); if (d.p.z < 0.1) { d.state = 0; d.wait = 1 + Math.random() * 3; d.m.visible = false; } }
        }
        for (const d of tend) {
          const pts = [], amp = 1 + FXSTATE.surge * 2.6, tt = t * (1 + FXSTATE.surge * 1.8);
          for (let k = 0; k < 8; k++) {
            const s = k / 7, L = d.len * s;
            P.copy(d.base);
            P.z += L * 0.95 - s * s * L * 0.35;                      // leaves the surface going straight up, then leans over
            P.x += d.out.x * s * s * L * 0.6 + Math.sin(tt * 1.5 + d.ph + k * 0.7) * 0.5 * s * s * 2 * amp;
            P.y += d.out.y * s * s * L * 0.6 + Math.cos(tt * 1.2 + d.ph * 1.3 + k * 0.6) * 0.5 * s * s * 2 * amp;
            pts.push(P.clone());
          }
          const curve = new THREE.CatmullRomCurve3(pts), geo = new THREE.TubeGeometry(curve, TUB, d.r, RAD, false);
          const pos = geo.attributes.position, c = new THREE.Vector3();
          for (let i = 0; i <= TUB; i++) {                            // taper to a point: pull each ring toward the curve centre
            const s = i / TUB, k = Math.max(0.12, 1 - Math.pow(s, 1.3) * 0.9);
            curve.getPointAt(s, c);
            for (let j = 0; j <= RAD; j++) { const n = i * (RAD + 1) + j; pos.setXYZ(n, c.x + (pos.getX(n) - c.x) * k, c.y + (pos.getY(n) - c.y) * k, c.z + (pos.getZ(n) - c.z) * k); }
          }
          geo.computeVertexNormals();
          d.m.geometry.dispose(); d.m.geometry = geo; tips[tend.indexOf(d)].copy(pts[pts.length - 1]);
        }
      };
      return { group: g, update: rebuild, dispose() { tend.forEach((d) => d.m.geometry.dispose()); } };
    },

    fine({ legs, THREE }) {
      const g = new THREE.Group(), nodes = [];
      const sk = new THREE.MeshPhysicalMaterial({ color: 0x020203, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.3, sheenColor: new THREE.Color(0x2a52ff) });
      const bone = phys(0xdfe6f2, { roughness: 0.35, clearcoat: 0.8, flatShading: false });
      // the eyes and a row of small teeth on the front of the central block
      const es = new THREE.Shape(); es.moveTo(-1.0, -0.12); es.lineTo(0.95, 0.62); es.lineTo(0.78, 0.12); es.lineTo(-0.7, -0.52); es.closePath();
      const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xeaf2ff).multiplyScalar(1.12), toneMapped: false, side: THREE.DoubleSide });
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
      for (const sg of [1, -1]) { const e = new THREE.Mesh(new THREE.ShapeGeometry(es), eyeMat); e.quaternion.setFromRotationMatrix(basis); e.position.set(4.75, sg * 1.35, 2.15); e.scale.x = sg; g.add(e); }
      for (let i = 0; i < 9; i++) { const h = 0.32 + (i % 2) * 0.22, t = new THREE.Mesh(new THREE.ConeGeometry(0.11, h, 8), bone); t.rotation.x = Math.PI; t.position.set(4.75, -2.2 + i * 0.55, 1.45 - h / 2); g.add(t); }
      // eye halos and a ridge of small spines along every arm
      const halo = glowTexture("rgba(150,190,255,1)");
      for (const sg of [1, -1]) { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: 0x7fa6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 })); h.scale.setScalar(2.8); h.position.set(4.85, sg * 1.35, 2.15); g.add(h); }
      const upv = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3();
      for (const n of Object.keys(legs)) {
        const m = M.legMount[n];
        for (const k of [0.46, 0.6, 0.74]) {
          const len = 1.5 + (0.9 - k) * 2.2, c = new THREE.Mesh(new THREE.ConeGeometry(0.24, len, 8), sk);
          dv.set(-m.hx_cm * 0.1, -m.hy_cm * 0.1, 3).normalize(); c.quaternion.setFromUnitVectors(upv, dv);
          c.position.set(m.hx_cm * k, m.hy_cm * k, 0.1 + len / 2 * 0.95); g.add(c);
        }
      }
      // spikes on every hip and claws on every foot
      for (const L of Object.values(legs)) {
        const hs = new THREE.Group();
        for (const [x, y, len, r, tilt] of [[1.4, 0, 2.8, 0.32, 0], [3.7, 1.15, 1.9, 0.26, 0.55], [3.7, -1.15, 1.9, 0.26, -0.55]]) {
          const c = new THREE.Mesh(new THREE.ConeGeometry(r, len, 10), sk); c.rotation.x = Math.PI / 2 - tilt; c.position.set(x, y, 0.2 + len / 2 * Math.cos(tilt)); hs.add(c);
        }
        L.hip.add(hs); nodes.push(hs);
        for (let k = 0; k < 3; k++) {
          const pivot = new THREE.Group(); pivot.rotation.x = k * 2.094 + 0.5; const len = 2.3, al = 0.55;
          const c = new THREE.Mesh(new THREE.ConeGeometry(0.26, len, 8), sk); c.rotation.z = -Math.PI / 2 + al; c.position.set(M.footRadius_cm * 0.5 + (len / 2) * Math.cos(al), (len / 2) * Math.sin(al), 0);
          pivot.add(c); L.foot.add(pivot); nodes.push(pivot);
        }
      }
      return { group: g, nodes, scene: [], update() {} };
    },
  },

  xmas: {
    weather: snowFall,
    deck: makeDeck("xmas"),
    smooth: true, envLights: Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * 6.283; return [Math.cos(a) * 12, 8 + (i % 3) * 4, Math.sin(a) * 12, 1.3, 1.3, 1.3, [0xff3030, 0x35e36c, 0xffc040, 0x3da5ff, 0xff52d6][i % 5], 45]; }),
    det: { cable: 0x0c3f1c, accent: 0xc4121c, led: 0x35e36c, label: "#f4f2ee", decal: "snow" },
    imp: 0.14,
    name: "Christmas Venom", desc: "Candy-cane legs under a string of chasing fairy lights, a star on top.",
    swatch: "linear-gradient(135deg,#c4121c,#0d6b2f)", bg: 0x070b10, fog: 0x070b10, floor: 0x0d1117, grid: 0x23303f, exposure: 0.8, env: 0.7, bloom: 0.55, key: 0xfff0dc, rim: 0x6aa6ff,
    makeParts(u) {
      const candy = () => patched({ color: 0xffffff, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04 }, { emissive: "", color: /* glsl */ `
          float st = sin((vLP.x * 0.9 + vLP.y * 0.9 + vLP.z * 0.6) * 1.7);
          diffuseColor.rgb = mix(vec3(0.72, 0.03, 0.05), vec3(0.82, 0.8, 0.78), smoothstep(-0.12, 0.12, st));` }, u, "candy");
      return {
        white: candy,
        metal: () => phys(GOLD, { metalness: 1, roughness: 0.24, clearcoat: 0.6 }),
        darkmetal: () => phys(0x0d3b1f, { metalness: 0.3, roughness: 0.2, clearcoat: 1 }),
        dark: () => phys(0x0b3a1c, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 }),
        pcb: () => phys(0x0a5a28, { roughness: 0.3, clearcoat: 1 }),
        red: () => phys(0xf6f4ef, { roughness: 0.3, clearcoat: 0.8 }),
        brown: () => phys(0x4a2d1a, { roughness: 0.5 }),
      };
    },
    foot: () => phys(0xf6f4ef, { roughness: 0.25, clearcoat: 1, sheen: 1 }),
    extras({ trunkBox, legs, THREE, sim }) {
      const g = new THREE.Group(), top = trunkBox.max.z;
      const PAL = [0xff2d2d, 0xffb425, 0x35e36c, 0x3da5ff, 0xff52d6];
      const wireMat = phys(0x0c3f1c, { roughness: 0.5, flatShading: false });
      const capMat = phys(GOLD, { metalness: 1, roughness: 0.3, flatShading: false });
      const bulbs = [], lights = [];
      const bulbGeo = new THREE.SphereGeometry(0.5, 20, 14), capGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.25, 12);
      function bulb(parent, pos, idx, up = new THREE.Vector3(0, 0, 1)) {
        const c = PAL[idx % PAL.length];
        const m = new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 2, roughness: 0.1, clearcoat: 1, flatShading: false });
        const b = new THREE.Mesh(bulbGeo, m); b.scale.set(1.5, 1.5, 1.9); b.position.copy(pos);
        const cap = new THREE.Mesh(capGeo, capMat); cap.position.set(0, 0, 0.62); cap.rotation.x = Math.PI / 2;
        b.add(cap);
        const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: crossTex(), color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); gl.scale.setScalar(2.2); b.add(gl);
        parent.add(b); bulbs.push({ m, idx, gl }); return b;
      }
      // fairy lights along every femur and tibia (in the leg's own frame, so they follow the joints)
      const nodes = [];
      const stringLeg = (host, len, n, z) => {
        const parent = new THREE.Group(); host.add(parent); nodes.push(parent);
        const pts = [];
        for (let i = 0; i <= n * 2; i++) { const s = i / (n * 2); pts.push(new THREE.Vector3(len * (0.05 + 0.9 * s), 0, z - (i % 2 ? 0.55 : 0))); }
        parent.add(tube(pts, 0.07, wireMat, false, n * 8));
        for (let i = 0; i < n; i++) bulb(parent, pts[i * 2 + 1].clone().add(new THREE.Vector3(0, 0, -0.35)), i + 1);
      };
      for (const L of Object.values(legs)) {
        stringLeg(L.femur, M.femur_cm, 3, 1.5);
        stringLeg(L.tibia, M.tibia_cm, 6, 1.4);
      }
      // swag around the top plate
      const bx = trunkBox.max.x * 0.92, by = trunkBox.max.y * 0.92, z0 = top + 0.4, ring = [];
      const rim = [[bx, by], [0, by * 1.04], [-bx, by], [-bx * 1.04, 0], [-bx, -by], [0, -by * 1.04], [bx, -by], [bx * 1.04, 0]];
      for (const [x, y] of rim) ring.push(new THREE.Vector3(x, y, z0));
      const swag = new THREE.CatmullRomCurve3(ring, true);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(swag, 120, 0.09, 6, true), wireMat));
      for (let i = 0; i < 14; i++) { const p = swag.getPointAt(i / 14); bulb(g, p.clone().add(new THREE.Vector3(0, 0, -0.1)), i); }
      // star on top
      const sh = new THREE.Shape(), R = 3.4, r = 1.5;
      for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r : R; (i ? sh.lineTo : sh.moveTo).call(sh, Math.cos(a) * rad, Math.sin(a) * rad); }
      const starMat = phys(0xffc23a, { metalness: 1, roughness: 0.2, emissive: 0xffa010, emissiveIntensity: 0.7, flatShading: false });
      const star = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.7, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 3 }), starMat);
      star.rotation.x = Math.PI / 2; star.position.set(0, 0, top + 4.2); g.add(star);
      // coloured fill lights that cycle with the bulbs
      for (const [x, y] of [[bx, by], [-bx, by], [-bx, -by], [bx, -by]]) { const l = new THREE.PointLight(0xff3030, 14, 70, 2); l.position.set(x, y, top + 3); g.add(l); lights.push(l); }
      const sl = new THREE.PointLight(0xffc060, 30, 80, 2); sl.position.set(0, 0, top + 9); g.add(sl);
      const col = new THREE.Color();
      return {
        group: g, scene: [], nodes,
        update(t, dt) {
          for (const b of bulbs) { const w = Math.max(0, Math.sin(t * 2.6 - b.idx * 0.75)); b.m.emissiveIntensity = 0.7 + 4.6 * w * w; b.gl.material.opacity = Math.pow(w, 8) * 0.9; b.gl.scale.setScalar(1.4 + 1.8 * Math.pow(w, 8)); }
          lights.forEach((l, i) => { l.color.set(PAL[(Math.floor(t * 1.4) + i) % PAL.length]); l.intensity = 12 + 10 * Math.sin(t * 3 + i); });
          star.rotation.z = Math.sin(t * 0.8) * 0.5; starMat.emissiveIntensity = 0.6 + 0.3 * Math.sin(t * 3);
        },
        dispose() {},
      };
    },

    fine({ legs, THREE }) {
      const g = new THREE.Group(), nodes = [];
      const satin = phys(0xc4121c, { roughness: 0.32, sheen: 1, sheenColor: new THREE.Color(0xff8a8a), sheenRoughness: 0.4, clearcoat: 0.3, flatShading: false });
      const goldM = phys(GOLD, { metalness: 1, roughness: 0.28, flatShading: false });
      const leafM = phys(0x0f5a26, { roughness: 0.3, clearcoat: 0.9, side: THREE.DoubleSide, flatShading: false });
      const berryM = phys(0xd01822, { roughness: 0.15, clearcoat: 1, flatShading: false });
      const bow = () => {
        const b = new THREE.Group();
        for (const s of [1, -1]) { const loop = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.2, 10, 24), satin); loop.rotation.x = Math.PI / 2; loop.scale.set(1.35, 1, 0.8); loop.position.set(0, s * 0.95, 0.35); loop.rotation.z = s * 0.3; b.add(loop); }
        const knot = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.55), satin); knot.position.z = 0.3; b.add(knot);
        for (const s of [1, -1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 1.7), satin); t.position.set(-0.55, s * 0.4, -0.25); t.rotation.y = 0.35; t.rotation.x = s * 0.3; b.add(t); }
        const pin = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), goldM); pin.position.z = 0.62; b.add(pin);
        return b;
      };
      for (const L of Object.values(legs)) { const b = bow(); b.position.set(1.6, 0, 0.7); L.hip.add(b); nodes.push(b); }
      // holly sprigs on the top plate
      const ls = new THREE.Shape(); ls.moveTo(0, 0); ls.quadraticCurveTo(0.9, 0.55, 1.9, 0); ls.quadraticCurveTo(0.9, -0.55, 0, 0);
      const leafG = new THREE.ShapeGeometry(ls);
      for (const sy of [1, -1]) {
        const h = new THREE.Group(); h.position.set(0, sy * 6.4, 0.14);
        for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(leafG, leafM); l.rotation.set(0.28, 0, k * 2.094 + sy); h.add(l); }
        for (const [x, y] of [[0.2, 0.15], [-0.25, 0.1], [0.05, -0.28]]) { const bb = new THREE.Mesh(new THREE.SphereGeometry(0.33, 12, 10), berryM); bb.position.set(x, y, 0.35); h.add(bb); }
        g.add(h);
      }
      // Rudolph: antlers hung with baubles, and a glowing red nose
      const antM = phys(0x6b4529, { roughness: 0.7, flatShading: false });
      const baubM = (c) => phys(c, { metalness: 1, roughness: 0.08, clearcoat: 1, flatShading: false });
      const sways = [];
      for (const sg of [1, -1]) {
        const V = (a) => new THREE.Vector3(a[0], a[1] * sg, a[2]);
        const main = [[0, 2.0, 3.1], [-0.4, 3.0, 5.6], [-0.9, 4.4, 8.2], [-1.3, 5.6, 10.8]];
        const tines = [[[-0.4, 3.0, 5.6], [0.7, 3.9, 7.2], [1.4, 4.3, 8.8]], [[-0.9, 4.4, 8.2], [-2.2, 5.0, 9.4], [-3.1, 5.3, 10.9]]];
        const ant = new THREE.Group();
        ant.add(tube(main.map(V), 0.2, antM, false, 32)); tines.forEach((t) => ant.add(tube(t.map(V), 0.14, antM, false, 20)));
        [[main[3], 0xd01822], [tines[0][2], 0xe6b43a], [tines[1][2], 0x2f7cf0]].forEach(([pt, c], k) => {
          const piv = new THREE.Group(); piv.position.copy(V(pt));
          const str = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), goldM); str.rotation.x = Math.PI / 2; str.position.z = -0.45;
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 10), goldM); cap.rotation.x = Math.PI / 2; cap.position.z = -0.9;
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), baubM(c)); ball.position.z = -1.45;
          piv.add(str, cap, ball); ant.add(piv); sways.push({ piv, ph: k * 1.3 + sg });
        });
        g.add(ant);
      }
      const noseM = new THREE.MeshPhysicalMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 1.5, roughness: 0.15, clearcoat: 1 });
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.62, 22, 16), noseM); nose.position.set(5.0, 0, 1.55); g.add(nose);
      // tinsel spiralled round every thigh, pine sprigs on the plate
      const tinM = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.22, side: THREE.DoubleSide });
      const strip = new THREE.BoxGeometry(1.0, 0.07, 0.03), TIN = [0xd9a63a, 0xc4121c, 0x1f8f3c], M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), PV = new THREE.Vector3(), SC = new THREE.Vector3(1, 1, 1), CL = new THREE.Color();
      for (const L of Object.values(legs)) {
        const im = new THREE.InstancedMesh(strip, tinM, 78);
        for (let i = 0; i < 78; i++) {
          const t = i / 78, ang = t * Math.PI * 11, r = 2.55 + (i % 3) * 0.08;
          E.set(ang, 0, (((i * 37) % 11) / 11 - 0.5) * 1.3); Q.setFromEuler(E); PV.set(0.8 + 6.4 * t, Math.cos(ang) * r, 0.1 + Math.sin(ang) * r);
          M4.compose(PV, Q, SC); im.setMatrixAt(i, M4); im.setColorAt(i, CL.setHex(TIN[i % 3]));
        }
        L.femur.add(im); nodes.push(im);
      }
      const pineM = phys(0x145a2a, { roughness: 0.55, flatShading: false }), pineG = new THREE.ConeGeometry(0.1, 1.7, 5), berryG = new THREE.SphereGeometry(0.26, 12, 10), up2 = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3();
      for (const [px, py] of [[7.2, 5.4], [7.2, -5.4], [-7.2, 5.4], [-7.2, -5.4]]) {
        const im = new THREE.InstancedMesh(pineG, pineM, 28);
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * Math.PI * 2 + i * 0.4, tilt = 0.35 + ((i * 13) % 7) / 14;
          dv.set(Math.cos(a), Math.sin(a), tilt).normalize(); Q.setFromUnitVectors(up2, dv); PV.set(px, py, 0.2).addScaledVector(dv, 0.8);
          M4.compose(PV, Q, SC); im.setMatrixAt(i, M4); im.setColorAt(i, CL.setHex(i % 3 ? 0x145a2a : 0x1f7a38));
        }
        g.add(im);
        for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(berryG, berryM); b.position.set(px + Math.cos(k * 2.1) * 0.35, py + Math.sin(k * 2.1) * 0.35, 0.65); g.add(b); }
      }
      // a drift of snow on the central block
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14), phys(0xf2f6ff, { roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xbfd8ff), flatShading: false }));
      cap.scale.set(3.9, 2.35, 0.6); cap.position.set(0.4, 0, 3.2); g.add(cap);
      return { group: g, nodes, scene: [], update(t) { sways.forEach((w) => { w.piv.rotation.x = Math.sin(t * 1.7 + w.ph) * 0.16; w.piv.rotation.y = Math.cos(t * 1.3 + w.ph) * 0.1; }); noseM.emissiveIntensity = 1.0 + 0.9 * Math.sin(t * 3.2); } };
    },
  },
};


const FXSTATE = { surge: 0 };
const GROUND_CAP = 0.9;   // ground radiance rolls off below the bloom threshold (1.0), so only the robot's lights glow; groundGain evens out a bright skin

// ---------------------------------------------------------------- hook into the Play page's stage and robot
export { classify };
export const SKIN_IDS = ["stock", ...Object.keys(SKINS)];

export function createSkins({ stage, robot, T, sim }) {
  const { scene, renderer } = stage, el = renderer.domElement.parentElement;
  const U = { uTime: { value: 0 }, uRootInv: { value: new THREE.Matrix4() }, uSurge: { value: 0 } };
  const feet = LEGS.map((n) => robot.legs[n].foot);
  const parts = [];
  const tag = (group, list) => { let i = 0; for (const c of group.children) if (c.isMesh && !feet.includes(c)) { parts.push({ mesh: c, cls: classify(list[i].color), orig: c.geometry, mat0: c.material }); i++; } };
  tag(robot.trunk, T.trunk);
  for (const n of LEGS) { const L = robot.legs[n]; tag(L.hip, T.hip); tag(L.femur, T.femur); tag(L.tibia, T.tibia); }
  const foot0 = feet.map((f) => f.material);
  const trunkBox = new THREE.Box3(); T.trunk.forEach((p) => { p.geometry.computeBoundingBox(); trunkBox.union(p.geometry.boundingBox); });

  // our own key/rim lights, used while a colourway is on (the stage's bright daylight rig is dimmed)
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(60, -40, 110);
  const rim = new THREE.DirectionalLight(0x6aa0ff, 2.2); rim.position.set(-70, 80, 40);
  const lights = new THREE.Group(); lights.add(key, rim); lights.visible = false; scene.add(lights);
  const stageLights = scene.children.filter((o) => o.isLight && o !== key && o !== rim).map((l) => [l, l.intensity]);
  const saved = { env: scene.environment, envI: scene.environmentIntensity, tm: renderer.toneMapping, exp: renderer.toneMappingExposure, bg: el.style.background };

  const pm = new THREE.PMREMGenerator(renderer), envCache = {}, built = {}, creased = new Map();
  const smoothGeo = (g) => { let c = creased.get(g); if (!c) { c = toCreasedNormals(g.index ? g.toNonIndexed() : g, 0.62); creased.set(g, c); } return c; };
  const envFor = (id) => {
    if (!envCache[id]) {
      const room = new RoomEnvironment();
      for (const [x, y, z, w, h, d, col, k] of SKINS[id].envLights || []) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k) })); m.position.set(x, y, z); room.add(m); }
      envCache[id] = pm.fromScene(room, 0.03).texture;
    }
    return envCache[id];
  };
  const css = (h) => "#" + new THREE.Color(h).getHexString();
  let current = "stock", t = 0;

  // glow: a light bloom pass that replaces the stage's render call only while a colourway is on
  const origRender = renderer.render.bind(renderer); let composer = null, bloom = null, inPass = false; const sz = new THREE.Vector2();
  const glowOn = (strength) => {
    if (!composer) {
      renderer.getSize(sz);
      composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(sz.x, sz.y, { type: THREE.HalfFloatType, samples: 2 }));
      composer.addPass(new RenderPass(scene, stage.camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), strength, 0.55, 1.0); composer.addPass(bloom); composer.addPass(new OutputPass());
    }
    bloom.strength = strength;
    renderer.render = (sc, cam) => {
      if (inPass) return origRender(sc, cam);
      inPass = true;
      try { renderer.getSize(sz); const pr = renderer.getPixelRatio(); if (composer._w !== sz.x || composer._h !== sz.y || composer._pr !== pr) { composer._w = sz.x; composer._h = sz.y; composer._pr = pr; composer.setPixelRatio(pr); composer.setSize(sz.x, sz.y); } composer.render(); } finally { inPass = false; }
    };
  };
  const glowOff = () => { if (origRender) renderer.render = origRender; };

  function apply(id) {
    if (!(id in SKINS)) id = "stock";
    if (id === "stock") {
      parts.forEach((p) => { p.mesh.material = p.mat0; p.mesh.geometry = p.orig; });
      feet.forEach((f, i) => (f.material = foot0[i]));
      scene.environment = saved.env; scene.environmentIntensity = saved.envI; renderer.toneMapping = saved.tm; renderer.toneMappingExposure = saved.exp;
      glowOff(); stageLights.forEach(([l, v]) => (l.intensity = v)); lights.visible = false; el.classList.remove("skinned"); el.style.removeProperty("--skin-bg"); groundFx.uGain.value = 1; groundFx.uCap.value = 0;
    } else {
      const S = SKINS[id];
      if (!built[id]) {
        const sets = S.makeParts ? S.makeParts(U) : S.parts;
        const mats = {}; const get = (cls) => (mats[cls] ??= (() => { const m = sets[cls](); if (S.smooth) m.flatShading = false; return S.imp ? imperfect(m, S.imp) : m; })());
        built[id] = { get, foot: S.imp ? imperfect(typeof S.foot === "function" ? S.foot(U) : S.foot, S.imp * 0.6) : (typeof S.foot === "function" ? S.foot(U) : S.foot) };
        const ctx = { trunkBox, feet, legs: robot.legs, trunk: robot.trunk, THREE, sim, robot, U, stage };
        const joints = []; for (const n of LEGS) { const L = robot.legs[n]; joints.push(L.hip, L.femur, L.tibia); }
        const before = joints.map((j) => new Set(j.children));
        const ex = merge([S.extras?.(ctx), S.fine?.(ctx), S.deck?.(ctx), S.weather?.(ctx), S.det ? makeDetails(ctx, S.det) : null]);
        robot.trunk.add(ex.group); ex.scene.forEach((o) => scene.add(o));
        const scopes = [{ root: ex.group, subs: [ex.group], track: null }];
        joints.forEach((j, i) => { const added = j.children.filter((c) => !before[i].has(c)); if (added.length) scopes.push({ root: j, subs: added, track: ex.nodes }); });
        U.uRootInv.value.copy(robot.root.matrixWorld).invert(); robot.root.updateMatrixWorld(true);
        mergeStatic(ex, scopes);
        built[id].ex = ex;
      }
      const B = built[id];
      parts.forEach((p) => { p.mesh.material = B.get(p.cls); p.mesh.geometry = S.smooth ? smoothGeo(p.orig) : p.orig; });
      feet.forEach((f) => (f.material = B.foot));
      if (S.plain) {
        scene.environment = saved.env; scene.environmentIntensity = saved.envI; renderer.toneMapping = saved.tm; renderer.toneMappingExposure = saved.exp;
        glowOff(); stageLights.forEach(([l, v]) => (l.intensity = v)); lights.visible = false; el.classList.remove("skinned"); el.style.removeProperty("--skin-bg"); groundFx.uGain.value = 1; groundFx.uCap.value = 0;
      } else {
        scene.environment = envFor(id); scene.environmentIntensity = S.env; scene.environmentRotation.set(Math.PI / 2, 0, 0);
        renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = S.exposure;
        stageLights.forEach(([l, v]) => (l.intensity = v * 0.1)); key.color.setHex(S.key); rim.color.setHex(S.rim); lights.visible = true;
        glowOn(S.bloom ?? 0.4); el.style.setProperty("--skin-bg", css(S.bg)); el.classList.add("skinned"); groundFx.uGain.value = S.groundGain ?? 1; groundFx.uCap.value = GROUND_CAP;
      }
    }
    for (const k in built) { const ex = built[k].ex; if (ex) { ex.group.visible = k === id; ex.scene.forEach((o) => (o.visible = k === id)); ex.nodes.forEach((n) => (n.visible = k === id)); } }
    current = id;
    stage.invalidate();
  }

  // call every frame; returns true while the active colourway has something moving (so the stage keeps rendering)
  function update(dt) {
    if (current === "stock" || SKINS[current].plain) return false;
    t += dt; U.uTime.value = t; robot.root.updateMatrixWorld(true); U.uRootInv.value.copy(robot.root.matrixWorld).invert();
    built[current]?.ex?.update(t, dt);
    return true;
  }
  return { apply, update, isBuilt: (id) => id === "stock" || !!built[id], get current() { return current; } };
}
