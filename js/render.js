'use strict';
/* ------------------------------------------------------------------
   3D rendering (three.js). The simulation is flat: sim (x, y) maps to
   world (x, 0, y). Two stacked canvases:
     #gl    - the lit 3D scene: models, asteroids, shields, events
     #game  - a transparent 2D overlay drawn in screen space: selection
              rings, health bars, lasers, blast warnings, event paths.
   LIGHTING (config.js) holds every light / colour setting.
------------------------------------------------------------------- */

const cam = { x: 0, y: 0, zoom: 1 };           // x, y = the point on the map the camera looks at
let cv, ctx, glCv, mmCv, mmCtx, fogCv, fogCtx, fogImg, VW = 0, VH = 0, DPR = 1;
let renderer, scene, camera3, sun, fogTex, fogPlane, starField, border, flashLights = [], evLights = [];
const objs = new Map();                          // entity id -> THREE.Group
const evObjs = new Map();                        // event -> THREE.Group
const shotPool = [], blastPool = [], domePool = [];
const loadedModels = {};                         // type -> THREE.Object3D loaded from MODEL_FILES
const V3 = () => new THREE.Vector3();
const _v = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;

function initRender() {
  cv = document.getElementById('game'); ctx = cv.getContext('2d');
  glCv = document.getElementById('gl');
  mmCv = document.getElementById('minimap'); mmCtx = mmCv.getContext('2d');
  fogCv = document.createElement('canvas'); fogCtx = fogCv.getContext('2d');
  const L = LIGHTING;
  renderer = new THREE.WebGLRenderer({ canvas: glCv, antialias: true });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = L.exposure;
  scene = new THREE.Scene(); scene.background = new THREE.Color(L.background);
  camera3 = new THREE.PerspectiveCamera(L.fov, 1, 20, 60000);
  scene.add(new THREE.HemisphereLight(L.skyColor, L.groundColor, L.ambient));
  sun = new THREE.DirectionalLight(L.sunColor, L.sun); sun.position.set(...L.sunDir); scene.add(sun);
  const rim = new THREE.DirectionalLight(L.rimColor, L.rim); rim.position.set(-L.sunDir[0], L.sunDir[1] * 0.5, -L.sunDir[2]); scene.add(rim);
  for (let i = 0; i < 4; i++) { const p = new THREE.PointLight(L.explosionColor, 0, 700, 2); scene.add(p); flashLights.push(p); }
  // a fixed pool for black holes / wormholes / comets: the light count never changes, so shaders are not recompiled
  for (let i = 0; i < 6; i++) { const p = new THREE.PointLight('#ffffff', 0, 800, 2); scene.add(p); evLights.push(p); }
  initModelLib();
  // distant stars: a shell of points that follows the camera
  const R = makeRng(7), pos = [], colr = [];
  for (let i = 0; i < 2600; i++) {
    const a = R() * 6.2832, u = R() * 2 - 1, s = Math.sqrt(1 - u * u), d = 30000;
    pos.push(Math.cos(a) * s * d, -Math.abs(u) * d * 0.9 - 200, Math.sin(a) * s * d);
    const b = 0.5 + R() * 0.5; colr.push(b * (0.8 + R() * 0.2), b * (0.8 + R() * 0.2), b);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  starField = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
  starField.frustumCulled = false; scene.add(starField);
  loadModelFiles();
  resize(); window.addEventListener('resize', resize);
}
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2); VW = window.innerWidth; VH = window.innerHeight;
  cv.width = VW * DPR; cv.height = VH * DPR;
  renderer.setPixelRatio(DPR); renderer.setSize(VW, VH, false);
  camera3.aspect = VW / VH; camera3.updateProjectionMatrix();
  aimCamera();
}

/* ART HOOK: real models listed in MODEL_FILES replace the placeholder builders (needs the page served over http). */
function loadModelFiles() {
  if (!THREE.GLTFLoader || !Object.keys(MODEL_FILES).length) return;
  const loader = new THREE.GLTFLoader();
  for (const k in MODEL_FILES) loader.load(MODEL_FILES[k], g => { loadedModels[k] = g.scene; for (const [id, o] of objs) if (o.userData.type === k) { scene.remove(o); objs.delete(id); } }, undefined, () => console.warn('Could not load model for', k));
}

/* A loaded model is scaled to the entity radius. Naming conventions inside the file (all optional):
     material named "team..."  -> tinted with the owner's colour
     node named "spin"         -> rotates all the time (rings, dishes)      node named "head"  -> turns to aim (turrets)
     node named "core"         -> pulses; hidden while a shield or reactor is down
     node named "flame"        -> shown only while the ship is moving       node named "cargo" -> shown only while carrying ore */
function useModelFile(e) {
  const o = new THREE.Group(), m = loadedModels[e.type].clone(true);
  m.scale.setScalar(e.def.radius); o.add(m);
  const col = e.owner >= 0 ? new THREE.Color(G.players[e.owner].color) : null;
  m.traverse(n => {
    if (n.isMesh && col && n.material && /^team/i.test(n.material.name || '')) {
      n.material = n.material.clone(); n.material.color.copy(col);
      if (n.material.emissive) { n.material.emissive.copy(col); n.material.emissiveIntensity = Math.max(n.material.emissiveIntensity || 0, 0.8); }
    }
    const k = (n.name || '').toLowerCase();
    if (k === 'spin' || k === 'head' || k === 'core' || k === 'flame' || k === 'cargo') o.userData[k] = n;
  });
  if (o.userData.flame) o.userData.flame.visible = false;
  return o;
}

/* ---------------- camera ---------------- */

function aimCamera() {
  const D = LIGHTING.camDistance / cam.zoom, t = LIGHTING.camTilt;
  camera3.position.set(cam.x, D * Math.sin(t), cam.y + D * Math.cos(t));
  camera3.lookAt(cam.x, 0, cam.y);
  camera3.updateMatrixWorld(); camera3.matrixWorldInverse.copy(camera3.matrixWorld).invert();
}
function clampCam() { if (G) { cam.x = clamp(cam.x, -200, G.size + 200); cam.y = clamp(cam.y, -200, G.size + 200); } aimCamera(); }
function centerCam(x, y) { cam.x = x; cam.y = y + 70 / cam.zoom; clampCam(); }
// the point on the map under a screen pixel
function screenToWorld(sx, sy) {
  _v.set(sx / VW * 2 - 1, -(sy / VH) * 2 + 1, 0.5).unproject(camera3).sub(camera3.position);
  const t = _v.y < -1e-6 ? -camera3.position.y / _v.y : 1e5;
  return { x: camera3.position.x + _v.x * t, y: camera3.position.z + _v.z * t };
}
// screen pixel of a map point at height h; .s = pixels per map unit there (0 if behind the camera)
function worldToScreen(x, y, h) {
  _v.set(x, h || 0, y).applyMatrix4(camera3.matrixWorldInverse);
  const depth = -_v.z;
  _v.applyMatrix4(camera3.projectionMatrix);
  return { x: (_v.x + 1) / 2 * VW, y: (1 - _v.y) / 2 * VH, s: depth > 1 ? VH / (2 * Math.tan(camera3.fov * Math.PI / 360) * depth) : 0 };
}
function viewPoly() { return [[0, 0], [VW, 0], [VW, VH], [0, VH]].map(([x, y]) => screenToWorld(x, y)); }

/* ---------------- overlay helpers: shapes lying on the map plane ---------------- */

// Builds a path through map points, clipped against the camera near plane in view space (a point behind the camera would project mirrored).
function gPoly(pts, closed, h) {
  const N = camera3.near, f = VH / (2 * Math.tan(camera3.fov * Math.PI / 360)), n = pts.length;
  const v = pts.map(p => { _v.set(p[0], h || 0, p[1]).applyMatrix4(camera3.matrixWorldInverse); return [_v.x, _v.y, -_v.z]; });
  const cut = (a, b) => { const k = (N - a[2]) / (b[2] - a[2]); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, N]; };
  let pen = false;
  const to = p => { const x = VW / 2 + p[0] / p[2] * f, y = VH / 2 - p[1] / p[2] * f; pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; };
  ctx.beginPath();
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = v[i], b = v[(i + 1) % n], ia = a[2] >= N, ib = b[2] >= N;
    if (closed) { if (ia) to(a); if (ia !== ib) to(cut(a, b)); continue; }
    if (ia && !pen) to(a);
    if (ia && ib) to(b); else if (ia) { to(cut(a, b)); pen = false; } else if (ib) { pen = false; to(cut(a, b)); to(b); }
  }
  if (closed && pen) ctx.closePath();
}
function gPath(pts) { gPoly(pts, true); }
function gCircle(x, y, r, a0, a1) {
  const n = r > 300 ? 48 : 28, pts = [], full = a0 === undefined;
  const from = full ? 0 : a0, to = a1 === undefined ? 6.2832 : a1;
  for (let i = 0; i < (full ? n : n + 1); i++) { const a = from + (to - from) * i / n; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
  gPoly(pts, full);
}
function gLine(x0, y0, x1, y1, h) { gPoly([[x0, y0], [x1, y1]], false, h); }
const flyH = e => e.kind === 'unit' ? 16 + e.r * 0.25 : 0;      // ships hover a little above the plane

/* ---------------- 3D object sync ---------------- */

function syncEntities() {
  const live = new Set();
  for (const e of G.ents) {
    if (e.dead) continue;
    live.add(e.id);
    let o = objs.get(e.id);
    if (o && o.userData.type !== e.type) { scene.remove(o); objs.delete(e.id); o = null; }       // a station-ship changed form
    if (!o) {
      if (loadedModels[e.type]) o = useModelFile(e);
      else o = buildModel(e);
      o.userData.type = e.type;
      scene.add(o); objs.set(e.id, o);
    }
    const vis = isVisible(e);
    o.visible = vis; if (!vis) continue;
    const u = o.userData, t = G.time;
    o.position.set(e.x, flyH(e), e.y);
    if (e.kind === 'unit') { o.rotation.y = -e.angle; if (u.flame) { u.flame.visible = e.moving; u.flame.scale.y = (u.flameBase || (u.flameBase = u.flame.scale.y)) * (0.85 + 0.25 * Math.sin(t * 40 + e.id)) * (e.hasteUntil > t ? 1.8 : 1); } }
    else if (e.kind === 'building') {
      o.scale.y = e.built ? 1 : 0.12 + 0.88 * e.progress;                                    // stations rise as they are built
      if (u.head) u.head.rotation.y = -e.angle;
    } else {
      const k = 0.6 + 0.4 * e.amount / (e.maxAmount || 1), s = e.r / e.def.radius * k;
      o.scale.set(s, s, s); o.rotation.y = e.id * 1.7 + e.spin * t * 1.2;      // from sim time: stops on pause, same at any frame rate
    }
    if (u.spin) { const rate = (u.spinRate || 1) * (e.gorgeUntil > t ? 5 : 1); if (u.spinFlat) u.spin.rotation.z = t * rate; else u.spin.rotation.y = t * rate; }
    if (u.core) { const p = 0.85 + 0.15 * Math.sin(t * (e.armT > 0 ? 30 : 3) + e.id); u.core.scale.setScalar(u.core.userData.base || (u.core.userData.base = u.core.scale.x)); u.core.scale.multiplyScalar(p); u.core.visible = !(e.def.shield && !shieldUp(e)) && !(e.def.field && isDark(e)) && !e.husk; }
    if (u.cargo) u.cargo.visible = e.carry > 0;
  }
  for (const [id, o] of objs) if (!live.has(id)) { scene.remove(o); objs.delete(id); }
}

function pooled(pool, i, make) { let o = pool[i]; if (!o) { o = make(); pool[i] = o; scene.add(o); } o.visible = true; return o; }
function hideRest(pool, n) { for (let i = n; i < pool.length; i++) pool[i].visible = false; }
const seen = (x, y) => G.revealAll || G.fog.visible[fogIndex(x, y)];

function syncEffects() {
  const t = G.time;
  // missiles and plasma bolts
  let n = 0;
  for (const s of G.shots) {
    if (!seen(s.x, s.y)) continue;
    const o = pooled(shotPool, n++, () => new THREE.Mesh(GEO.sph, glow('#ffffff', 2)));
    const plasma = s.kind === 'plasma';
    o.material = plasma ? glow('#bb99ff', 2.2) : glow('#ffb347', 2);
    o.position.set(s.x, 18, s.y); o.rotation.y = -(s.angle || 0);
    plasma ? o.scale.setScalar(5 + (s.splash || 0) * 0.05) : o.scale.set(8, 2, 2);
  }
  hideRest(shotPool, n);
  // falling meteors and flying Slingstones
  n = 0;
  for (const b of G.blasts) {
    if (!(b.owner === G.human || seen(b.x, b.y)) || (b.kind !== 'meteor' && b.kind !== 'stone')) continue;
    const o = pooled(blastPool, n++, () => new THREE.Mesh(GEO.rocks[0], mat('#8d7b68', { emissive: '#ff6a1c', emissiveIntensity: 0.9, roughness: 0.9, metalness: 0 })));
    const k = 1 - b.t / b.total;
    if (b.kind === 'stone') { o.position.set(b.sx + (b.x - b.sx) * k, 30 + Math.sin(k * Math.PI) * 260, b.sy + (b.y - b.sy) * k); o.scale.setScalar(22); }
    else { const h = (1 - k) * 900; o.position.set(b.x + h * 0.35, h, b.y - h * 0.2); o.scale.setScalar(b.r * 0.22); }
    o.rotation.set(t * 3, t * 2, 0);
  }
  hideRest(blastPool, n);
  // shield domes
  n = 0;
  for (const s of G.shields || []) {
    if (!s.built || !isVisible(s)) continue;
    const S = s.def.shield, up = shieldUp(s), o = pooled(domePool, n++, () => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, 6.2832, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      m.renderOrder = 5; return m;
    });
    const flash = clamp(1 - (t - s.shieldHit) / 0.4, 0, 1), f = clamp(s.shieldHp / S.hp, 0, 1);
    o.position.set(s.x, 0, s.y); o.scale.set(S.radius, S.radius * 0.55, S.radius);
    o.material.color.set(flash > 0 ? '#ffffff' : G.players[s.owner].color);
    o.material.opacity = up ? LIGHTING.shieldOpacity * (0.4 + 0.6 * f) + flash * 0.25 : 0.0;
  }
  hideRest(domePool, n);
  // explosion flashes light up nearby hulls
  const ex = G.fx.filter(f => f.type === 'explosion' && seen(f.x, f.y)).sort((a, b) => b.size - a.size);
  flashLights.forEach((p, i) => {
    const f = ex[i];
    if (!f) { p.intensity = 0; return; }
    p.position.set(f.x, 60, f.y); p.intensity = LIGHTING.explosionLight * (1 - f.t / f.life) * Math.min(3, f.size / 20); p.distance = 300 + f.size * 8;
  });
}

// event materials are made once per kind and kept, so a new event never compiles a shader
const EVM = {}, evMat = (k, o) => EVM[k] || (EVM[k] = new THREE.MeshBasicMaterial(o));
function syncEvents() {
  const t = G.time, live = new Set(G.events);
  let nl = 0;
  const lit = (color, k, dist, x, h, y) => { const l = evLights[nl]; if (!l) return; nl++; l.color.set(color); l.intensity = k; l.distance = dist; l.position.set(x, h, y); };
  for (const ev of G.events) {
    let o = evObjs.get(ev);
    if (!o) {
      o = new THREE.Group(); const C = EVENTS[ev.type];
      if (ev.type === 'blackhole') {
        P(o, 'sph', evMat('hole', { color: 0x000000 }), C.core, C.core, C.core, 0, 30);
        const disk = new THREE.Mesh(new THREE.RingGeometry(C.core * 1.05, C.burnR * 1.5, 48), evMat('disk', { color: '#ffb060', transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        disk.rotation.x = -AX; disk.position.y = 30; o.add(disk); o.userData.disk = disk;
        const halo = new THREE.Mesh(new THREE.RingGeometry(C.burnR * 1.5, C.capture, 48), evMat('halo', { color: '#8a4bd0', transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        halo.rotation.x = -AX; halo.position.y = 12; o.add(halo);
      } else if (ev.type === 'wormhole') {
        o.userData.mouths = ev.m.map(m => {
          const g = new THREE.Group(); g.position.set(m.x, 26, m.y);
          for (let i = 0; i < 3; i++) P(g, 'ring', glow(C.color, 1.6), 22 + i * 16, 22 + i * 16, 22 + i * 16, 0, 0, 0, AX);
          P(g, 'sph', evMat('mouth', { color: 0x05000a }), 20, 8, 20);
          o.add(g); return g;
        });
      } else if (ev.type === 'comet') {
        P(o, 'sph', glow('#dff8ff', 2.5), 20, 20, 20, 0, 40);
        const tail = P(o, 'cone', evMat('tail', { color: '#52d9ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), 26, 520, 26, 0, 40, 0);
        o.userData.tail = tail;
      } else if (ev.type === 'flare') {
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), evMat('wall', { color: C.color, transparent: true, opacity: 0.3, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        o.add(wall); o.userData.wall = wall;
      }
      scene.add(o); evObjs.set(ev, o);
    }
    const u = o.userData, active = ev.state === 'active';
    if (ev.type === 'blackhole') { o.visible = active; o.position.set(ev.x, 0, ev.y); u.disk.rotation.z = t * 1.5; if (active) lit('#ff9a50', 2.2, 900, ev.x, 80, ev.y); }
    else if (ev.type === 'wormhole') u.mouths.forEach((g, i) => { g.children.forEach((c, j) => { if (j < 3) c.rotation.z = t * (2 - j * 0.5) * (i ? -1 : 1); }); g.scale.setScalar(active ? 1 : 0.45 + 0.1 * Math.sin(t * 4)); lit(EVENTS.wormhole.color, 1.5, 500, g.position.x, 26 + 40 * g.scale.y, g.position.z); });
    else if (ev.type === 'comet') {
      o.visible = active; o.position.set(ev.x, 0, ev.y); if (active) lit('#9fe8ff', 2, 800, ev.x, 60, ev.y);
      const a = Math.atan2(ev.y1 - ev.y0, ev.x1 - ev.x0);
      u.tail.rotation.set(0, -a, AX); u.tail.position.set(-Math.cos(a) * 270, 40, -Math.sin(a) * 270);
    } else if (ev.type === 'flare') {
      o.visible = active;
      const vert = ev.dir < 2, flip = ev.dir % 2 === 1, p = flip ? G.size - ev.pos : ev.pos, S = G.size;
      u.wall.scale.set(S, 420, 1); u.wall.position.set(vert ? S / 2 : p, 210, vert ? p : S / 2); u.wall.rotation.y = vert ? 0 : AX;
    }
  }
  for (let i = nl; i < evLights.length; i++) evLights[i].intensity = 0;
  for (const [ev, o] of evObjs) if (!live.has(ev)) { drop(o); evObjs.delete(ev); }
}

// remove an object from the scene and free the GPU resources only it uses (shared GEO / MATS entries are kept)
function drop(o) {
  scene.remove(o);
  o.traverse(n => {
    const g = n.geometry, m = n.material;
    if (g && !GEO.rocks.includes(g) && !Object.values(GEO).includes(g)) g.dispose();
    if (m && !Object.values(MATS).includes(m) && !Object.values(EVM).includes(m)) { if (m.map) m.map.dispose(); m.dispose(); }
  });
}
function dropWorld() {
  if (!fogPlane) return;
  drop(fogPlane); drop(border); for (const o of scene.children.filter(c => c.userData.nebula)) drop(o);
  fogPlane = border = fogTex = null;
}

function syncWorld() {
  // fog of war: one big plane over the map, textured from a tiny canvas
  if (!fogPlane || fogPlane.userData.g !== G) {          // a new game: new map size and / or new nebulae
    dropWorld();
    updateFogCanvas(true);
    fogTex = new THREE.CanvasTexture(fogCv); fogTex.magFilter = THREE.LinearFilter; fogTex.minFilter = THREE.LinearFilter; fogTex.encoding = THREE.sRGBEncoding;
    fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(G.size, G.size), new THREE.MeshBasicMaterial({ map: fogTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    fogPlane.rotation.x = -AX; fogPlane.position.set(G.size / 2, 0, G.size / 2); fogPlane.renderOrder = 20; fogPlane.userData.g = G;
    scene.add(fogPlane);
    const S = G.size, pts = [[0, 0], [S, 0], [S, S], [0, S], [0, 0]].map(p => new THREE.Vector3(p[0], 0, p[1]));
    border = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: LIGHTING.borderColor })); scene.add(border);
    // nebula clouds far below the play plane give depth as the camera pans
    for (const nb of G.nebulae) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, `hsla(${nb.hue},75%,55%,0.5)`); g.addColorStop(1, `hsla(${nb.hue},75%,45%,0)`);
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(nb.r * 5, nb.r * 5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: LIGHTING.nebula }));
      m.rotation.x = -AX; m.position.set(nb.x, -1400 - (nb.hue % 7) * 150, nb.y); m.userData.nebula = true; m.renderOrder = -5; scene.add(m);
    }
  }
  fogPlane.visible = !G.revealAll;
  if (!G.revealAll && updateFogCanvas()) fogTex.needsUpdate = true;
  starField.position.copy(camera3.position);
}

function updateFogCanvas(force) {
  const f = G.fog;
  if (!force && !f.dirty && fogImg && fogCv.width === f.w) return false;
  if (fogCv.width !== f.w || !fogImg) { fogCv.width = fogCv.height = f.w; fogImg = fogCtx.createImageData(f.w, f.w); }
  const d = fogImg.data;
  for (let i = 0; i < f.visible.length; i++) {
    d[i * 4] = 9; d[i * 4 + 1] = 13; d[i * 4 + 2] = 24;
    d[i * 4 + 3] = f.visible[i] ? 0 : f.explored[i] ? 120 : 236;
  }
  fogCtx.putImageData(fogImg, 0, 0);
  f.dirty = false;
  return true;
}

/* ---------------- overlay: effects (swap these for real FX later) ---------------- */

function drawFx(f) {
  const k = f.t / f.life, p = worldToScreen(f.x, f.y, f.type === 'ring' ? 0 : 16);
  if (f.type === 'laser') {                             // either end may be off screen or behind the camera
    const s = p.s || worldToScreen(f.x2, f.y2, 16).s; if (!s) return;
    ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = (f.wide ? 7 : 3.5) * Math.max(0.5, s);
    gLine(f.x, f.y, f.x2, f.y2, 16); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, 1.2 * s); ctx.stroke();
    ctx.globalAlpha = 1; return;
  }
  if (!p.s) return;
  switch (f.type) {
    case 'hit':
      ctx.fillStyle = '#ffe9a8'; ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.arc(p.x, p.y, (2 + k * 5) * p.s, 0, 6.2832); ctx.fill();
      break;
    case 'spark':
      ctx.fillStyle = f.color; ctx.globalAlpha = 1 - k; ctx.fillRect(p.x - 2, p.y - 2 - k * 12 * p.s, 3, 3);
      break;
    case 'explosion': {
      const r = f.size * p.s; ctx.globalAlpha = 1 - k;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * (0.5 + k * 1.5));
      g.addColorStop(0, '#fff8dc'); g.addColorStop(0.35, '#ffb347'); g.addColorStop(1, 'rgba(255,90,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r * (0.5 + k * 1.5), 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 2; gCircle(f.x, f.y, f.size * (0.6 + k * 2.2)); ctx.stroke();
      break;
    }
    case 'ring':
      ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 2;
      gCircle(f.x, f.y, f.size * (f.shrink ? 1 - k * 0.8 : 0.3 + k)); ctx.stroke();
      break;
  }
  ctx.globalAlpha = 1;
}

function drawBars(e, selected) {
  if (e.kind === 'asteroid') return;
  const p = worldToScreen(e.x, e.y, flyH(e) + e.r * 0.9 + 14); if (!p.s) return;
  const w = Math.max(26, e.r * 2 * p.s), x = p.x - w / 2;
  let y = p.y - 8;
  const bar = (f, color) => { ctx.fillStyle = '#000a'; ctx.fillRect(x - 1, y - 1, w + 2, 6); ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(f, 0, 1), 4); y -= 7; };
  if (selected || e.hp < e.maxHp) { const f = e.hp / e.maxHp; bar(f, f > 0.6 ? '#4be06a' : f > 0.3 ? '#f2c53d' : '#ff4a3d'); }
  if (e.def.shield && e.built && (selected || e.shieldHp < e.def.shield.hp)) bar(Math.max(0, e.shieldHp) / e.def.shield.hp, '#7fd4ff');
  if (e.switchT > 0) bar(1 - e.switchT / (e.switchTotal || ABILITIES.brace.switchTime), '#ffd27a');
  if (e.owner !== G.human && !G.revealAll) return;
  if (e.kind === 'building' && !e.built) bar(e.progress, '#7fd4ff');
  else if (e.kind === 'building' && e.queue.length) bar(e.prodT / UNITS[e.queue[0]].buildTime, '#7fd4ff');
}

// status rings around a ship or station
function drawMarks(e) {
  if (e.braced) { ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 2; for (let i = 0; i < 4; i++) { gCircle(e.x, e.y, e.r + 6, i * 1.5708 + 0.45, i * 1.5708 + 1.12); ctx.stroke(); } }
  if (e.offUntil > G.time && e.def.dmg) { ctx.strokeStyle = '#f2c53d'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]); gCircle(e.x, e.y, e.r + 3); ctx.stroke(); ctx.setLineDash([]); }
  if (e.guardUntil > G.time) { ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 2; gCircle(e.x, e.y, e.r + 4); ctx.stroke(); }
  if (e.kind === 'building' && e.built && !e.powered) {              // no power
    const p = worldToScreen(e.x, e.y, e.r);
    ctx.fillStyle = '#000a'; ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x - 6, p.y + 6); ctx.lineTo(p.x + 6, p.y - 6); ctx.stroke();
  }
  if (e.armT > 0) { ctx.strokeStyle = '#ff5a4a'; ctx.fillStyle = 'rgba(255,90,74,0.15)'; ctx.lineWidth = 2; gCircle(e.x, e.y, e.def.blastR); ctx.fill(); ctx.stroke(); }
  if (e.kind === 'asteroid' && e.coolUntil > G.time) { ctx.fillStyle = `rgba(82,217,255,${0.2 + 0.15 * Math.sin(G.time * 5)})`; gCircle(e.x, e.y, e.r + 9); ctx.fill(); }
  if (e.kind === 'asteroid' && e.surgeUntil > G.time) { ctx.strokeStyle = '#78ffdc'; ctx.lineWidth = 2; gCircle(e.x, e.y, e.r + 5 + 3 * Math.sin(G.time * 6 + e.id)); ctx.stroke(); }
}

/* ---------------- overlay: space event warnings (shown through the fog, to everyone) ---------------- */

function drawEvent(ev) {
  const C = EVENTS[ev.type], warn = ev.state === 'warn', t = G.time;
  ctx.strokeStyle = C.color; ctx.fillStyle = C.color; ctx.lineWidth = 2;
  switch (ev.type) {
    case 'blackhole':
      ctx.globalAlpha = 0.6; ctx.setLineDash([14, 10]); gLine(ev.x, ev.y, ev.x1, ev.y1); ctx.stroke();
      gCircle(ev.x1, ev.y1, 210); ctx.stroke(); ctx.setLineDash([]);
      if (warn) { ctx.globalAlpha = 0.5 + 0.4 * Math.sin(t * 5); gCircle(ev.x0, ev.y0, 80); ctx.stroke(); }
      else {
        ctx.globalAlpha = 0.1; gCircle(ev.x, ev.y, C.pull); ctx.fill();
        for (let i = 0; i < 3; i++) { const k = (t * 0.35 + i / 3) % 1; ctx.globalAlpha = k * 0.6; ctx.strokeStyle = '#c06bff'; gCircle(ev.x, ev.y, C.pull * (1 - k)); ctx.stroke(); }
      }
      break;
    case 'comet':
      ctx.globalAlpha = 0.45; ctx.setLineDash([10, 10]); gLine(ev.x, ev.y, ev.x1, ev.y1); ctx.stroke(); ctx.setLineDash([]);
      break;
    case 'flare': {
      const vert = ev.dir < 2, flip = ev.dir % 2 === 1, S = G.size, p = flip ? S - Math.max(0, warn ? 0 : ev.pos) : Math.max(0, warn ? 0 : ev.pos);
      ctx.globalAlpha = warn ? 0.35 + 0.3 * Math.sin(t * 4) : 0.9; ctx.lineWidth = warn ? 8 : 4;
      vert ? gLine(0, p, S, p) : gLine(p, 0, p, S); ctx.stroke();
      if (warn) {                                     // arrows across the screen showing which way it will sweep
        const c = screenToWorld(VW / 2, VH * 0.42), sg = flip ? -1 : 1, q = 60 / cam.zoom;
        ctx.globalAlpha = 0.8;
        for (let i = -1; i <= 1; i++) {
          const ax = c.x + (vert ? i * q * 5 : 0), ay = c.y + (vert ? 0 : i * q * 5);
          vert ? gPath([[ax, ay + sg * q], [ax - q * 0.7, ay - sg * q * 0.5], [ax + q * 0.7, ay - sg * q * 0.5]]) : gPath([[ax + sg * q, ay], [ax - sg * q * 0.5, ay - q * 0.7], [ax - sg * q * 0.5, ay + q * 0.7]]);
          ctx.closePath(); ctx.fill();
        }
      }
      break;
    }
    case 'wormhole':
      ctx.globalAlpha = 0.25; ctx.setLineDash([8, 12]); gLine(ev.m[0].x, ev.m[0].y, ev.m[1].x, ev.m[1].y); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = warn ? 0.4 : 0.9; for (const m of ev.m) { gCircle(m.x, m.y, C.mouth); ctx.stroke(); }
      break;
    case 'meteors': {
      const ux = Math.cos(ev.a), uy = Math.sin(ev.a), c = (u, v) => [ev.x + ux * u - uy * v, ev.y + uy * u + ux * v];
      gPath([c(-C.halfLen, -C.halfWid), c(C.halfLen, -C.halfWid), c(C.halfLen, C.halfWid), c(-C.halfLen, C.halfWid)]); ctx.closePath();
      ctx.globalAlpha = warn ? 0.1 + 0.06 * Math.sin(t * 5) : 0.1; ctx.fill();
      ctx.globalAlpha = 0.7; ctx.setLineDash([12, 8]); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'hulk':
      if (warn) { ctx.globalAlpha = 0.5 + 0.4 * Math.sin(t * 4); ctx.setLineDash([8, 8]); gCircle(ev.x, ev.y, 60); ctx.stroke(); ctx.setLineDash([]); }
      break;
    case 'surge':
      ctx.globalAlpha = warn ? 0.35 : 0.7; ctx.setLineDash([10, 10]); gCircle(ev.x, ev.y, C.radius); ctx.stroke(); ctx.setLineDash([]);
      if (!warn) { ctx.globalAlpha = 0.06 + 0.04 * Math.sin(t * 4); ctx.fill(); }
      break;
  }
  ctx.globalAlpha = 1;
}
// where to look for an event (used by the forecast chips)
function eventSpot(ev) {
  if (ev.type === 'wormhole') return ev.m[0];
  if (ev.type === 'flare') return { x: G.size / 2, y: G.size / 2 };
  return { x: ev.x, y: ev.y };
}

/* ---------------- frame ---------------- */

function render() {
  aimCamera();
  syncWorld(); syncEntities(); syncEffects(); syncEvents();
  renderer.render(scene, camera3);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, VW, VH);
  ctx.lineJoin = 'round';
  const onScreen = (x, y, r) => { const p = worldToScreen(x, y, 0); return p.s > 0 && p.x > -r * p.s - 60 && p.x < VW + r * p.s + 60 && p.y > -r * p.s - 60 && p.y < VH + r * p.s + 60; };
  const selSet = new Set(UI.sel.map(e => e.id));
  const vis = G.ents.filter(e => isVisible(e) && onScreen(e.x, e.y, e.r));

  // Charter power fields: shown while placing a station that needs one, or with a field source selected
  const placing = UI.mode && UI.mode.type === 'place' ? BUILDINGS[UI.mode.btype] : null;
  if ((placing && placing.needsField) || UI.sel.some(e => e.owner === G.human && e.def.field)) {
    for (const s of G.ents) {
      if (s.owner !== G.human || s.kind !== 'building' || !s.def.field || !s.built || !onScreen(s.x, s.y, s.def.field)) continue;
      const dark = isDark(s);
      ctx.fillStyle = dark ? 'rgba(255,90,74,0.05)' : 'rgba(120,255,220,0.07)'; ctx.strokeStyle = dark ? 'rgba(255,90,74,0.6)' : 'rgba(120,255,220,0.6)'; ctx.lineWidth = 1.5;
      gCircle(s.x, s.y, s.def.field); ctx.fill(); ctx.setLineDash([6, 8]); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // selection rings, rally lines, weapon ranges
  for (const e of vis) {
    if (!selSet.has(e.id)) continue;
    ctx.strokeStyle = e.owner === G.human ? '#5dff8a' : e.owner < 0 ? '#ffe27a' : '#ff5a4a'; ctx.lineWidth = 2;
    gCircle(e.x, e.y, e.r + 5); ctx.stroke();
    if (e.owner !== G.human) continue;
    if (e.kind === 'building' && e.rally) { ctx.setLineDash([6, 6]); gLine(e.x, e.y, e.rally.x, e.rally.y); ctx.stroke(); ctx.setLineDash([]); gCircle(e.rally.x, e.rally.y, 8); ctx.stroke(); }
    if (e.kind === 'unit' && e.order && e.order.type === 'build') { ctx.globalAlpha = 0.5; gCircle(e.order.x, e.order.y, BUILDINGS[e.order.btype].radius); ctx.stroke(); ctx.globalAlpha = 1; }
    if (e.def.dmg && e.def.range > 100 && UI.sel.length <= 12) { ctx.globalAlpha = 0.22; ctx.setLineDash([4, 8]); gCircle(e.x, e.y, rangeOf(e) + e.r); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  }
  for (const e of vis) drawMarks(e);
  // shield edge on the ground (the dome itself is 3D)
  for (const s of vis) {
    if (!s.def.shield || s.kind !== 'building' || !s.built) continue;
    const up = shieldUp(s);
    ctx.strokeStyle = up ? G.players[s.owner].color : '#ff8a7a'; ctx.globalAlpha = up ? 0.55 : 0.3; ctx.lineWidth = up ? 1.5 : 1;
    if (!up) ctx.setLineDash([4, 10]);
    gCircle(s.x, s.y, s.def.shield.radius); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  // incoming blasts: a ring that fills as the impact gets closer, so ships can dodge
  for (const b of G.blasts) {
    if (!onScreen(b.x, b.y, b.r) || !(b.owner === G.human || seen(b.x, b.y))) continue;
    const k = 1 - b.t / b.total, hostile = b.owner !== G.human;
    ctx.strokeStyle = hostile ? '#ff5a4a' : '#ffd27a'; ctx.fillStyle = hostile ? 'rgba(255,90,74,0.2)' : 'rgba(255,210,122,0.16)'; ctx.lineWidth = 2;
    gCircle(b.x, b.y, b.r); ctx.stroke(); gCircle(b.x, b.y, b.r * k); ctx.fill();
  }
  for (const e of vis) if (e.kind === 'building' && e.sling) { ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); gCircle(e.sling.x, e.sling.y, ABILITIES.slingstone.radius); ctx.stroke(); gLine(e.x, e.y, e.sling.x, e.sling.y); ctx.stroke(); ctx.setLineDash([]); }
  for (const f of G.fx) {
    const beam = f.type === 'laser';                     // a beam is drawn if either end (or its middle) is in view
    if (!(f.ui || seen(f.x, f.y) || (beam && seen(f.x2, f.y2)))) continue;
    if (onScreen(f.x, f.y, f.size || 60) || (beam && (onScreen(f.x2, f.y2, 60) || onScreen((f.x + f.x2) / 2, (f.y + f.y2) / 2, 60)))) drawFx(f);
  }
  for (const e of vis) drawBars(e, selSet.has(e.id));
  for (const ev of G.events) drawEvent(ev);

  // placement ghost (snaps to the asteroid for burrowed stations) and ability targeting
  const m = UI.mouse;
  if (placing) {
    const host = placing.needsHost ? hostAt(m.wx, m.wy) : null;
    const gx = host ? host.x : m.wx, gy = host ? host.y : m.wy, ok = canPlace(UI.mode.btype, m.wx, m.wy, G.human);
    ctx.fillStyle = ok ? 'rgba(90,255,140,0.28)' : 'rgba(255,80,70,0.32)'; ctx.strokeStyle = ok ? '#5dff8a' : '#ff5a4a'; ctx.lineWidth = 2;
    gCircle(gx, gy, placing.radius); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 0.45; ctx.setLineDash([5, 7]);
    for (const r of [placing.range, placing.shield && placing.shield.radius, placing.field]) if (r) { gCircle(gx, gy, r); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  if (UI.mode && UI.mode.type === 'ability') {
    const A = ABILITIES[UI.mode.key], casters = UI.sel.filter(e => hasAbility(e, UI.mode.key));
    const ok = casters.some(e => Math.hypot(e.x - m.wx, e.y - m.wy) <= A.range);
    ctx.strokeStyle = ok ? '#ffd27a' : '#ff5a4a'; ctx.fillStyle = ok ? 'rgba(255,210,122,0.18)' : 'rgba(255,90,74,0.14)'; ctx.lineWidth = 2;
    gCircle(m.wx, m.wy, A.spread ? A.spread + A.radius : A.radius); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 0.3; ctx.setLineDash([6, 10]); for (const e of casters.slice(0, 6)) { gCircle(e.x, e.y, A.range); ctx.stroke(); } ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  if (UI.drag && UI.drag.active) {                       // drag box
    const d = UI.drag;
    ctx.strokeStyle = '#5dff8a'; ctx.fillStyle = 'rgba(93,255,138,0.1)'; ctx.lineWidth = 1;
    ctx.fillRect(d.sx, d.sy, m.x - d.sx, m.y - d.sy); ctx.strokeRect(d.sx, d.sy, m.x - d.sx, m.y - d.sy);
  }
}

function renderMinimap() {
  const S = mmCv.width, k = S / G.size, c = mmCtx, t = G.time;
  c.fillStyle = '#070b14'; c.fillRect(0, 0, S, S);
  for (const e of G.ents) {
    if (!isVisible(e)) continue;
    if (e.kind === 'asteroid') { c.fillStyle = e.type === 'ore' ? '#6f6254' : e.def.color; c.fillRect(e.x * k - 1, e.y * k - 1, 2, 2); continue; }
    c.fillStyle = G.players[e.owner].color;
    const s = e.kind === 'building' ? Math.max(4, e.r * k * 2) : e.def.supreme ? 5 : 2.5;
    c.fillRect(e.x * k - s / 2, e.y * k - s / 2, s, s);
  }
  if (!G.revealAll) { updateFogCanvas(); c.imageSmoothingEnabled = false; c.drawImage(fogCv, 0, 0, S, S); }
  for (const ev of G.events) {                         // events are marked for everyone
    const C = EVENTS[ev.type], blink = ev.state === 'warn' && Math.floor(t * 3) % 2;
    c.strokeStyle = c.fillStyle = C.color; c.lineWidth = 1.5; c.globalAlpha = blink ? 0.4 : 1;
    const line = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0 * k, y0 * k); c.lineTo(x1 * k, y1 * k); c.stroke(); };
    if (ev.type === 'blackhole') { c.setLineDash([3, 3]); line(ev.x, ev.y, ev.x1, ev.y1); c.setLineDash([]); c.fillStyle = '#000'; c.beginPath(); c.arc(ev.x * k, ev.y * k, 4.5, 0, 6.2832); c.fill(); c.stroke(); }
    else if (ev.type === 'comet') { c.setLineDash([2, 3]); line(ev.x, ev.y, ev.x1, ev.y1); c.setLineDash([]); c.fillRect(ev.x * k - 2, ev.y * k - 2, 4, 4); }
    else if (ev.type === 'flare') {
      const vert = ev.dir < 2, flip = ev.dir % 2 === 1, p = ev.state === 'warn' ? 0 : clamp(ev.pos, 0, G.size), q = flip ? G.size - p : p;
      c.lineWidth = 3; vert ? line(0, q, G.size, q) : line(q, 0, q, G.size);
    }
    else if (ev.type === 'wormhole') { for (const m of ev.m) { c.beginPath(); c.arc(m.x * k, m.y * k, 4, 0, 6.2832); c.stroke(); } }
    else if (ev.type === 'meteors') { c.save(); c.translate(ev.x * k, ev.y * k); c.rotate(ev.a); c.strokeRect(-C.halfLen * k, -C.halfWid * k, C.halfLen * 2 * k, C.halfWid * 2 * k); c.restore(); }
    else { c.beginPath(); c.arc(ev.x * k, ev.y * k, ev.type === 'surge' ? C.radius * k : 5, 0, 6.2832); c.stroke(); }
    c.globalAlpha = 1;
  }
  const p = G.players[G.human];
  if (p.alert && G.time - p.alert.time < 4 && Math.floor(G.time * 4) % 2) { c.strokeStyle = '#ff4a3d'; c.lineWidth = 2; c.strokeRect(p.alert.x * k - 6, p.alert.y * k - 6, 12, 12); }
  c.strokeStyle = '#fff'; c.lineWidth = 1; c.beginPath();              // what the camera sees
  viewPoly().forEach((q, i) => { const x = clamp(q.x, -G.size, G.size * 2) * k, y = clamp(q.y, -G.size, G.size * 2) * k; i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.closePath(); c.stroke();
}

// called when a match ends or restarts: drop every 3D object of the old game
function resetRender() {
  for (const [, o] of objs) scene.remove(o); objs.clear();
  for (const [, o] of evObjs) drop(o); evObjs.clear();
  for (const l of evLights) l.intensity = 0;
  dropWorld();                                          // fog, border and nebulae are rebuilt for the new map by syncWorld
  for (const pool of [shotPool, blastPool, domePool]) for (const o of pool) o.visible = false;
}
