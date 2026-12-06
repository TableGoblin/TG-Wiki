/* Model assembler (D3262, plans/MODEL_ASSEMBLER_PLAN.md): build a miniature from parts in the browser and export an STL or a top-down
   PNG. three.js and its addons come from the pinned import map on the page; the parts index (models/parts.json) is read on open and each
   part's GLB is fetched only when it is picked. Units are millimeters: a Medium base is 25 mm (1 inch = 5 ft). Nothing is uploaded. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";

const $ = (id) => document.getElementById(id);
const STORE = "tg-model-assembler-v1", FORMAT = "tablegoblin-model-build", VERSION = 1;
const SIZE_SCALE = { tiny: 0.55, small: 0.8, medium: 1, large: 1.8, huge: 2.6, gargantuan: 3.4 };
const SIZE_SQUARES = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
const MAT_LABEL = { main: "Main", detail: "Detail", skin: "Skin", clothing: "Clothing", accent: "Accent", trim: "Trim", extra: "Extra", glow: "Glow" };
const SIZED = { body: true, extras: true };   // these follow the creature size; everything on the body follows the body
const FINISH = { part: null, matte: { m: 0, r: 0.95 }, satin: { m: 0, r: 0.55 }, metal: { m: 0.85, r: 0.35 } };
const PRESETS = [   // [label, color, finish]
  ["Iron", "#8d9399", "metal"], ["Steel", "#c2c7cc", "metal"], ["Gold", "#c9a548", "metal"], ["Bronze", "#a4723c", "metal"],
  ["Leather", "#6b4a2e", "satin"], ["Cloth", "#5a6e8c", "matte"], ["Wood", "#7a5233", "matte"], ["Stone", "#8a8a82", "matte"],
  ["Bone", "#e8dfc8", "satin"], ["Skin 1", "#f1c9a5", "satin"], ["Skin 2", "#d8a982", "satin"], ["Skin 3", "#b07a52", "satin"],
  ["Skin 4", "#7c4f32", "satin"], ["Skin 5", "#4a2e1f", "satin"], ["Green skin", "#7f9466", "satin"], ["Blue skin", "#6f8fb3", "satin"],
];

let INDEX = null, BYID = {}, SLOTS = [];
let state = blank();
let current = "body";                    // the slot the picker and the Adjust panel show
let styleFilter = "all";
const undo = [];

function blank() { return { name: "", size: "medium", parts: {} }; }
function say(msg) { $("maStatus").textContent = msg || ""; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function slug(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
function remember() { try { localStorage.setItem(STORE, JSON.stringify({ build: state, styleFilter })); } catch (e) { /* private window */ } }
function pushUndo() { undo.push(JSON.stringify(state)); if (undo.length > 60) undo.shift(); $("undoBtn").disabled = false; }
function doUndo() {
  if (!undo.length) return;
  state = JSON.parse(undo.pop()); $("undoBtn").disabled = !undo.length; changed(true);
}

// ---------------------------------------------------------------- the 3D view
const stage = $("maStage");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
stage.appendChild(renderer.domElement);
renderer.domElement.setAttribute("aria-label", "3D preview: drag to turn, pinch or scroll to zoom");
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
camera.position.set(55, 42, 70);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 14, 0); controls.enableDamping = true; controls.minDistance = 15; controls.maxDistance = 900;
controls.autoRotateSpeed = 4;
scene.add(new THREE.HemisphereLight(0xffffff, 0x445040, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(40, 90, 60); scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-50, 30, -40); scene.add(fill);
let grid = null;
function setGrid() {
  if (grid) scene.remove(grid);
  grid = new THREE.GridHelper(250, 10, 0x8a8a82, 0x8a8a82);         // 25 mm squares: one square is 5 feet
  grid.material.transparent = true; grid.material.opacity = 0.45;
  const off = SIZE_SQUARES[state.size] % 2 ? 12.5 : 0;               // an odd number of squares: the figure sits in the middle of one
  grid.position.set(off, -0.01, off);
  scene.add(grid);
}
const figure = new THREE.Group(); scene.add(figure);
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

// ---------------------------------------------------------------- parts: lazy loading
const loader = new GLTFLoader();
const cache = {};
function loadPart(id) {
  if (!cache[id]) {
    const row = BYID[id];
    cache[id] = new Promise((ok, fail) => loader.load("models/" + row.file, (g) => ok(g.scene), undefined, fail))
      .catch((e) => { delete cache[id]; throw e; });
  }
  return cache[id];
}

function partColors(slot) {
  const pick = state.parts[slot], row = pick && BYID[pick.id];
  if (!row) return {};
  const out = {};
  Object.keys(row.materials || {}).forEach((m) => {
    const own = (pick.colors || {})[m] || {};
    out[m] = { c: own.c || row.materials[m], f: own.f || "part" };
  });
  return out;
}

function instance(template, slot) {
  const obj = template.clone(true);
  const colors = partColors(slot);
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m) => {
      const c = m.clone(), want = colors[m.name];
      if (want) {
        c.color.set(want.c);
        const f = FINISH[want.f];
        if (f) { c.metalness = f.m; c.roughness = f.r; }
      }
      return c;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
  return obj;
}

let generation = 0;
async function rebuild() {
  const gen = ++generation;
  const ids = SLOTS.map((s) => state.parts[s.id] && state.parts[s.id].id).filter((id) => id && BYID[id]);
  const busy = ids.some((id) => !cache[id]);
  if (busy) say("Loading parts...");
  let templates;
  try { templates = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await loadPart(id)]))); }
  catch (e) { if (gen === generation) say("A part could not be loaded. Check your connection and try again."); return; }
  if (gen !== generation) return;
  figure.clear();
  const placed = {}, missing = [];
  SLOTS.forEach((s) => {
    const pick = state.parts[s.id];
    if (!pick || !BYID[pick.id]) return;
    let anchor = figure;
    if (s.parent) {
      const parent = placed[s.parent];
      if (!parent) { missing.push(s.label); return; }
      anchor = parent.getObjectByName(s.socket);
      if (!anchor) { missing.push(s.label); return; }
    }
    const wrap = new THREE.Group();
    const k = (pick.scale || 1) * (BYID[pick.id].default_scale || 1) * (SIZED[s.id] ? SIZE_SCALE[state.size] : 1);
    wrap.scale.set(pick.flip ? -k : k, k, k);
    const r = pick.rot || [0, 0, 0];
    wrap.rotation.set(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]));
    wrap.add(instance(templates[pick.id], s.id));
    wrap.userData.slot = s.id;
    anchor.add(wrap);
    placed[s.id] = wrap;
  });
  figure.updateMatrixWorld(true);
  if (missing.length) say(missing.join(", ") + (missing.length > 1 ? " need" : " needs") + " a part below to attach to (a base for extras, a body, or a head for a hat).");
  else if ($("maStatus").textContent === "Loading parts...") say("");
  renderCredits();
}

// ---------------------------------------------------------------- the picker
function partsFor(slot) {
  return INDEX.parts.filter((p) => p.slot === slot && (styleFilter === "all" || p.style === styleFilter)
    && (slot !== "base" || p.size === state.size));
}
function renderTabs() {
  const box = $("maSlots"); box.innerHTML = "";
  SLOTS.forEach((s) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "pill"; b.dataset.slot = s.id;
    b.setAttribute("aria-pressed", String(s.id === current));
    const has = state.parts[s.id] && BYID[state.parts[s.id].id];
    b.textContent = s.label + (has ? " ✓" : "");
    box.appendChild(b);
  });
  Array.prototype.forEach.call(document.querySelectorAll("#maStyle .pill"), (b) => b.setAttribute("aria-pressed", String(b.dataset.style === styleFilter)));
}
function styleLabel(s) { return s === "print" ? "Print" : "Low-poly"; }
function renderList() {
  const box = $("maList"); box.innerHTML = "";
  const pick = state.parts[current];
  const none = document.createElement("button"); none.type = "button"; none.className = "opt"; none.dataset.part = "";
  none.setAttribute("aria-pressed", String(!pick)); none.innerHTML = "<span>None</span><small>Leave this slot empty</small>";
  box.appendChild(none);
  const rows = partsFor(current);
  rows.forEach((p) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "opt"; b.dataset.part = p.id;
    b.setAttribute("aria-pressed", String(!!pick && pick.id === p.id));
    const name = document.createElement("span"); name.textContent = p.name;
    const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = styleLabel(p.style);
    const small = document.createElement("small"); small.textContent = p.poly_count.toLocaleString("en-US") + " triangles · " + p.license;
    b.append(name, tag, small); box.appendChild(b);
  });
  if (!rows.length) { const e = document.createElement("p"); e.className = "hint"; e.textContent = "No parts in this style for this slot yet."; box.appendChild(e); }
  const slot = SLOTS.find((s) => s.id === current);
  $("maSlotHint").textContent = current === "base" ? "Bases for the size you picked under Build (" + state.size + ")."
    : current === "armor" ? "Fits itself over the body's chest and shoulders; scale it if it sits loose."
    : current === "extras" ? "Stands on the base beside the figure: a pet, a prop or an effect."
    : slot && slot.parent ? "Attaches to the " + SLOTS.find((s) => s.id === slot.parent).label.toLowerCase() + "." : "";
}
function choose(slot, id) {
  pushUndo();
  if (!id) delete state.parts[slot];
  else state.parts[slot] = { id, scale: 1, rot: [0, 0, 0], flip: false, colors: {} };
  changed(true);
}

// ---------------------------------------------------------------- the adjust panel
function renderAdjust() {
  const pick = state.parts[current], row = pick && BYID[pick.id];
  const slot = SLOTS.find((s) => s.id === current);
  $("maAdjTitle").textContent = slot ? slot.label + (row ? ": " + row.name : "") : "";
  $("maAdjBody").hidden = !row; $("maAdjEmpty").hidden = !!row;
  if (!row) return;
  $("maScale").value = pick.scale; $("maScaleOut").value = Math.round(pick.scale * 100) + "%";
  ["X", "Y", "Z"].forEach((a, i) => { $("maRot" + a).value = pick.rot[i]; $("maRot" + a + "Out").value = pick.rot[i] + "°"; });
  $("maFlip").checked = !!pick.flip;
  const box = $("maColors"); box.innerHTML = "";
  const colors = partColors(current);
  Object.keys(colors).forEach((m) => {
    const line = document.createElement("div"); line.className = "ma-color";
    const lab = document.createElement("span"); lab.textContent = MAT_LABEL[m] || m;
    const inp = document.createElement("input"); inp.type = "color"; inp.value = colors[m].c; inp.dataset.mat = m;
    inp.setAttribute("aria-label", (MAT_LABEL[m] || m) + " color");
    const fin = document.createElement("select"); fin.dataset.finish = m; fin.setAttribute("aria-label", (MAT_LABEL[m] || m) + " finish");
    [["part", "Part's finish"], ["matte", "Matte"], ["satin", "Satin"], ["metal", "Metal"]].forEach(([v, t]) => {
      const o = document.createElement("option"); o.value = v; o.textContent = t; o.selected = colors[m].f === v; fin.appendChild(o); });
    const pre = document.createElement("select"); pre.dataset.preset = m; pre.setAttribute("aria-label", (MAT_LABEL[m] || m) + " preset");
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Preset…"; pre.appendChild(o0);
    PRESETS.forEach((p, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = p[0]; pre.appendChild(o); });
    line.append(lab, inp, fin, pre); box.appendChild(line);
  });
}
function setColor(mat, patch) {
  const pick = state.parts[current]; if (!pick) return;
  pick.colors = pick.colors || {};
  pick.colors[mat] = Object.assign({}, partColors(current)[mat], pick.colors[mat] || {}, patch);
}
let dragging = false;
function adjusting() { if (!dragging) { pushUndo(); dragging = true; } }
function adjustInput(e) {
  const t = e.target, pick = state.parts[current]; if (!pick) return;
  if (t.id === "maScale") { adjusting(); pick.scale = +t.value; }
  else if (/^maRot[XYZ]$/.test(t.id)) { adjusting(); pick.rot["XYZ".indexOf(t.id.slice(-1))] = +t.value; }
  else if (t.dataset.mat) { adjusting(); setColor(t.dataset.mat, { c: t.value }); }
  else return;
  renderAdjustOutputs(); rebuild(); remember();
}
function renderAdjustOutputs() {
  const pick = state.parts[current]; if (!pick) return;
  $("maScaleOut").value = Math.round(pick.scale * 100) + "%";
  ["X", "Y", "Z"].forEach((a, i) => { $("maRot" + a + "Out").value = pick.rot[i] + "°"; });
}
function adjustChange(e) {
  const t = e.target, pick = state.parts[current];
  dragging = false;
  if (!pick) return;
  if (t.id === "maFlip") { pushUndo(); pick.flip = t.checked; changed(false); }
  else if (t.dataset.finish) { pushUndo(); setColor(t.dataset.finish, { f: t.value }); changed(false); }
  else if (t.dataset.preset) {
    if (t.value === "") return;
    const p = PRESETS[+t.value]; pushUndo(); setColor(t.dataset.preset, { c: p[1], f: p[2] }); changed(true);
  }
}
function swapHands() {
  pushUndo();
  const a = state.parts.main_hand, b = state.parts.off_hand;
  if (b) state.parts.main_hand = b; else delete state.parts.main_hand;
  if (a) state.parts.off_hand = a; else delete state.parts.off_hand;
  changed(true);
}
function resetPart() {
  const pick = state.parts[current]; if (!pick) return;
  pushUndo(); state.parts[current] = { id: pick.id, scale: 1, rot: [0, 0, 0], flip: false, colors: {} }; changed(true);
}

// ---------------------------------------------------------------- size and style
function setSize(size) {
  if (!SIZE_SCALE[size] || size === state.size) return;
  pushUndo();
  state.size = size;
  const base = state.parts.base && BYID[state.parts.base.id];
  if (base) {
    const style = base.style;
    const next = INDEX.parts.find((p) => p.slot === "base" && p.size === size && p.style === style)
      || INDEX.parts.find((p) => p.slot === "base" && p.size === size);
    if (next) state.parts.base.id = next.id;
  }
  setGrid(); changed(true); frame();
}
function convertStyle(style) {
  pushUndo();
  let n = 0;
  Object.keys(state.parts).forEach((slot) => {
    const row = BYID[state.parts[slot].id]; if (!row || row.style === style) return;
    const twin = INDEX.parts.find((p) => p.slot === slot && p.style === style && p.id.replace(/^[a-z]+-/, "") === row.id.replace(/^[a-z]+-/, ""));
    if (twin) { state.parts[slot].id = twin.id; n++; }
  });
  changed(true);
  say(n ? "Switched " + n + " part" + (n > 1 ? "s" : "") + " to " + styleLabel(style).toLowerCase() + "." : "Every part is already " + styleLabel(style).toLowerCase() + ".");
}

function frame() {
  const k = SIZE_SCALE[state.size];
  controls.target.set(0, 14 * k, 0);
  camera.position.set(55 * k, 42 * k, 70 * k);
  controls.update();
}

// ---------------------------------------------------------------- credits
function renderCredits() {
  const box = $("maCredits"); box.innerHTML = "";
  const ids = SLOTS.map((s) => state.parts[s.id] && state.parts[s.id].id).filter((id) => id && BYID[id]);
  if (!ids.length) { box.innerHTML = '<p class="hint">Pick a part to see its license here.</p>'; return; }
  ids.forEach((id) => {
    const p = BYID[id], li = document.createElement("li");
    const a = document.createElement("a"); a.href = p.source_url; a.textContent = p.name; a.rel = "noopener";
    li.append(a, document.createTextNode(" (" + styleLabel(p.style).toLowerCase() + ") — "));
    if (p.license_url) { const l = document.createElement("a"); l.href = p.license_url; l.rel = "noopener"; l.textContent = p.license; li.append(l); }
    else li.append(document.createTextNode(p.license));
    li.append(document.createTextNode(", by " + p.author + (p.pack ? " (" + p.pack + ")" : "")));
    box.appendChild(li);
  });
}

// ---------------------------------------------------------------- exports
function fileName(ext) { return "model-" + (slug(state.name) || "miniature") + ext; }
function downloadBlob(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
function hasMesh() { let n = 0; figure.traverse((o) => { if (o.isMesh) n++; }); return n > 0; }

function topDownPng(px) {
  figure.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(figure);
  const baseRow = state.parts.base && BYID[state.parts.base.id];
  const baseR = baseRow ? (INDEX.sizes.find((s) => s.id === baseRow.size) || { base_mm: 25 }).base_mm / 2 : 0;
  const half = Math.max(baseR, Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)) * 1.03;
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 5000);
  cam.position.set(0, box.max.y + 100, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);   // the figure's front faces the bottom of the picture
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(px, px, false); r.setClearColor(0x000000, 0);
  const shot = new THREE.Scene();
  shot.add(new THREE.HemisphereLight(0xffffff, 0x445040, 1.7));
  const top = new THREE.DirectionalLight(0xffffff, 2.0); top.position.set(20, 100, 40); shot.add(top);
  const parent = figure.parent; shot.add(figure);
  r.render(shot, cam);
  parent.add(figure);
  return new Promise((ok) => r.domElement.toBlob((blob) => { r.dispose(); r.forceContextLoss(); ok(blob); }, "image/png"));
}
async function exportPng(copy) {
  if (!hasMesh()) { say("Add a part first."); return; }
  const blob = await topDownPng(+$("maPngSize").value || 512);
  if (!copy) { downloadBlob(blob, fileName(".png")); say("Downloaded " + fileName(".png") + "."); return; }
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    say("Copied. Open the Token creator and paste (Ctrl+V) to frame it.");
  } catch (e) { downloadBlob(blob, fileName(".png")); say("This browser can't copy pictures, so it downloaded " + fileName(".png") + " instead."); }
}
function exportStl() {
  if (!hasMesh()) { say("Add a part first."); return; }
  figure.updateMatrixWorld(true);
  const zUp = new THREE.Matrix4().makeRotationX(Math.PI / 2);          // slicers stand models on Z; three.js stands them on Y
  const out = new THREE.Scene();
  figure.traverse((o) => {
    if (!o.isMesh) return;
    const m = new THREE.Matrix4().multiplyMatrices(zUp, o.matrixWorld);
    let g = o.geometry.clone().applyMatrix4(m);
    if (m.determinant() < 0) {                                         // a flipped part: turn its triangles back outward
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      g.index.needsUpdate = true;
    }
    out.add(new THREE.Mesh(g));
  });
  out.updateMatrixWorld(true);
  const data = new STLExporter().parse(out, { binary: true });
  downloadBlob(new Blob([data], { type: "model/stl" }), fileName(".stl"));
  say("Downloaded " + fileName(".stl") + " (millimeters; a Medium base is 25 mm).");
}
function buildFile() {
  const parts = {};
  SLOTS.forEach((s) => {
    const p = state.parts[s.id]; if (!p || !BYID[p.id]) return;
    parts[s.id] = { id: p.id, scale: p.scale, rot: p.rot, flip: !!p.flip, colors: p.colors || {} };
  });
  return { format: FORMAT, version: VERSION, name: state.name || "", size: state.size, parts };
}
function saveBuild() {
  downloadBlob(new Blob([JSON.stringify(buildFile(), null, 1)], { type: "application/json" }), (slug(state.name) || "miniature") + ".tgmodel.json");
  say("Saved the build file.");
}
function num(v, lo, hi, d) { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; }
function readBuild(d) {
  if (!d || d.format !== FORMAT) throw new Error("not a build");
  const out = blank(), dropped = [];
  out.name = String(d.name || "").slice(0, 80);
  out.size = SIZE_SCALE[d.size] ? d.size : "medium";
  Object.keys(d.parts || {}).forEach((slot) => {
    const p = d.parts[slot];
    if (!SLOTS.some((s) => s.id === slot) || !p || !BYID[p.id] || BYID[p.id].slot !== slot) { dropped.push(p && p.id || slot); return; }
    const colors = {};
    Object.keys(p.colors || {}).forEach((m) => {
      const c = p.colors[m] || {};
      if (!(m in (BYID[p.id].materials || {}))) return;
      colors[m] = { c: /^#[0-9a-f]{6}$/i.test(c.c) ? c.c : BYID[p.id].materials[m], f: FINISH.hasOwnProperty(c.f) ? c.f : "part" };
    });
    const rot = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
    out.parts[slot] = { id: p.id, scale: num(p.scale, 0.5, 2, 1), rot: [0, 1, 2].map((i) => num(rot[i], -180, 180, 0)), flip: !!p.flip, colors };
  });
  return { build: out, dropped };
}
function openBuild(file) {
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const { build, dropped } = readBuild(JSON.parse(fr.result));
      pushUndo(); state = build; setGrid(); frame(); changed(true);
      say("Opened " + (build.name || file.name) + "." + (dropped.length ? " Left out parts this page doesn't have: " + dropped.join(", ") + "." : ""));
    } catch (e) { say("That isn't a model build file (.tgmodel.json)."); }
  };
  fr.readAsText(file);
}

// ---------------------------------------------------------------- wiring
function changed(all) {
  if (all) { renderTabs(); renderList(); renderAdjust(); }
  $("maName").value = state.name; $("maSize").value = state.size;
  rebuild(); remember();
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.slot) { current = t.dataset.slot; renderTabs(); renderList(); renderAdjust(); openSheet(); }
  else if (t.closest("#maList") && t.dataset.part !== undefined) choose(current, t.dataset.part);
  else if (t.dataset.style) { styleFilter = t.dataset.style; renderTabs(); renderList(); remember();
    $("maConvert").hidden = styleFilter === "all"; $("maConvert").textContent = "Switch the whole build to " + (styleFilter === "print" ? "print" : "low-poly"); }
  else if (t.id === "maConvert") convertStyle(styleFilter);
  else if (t.id === "undoBtn") doUndo();
  else if (t.id === "maSwap") swapHands();
  else if (t.id === "maReset") resetPart();
  else if (t.id === "maRemove") choose(current, "");
  else if (t.id === "maSpin") { controls.autoRotate = !controls.autoRotate; t.setAttribute("aria-pressed", String(controls.autoRotate)); }
  else if (t.id === "maFrame") frame();
  else if (t.id === "maPng") exportPng(false);
  else if (t.id === "maCopy") exportPng(true);
  else if (t.id === "maStl") exportStl();
  else if (t.id === "maSave") saveBuild();
  else if (t.id === "maNew") { pushUndo(); state = starter(); setGrid(); frame(); changed(true); say("Started a new build."); }
  else if (t.id === "maSheetBtn") toggleSheet();
});
$("maAdjust").addEventListener("input", adjustInput);
$("maAdjust").addEventListener("change", adjustChange);
$("maSize").addEventListener("change", (e) => setSize(e.target.value));
$("maName").addEventListener("change", (e) => { pushUndo(); state.name = e.target.value.slice(0, 80); remember(); });
$("maOpen").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) openBuild(f); e.target.value = ""; });
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) {
    e.preventDefault(); doUndo();
  }
});

// The parts panel is a bottom sheet on a phone: tap its handle to raise or lower it.
const sheet = $("maSide");
function toggleSheet() { sheet.classList.toggle("ma-open"); $("maSheetBtn").setAttribute("aria-expanded", String(sheet.classList.contains("ma-open"))); }
function openSheet() { if (window.matchMedia("(max-width: 900px)").matches && !sheet.classList.contains("ma-open")) toggleSheet(); }

function starter() {
  const b = blank();
  const first = (slot, key) => INDEX.parts.find((p) => p.slot === slot && p.style === "lowpoly" && (!key || p.id.indexOf(key) >= 0));
  [["base", "base-medium"], ["body", "body-sturdy"], ["head", "head-plain"]].forEach(([slot, key]) => {
    const p = first(slot, key); if (p) b.parts[slot] = { id: p.id, scale: 1, rot: [0, 0, 0], flip: false, colors: {} };
  });
  return b;
}

async function start() {
  try {
    const res = await fetch("models/parts.json", { cache: "no-cache" });
    INDEX = await res.json();
  } catch (e) { say("The parts list could not be loaded. Check your connection and reload the page."); return; }
  INDEX.parts.forEach((p) => { BYID[p.id] = p; });
  SLOTS = INDEX.slots;
  $("maCount").textContent = INDEX.parts.length + " parts";
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) || "null"); } catch (e) { saved = null; }
  if (saved && saved.styleFilter) styleFilter = saved.styleFilter;
  try { state = saved && saved.build ? readBuild(Object.assign({ format: FORMAT }, saved.build)).build : starter(); } catch (e) { state = starter(); }
  $("maConvert").hidden = styleFilter === "all";
  $("maConvert").textContent = "Switch the whole build to " + (styleFilter === "print" ? "print" : "low-poly");
  document.documentElement.classList.add("ma-ready");
  setGrid(); resize(); frame(); changed(true);
}
window.TG_MODEL_ASSEMBLER = { get state() { return state; }, figure, readBuild, buildFile };   // for the browser check and the tests' eyes only
start();
