import * as THREE from 'three';
import { loadVRM, measureAvatar, classifySpringBones, buildLayerSplits, applyLayer } from './avatar.js';
import { parseFBX, retargetMixamo } from './mixamo.js';
import { buildProceduralClip, PROCEDURAL_SLOTS } from './procedural.js';
import { SLOTS, SLOT_BY_ID, guessSlot } from './slots.js';
import { Baker, VARIANT_SCALE } from './bake.js';
import { scaleImage, planAtlas, renderAtlas, buildLua, totalArea } from './pack.js';

const $ = (id) => document.getElementById(id);

const state = {
  avatar: null,        // { vrm, title, author, heightM }
  fbx: [],             // [{ name, asset, clip, error }]
  assign: {},          // slotId -> 'procedural' | 'none' | 'fbx:<index>'
  previewSlot: 'idle',
  baking: false,
  baked: null,         // { anims, atlasCanvas, plan, heightPx }
  backend: null,       // /api/info result when running inside VRoidNoita.exe
};
window.__vroidState = state; // for automated tests

// ---------------------------------------------------------------------------------------------
// live 3D preview
// ---------------------------------------------------------------------------------------------
const preview = {
  canvas: $('preview'),
  renderer: null, scene: null, camera: null, holder: null, mixer: null, clock: new THREE.Clock(), mode: '3d',
  bakedTime: 0,
};

function initPreview() {
  const r = new THREE.WebGLRenderer({ canvas: preview.canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.outputColorSpace = THREE.SRGBColorSpace;
  preview.renderer = r;
  preview.scene = new THREE.Scene();
  const light = new THREE.DirectionalLight(0xffffff, Math.PI);
  light.position.set(0.4, 1.0, 1.2).normalize();
  preview.scene.add(light);
  preview.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  preview.holder = new THREE.Group();
  preview.scene.add(preview.holder);
  preview.camera = new THREE.PerspectiveCamera(28, 1, 0.05, 50);
  requestAnimationFrame(previewLoop);
}

function resizePreview() {
  const c = preview.canvas;
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.floor(w * preview.renderer.getPixelRatio()) || c.height !== Math.floor(h * preview.renderer.getPixelRatio())) {
    preview.renderer.setSize(w, h, false);
    preview.camera.aspect = w / h;
    preview.camera.updateProjectionMatrix();
  }
}

function placePreviewCamera() {
  const h = state.avatar ? state.avatar.heightM : 1.6;
  preview.camera.position.set(0, h * 0.55, h * 3.4);
  preview.camera.lookAt(0, h * 0.5, 0);
}

function previewLoop() {
  requestAnimationFrame(previewLoop);
  const dt = Math.min(0.05, preview.clock.getDelta());
  if (state.baking || !preview.renderer) return;
  resizePreview();
  if (preview.mode === 'baked' && state.baked) {
    drawBakedPreview(dt);
    return;
  }
  if (state.avatar) {
    preview.holder.rotation.y = (90 - Number($('yaw').value)) * Math.PI / 180;
    if (preview.mixer) preview.mixer.update(dt);
    state.avatar.vrm.update(dt);
  }
  preview.renderer.render(preview.scene, preview.camera);
}

function clipForSlot(slotId) {
  const a = state.assign[slotId];
  if (!state.avatar || !a || a === 'none') return null;
  if (a === 'procedural') return buildProceduralClip(slotId, state.avatar.vrm);
  const f = state.fbx[Number(a.slice(4))];
  return f && f.clip ? f.clip : null;
}

function playPreview(slotId) {
  state.previewSlot = slotId;
  if (preview.mode === 'baked' && state.baked) {
    preview.bakedTime = 0;
    document.querySelectorAll('.slot-row').forEach((r) => r.classList.toggle('playing', r.dataset.slot === slotId));
    $('previewLabel').textContent = `In-game look: ${SLOT_BY_ID[slotId].label}${state.baked.anims[slotId] ? '' : ' (not baked, a fallback is used)'}`;
    return;
  }
  preview.mode = '3d';
  updateModeButtons();
  if (!state.avatar) return;
  const vrm = state.avatar.vrm;
  if (preview.mixer) { preview.mixer.stopAllAction(); preview.mixer.uncacheRoot(vrm.scene); }
  vrm.humanoid.resetNormalizedPose();
  preview.mixer = new THREE.AnimationMixer(vrm.scene);
  const clip = clipForSlot(slotId);
  if (clip) preview.mixer.clipAction(clip).play();
  document.querySelectorAll('.slot-row').forEach((r) => r.classList.toggle('playing', r.dataset.slot === slotId));
  $('previewLabel').textContent = clip ? `Live 3D preview: ${SLOT_BY_ID[slotId].label}` : `Live 3D preview: ${SLOT_BY_ID[slotId].label} (no animation, uses a fallback in game)`;
}

// baked (in-game look) preview: plays the generated frames like the mod does
function drawBakedPreview(dt) {
  const b = state.baked;
  const ctx2d = preview.ctx2d || (preview.ctx2d = document.createElement('canvas').getContext('2d'));
  const r = preview.renderer;
  r.setClearColor(0x000000, 0);
  r.clear();
  const c = $('preview2d');
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.fillStyle = '#1b1712';
  g.fillRect(0, 0, w, h);
  // ground
  const groundY = Math.round(h * 0.78);
  g.fillStyle = '#4a3b2a';
  g.fillRect(0, groundY, w, h - groundY);
  const slot = b.anims[state.previewSlot] ? state.previewSlot : 'idle';
  const anim = b.anims[slot];
  if (!anim) return;
  preview.bakedTime += dt;
  const n = anim.frames.length;
  let idx = Math.floor(preview.bakedTime * anim.fps);
  idx = anim.loop ? idx % n : Math.min(idx, n - 1);
  if (!anim.loop && preview.bakedTime * anim.fps > n + 8) preview.bakedTime = 0;
  const fr = anim.frames[idx];
  // scale: show the avatar as tall as it will be on a 1440p screen at default zoom (18 world px * ~6 screen px)
  const gameH = Number($('gameHeight').value) || 18;
  const wpx = Math.min(h * 0.55, 420) / gameH; // screen pixels per Noita world pixel in this preview
  const s = (gameH * wpx) / b.heightPx;
  const ax = w / 2, ay = groundY;
  const toDraw = [];
  // the wand arm (held straight forward here; in game it turns toward the wand)
  if (b.arm && fr.shoulder) toDraw.push({ im: b.arm.img, bx: fr.shoulder[0], by: fr.shoulder[1] });
  for (let l = 0; l < 3; l++) if (fr.layers[l]) toDraw.push({ im: fr.layers[l], bx: 0, by: 0 });
  for (const { im, bx, by } of toDraw) {
    if (!im.bitmap) {
      const cv = document.createElement('canvas');
      cv.width = im.w; cv.height = im.h;
      cv.getContext('2d').putImageData(new ImageData(im.data, im.w, im.h), 0, 0);
      im.bitmap = cv;
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(im.bitmap, ax + (bx + im.ox) * s, ay + (by + im.oy) * s, im.w * s, im.h * s);
  }
  // vanilla wizard silhouette for scale
  g.fillStyle = 'rgba(180,140,255,0.25)';
  g.fillRect(ax + w * 0.22, ay - 16 * wpx, 6 * wpx, 16 * wpx);
  g.fillStyle = '#bbb';
  g.font = '12px sans-serif';
  g.fillText('vanilla wizard size', ax + w * 0.22 - 20, ay + 16);
}

function updateModeButtons() {
  $('mode3d').classList.toggle('active', preview.mode === '3d');
  $('modeBaked').classList.toggle('active', preview.mode === 'baked');
  $('modeBaked').disabled = !state.baked;
  $('preview2d').style.display = preview.mode === 'baked' ? 'block' : 'none';
  $('preview').style.visibility = preview.mode === 'baked' ? 'hidden' : 'visible';
}

// ---------------------------------------------------------------------------------------------
// UI: avatar + animations
// ---------------------------------------------------------------------------------------------
function setStatus(msg, kind = '') {
  const el = $('status');
  el.textContent = msg;
  el.className = 'status ' + kind;
}

async function onVRMFile(file) {
  try {
    setStatus(`Loading ${file.name} ...`);
    const buf = await file.arrayBuffer();
    if (state.avatar) {
      preview.holder.remove(state.avatar.vrm.scene);
    }
    const loaded = await loadVRM(buf);
    const { height } = measureAvatar(loaded.vrm);
    state.avatar = { ...loaded, heightM: height, fileName: file.name };
    preview.holder.add(loaded.vrm.scene);
    placePreviewCamera();
    $('avatarInfo').textContent = `${loaded.title}${loaded.author ? ' by ' + loaded.author : ''} - ${height.toFixed(2)} m tall, VRM ${loaded.vrm.meta?.metaVersion === '0' ? '0.x' : '1.0'}, ${loaded.vrm.springBoneManager ? loaded.vrm.springBoneManager.joints.size : 0} physics bones`;
    $('avatarName').value = loaded.title;
    // retarget the already loaded animations to the new avatar
    for (const f of state.fbx) retargetEntry(f);
    for (const s of SLOTS) if (!state.assign[s.id]) state.assign[s.id] = PROCEDURAL_SLOTS.includes(s.id) ? 'procedural' : 'none';
    state.baked = null;
    renderSlots();
    playPreview(state.previewSlot);
    updateButtons();
    setStatus('Avatar loaded. Add your Mixamo animations (optional), then press "Build & install".', 'ok');
  } catch (e) {
    console.error(e);
    setStatus('Could not load the avatar: ' + e.message, 'error');
  }
}

function retargetEntry(f) {
  if (!state.avatar) return;
  try {
    f.clip = retargetMixamo(f.asset, state.avatar.vrm);
    f.error = null;
  } catch (e) {
    f.clip = null;
    f.error = e.message;
  }
}

async function onFBXFiles(files) {
  for (const file of files) {
    if (!/\.fbx$/i.test(file.name)) continue;
    setStatus(`Reading ${file.name} ...`);
    await new Promise((r) => setTimeout(r, 0));
    const entry = { name: file.name, asset: null, clip: null, error: null };
    try {
      entry.asset = parseFBX(await file.arrayBuffer());
      retargetEntry(entry);
    } catch (e) {
      console.error(e);
      entry.error = 'Could not read FBX: ' + e.message;
    }
    state.fbx.push(entry);
    const idx = state.fbx.length - 1;
    const slot = guessSlot(file.name);
    if (slot && entry.clip && !(state.assign[slot] || '').startsWith('fbx:')) state.assign[slot] = 'fbx:' + idx;
  }
  state.baked = null;
  renderSlots();
  updateButtons();
  const bad = state.fbx.filter((f) => f.error);
  if (bad.length) setStatus(`${bad.length} animation file(s) could not be used: ${bad.map((b) => b.name + ' (' + b.error + ')').join('; ')}`, 'error');
  else setStatus(`${state.fbx.length} animation file(s) loaded. Check the slot assignments below.`, 'ok');
  playPreview(state.previewSlot);
}

function renderSlots() {
  const tbody = $('slots');
  tbody.innerHTML = '';
  for (const s of SLOTS) {
    const tr = document.createElement('tr');
    tr.className = 'slot-row';
    tr.dataset.slot = s.id;
    const td1 = document.createElement('td');
    td1.textContent = s.label;
    const td2 = document.createElement('td');
    const sel = document.createElement('select');
    const add = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); };
    if (PROCEDURAL_SLOTS.includes(s.id)) add('procedural', 'Built-in animation');
    if (s.id !== 'idle' || !PROCEDURAL_SLOTS.includes('idle')) add('none', 'Not used (reuse a similar animation)');
    state.fbx.forEach((f, i) => { if (f.clip) add('fbx:' + i, f.name); });
    sel.value = state.assign[s.id] || (PROCEDURAL_SLOTS.includes(s.id) ? 'procedural' : 'none');
    state.assign[s.id] = sel.value;
    sel.addEventListener('change', () => { state.assign[s.id] = sel.value; state.baked = null; updateButtons(); playPreview(s.id); });
    td2.appendChild(sel);
    const td3 = document.createElement('td');
    const btn = document.createElement('button');
    btn.textContent = '▶';
    btn.title = 'Preview';
    btn.className = 'small';
    btn.addEventListener('click', () => playPreview(s.id));
    td3.appendChild(btn);
    tr.append(td1, td2, td3);
    tbody.appendChild(tr);
  }
  document.querySelectorAll('.slot-row').forEach((r) => r.classList.toggle('playing', r.dataset.slot === state.previewSlot));
}

function updateButtons() {
  $('build').disabled = !state.avatar || state.baking;
  $('saveFiles').disabled = !state.baked || state.baking;
  updateModeButtons();
}

// ---------------------------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------------------------
const MAX_FRAMES_PER_ANIM = 72;
const tick = () => new Promise((r) => setTimeout(r, 0));

async function build({ install = true } = {}) {
  if (!state.avatar || state.baking) return;
  state.baking = true;
  updateButtons();
  const vrm = state.avatar.vrm;
  const heightPx = Number($('quality').value);
  const fps = Number($('fps').value);
  const maxAtlas = Number($('maxAtlas').value);
  const physics = $('physics').checked;
  const progress = $('progress');
  let baker = null;
  try {
    if (preview.mixer) { preview.mixer.stopAllAction(); preview.mixer.uncacheRoot(vrm.scene); preview.mixer = null; }
    preview.holder.remove(vrm.scene);

    const wandArm = $('wandArm').checked;
    const physVariants = physics && $('physVariants').checked;
    const boneLayer = classifySpringBones(vrm, { enabled: physics, arm: wandArm });
    const splits = buildLayerSplits(vrm, boneLayer);
    baker = new Baker({
      vrm, splits, heightM: state.avatar.heightM, heightPx, yawDeg: Number($('yaw').value),
      physicsLayers: physics, variants: physVariants, arm: wandArm,
    });

    const jobs = SLOTS.map((s) => ({ slot: s, clip: clipForSlot(s.id) })).filter((j) => j.clip);
    if (!jobs.find((j) => j.slot.id === 'idle')) throw new Error('The "Idle" slot needs an animation.');
    const anims = {};
    let done = 0;
    for (const job of jobs) {
      setStatus(`Rendering "${job.slot.label}" ...`);
      // very long clips (e.g. a 15 s dance) are sampled at a lower rate so they do not eat the whole atlas
      const clipFps = Math.max(6, Math.min(fps, MAX_FRAMES_PER_ANIM / Math.max(0.1, job.clip.duration)));
      const frames = await baker.bakeClip(job.clip, {
        fps: clipFps, loop: job.slot.loop, vel: job.slot.vel,
        onFrame: async (f, n) => {
          progress.value = (done + (f + 1) / n) / jobs.length;
          if (f % 2 === 0) await tick();
        },
      });
      anims[job.slot.id] = { fps: clipFps, loop: job.slot.loop, vel: job.slot.vel, frames };
      done++;
    }
    setStatus('Rendering the wand arm ...');
    await tick();
    const arm = baker.bakeArm();
    baker.dispose();
    baker = null;
    applyLayer(splits, -1);

    // atlas
    setStatus('Packing the sprite atlas ...');
    await tick();
    const collect = (an, ar) => {
      const list = [];
      const add = (im) => { if (im) list.push(im); };
      for (const a of Object.values(an)) {
        for (const f of a.frames) {
          f.layers.forEach(add);
          f.variants.hair.forEach(add);
          f.variants.cloth.forEach(add);
        }
      }
      if (ar) add(ar.img);
      return list;
    };
    const sc = (im, k) => (im ? scaleImage(im, k) : null);
    const scaleAll = (k) => {
      const out = {};
      for (const [key, a] of Object.entries(anims)) {
        out[key] = { ...a, frames: a.frames.map((f) => ({
          layers: f.layers.map((im) => sc(im, k)),
          pivots: f.pivots.map((p) => (p == null ? null : Math.round(p * k))),
          shoulder: f.shoulder ? f.shoulder.map((v) => Math.round(v * k)) : null,
          variants: { hair: f.variants.hair.map((im) => sc(im, k)), cloth: f.variants.cloth.map((im) => sc(im, k)) },
        })) };
      }
      return out;
    };
    let images = collect(anims, arm);
    let factor = 1;
    const cap = maxAtlas * maxAtlas * 0.8;
    const area = totalArea(images);
    if (area > cap) factor = Math.sqrt(cap / area);
    let plan = null;
    let finalAnims = anims;
    let finalArm = arm;
    for (let attempt = 0; attempt < 12; attempt++) {
      if (factor < 0.999) {
        finalAnims = scaleAll(factor);
        finalArm = arm ? { img: scaleImage(arm.img, factor), hand: arm.hand.map((v) => v * factor) } : null;
        images = collect(finalAnims, finalArm);
      }
      plan = planAtlas(images, maxAtlas);
      if (plan) break;
      factor *= 0.92;
      await tick();
    }
    if (!plan) throw new Error('The animations do not fit into the atlas. Lower the quality or frame rate.');
    const finalHeightPx = heightPx * factor;
    const atlas = renderAtlas(images, plan);
    const canvas = document.createElement('canvas');
    canvas.width = atlas.width;
    canvas.height = atlas.height;
    canvas.getContext('2d').putImageData(new ImageData(atlas.pixels, atlas.width, atlas.height), 0, 0);
    const pngBlob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const lua = buildLua({
      name: $('avatarName').value || state.avatar.title,
      author: state.avatar.author,
      atlasPath: 'mods/vroid_avatar/files/avatar_atlas.png',
      plan, heightPx: finalHeightPx, defaultHeight: Number($('gameHeight').value), anims: finalAnims, images, arm: finalArm, variantScale: VARIANT_SCALE,
    });
    state.baked = { anims: finalAnims, arm: finalArm, plan, heightPx: finalHeightPx, pngBlob, lua, factor };
    preview.mode = 'baked';
    preview.bakedTime = 0;
    $('previewLabel').textContent = 'In-game look (the frames that were installed)';
    const qualityNote = factor < 0.999 ? ` (reduced to ${Math.round(finalHeightPx)} px to fit the ${maxAtlas}px atlas)` : '';
    const frameCount = Object.values(finalAnims).reduce((s, a) => s + a.frames.length, 0);
    const summary = `${Object.keys(finalAnims).length} animations, ${frameCount} frames, atlas ${plan.width}x${plan.height}, avatar ${Math.round(finalHeightPx)} px tall${qualityNote}.`;

    if (install && state.backend) {
      setStatus('Installing the mod into Noita ...');
      const fd = new FormData();
      fd.append('atlas', pngBlob, 'avatar_atlas.png');
      fd.append('data', new Blob([lua], { type: 'text/plain' }), 'avatar_data.lua');
      fd.append('noitaPath', $('noitaPath').value);
      fd.append('enable', $('enableMod').checked ? '1' : '0');
      const { res, j } = await postInstall(fd);
      if (!res.ok || !j.ok) throw new Error(j.error || 'install failed');
      setStatus(`Done! ${summary}\n${j.message}`, 'ok');
    } else if (install) {
      setStatus(`Built: ${summary}\nNot running inside VRoidNoita.exe, so nothing was installed. Use "Save files" and copy them into mods/vroid_avatar/files/.`, 'ok');
    } else {
      setStatus(`Built: ${summary}`, 'ok');
    }
    progress.value = 1;
  } catch (e) {
    console.error(e);
    setStatus('Build failed: ' + e.message, 'error');
  } finally {
    if (baker) baker.dispose();
    if (state.avatar && state.avatar.vrm.scene.parent !== preview.holder) preview.holder.add(state.avatar.vrm.scene);
    state.baking = false;
    updateButtons();
    if (preview.mode !== 'baked') playPreview(state.previewSlot);
  }
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------------------------------------------------------------------------------------------
// backend (VRoidNoita.exe)
// ---------------------------------------------------------------------------------------------
function startKeepAlive() {
  const url = new URL('/api/ping', location.href).href;
  try {
    const src = `setInterval(() => fetch(${JSON.stringify(url)}).catch(() => {}), 5000);`;
    new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch {
    setInterval(() => fetch('/api/ping').catch(() => {}), 5000);
  }
}

async function postInstall(fd) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch('/api/install', { method: 'POST', body: fd });
      let j = null;
      try { j = await res.json(); } catch { j = { ok: false, error: `the converter app answered with HTTP ${res.status}` }; }
      return { res, j };
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error(`could not reach VRoidNoita.exe (${lastErr && lastErr.message}). Is its console window still open? ` +
    'Use "Save files" to keep the result, then restart VRoidNoita.exe and build again.');
}

async function initBackend() {
  try {
    const res = await fetch('/api/info');
    if (!res.ok) throw new Error();
    const info = await res.json();
    state.backend = info;
    $('noitaPath').value = info.noitaPath || '';
    $('noitaInfo').textContent = info.noitaPath
      ? (info.detected ? 'Found your Steam copy of Noita.' : 'Using the saved Noita folder.')
      : 'Noita was not found automatically. Press "Browse..." and pick the folder that contains noita.exe.';
    if (info.noitaRunning) $('noitaInfo').textContent += ' Noita is running: close it before installing so the mod list is not overwritten.';
    $('version').textContent = info.version ? 'v' + info.version : '';
    // tell VRoidNoita.exe the window is still open. A worker keeps pinging even while the page is busy
    // building (the main thread can be blocked for a long time while packing the atlas).
    startKeepAlive();
  } catch {
    state.backend = null;
    $('installBox').classList.add('nobackend');
    $('noitaInfo').textContent = 'Running without VRoidNoita.exe: the mod cannot be installed automatically.';
  }
}

async function browseNoita() {
  try {
    const res = await fetch('/api/pick-folder', { method: 'POST' });
    const j = await res.json();
    if (j.path) {
      $('noitaPath').value = j.path;
      $('noitaInfo').textContent = j.valid ? 'Folder selected.' : 'Warning: noita.exe was not found in that folder.';
    }
  } catch (e) {
    setStatus('Folder picker failed: ' + e.message, 'error');
  }
}

// ---------------------------------------------------------------------------------------------
// wiring
// ---------------------------------------------------------------------------------------------
function setupDrop(el, handler) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drag'); });
  el.addEventListener('dragleave', () => el.classList.remove('drag'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drag'); handler([...e.dataTransfer.files]); });
}

function init() {
  initPreview();
  renderSlots();
  $('vrmFile').addEventListener('change', (e) => e.target.files[0] && onVRMFile(e.target.files[0]));
  $('fbxFiles').addEventListener('change', (e) => onFBXFiles([...e.target.files]));
  setupDrop($('vrmDrop'), (files) => { const f = files.find((x) => /\.vrm$/i.test(x.name)); if (f) onVRMFile(f); });
  setupDrop($('fbxDrop'), (files) => onFBXFiles(files));
  document.body.addEventListener('dragover', (e) => e.preventDefault());
  document.body.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const vrmF = files.find((x) => /\.vrm$/i.test(x.name));
    if (vrmF) onVRMFile(vrmF);
    const fbx = files.filter((x) => /\.fbx$/i.test(x.name));
    if (fbx.length) onFBXFiles(fbx);
  });
  $('build').addEventListener('click', () => build({ install: true }));
  $('saveFiles').addEventListener('click', () => {
    if (!state.baked) return;
    saveBlob(state.baked.pngBlob, 'avatar_atlas.png');
    saveBlob(new Blob([state.baked.lua], { type: 'text/plain' }), 'avatar_data.lua');
  });
  $('browse').addEventListener('click', browseNoita);
  $('mode3d').addEventListener('click', () => { preview.mode = '3d'; updateModeButtons(); playPreview(state.previewSlot); });
  $('modeBaked').addEventListener('click', () => { if (state.baked) { preview.mode = 'baked'; preview.bakedTime = 0; updateModeButtons(); } });
  for (const id of ['quality', 'fps', 'yaw', 'physics', 'physVariants', 'wandArm', 'maxAtlas']) $(id).addEventListener('change', () => { state.baked = null; updateButtons(); });
  $('yaw').addEventListener('input', () => { $('yawValue').textContent = $('yaw').value + '°'; });
  updateButtons();
  initBackend();
}

window.__vroid = { onVRMFile, onFBXFiles, build, state, playPreview };
init();
