'use strict';
/* ============================================================
   SPACE: everything that makes the map feel like space.
     backdrop  - colour washes, layered nebulae, a galaxy, bright stars and planets,
                 all far below the play plane so they slide past as the camera moves
     suns      - glowing stars on the play plane that light nearby ships
     clouds    - dust clouds on the play plane
   Built once per game by syncSpace(), removed by resetSpace().
   ART HOOK: every texture here is painted in code by the *Tex() functions;
   swap any of them for an image file (see ASSET_REQUESTS.md, section E).
   ============================================================ */

let spaceGroup = null, spaceFor = null, sunLights = [];
const spaceAnim = [];                             // { o, kind, rate }

function canvasTex(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}
// soft cloud: many overlapping blobs in two or three related hues
function cloudTex(seed, hue, size, sat, lum, n, spread) {
  const R = makeRng(seed + 11);
  return canvasTex(size, (x, S) => {
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, d = Math.pow(R(), 0.8) * S * spread, cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d * (0.55 + R() * 0.45);
      const r = S * (0.08 + R() * 0.2) * (1 - d / S), h = hue + (R() - 0.5) * 70;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `hsla(${h},${sat}%,${lum}%,${0.10 + R() * 0.14})`); g.addColorStop(1, `hsla(${h},${sat}%,${lum * 0.6}%,0)`);
      x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    // fade the whole thing out toward the edge so the plane never shows a hard border
    x.globalCompositeOperation = 'destination-in';
    const m = x.createRadialGradient(S / 2, S / 2, S * 0.15, S / 2, S / 2, S / 2); m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = m; x.fillRect(0, 0, S, S);
  });
}
function glowTex(hue, rays, seed) {
  const R = makeRng(seed + 3);
  return canvasTex(256, (x, S) => {
    const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, `hsla(${hue},100%,92%,1)`); g.addColorStop(0.18, `hsla(${hue},100%,70%,0.75)`); g.addColorStop(0.45, `hsla(${hue},95%,55%,0.22)`); g.addColorStop(1, `hsla(${hue},90%,50%,0)`);
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    x.globalCompositeOperation = 'lighter'; x.translate(S / 2, S / 2);
    for (let i = 0; i < rays; i++) {
      x.rotate(R() * 6.28); const len = S * (0.3 + R() * 0.2), w = 2 + R() * 5;
      const lg = x.createLinearGradient(0, 0, len, 0); lg.addColorStop(0, `hsla(${hue},100%,85%,0.35)`); lg.addColorStop(1, `hsla(${hue},100%,70%,0)`);
      x.fillStyle = lg; x.beginPath(); x.moveTo(0, -w); x.lineTo(len, 0); x.lineTo(0, w); x.fill();
    }
  });
}
function sunSurfaceTex(hue, seed) {
  const R = makeRng(seed + 5);
  return canvasTex(256, (x, S) => {
    x.fillStyle = `hsl(${hue},100%,62%)`; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const cx = R() * S, cy = S * 0.12 + R() * S * 0.76, r = 3 + R() * 9, g = x.createRadialGradient(cx, cy, 0, cx, cy, r), hot = R() < 0.75;
      g.addColorStop(0, hot ? `hsla(${hue + 12},100%,86%,0.45)` : `hsla(${hue - 12},100%,48%,0.3)`); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  });
}
function planetTex(p) {
  const R = makeRng(p.seed + 7);
  return canvasTex(256, (x, S) => {
    x.fillStyle = `hsl(${p.hue},${p.gas ? 45 : 30}%,${p.gas ? 48 : 36}%)`; x.fillRect(0, 0, S, S);
    if (p.gas) {                                   // gas giant: horizontal bands
      for (let y = 0; y < S;) { const h = 4 + R() * 22; x.fillStyle = `hsla(${p.hue + (R() - 0.5) * 50},${35 + R() * 30}%,${30 + R() * 40}%,0.55)`; x.fillRect(0, y, S, h); y += h; }
      for (let i = 0; i < 5; i++) { x.fillStyle = `hsla(${p.hue + 30},60%,70%,0.35)`; x.beginPath(); x.ellipse(R() * S, R() * S, 10 + R() * 22, 5 + R() * 8, 0, 0, 6.28); x.fill(); }
    } else {                                       // rocky world: continents, craters, an ice cap
      for (let i = 0; i < 70; i++) { x.fillStyle = `hsla(${p.hue + (R() - 0.5) * 80},${20 + R() * 40}%,${18 + R() * 40}%,0.5)`; x.beginPath(); x.ellipse(R() * S, R() * S, 6 + R() * 38, 4 + R() * 22, R() * 3, 0, 6.28); x.fill(); }
      x.fillStyle = 'rgba(235,245,255,0.75)'; x.fillRect(0, 0, S, 10 + R() * 12); x.fillRect(0, S - 8 - R() * 10, S, 20);
    }
  });
}
function ringTex(hue, seed) {
  const R = makeRng(seed + 9);
  return canvasTex(256, (x, S) => {
    for (let r = S / 2; r > S * 0.3; r -= 1 + R() * 3) {
      x.strokeStyle = `hsla(${hue + (R() - 0.5) * 30},30%,${55 + R() * 30}%,${R() < 0.15 ? 0 : 0.25 + R() * 0.45})`; x.lineWidth = 2.5;
      x.beginPath(); x.arc(S / 2, S / 2, r, 0, 6.2832); x.stroke();
    }
  });
}
function galaxyTex(seed) {
  const R = makeRng(seed + 13);
  return canvasTex(256, (x, S) => {
    x.globalCompositeOperation = 'lighter'; x.translate(S / 2, S / 2);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, S * 0.16); g.addColorStop(0, 'rgba(255,240,210,0.9)'); g.addColorStop(1, 'rgba(255,220,180,0)');
    x.fillStyle = g; x.fillRect(-S / 2, -S / 2, S, S);
    for (let i = 0; i < 1400; i++) {
      const arm = i % 2, t = R() * 3.6, r = 8 + t * S * 0.12, a = t * 1.5 + arm * Math.PI + (R() - 0.5) * 0.7;
      x.fillStyle = `hsla(${200 + R() * 60},70%,${70 + R() * 25}%,${0.12 + R() * 0.3})`;
      x.fillRect(Math.cos(a) * r, Math.sin(a) * r * 0.55, 1.6, 1.6);
    }
  });
}
function dustTex(c) {
  const R = makeRng(c.seed + 17);
  return canvasTex(256, (x, S) => {
    for (let i = 0; i < 46; i++) {
      const a = R() * 6.28, d = Math.pow(R(), 0.7) * S * 0.36, cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d, r = S * (0.07 + R() * 0.13);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `hsla(${c.hue + (R() - 0.5) * 20},${30 + R() * 20}%,${38 + R() * 22}%,${0.2 + R() * 0.2})`); g.addColorStop(1, `hsla(${c.hue},30%,30%,0)`);
      x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  });
}

const flat = (w, h, m) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.rotation.x = -Math.PI / 2; return o; };
const addMat = (map, opacity) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity, toneMapped: false, fog: false });

function buildSpace() {
  const g = new THREE.Group(), S = G.size, R = makeRng((typeof G.seed === 'number' ? G.seed : 1) + 99), L = LIGHTING;
  spaceAnim.length = 0;
  // 1. huge colour washes so space is never plain black
  for (let i = 0; i < 4; i++) {
    const o = flat(S * 2.2, S * 2.2, addMat(cloudTex(i * 31 + G.seed % 997, 200 + R() * 140, 256, 70, 42, 26, 0.42), 0.5 * L.nebula));
    o.position.set(S * (0.1 + R() * 0.8), -7000 - i * 500, S * (0.1 + R() * 0.8)); o.rotation.z = R() * 6.28; o.renderOrder = -9; g.add(o);
  }
  // 2. nebulae at several depths
  G.nebulae.forEach((nb, i) => {
    const o = flat(nb.r * 6, nb.r * 6, addMat(cloudTex(i * 7 + nb.hue, nb.hue, 256, 80, 55, 34, 0.36), L.nebula * (0.75 + R() * 0.5)));
    o.position.set(nb.x, -900 - R() * 2600, nb.y); o.rotation.z = R() * 6.28; o.renderOrder = -6; g.add(o);
    spaceAnim.push({ o, kind: 'turn', rate: (R() - 0.5) * 0.006 });
  });
  // 3. one distant galaxy and a handful of bright stars with flares
  const gal = flat(S * 0.5, S * 0.5, addMat(galaxyTex(G.seed % 991), 0.8));
  gal.position.set(S * (0.15 + R() * 0.7), -6500, S * (0.15 + R() * 0.7)); gal.rotation.z = R() * 6.28; gal.renderOrder = -8; g.add(gal);
  spaceAnim.push({ o: gal, kind: 'turn', rate: 0.004 });
  for (let i = 0; i < Math.round(S / 500); i++) {
    const s = 160 + R() * 320, o = flat(s, s, addMat(glowTex([210, 40, 15, 190, 280][i % 5], 4, i), 0.55 + R() * 0.4));
    o.position.set(-S * 0.2 + R() * S * 1.4, -2600 - R() * 3600, -S * 0.2 + R() * S * 1.4); o.rotation.z = R() * 6.28; o.renderOrder = -7; g.add(o);
    spaceAnim.push({ o, kind: 'twinkle', rate: 0.6 + R() * 1.4, base: o.material.opacity, ph: R() * 6 });
  }
  // 4. planets
  for (const p of G.planets) {
    const pl = new THREE.Group(); pl.position.set(p.x, -p.depth, p.y);
    const body = new THREE.Mesh(new THREE.SphereGeometry(p.r, 40, 28), new THREE.MeshStandardMaterial({ map: planetTex(p), roughness: 1, metalness: 0 }));
    body.rotation.z = 0.3; pl.add(body); spaceAnim.push({ o: body, kind: 'spin', rate: 0.01 + (p.seed % 10) * 0.002 });
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(p.r * 1.06, 32, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(`hsl(${p.hue},70%,60%)`), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false }));
    pl.add(atmo);
    if (p.ring) {
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(p.r * 4.6, p.r * 4.6), new THREE.MeshBasicMaterial({ map: ringTex(p.hue, p.seed), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 }));
      ring.rotation.x = -Math.PI / 2 + 0.35; ring.rotation.y = 0.2; pl.add(ring);
    }
    pl.renderOrder = -4; g.add(pl);
  }
  // 5. dust clouds on the play plane
  for (const c of G.clouds) {
    const o = flat(c.r * 2.5, c.r * 2.5, new THREE.MeshBasicMaterial({ map: dustTex(c), transparent: true, depthWrite: false, opacity: 0.85 }));
    o.position.set(c.x, 4, c.y); o.rotation.z = c.seed; o.renderOrder = 1; g.add(o);
    const top = flat(c.r * 2.2, c.r * 2.2, new THREE.MeshBasicMaterial({ map: o.material.map, transparent: true, depthWrite: false, opacity: 0.3 }));
    top.position.set(c.x, 60, c.y); top.rotation.z = c.seed + 2; top.renderOrder = 9; g.add(top);
    spaceAnim.push({ o, kind: 'turn', rate: 0.01 }, { o: top, kind: 'turn', rate: -0.016 });
  }
  // 6. suns
  for (const s of G.suns) {
    const sg = new THREE.Group(); sg.position.set(s.x, 20, s.y);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(s.r, 40, 28), new THREE.MeshBasicMaterial({ map: sunSurfaceTex(s.hue, s.seed), toneMapped: false }));
    sg.add(ball); spaceAnim.push({ o: ball, kind: 'spin', rate: 0.05 });
    for (let i = 0; i < 2; i++) {
      const c = flat(SUN.corona * (i ? 5.2 : 3.6), SUN.corona * (i ? 5.2 : 3.6), addMat(glowTex(s.hue, i ? 22 : 12, s.seed + i), i ? 0.55 : 0.9));
      c.position.y = 30 + i * 6; c.renderOrder = 3; sg.add(c);
      spaceAnim.push({ o: c, kind: 'turn', rate: i ? -0.03 : 0.05 }, { o: c, kind: 'pulse', rate: 0.7 + i * 0.4, ph: s.seed });
    }
    spaceAnim.push({o:sg,kind:'star',star:s});
    g.add(sg);
  }
  return g;
}

function disposeTree(o) {
  o.traverse(n => { if (n.geometry) n.geometry.dispose(); if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); } });
}
function resetSpace() {
  if (spaceGroup) { scene.remove(spaceGroup); disposeTree(spaceGroup); }
  spaceGroup = null; spaceFor = null;
}

// called every frame
const sunOrder = { list: [], x: 0, y: 0, g: null }, sunTint = new WeakMap();
function syncSpace() {
  if (!sunLights.length) ensureSunLights();         // a fixed set of lights (how many are lit is the quality preset's), so shaders never need rebuilding
  if (spaceFor !== G) { resetSpace(); spaceGroup = buildSpace(); scene.add(spaceGroup); spaceFor = G; sunOrder.g = null; }
  // The scenery runs on the game clock: it stops with the match (pause, menus) and with Motion: Reduced,
  // and turns at the same speed on every display.
  const t = reducedMotion.matches ? 0 : G.time;
  for (const a of spaceAnim) {
    if (a.kind === 'star') a.o.scale.setScalar(1+EVENTS.flare.growth*(a.star.pulse||0));
    else if (a.kind === 'turn') a.o.rotation.z = (a.z0 ??= a.o.rotation.z) + a.rate * 0.96 * t;
    else if (a.kind === 'spin') a.o.rotation.y = t * a.rate;
    else if (a.kind === 'twinkle') a.o.material.opacity = a.base * (0.75 + 0.25 * Math.sin(t * a.rate + a.ph));
    else if (a.kind === 'pulse') { const k = 1 + 0.05 * Math.sin(t * a.rate + a.ph); a.o.scale.set(k, k, 1); }
  }
  // the suns nearest the camera light the ships around them (re-sorted only after the camera has moved a fair way)
  const o = sunOrder;
  if (o.g !== G || o.list.length !== G.suns.length || Math.abs(cam.x - o.x) + Math.abs(cam.y - o.y) > 100) {
    o.g = G; o.x = cam.x; o.y = cam.y;
    o.list = G.suns.slice().sort((a, b) => Math.hypot(a.x - cam.x, a.y - cam.y) - Math.hypot(b.x - cam.x, b.y - cam.y));
  }
  for (let i = 0; i < sunLights.length; i++) {
    const l = sunLights[i], s = o.list[i];
    if (!s || !l.parent) { l.intensity = 0; continue; }
    let tint = sunTint.get(s); if (!tint) sunTint.set(s, tint = new THREE.Color(`hsl(${s.hue},100%,75%)`));
    l.color.copy(tint); l.position.set(s.x, 120, s.y); l.intensity = LIGHTING.sunGlow*(1+2*(s.pulse||0));
  }
}

/* ---------------- 2D helpers used by render.js ---------------- */

// suns and dust clouds on the minimap; k = minimap pixels per map unit
function drawSpaceMinimap(c, k) {
  for (const d of G.clouds) { c.fillStyle = 'rgba(150,120,90,0.22)'; c.beginPath(); c.arc(d.x * k, d.y * k, d.r * k, 0, 6.2832); c.fill(); }
  for (const s of G.suns) {
    c.fillStyle = `hsla(${s.hue},100%,70%,0.25)`; c.beginPath(); c.arc(s.x * k, s.y * k, Math.max(4, SUN.ring * k), 0, 6.2832); c.fill();
    c.fillStyle = `hsl(${s.hue},100%,75%)`; c.beginPath(); c.arc(s.x * k, s.y * k, Math.max(2.2, SUN.radius * (1+EVENTS.flare.growth*(s.pulse||0)) * k), 0, 6.2832); c.fill();
  }
}
// the band around each sun where a collector may stand, shown while placing one
function drawSunBands() {
  ctx.save(); ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
  for (const s of G.suns) {
    const full = collectorsAt(s) >= SUN.slots;
    ctx.strokeStyle = full ? 'rgba(255,120,100,0.8)' : 'rgba(255,215,110,0.9)';
    gCircle(s.x, s.y, SUN.corona); ctx.stroke(); gCircle(s.x, s.y, SUN.ring); ctx.stroke();
  }
  ctx.restore();
}
