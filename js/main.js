import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SPECIES } from "./species.js";
import { fetchAllPooled, loadSnapshot } from "./gbif.js";
import { initAudio, toggleMute, isMuted, playSong, stopSong } from "./song.js";

const el = (id) => document.getElementById(id);

/* ---------- scene ---------- */
const container = el("scene");
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x02060f, 0.0016);

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.1, 2000);
camera.position.set(0, 8, 26);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.28, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 8;
controls.maxDistance = 90;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.28;
controls.addEventListener("start", () => (controls.autoRotate = false));

scene.add(new THREE.AmbientLight(0x2a3d5c, 0.55));
const key = new THREE.DirectionalLight(0xcfe4ff, 1.5);
key.position.set(6, 14, 40);
scene.add(key);
const rim = new THREE.DirectionalLight(0x2f6f9c, 0.4);
rim.position.set(-24, -6, -20);
scene.add(rim);

/* ---------- faint deep-sea starfield ---------- */
{
  const n = 1800, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = 400 + Math.random() * 600;
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph);
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({
    color: 0x6f86b0, size: 1.1, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  })));
}

/* ---------- the ocean world ---------- */
const EARTH_R = 6;
const earthGroup = new THREE.Group();
scene.add(earthGroup);

const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin("anonymous");
const TEX = "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r152/examples/textures/planets/";

const earthMat = new THREE.MeshStandardMaterial({
  color: 0x18415e, roughness: 0.9, metalness: 0.0,
  emissive: new THREE.Color(0x0a2c3e), emissiveIntensity: 0.0,
});
texLoader.load(TEX + "earth_atmos_2048.jpg", (t) => { t.colorSpace = THREE.SRGBColorSpace; earthMat.map = t; earthMat.needsUpdate = true; });
// ocean mask (water = bright) drives a soft teal glow so seas read as "alive"
texLoader.load(TEX + "earth_specular_2048.jpg", (t) => {
  earthMat.emissiveMap = t; earthMat.emissiveIntensity = 0.12; earthMat.needsUpdate = true;
});
const earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 96, 96), earthMat);
earthGroup.add(earth);

// teal atmosphere rim
const atmos = new THREE.Mesh(
  new THREE.SphereGeometry(EARTH_R * 1.13, 64, 64),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Color(0x3fd8e0) } },
    vertexShader: `varying vec3 vN; varying vec3 vP;
      void main(){ vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 c; varying vec3 vN; varying vec3 vP;
      void main(){ float f=pow(0.55+dot(normalize(vN),normalize(vP)),5.0); gl_FragColor=vec4(c, clamp(f,0.,1.)*0.4); }`,
  })
);
earthGroup.add(atmos);

/* ---------- helpers ---------- */
function latLonToVec(lat, lon, r) {
  const la = THREE.MathUtils.degToRad(lat), lo = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(
    r * Math.cos(la) * Math.cos(lo),
    r * Math.sin(la),
    -r * Math.cos(la) * Math.sin(lo)
  );
}

// round soft sprite for sighting points
const dotTex = (() => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 48;
  const c = cv.getContext("2d");
  const g = c.createRadialGradient(24, 24, 0, 24, 24, 24);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.7)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g; c.fillRect(0, 0, 48, 48);
  return new THREE.CanvasTexture(cv);
})();

/* ---------- per-species point clouds (month-aware shader) ---------- */
const pointVert = `
  attribute float aMonth;
  uniform float uMonth;      // 0.5 .. 12.5, animating
  uniform float uFocus;      // 1 = this species selected, 0.35 dimmed, 1 default
  uniform float uSize;
  varying float vAlpha;
  void main(){
    // circular distance to the active month (wrap 12)
    float d = abs(aMonth - uMonth);
    d = min(d, 12.0 - d);
    float lit = (aMonth < 0.5) ? 0.25 : smoothstep(2.2, 0.0, d); // unknown months stay faint
    vAlpha = (0.14 + lit) * uFocus;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * (0.55 + lit) * (26.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const pointFrag = `
  uniform vec3 uColor;
  uniform sampler2D uTex;
  varying float vAlpha;
  void main(){
    vec4 t = texture2D(uTex, gl_PointCoord);
    gl_FragColor = vec4(uColor, t.a * vAlpha);
  }`;

const clouds = {}; // id -> { points, mat, centroidByMonth }

function buildCloud(spec, data) {
  const pts = data.points;
  const pos = new Float32Array(pts.length * 3);
  const months = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i++) {
    const v = latLonToVec(pts[i].lat, pts[i].lon, EARTH_R * 1.012);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    months[i] = pts[i].month || 0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aMonth", new THREE.BufferAttribute(months, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMonth: { value: 1 }, uFocus: { value: 1 }, uSize: { value: 10 },
      uColor: { value: new THREE.Color(spec.color) }, uTex: { value: dotTex },
    },
    vertexShader: pointVert, fragmentShader: pointFrag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  earthGroup.add(points);
  clouds[spec.id] = { points, mat, spec };
}

/* ---------- UI: species list ---------- */
let selected = null;

function renderList() {
  const list = el("species-list");
  list.innerHTML = "";
  for (const spec of SPECIES) {
    const row = document.createElement("div");
    row.className = "sp-row";
    row.dataset.id = spec.id;
    const hex = "#" + spec.color.toString(16).padStart(6, "0");
    row.innerHTML = `
      <span class="sp-dot" style="background:${hex};box-shadow:0 0 10px ${hex}"></span>
      <div class="sp-info">
        <div class="sp-name">${spec.name}</div>
        <div class="sp-sci">${spec.sci}</div>
      </div>
      <span class="sp-count" data-count="${spec.id}">…</span>`;
    row.addEventListener("click", () => select(spec.id));
    list.appendChild(row);
  }
}

function select(id) {
  selected = id;
  const spec = SPECIES.find((s) => s.id === id);
  document.querySelectorAll(".sp-row").forEach((r) => r.classList.toggle("active", r.dataset.id === id));

  for (const key in clouds) {
    clouds[key].mat.uniforms.uFocus.value = key === id ? 1.0 : 0.12;
    clouds[key].mat.uniforms.uSize.value = key === id ? 15 : 7;
  }

  const hex = "#" + spec.color.toString(16).padStart(6, "0");
  el("detail").classList.remove("hidden-hard");
  el("d-name").textContent = spec.name;
  el("d-name").style.color = hex;
  el("d-sci").textContent = spec.sci;
  el("d-fact").textContent = spec.fact;
  el("d-mig").textContent = spec.migration;
  el("d-size").textContent = spec.length + " · " + spec.weight;
  const c = clouds[id];
  el("d-records").textContent = c ? c.spec._total.toLocaleString("en-IN") + " sightings on record" : "";

  initAudio();
  const dur = playSong(spec);
  const badge = el("singing");
  badge.classList.remove("hidden-hard");
  badge.querySelector("span").textContent = spec.name + " is singing…";
  badge.style.borderColor = hex;
  clearTimeout(select._t);
  if (dur) select._t = setTimeout(() => badge.classList.add("hidden-hard"), dur + 400);
}

el("d-close").addEventListener("click", () => {
  selected = null;
  stopSong();
  el("detail").classList.add("hidden-hard");
  el("singing").classList.add("hidden-hard");
  document.querySelectorAll(".sp-row").forEach((r) => r.classList.remove("active"));
  for (const key in clouds) { clouds[key].mat.uniforms.uFocus.value = 1; clouds[key].mat.uniforms.uSize.value = 10; }
});
el("replay").addEventListener("click", () => { if (selected) select(selected); });

/* ---------- month scrubber ---------- */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
let month = 1;         // 1..12 (float while animating)
let playing = true;

const slider = el("month-slider");
slider.addEventListener("input", () => { playing = false; el("play").textContent = "▶"; month = parseFloat(slider.value); applyMonth(); });
el("play").addEventListener("click", () => {
  playing = !playing;
  el("play").textContent = playing ? "⏸" : "▶";
});

function applyMonth() {
  for (const key in clouds) clouds[key].mat.uniforms.uMonth.value = month;
  const mi = Math.min(11, Math.max(0, Math.round(month) - 1));
  el("month-label").textContent = MONTHS[mi];
}

/* ---------- audio toggle ---------- */
el("mute").textContent = isMuted() ? "🔇" : "🔊";
el("mute").addEventListener("click", () => { initAudio(); el("mute").textContent = toggleMute() ? "🔇" : "🔊"; });
addEventListener("pointerdown", function once() { initAudio(); removeEventListener("pointerdown", once); });

/* ---------- animate ---------- */
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  earthGroup.rotation.y += dt * 0.012;
  if (playing) {
    month += dt * 0.55;           // ~22s for a full year
    if (month >= 13) month = 1;
    slider.value = month;
    applyMonth();
  }
  controls.update();
  composer.render();
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// debug hook for live tuning
window.__ow = { scene, camera, bloom, earthMat, renderer };

/* ---------- boot ---------- */
renderList();
applyMonth();
animate();

(async function load() {
  let grand = 0;
  let revealed = false;
  const reveal = () => {
    if (revealed) return; revealed = true;
    el("loader").classList.add("gone");
    ["topbar", "left-panel", "timebar", "fabs"].forEach((id) => el(id).classList.remove("hidden"));
    setTimeout(() => { const l = el("loader"); if (l) l.remove(); }, 900);
  };
  const place = (spec, data) => {
    const cEl = document.querySelector(`[data-count="${spec.id}"]`);
    if (!data) { spec._total = 0; if (cEl) cEl.textContent = "—"; return; }
    spec._total = data.total;
    buildCloud(spec, data);
    if (cEl) cEl.textContent = data.points.length;
    grand += data.total;
    el("total-count").textContent = grand.toLocaleString("en-IN");
  };

  // Primary path: the pre-built snapshot of real GBIF data (instant).
  const snap = await loadSnapshot();
  if (snap) {
    for (const spec of SPECIES) place(spec, snap[spec.id] || null);
    reveal();
    return;
  }

  // Fallback: fetch live from GBIF (slow, but keeps the site working).
  el("loader-status").textContent = "Diving for whales (live)…";
  await new Promise((r) => setTimeout(r, 1000));
  await fetchAllPooled(SPECIES,
    (spec, data) => { place(spec, data); reveal(); },
    (done, all) => { el("loader-status").textContent = `Diving for whales… ${done}/${all}`; }
  );
  reveal();
})();
