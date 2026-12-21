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
let cv, ctx, glCv, mmCv, mmCtx, fogCv, fogCtx, fogImg, VW = 0, VH = 0, DPR = 1;   // DPR = device pixels per CSS pixel of the 2D overlay
// Graphics quality: Q is the preset in use (QUALITY in config.js). pipeW x pipeH is the size the 3D scene is drawn at.
let Q = QUALITY.high, qualityName = '', softwareGL = false, gpuName = '', pipeW = 0, pipeH = 0, bloomPass = null, contextLost = false;
let renderDirty = true;                          // set whenever the picture must be redrawn although neither the clock nor the camera moved
let renderer, scene, camera3, sun, fogTex, fogPlane, starField, border, flashLights = [], evLights = [];
const objs = new Map();                          // entity id -> THREE.Group
const evObjs = new Map();                        // event -> THREE.Group
const shotPool = [], blastPool = [], domePool = [];
const loadedModels = {};                         // type -> THREE.Object3D loaded from MODEL_FILES
const V3 = () => new THREE.Vector3();
const _v = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;

// Boot the 3D scene. With no WebGL (or no three.js) the menu is shown with a clear message instead of a stuck splash.
function initRender() {
  try { startRender(); }
  catch (err) { console.error('3D start-up failed', err); bootFailed(); }
}
function bootFailed() {
  const menu = document.querySelector('#menu'), note = document.createElement('p');
  splash.remove(); menu.inert = false; document.body.classList.add('flight-ready');
  note.id = 'noWebgl'; note.setAttribute('role', 'alert');
  note.textContent = typeof THREE === 'undefined' ? 'The 3D library (lib/three.min.js) did not load. Reinstall or re-download the game.'
    : 'This game needs WebGL. Turn on hardware acceleration (or update your graphics driver), then restart the game.';
  note.style.cssText = 'margin:10px 0;padding:10px 14px;border:1px solid #ff5a4a;border-radius:8px;background:#2a0d10;color:#ffd9d4;font-weight:600;text-align:center';
  menu.querySelector('h1').after(note);
  const go = document.querySelector('#start'); go.disabled = true; go.title = 'WebGL is not available';
}
function startRender() {
  cv = document.getElementById('game'); ctx = cv.getContext('2d');
  glCv = document.getElementById('gl');
  mmCv = document.getElementById('minimap'); mmCtx = mmCv.getContext('2d');
  fogCv = document.createElement('canvas'); fogCtx = fogCv.getContext('2d');
  const L = LIGHTING;
  THREE.ColorManagement.legacyMode = false;
  // With WebGL 2 the scene is drawn into its own targets and only one finished quad reaches the canvas,
  // so the canvas itself needs no anti-aliasing, depth or stencil memory. WebGL 1 draws straight to it.
  let gl2 = false;
  try { const probe = document.createElement('canvas').getContext('webgl2'); gl2 = !!probe; probe?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (err) {}
  renderer = new THREE.WebGLRenderer(gl2 ? { canvas: glCv, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }
    : { canvas: glCv, antialias: true, powerPreference: 'high-performance' });
  try {
    const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    gpuName = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    softwareGL = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(gpuName);
  } catch (err) {}
  // The desktop app also asks Chromium itself: a blocklisted or crashed driver can hide behind an ordinary renderer name.
  if (desktopShell) shellCall('status').then(s => {
    if (!s || !s.software || softwareGL) return;
    softwareGL = true; autoState.level = null; applySettings();
  });
  qualityName = activeQuality(); Q = QUALITY[qualityName]; surfaceLevel.value = Q.detail;
  watchContext();
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = L.exposure;
  scene = new THREE.Scene(); scene.background = new THREE.Color(L.background);
  camera3 = new THREE.PerspectiveCamera(L.fov, 1, 20, 60000);
  prismLight.value=new THREE.Color(1,1,1);
  scene.add(new THREE.HemisphereLight(L.skyColor, L.groundColor, L.ambient));
  sun = new THREE.DirectionalLight(L.sunColor, L.sun); sun.position.set(...L.sunDir).multiplyScalar(2100); scene.add(sun);
  const rim = new THREE.DirectionalLight(L.rimColor, L.rim); rim.position.set(-L.sunDir[0], L.sunDir[1] * 0.5, -L.sunDir[2]); scene.add(rim);
  // Fixed pools: explosion flashes, and black holes / wormholes / comets. How many of each are in the scene is set
  // by the quality preset and stays the same for a whole match, so shaders are not recompiled while playing.
  for (let i = 0; i < 8; i++) flashLights.push(new THREE.PointLight(L.explosionColor, 0, 700, 2));
  for (let i = 0; i < 6; i++) evLights.push(new THREE.PointLight('#ffffff', 0, 800, 2));
  scene.add(sun.target);
  sun.shadow.normalBias = .55;
  Object.assign(sun.shadow.camera,{near:10,far:6800,left:-1350,right:1350,top:1350,bottom:-1350});
  sun.shadow.camera.updateProjectionMatrix();
  renderer.shadowMap.autoUpdate = false;           // redrawn only when the game clock or the camera moved (render())
  setLightPools(); setShadows();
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
  fleetReady=loadModelFiles();
  resize(); window.addEventListener('resize', resize);
}
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, Q.overlayDpr); VW = Math.max(1, window.innerWidth); VH = Math.max(1, window.innerHeight);
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  if (!composer && !plain) { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(VW, VH, false); }
  camera3.aspect = VW / VH; camera3.updateProjectionMatrix();
  aimCamera(); scalePipeline(true); renderDirty = true;
}

/* ---------------- graphics quality ---------------- */

const AUTO_KEY = 'starflight.auto.v1', QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];
// Auto: `level` is the preset it settled on (remembered between sessions), `scale` the extra render-scale factor it applies.
const autoState = { level: null, scale: 1, minScale: 1, slow: 0, calm: 0, atFloor: 0, wait: QUALITY_AUTO.calmFor, raisedAt: -99, hold: 0, ema: 0, played: 0 };
function activeQuality() {
  if (settings.quality !== 'auto') return QUALITY[settings.quality] ? settings.quality : 'high';
  if (!autoState.level) {
    let saved = null; try { saved = localStorage.getItem(AUTO_KEY); } catch (err) {}
    autoState.level = softwareGL ? QUALITY_AUTO.software : QUALITY[saved] ? saved : autoStart();
  }
  return autoState.level;
}
// Auto's first guess from the graphics card's name: High for a gaming card, Low for an old integrated chip, else Medium.
function autoStart() {
  if (softwareGL) return QUALITY_AUTO.software;
  if (/rtx|gtx 1[06-9]\d|gtx [2-9]\d{2,3}|radeon rx [5-9]\d{3}|rx [67]\d{3}|arc a[57]|apple m\d (pro|max|ultra)/i.test(gpuName)) return 'high';
  if (/intel.*\bhd graphics\b|mali|adreno|powervr|vivante/i.test(gpuName)) return 'low';
  return QUALITY_AUTO.start;
}
function setAutoLevel(name) {
  autoState.level = name; try { localStorage.setItem(AUTO_KEY, name); } catch (err) {}
}
// For tests and the console: setQuality('low' | 'medium' | 'high' | 'ultra' | 'auto').
function setQuality(name) { settings.quality = name; applySettings(); }
function graphicsSummary() {
  const share = Math.round(100 * pipeW / Math.max(1, VW * (window.devicePixelRatio || 1)));
  let text = settings.quality === 'auto' ? 'Auto is using ' + Q.label + (pipeW ? ' at ' + pipeW + ' × ' + pipeH : '') + ' and lowers the resolution by itself when the frame rate drops.'
    : Q.label + (pipeW ? ' · drawn at ' + pipeW + ' × ' + pipeH + ' (' + share + '% of the screen)' : '');
  if (softwareGL) text = 'Running without hardware acceleration: update your graphics driver. ' + text;
  return text;
}
function setLightPools() {
  const sync = (pool, n) => pool.forEach((l, i) => {
    if (i < n) { if (!l.parent) scene.add(l); } else { l.intensity = 0; if (l.parent) scene.remove(l); }
  });
  sync(flashLights, Q.lights[0]); sync(evLights, Q.lights[1]); sync(sunLights, Q.lights[2]);
}
function setShadows() {
  const on = !!LIGHTING.shadows && Q.shadows > 0, size = Math.min(Q.shadows || 1024, renderer.capabilities.maxTextureSize);
  const type = Q.shadowSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  const changed = renderer.shadowMap.enabled !== on || renderer.shadowMap.type !== type;
  renderer.shadowMap.enabled = on; renderer.shadowMap.type = type; sun.castShadow = on;
  if (sun.shadow.map && (!on || sun.shadow.mapSize.x !== size)) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.shadow.mapSize.set(size, size);
  renderer.shadowMap.needsUpdate = true; shadowStamp.time = -1;
  return changed;
}
// Every material that can be drawn in a match: the scene, the warm-up samples, loaded models and their team liveries.
function touchMaterials() {
  const mark = o => o.traverse(n => { const m = n.material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
  mark(scene); if (warmGroup) mark(warmGroup);
  for (const m of Object.values(loadedModels)) mark(m);
  for (const [, o] of objs) mark(o);
  for (const m of livery.values()) m.needsUpdate = true;
}
// Applies the chosen preset to the running game. Cheap when nothing changed; a preset change rebuilds the render targets
// and compiles the shaders for the new light count once, behind the menu or the loading screen.
function applyQuality() {
  if (!renderer || !scene) return;
  const name = activeQuality(), fresh = name !== qualityName;
  Q = QUALITY[name]; qualityName = name; surfaceLevel.value = Q.detail;
  if (fresh) {
    autoState.scale = autoState.minScale = 1; autoState.atFloor = autoState.slow = autoState.calm = 0;
    setLightPools();
    if (setShadows()) touchMaterials();
    setSmooth(); setSky(); setHaze();
    refreshFiltering();
    if (conduits && typeof G !== 'undefined' && G) conduits.reset();
    resize();                                      // overlay pixel ratio and render targets
    compileWarm();
  }
  setBloom(); scalePipeline();
  renderDirty = true;
}
// The fog haze and the deep-sky objects are left out of the Low preset.
function setHaze() {
  if (!fogPlane) return;
  const m = fogPlane.material, want = Q.sky > 0 ? 'haze' : 'flat';
  if (m.userData.fog === want) return;
  m.userData.fog = want; m.onBeforeCompile = Q.sky > 0 ? fogShader : () => {}; m.customProgramCacheKey = () => want; m.needsUpdate = true;
}
function setSky() {
  if (seedSky && seedSky.mesh) seedSky.mesh.visible = Q.sky > 0;
  if (pinlights) pinlights.geometry.setDrawRange(0, Q.detail===3 ? Infinity : Q.stars>=1 ? 2160 : Math.round(2040 * Q.stars));
}
function setBloom() {
  if (!bloomPass) return;
  const on = settings.bloom && Q.bloom;
  if (bloomPass.enabled !== on) { bloomPass.enabled = on; pipeW = 0; }
  if (bloomPass.nMips !== Q.bloomMips) pipeW = 0;                // sized (and the unused blur steps emptied) by scalePipeline
}
// Auto only: called once per drawn frame with the time since the previous one (seconds). Lowers the render scale when
// frames keep arriving late, and tries a little more again after a calm stretch. Each failed try doubles the wait
// before the next one, so the picture never pumps between two sizes.
function tuneQuality(dt, target) {
  const a = autoState, A = QUALITY_AUTO;
  if (settings.quality !== 'auto' || !G || UI.paused || G.over || dt > 0.25 || pipeW === 0) return;
  if (a.hold > 0) { a.hold -= dt; a.ema = 0; return; }
  a.ema = a.ema ? a.ema + (dt - a.ema) * 0.08 : dt; a.played += dt;
  const floor = Math.min(1, A.floor / (Q.scale * settings.resolution));
  if (a.ema > target * 1.15) { a.slow += dt; a.calm = 0; } else { a.slow = 0; a.atFloor = 0; if (a.ema < target * 1.06) a.calm += dt; else a.calm = 0; }
  if (a.slow >= A.slowFor) {
    a.slow = 0;
    if (a.scale > floor + 0.001) {
      if (a.played - a.raisedAt < 12) a.wait = Math.min(a.wait * 2, 90);          // the last increase did not hold
      a.scale = Math.max(floor, Math.round((a.scale - A.step) * 100) / 100); a.minScale = Math.min(a.minScale, a.scale);
      a.hold = 0.6; scalePipeline();
    } else if ((a.atFloor += A.slowFor) >= A.dropAfter) {
      const i = QUALITY_ORDER.indexOf(qualityName);
      a.atFloor = 0;
      if (i > 0) {
        // one preset down, at the same resolution as now (so the picture never jumps back up first)
        const shown = Q.scale * a.scale;
        setAutoLevel(QUALITY_ORDER[i - 1]); a.hold = 1.5; applyQuality();
        a.scale = clamp(shown / Q.scale, Math.min(1, A.floor / (Q.scale * settings.resolution)), 1); a.minScale = 0; scalePipeline();
      }
    }
  } else if (a.calm >= a.wait && a.scale < 1) {
    a.calm = 0; a.raisedAt = a.played; a.scale = Math.min(1, Math.round((a.scale + A.rise) * 100) / 100); a.hold = 0.6; scalePipeline();
  }
}
// Called when a match starts. A preset is never raised while playing; it may go up one step here, and only after
// a whole match in which the render scale never had to drop.
function tuneQualityForMatch() {
  const a = autoState;
  if (settings.quality === 'auto' && !softwareGL && a.played > 90 && a.minScale >= 1) {
    const i = QUALITY_ORDER.indexOf(qualityName), top = QUALITY_ORDER.indexOf(autoStart());
    if (i >= 0 && i < top) setAutoLevel(QUALITY_ORDER[i + 1]);
  }
  a.scale = a.minScale = 1; a.slow = a.calm = a.atFloor = a.played = a.ema = 0; a.raisedAt = -99; a.wait = QUALITY_AUTO.calmFor; a.hold = 1;
  applyQuality(); scalePipeline(true);
}
// A lost graphics context (driver reset, sleep, GPU process restart) freezes the match instead of leaving the
// player with a black field and a running fight. three.js rebuilds its resources when the context comes back.
function watchContext() {
  let timer = 0;
  const note = document.createElement('div');
  note.id = 'gfxNotice'; note.setAttribute('role', 'alert'); note.hidden = true; document.body.append(note);
  glCv.addEventListener('webglcontextlost', ev => {
    ev.preventDefault(); contextLost = true;
    note.textContent = 'Graphics were reset. Restoring the picture…'; note.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { note.textContent = 'The graphics driver did not recover. Please restart the game.'; }, 10000);
  });
  glCv.addEventListener('webglcontextrestored', () => {
    clearTimeout(timer); contextLost = false; note.hidden = true;
    shadowStamp.time = -1; if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
    scalePipeline(true); renderDirty = true;
  });
}

// Resource loading stays outside the simulation. The menu is inert until the first GPU frame.
const library = Object.create(null), artClock = { value: 0 };
const fromDisk = location.protocol === 'file:';
const splash = document.createElement('div');
splash.id = 'launchBay';
splash.innerHTML = `<section><div class="orbit"><i></i></div><h1>STARFLIGHT</h1><strong>CONQUERORS</strong>
  <div class="track"><i></i></div><div role="status"><span>Starting flight systems</span><b>0%</b></div></section>`;
document.body.append(splash);
document.querySelector('#menu').inert = true;
function progress(p, message) {
  splash.querySelector('.track i').style.width = p + '%';
  splash.querySelector('b').textContent = p + '%';
  splash.querySelector('span').textContent = message;
}
const paintFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
let composer, finishPass, plain;   // plain = the no-bloom pipeline (the HDR scene target lives in js/optics.js)
const sheets = Object.create(null);             // sprite sheets drawn only on the 2D overlay (never sent to the GPU)
function loadScript(name) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'lib/' + name + '.js'; el.onload = resolve; el.onerror = reject;
    document.head.appendChild(el);
  });
}
// The last step of every frame: black-hole lens, film curve. Shared by the bloom and the plain pipeline.
const finishShader = () => ({
  uniforms: { sharpness:{value:settings.sharpness}, tDiffuse: {value:null}, lens:{value:new THREE.Vector3()}, ratio:{value:1}, texel:{value:new THREE.Vector2(1/128,1/96)}, gain:{value:LIGHTING.exposure} },
  vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 v; uniform sampler2D tDiffuse; uniform vec3 lens; uniform float ratio,gain,sharpness; uniform vec2 texel;
  void main(){
    vec2 d=v-lens.xy;
    float r=length(d*vec2(ratio,1.))/max(.00001,lens.z);
    // the bend ends at 2 core radii: rings, bars and mouse picking are not bent, so ships must stay put
    float bend=smoothstep(.87,1.18,r)*(1.-smoothstep(1.1,2.,r));
    vec2 uv=v+d*(.52*bend/max(r,1.));
    // Sharpen luminance only. Bound each correction using the local range
    // so hull edges, stars and coloured lights don't grow dark outlines.
    vec3 c=max(vec3(0.),texture2D(tDiffuse,uv).rgb);
    if(sharpness>0.){
      vec3 l=vec3(.2126,.7152,.0722);
      float y=dot(c,l);
      float a=dot(l,texture2D(tDiffuse,uv+vec2(texel.x,0.)).rgb);
      float b=dot(l,texture2D(tDiffuse,uv-vec2(texel.x,0.)).rgb);
      float e=dot(l,texture2D(tDiffuse,uv+vec2(0.,texel.y)).rgb);
      float f=dot(l,texture2D(tDiffuse,uv-vec2(0.,texel.y)).rgb);
      float lo=min(y,min(min(a,b),min(e,f))),hi=max(y,max(max(a,b),max(e,f)));
      float span=hi-lo, contrast=span/(hi+.04);
      float weight=sharpness*smoothstep(.004,.045,y)*(1.32-.99*smoothstep(.36,.93,contrast));
      float delta=weight*(y-.25*(a+b+e+f));
      float limit=min(.28*y,.18*span);
      c*=1.+clamp(delta,-limit,limit)/max(.0001,y);
    }
    c*=gain;
    float falloff=dot(v-.5,v-.5);
    c*=1.-.45*falloff;
    c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
    vec3 display=linearToOutputTexel(vec4(clamp(c,0.,1.),1.)).rgb;
    // Static sub-code-value dither keeps nebula gradients smooth during pauses.
    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    gl_FragColor=vec4(display+(noise-.5)/255.,1.);
  }`
});
async function initBloom() {
  if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) return;
  await Promise.all(['Pass','CopyShader','LuminosityHighPassShader'].map(loadScript));
  await Promise.all(['ShaderPass','RenderPass','EffectComposer','UnrealBloomPass'].map(loadScript));
  const L = LIGHTING;
  const target = new THREE.WebGLRenderTarget(128, 96, {type: THREE.HalfFloatType, samples: 0});
  const pipeline = new THREE.EffectComposer(renderer, target);
  pipeline.setPixelRatio(1);                                   // sizes are given in real pixels by scalePipeline
  const scenePass = new THREE.RenderPass(scene, camera3);
  // The scene is drawn into the optics target (multi-sample when the preset asks for it, with a depth texture) and
  // resolved into the composer's buffer with contact shadows, heat haze, light shafts and temporal AA (js/optics.js).
  installOptics(scenePass, makeSmoothTarget(Math.min(Q.msaa, renderer.capabilities.maxSamples || 0)));
  pipeline.addPass(scenePass);
  bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(128,96), L.bloomStrength, L.bloomRadius, L.bloomThreshold);
  pipeline.addPass(bloomPass);
  finishPass = new THREE.ShaderPass(finishShader());
  finishPass.needsSwap = false;                                // the second composer buffer is never needed: it stays 1 x 1
  pipeline.addPass(finishPass);
  composer = pipeline;
  setSmooth(); setBloom();
}
// (Re)creates the anti-aliased scene target for the preset in use.
function setSmooth() {
  const n = Math.min(Q.msaa, renderer.capabilities.maxSamples || 0);
  if (composer) {
    if (optics && optics.samples !== (n >= 2 ? n : 0)) { optics.samples = n >= 2 ? n : 0; pipeW = 0; }   // resizeOptics remakes the target
  } else if (plain && plain.target.samples !== n) { plain.target.dispose(); plain.target.samples = n; pipeW = 0; }
}
// No bloom (no float render targets, or the bloom files did not load): the scene is still drawn into a linear
// target and finished by the same shader, so fog, nebulae and glows blend and tone exactly as they do with bloom.
function initPlain() {
  if (composer || plain || !renderer.capabilities.isWebGL2) return;
  const target = new THREE.WebGLRenderTarget(128, 96, {samples: Math.min(Q.msaa, renderer.capabilities.maxSamples || 0)});
  target.texture.encoding = THREE.sRGBEncoding;                 // 8 bits, but stored with the sRGB curve so dark space does not band
  const material = new THREE.ShaderMaterial(finishShader());
  material.depthTest = material.depthWrite = false; material.uniforms.tDiffuse.value = target.texture;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material); quad.frustumCulled = false;
  finishPass = {uniforms: material.uniforms};
  plain = {target, quad, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)};
}
// A multi-sample half-float target, or null where the GPU cannot make one (the scene is then drawn without anti-aliasing).
function makeSmoothTarget(n) {
  if (n < 2) return null;
  const t = new THREE.WebGLRenderTarget(128, 96, {type: THREE.HalfFloatType, samples: n}), gl = renderer.getContext();
  let ok = false;
  try {
    while (gl.getError());                       // forget old errors
    renderer.setRenderTarget(t); renderer.clear();
    ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && !gl.getError();
  } catch (err) { ok = false; }
  renderer.setRenderTarget(null);
  if (ok) return t;
  console.warn('Anti-aliased bloom target not supported: drawing without it'); t.dispose(); return null;
}
// Sizes every render target for the window, the preset and (in Auto) the current dynamic scale. The canvas keeps
// exactly the size the scene is drawn at and is stretched to the window by CSS, so a 4K screen does not pay for a
// second full-resolution pass. All 2D maths (picking, rings, bars) stay in CSS pixels and do not depend on this.
function scalePipeline(force) {
  if (!renderer || (!composer && !plain) || !VW) return;
  const auto = settings.quality === 'auto' ? autoState.scale : 1;
  const base = Math.min(window.devicePixelRatio || 1, 1.5, Q.maxW / VW, Q.maxH / VH);
  const limit=renderer.capabilities.maxTextureSize;
  const scale=Math.min(base*Q.scale*settings.resolution*auto,limit/VW,limit/VH);
  const w = Math.max(32, Math.round(VW * scale)), h = Math.max(32, Math.round(VH * scale));
  if (!force && w === pipeW && h === pipeH) return;
  pipeW = w; pipeH = h;
  renderer.setPixelRatio(1); renderer.setSize(w, h, false);
  if (composer) {
    const glow = bloomPass.enabled;
    resizeOptics(w, h);                                       // the scene target, its depth and the temporal history
    composer.renderTarget2.setSize(w, h);                      // the resolved picture that bloom and the finish read
    composer.renderTarget1.setSize(1, 1);
    // bloom: all five blur steps are sized, then the ones this preset skips shrink to one black pixel
    bloomPass.nMips = 5;
    if (glow) bloomPass.setSize(Math.max(64, Math.round(w * Q.bloomScale)), Math.max(64, Math.round(h * Q.bloomScale))); else bloomPass.setSize(2, 2);
    bloomPass.nMips = glow ? clamp(Q.bloomMips, 1, 5) : 5;
    for (let i = bloomPass.nMips; i < 5; i++) { bloomPass.renderTargetsHorizontal[i].setSize(1, 1); bloomPass.renderTargetsVertical[i].setSize(1, 1); }
  } else plain.target.setSize(w, h);
  finishPass.uniforms.ratio.value = VW/VH;
  finishPass.uniforms.texel.value.set(1/w,1/h);
  renderDirty = true;
}
function sceneTarget() { return composer ? optics.color : plain ? plain.target : null; }
function present() {
  if (contextLost) return;
  if (!composer && !plain) {renderer.render(scene,camera3);return;}        // WebGL 1 only: straight to the screen
  finishPass.uniforms.sharpness.value=settings.sharpness;
  const old = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  try {
    if (composer) composer.render();                                       // bloom off: the composer skips its pass
    else {
      renderer.setRenderTarget(plain.target); renderer.render(scene,camera3);
      renderer.setRenderTarget(null); renderer.render(plain.quad,plain.cam);
    }
  } finally {renderer.toneMapping = old;}
}
const linearByte = typeof THREE === 'undefined' ? [] : Uint8Array.from({length:256},(_,i)=>Math.round(255*new THREE.Color(i/255,0,0).convertSRGBToLinear().r));
// GLBs share vertices along panel edges. Split only hard creases once at load,
// so a flat armor plate cannot drag a cylinder's lighting across its rim.
function formNormals(g,limit){
  if(g.attributes.normal||!g.index)return;
  const p=g.attributes.position,ix=g.index.array,groups=new Array(p.count);
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),normal=a.clone();
  const source=[],planes=[],normals=[],indices=new Uint32Array(ix.length);
  for(let j=0;j<ix.length;j+=3){
    a.fromBufferAttribute(p,ix[j]);b.fromBufferAttribute(p,ix[j+1]);c.fromBufferAttribute(p,ix[j+2]);
    normal.crossVectors(b.sub(a),c.sub(a)).normalize();
    for(let k=j;k<j+3;k++){
      const id=ix[k],list=groups[id]??=[];
      const ax=Math.abs(normal.x),ay=Math.abs(normal.y),az=Math.abs(normal.z);
      const plane=ax>Math.max(ay,az)?0:ay>=az?1:2;
      let match=list.find(item=>item.direction.dot(normal)>=limit);
      if(!match){
        match={charts:[],direction:normal.clone(),sum:new THREE.Vector3()};
        list.push(match);
      }
      if(match.charts[plane]===undefined){
        match.charts[plane]=source.length;source.push(id);planes.push(plane);
      }
      match.sum.add(normal);indices[k]=match.charts[plane];
    }
  }
  for(const list of groups)if(list)for(const item of list){
    item.sum.normalize();
    item.charts.forEach(index=>item.sum.toArray(normals,3*index));
  }
  for(const [key,attr] of Object.entries(g.attributes)){
    const out=new attr.array.constructor(source.length*attr.itemSize);
    for(let j=0;j<source.length;j++)for(let k=0;k<attr.itemSize;k++)
      out[j*attr.itemSize+k]=attr.array[source[j]*attr.itemSize+k];
    g.setAttribute(key,new THREE.BufferAttribute(out,attr.itemSize,attr.normalized));
  }
  g.setIndex(new THREE.BufferAttribute(source.length>65535?indices:new Uint16Array(indices),1));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  plateUV(g,planes);
}

function prepareMesh(n) {
  if (!n.isMesh) return;
  // The exhaust and running lights can share a glTF material, but only exhaust fades.
  const exhaust = n.parent.name === 'flame' || n.name === 'flame';
  if(exhaust)n.material=n.material.clone();
  const m = n.material;
  // Palette values in the mesh colour attributes are stored as 8-bit sRGB.
  const attr=n.geometry.attributes.color;
  if(attr && !attr.converted){
    for(let i=0;i<attr.array.length;i++)attr.array[i]=linearByte[attr.array[i]];
    attr.converted=true;
  }
  if (m.name==='paint') m.color.setScalar(.66);
  if (m.name === 'hot'  || m.name === 'lights') {
    m.emissiveIntensity = m.name === 'hot' ? 2.85 : 2.12;
    m.onBeforeCompile = shader => {
      shader.vertexShader='varying vec3 lampPos;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lampPos=position;');
      shader.fragmentShader='varying vec3 lampPos;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        float bands=dot(lampPos,vec3(147.,93.,51.));
        float lens=.5+.5*cos(bands);
        float grooves=(1.-smoothstep(.28,2.1,fwidth(bands)))*lens*lens;
        float fresnel=1.-abs(dot(normal,normalize(vViewPosition)));
        totalEmissiveRadiance*=vColor.rgb*(.67+.29*grooves+.44*fresnel);
      `);
    };
  }
  if (exhaust) {
    m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending;
    const g=n.geometry;
    g.computeBoundingBox();
    const { min, max }=g.boundingBox;
    m.customProgramCacheKey=()=> 'ion';
    m.onBeforeCompile=shader=>{
      shader.uniforms.nozzle={value:new THREE.Vector2(min.x,max.x)};
      shader.vertexShader='uniform vec2 nozzle; varying float thrust;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n thrust=(position.x-nozzle.x)/max(0.0001,nozzle.y-nozzle.x);');
      shader.fragmentShader='varying float thrust;\n'+shader.fragmentShader.replace('#include <output_fragment>',`
        float glow=smoothstep(.04,1.,thrust);
        outgoingLight=mix(pow(vColor.rgb,vec3(3.))*1.8, vColor.rgb*3.1,glow*glow);
        diffuseColor.a*=glow*.87;
        #include <output_fragment>`);
    };
  }
}
function ensureSunLights() {
  if (!sunLights.length) for(let i=0;i<3;i++) sunLights.push(new THREE.PointLight('#ffd9a0',0,SUN.ring*4.5,1.6));
  setLightPools();                                // as many as the quality preset lights (the rest stay out of the scene)
}
const hudArt=new Map();
let fleetReady;
const LOAD_CAP = 45000;                          // ms before the menu opens even if files are still on their way
async function loadModelFiles() {
  let failures=0, completed=0, released=false;
  const jobs=[], waiting=new Set();
  // one job = one file; a failed file only costs that file (its code-built fallback is used)
  const job=(name,run)=>{
    waiting.add(name);
    jobs.push(async()=>{
      try {await run();} catch(err){failures++;console.warn('Using the built-in fallback for '+name,err);}
      waiting.delete(name);
    });
  };
  function release() {
    if (released) return;
    scalePipeline(); // A timeout can release the menu before shader warmup resizes the targets.
    released=true; document.querySelector('#menu').inert=false; splash.remove(); document.body.classList.add('flight-ready');
    loadSky();
  }
  // Even a stalled remote host must not prevent play: open the menu and let the rest arrive in the background.
  const timer=setTimeout(()=>{
    if(released)return;
    console.warn('Loading is slow: starting without '+waiting.size+' file(s), still loading in the background: '+[...waiting].join(', '));
    release();
  },LOAD_CAP);
  try {
    prepareCues();library.strata=strataMap();
    ensureSunLights();
    conduits=initConduits();
    if(!fromDisk)job('deep field',async()=>{
      const map=await new THREE.TextureLoader().loadAsync('assets/textures/veil.webp');
      map.encoding=THREE.sRGBEncoding;library.veil=map;
    });
    job('bloom',async()=>{
      try {await initBloom();} finally {initPlain(); if(released)scalePipeline();}
    });
    if (!fromDisk) {
      queueSurfaces(job);
      job('Radiance probe',async()=>{makeRadiance();});
      job('Hull plating', async()=>{
        const tex=await new THREE.TextureLoader().loadAsync('assets/textures/titanium.webp');
        tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
        tex.anisotropy=Math.min(Q.aniso,renderer.capabilities.getMaxAnisotropy());
        library.titanium=tex;
      });
      // without the loader only the models are skipped; textures, sky and bloom still load
      const models = THREE.GLTFLoader ? new THREE.GLTFLoader() : null, maps = new THREE.TextureLoader();
      if (!models) console.warn('lib/GLTFLoader.js did not load: using the built-in models');
      else for (const [key,url] of Object.entries(MODEL_FILES)) job(url,async()=>{
        const file=await models.loadAsync(url);
        const rock=key==='iridium'||/^(ore|crystal)_/.test(key);
        const faction=(UNITS[key]||BUILDINGS[key])?.faction;
        const living=faction==='marrow';
        file.scene.traverse(n=>{
          if(faction && n.isMesh && !n.geometry.attributes.normal) {
            formNormals(n.geometry,living?.04:faction==='caravan'?.24:.54);
            n.material.flatShading=false;
          }
          const feeler=living&&n.isMesh&&(n.name==='feelers'||n.parent.name==='feelers');
          if(feeler)n.material=n.material.clone(); // paint is also shared with the rigid hull
          prepareMesh(n);
          if(n.isMesh && (n.material.name==='paint'||n.material.name.startsWith('team')))finishSurface(n,rock,living,faction==='caravan',feeler);
        });
        if(faction)measureGun(key,file.scene);
        loadedModels[key]=file.scene;
      });
      const family=(name,n)=>Array.from({length:n},(_,i)=>name+'_'+(i+1));
      const files=['glow','accretion','shield_hex','sun_corona',
        ...family('sun_surface',4),...family('planet',8),...family('dust',3)];
      for (const name of files) job(name,async()=>{
        const tex=await maps.loadAsync('assets/textures/'+name+(/^(sun_surface|planet_\d)/.test(name)?'.jpg':'.png'));
        tex.encoding=THREE.sRGBEncoding;
        if(name==='shield_hex') tex.wrapT=tex.wrapS=THREE.RepeatWrapping;
        if(name.startsWith('sun_surface')) tex.wrapS=THREE.RepeatWrapping;
        library[name]=tex;
      });
    }
    const picture=async url=>{const image=new Image();image.src=url;await image.decode();return image;};
    for(const name of ['smoke','explosion'])job(name,async()=>{
      sheets[name]={image:await picture('assets/textures/'+name+'.png')};
    });
    // Keep decoded command, portrait and resource artwork available for first selection.
    for(const file of [...Array.from(ICONS,k=>k+'.png'),'ore-cluster.svg','crystal-spires.svg','iridium.svg','basalt.svg']){
      job(file,async()=>{hudArt.set(file,await picture('assets/icons/'+file));});
    }
    const total=jobs.length;
    await Promise.all(Array.from({length:8},async()=>{
      while(jobs.length){
        await jobs.shift()();
        progress(Math.floor(74*++completed/total),'Loading fleet and star maps');
      }
    }));
    if(skyProbe)for(const model of Object.values(loadedModels))model.traverse(n=>{
      if(n.material?.userData.coating){n.material.envMap=skyProbe.texture;n.material.envMapIntensity=.49;}
    });
    if(!released){progress(76,'Uploading textures'); await paintFrame();}
    const textures=Object.values(library);
    for(let i=0;i<textures.length;i++){
      renderer.initTexture(textures[i]);
      if(released)await paintFrame();            // a late arrival: one upload per frame so a running game does not stall
      else if(i%5===4){progress(76+Math.round(10*(i+1)/textures.length),'Uploading textures');await paintFrame();}
    }
    loadSky();
    // A slow load can expose the menu, but the match still waits for warm-up.
    clearTimeout(timer);
    progress(88,'Compiling hull and shield shaders');await paintFrame();
    await warmScene();
    progress(100,failures||fromDisk?'Ready with local fallbacks':'Flight systems ready');
    await paintFrame();
  } catch(err) {
    console.warn('Reduced effects mode',err);composer=null;finishPass=null;
    try {initPlain();} catch(e) {plain=null;finishPass=null;}
  } finally {clearTimeout(timer);scalePipeline();release();}
}
// Retain the star shell and procedural nebulae when a local backdrop is unavailable.
function loadSky() {
  if (horizon || !library.veil || !library.planet_1) return;
  createHorizon(); setSky();
  starField.visible=false;
  if(spaceGroup){removeBackdrop();positionHorizon(true);}
}
// One of everything a match can draw (every loaded model, every effect material), kept out of the scene. Putting it
// in for a single frame compiles all shaders against the lights, shadows and targets in use, so nothing compiles mid-match.
let warmGroup = null;
// Tapered, ribbed appendages. Each base stays pinned to the carapace while
// a traveling bend moves down the shaft. One shared mesh for each side.
const tendrilMeshes=new Map();
function tendrilMesh(side){
  if(tendrilMeshes.has(side))return tendrilMeshes.get(side);
  const pos=[],uv=[],idx=[],rings=32,sides=8;
  for(let i=0;i<=rings;i++){
    const u=i/rings,r=(.092*(1-u)**.87+.004)*(1+.12*Math.cos(i*Math.PI));
    for(let j=0;j<=sides;j++){
      const a=j*Math.PI*2/sides;
      pos.push(-u,r*Math.sin(a),r*Math.cos(a));
      uv.push(u,j/sides);
      if(i&&j){
        const k=i*(sides+1)+j,b=k-sides-1;
        idx.push(b-1,b,k,b-1,k,k-1);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  const mat=new THREE.MeshStandardMaterial({color:0x641c39,roughness:.25,metalness:.07,side:THREE.DoubleSide});
  mat.customProgramCacheKey=()=> 'marrowLash'+side;
  mat.onBeforeCompile=s=>{
    s.uniforms.lashClock=marrowClock;
    s.vertexShader='uniform float lashClock; varying vec2 organUV; varying float flow;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      organUV=uv;
      float u=uv.x, side=${side.toFixed(1)};
      // Each arm has a distinct taper and stroke angle, including within an instance batch.
      float phase=0.;
      #ifdef USE_INSTANCING
        phase=18.*(length(instanceMatrix[2].xyz)/max(.001,length(instanceMatrix[1].xyz))-1.);
      #endif
      float beat=3.35*lashClock+side*1.7+phase;
      float wave=beat-u*8.;
      flow=pow(.5+.5*sin(beat*1.55-14.*u),5.);
      transformed.yz*=1.+.22*flow;
      transformed.y+=u*(.105*sin(wave*.71)+.08*u);
      transformed.z+=side*u*(.24+.23*sin(wave)+.08*sin(2.*wave)*u);
    `);
    s.fragmentShader='varying vec2 organUV; varying float flow;\n'+s.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float seam=pow(.5+.5*cos(organUV.y*18.85+sin(organUV.x*17.)),8.);
      diffuseColor.rgb*=.6+.5*seam+.16*cos(organUV.x*100.);
      totalEmissiveRadiance+=vec3(.68,.035,.065)*seam*(.13+flow);
    `);
  };
  const mesh=new THREE.Mesh(g,mat);tendrilMeshes.set(side,mesh);return mesh;
}
function lashPose(o,e,t,screenRadius){
  const state=o.userData;
  if(screenRadius<9){if(state.lashes)for(const arm of state.lashes)arm.visible=false;return;}
  if(!state.lashes){
    state.lashes=[];
    const count=e.def.supreme?4:e.r>=14?3:2;
    for(let i=0;i<count;i++)for(const side of [-1,1]){
      const arm=tendrilMesh(side).clone();
      arm.position.set(-.39*e.r,(.12-.12*i)*e.r,side*e.r*(.16+.104*i));
      arm.userData={i,side};o.add(arm);state.lashes.push(arm);
    }
  }
  const motion=!reducedMotion.matches,time=motion?t:0,travel=motion&&e.moving;
  const strike=motion&&e.firedAt!=null?Math.exp(-7*(t-e.firedAt)):0;
  for(const arm of state.lashes){
    const {i,side}=arm.userData,phase=e.id*2.4+i*1.94+side*.4;
    arm.visible=true;
    const length=e.r*(1.62-.19*i+.11*Math.sin(phase))*(travel?1.13:1);
    const drive=motion?(state.throttle||0):0;
    const stroke=Math.sin(time*4.5+phase);
    arm.scale.set(length*(1-.17*strike+.055*drive*stroke),e.r,e.r*(1-.095*i+.054*Math.cos(phase)));
    arm.position.y=e.r*(.12-.12*i+.035*stroke);
    arm.rotation.y=side*(.17*i+(travel?-.06:.1)+.13*Math.sin(time*2.1+phase)+.29*strike+.135*drive*stroke);
    arm.rotation.z=.12*Math.cos(time*1.8+phase);
  }
}

function buildWarmGroup() {
  const test = new THREE.Group();
  for(const side of [-1,1]){
    const arm=tendrilMesh(side);
    test.add(new THREE.InstancedMesh(arm.geometry,arm.material,1));
  }
  // Use the same lights, shadow settings, shaders and vertex formats as a match.
  // Ships, stations and rocks from model files are only ever drawn instanced (part batches, rock batches).
  for (const [type,m] of Object.entries(loadedModels)) {
    const def=BUILDINGS[type];
    if(def){
      const layout=stationAnchors({type,def,r:def.radius,kind:'building'},m);
      if(type==='command'){
        const sockets=new THREE.InstancedMesh(layout.geometry,anchorPaint,1);
        sockets.receiveShadow=true;test.add(sockets);
      }
    }
    m.traverse(n=>{if(n.isMesh){const one=new THREE.InstancedMesh(n.geometry,n.material,1);one.castShadow=one.receiveShadow=true;test.add(one);}});
  }
  for(const faction of ['charter','caravan','marrow']){
    const kit=moduleKit(faction);
    if(faction!=='charter'){
      const lens=new THREE.InstancedMesh(kit.shell,glassFor(faction),1);
      lens.receiveShadow=true;test.add(lens);
    }
    const sample=new THREE.InstancedMesh(kit.barrel,kit.core,1);
    sample.receiveShadow=true;test.add(sample);
  }
  const map=library.planet_1||new THREE.CanvasTexture(fogCv);
  const fog=new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false,toneMapped:!composer&&!plain});
  fog.onBeforeCompile=fogShader; fog.customProgramCacheKey=()=>'haze';
  const flat=new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false,toneMapped:!composer&&!plain});
  flat.customProgramCacheKey=()=>'flat';
  // The match assigns the surface map to .map as well, which is part of the shader key: do the same here.
  const star=makeSun(library.sun_surface_1||map); star.map=library.sun_surface_1||map;
  const variants=[addMat(map,.3), glow('#bb99ff',2.2),glow('#ffb347',2),makeShield(),
    star,prominence(),makeSun(library.sun_surface_1||map),new THREE.MeshStandardMaterial({map}),fog,flat,
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false}),
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:THREE.DoubleSide}),
    new THREE.MeshBasicMaterial({map,transparent:true,blending:THREE.AdditiveBlending,toneMapped:false}),
    new THREE.MeshBasicMaterial({map,transparent:true,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}),
    new THREE.MeshBasicMaterial({transparent:true,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}),
    new THREE.MeshBasicMaterial({transparent:true,blending:THREE.AdditiveBlending}),
    new THREE.MeshBasicMaterial({color:0}),new THREE.MeshStandardMaterial({flatShading:true})];
  for(const m of variants){
    const item=new THREE.Mesh(GEO.sph,m);test.add(item);
    item.castShadow=m.isMeshStandardMaterial===true;
  }
  test.add(new THREE.Line(GEO.box,new THREE.LineBasicMaterial()));
  warmBattleArt(test);prepareFragments(test);
  // Retain one reference per program across match resets.
  warmScene.samples=test.children.filter(o=>o.material).map(o=>o.material);
  return test;
}
// Synchronous: compile (and draw once) everything in the warm group with the current quality settings.
function compileWarm(draw=true) {
  if (!warmGroup || contextLost) return;
  const woken=[];
  warmGroup.position.set(cam.x,0,cam.y);scene.add(warmGroup);
  for(const faction of ['charter','caravan','marrow'])weaponBatch(faction).visible=true;   // the munition meshes compile too
  try {
    for (const key of ['ore_1','crystal_1','basalt_1']) {
      if(loadedModels[key]||key==='basalt_1')for(const {mesh} of rockBatch(key))if(!mesh.count||!mesh.visible){woken.push([mesh,mesh.count,mesh.visible]);mesh.count=1;mesh.visible=true;}
    }
    // Compile against the live target so HDR and direct rendering use their own shader keys.
    const oldTone=renderer.toneMapping;
    if(composer||plain) {
      renderer.toneMapping=THREE.NoToneMapping;
      renderer.setRenderTarget(sceneTarget());
    }
    try { renderer.compile(scene,camera3); }
    finally { renderer.setRenderTarget(null); renderer.toneMapping=oldTone; }
    if(draw){ renderer.shadowMap.needsUpdate=true; present(); }
  } finally {
    scene.remove(warmGroup);
    for(const [mesh,count,visible] of woken){mesh.count=count;mesh.visible=visible;}
    renderer.shadowMap.needsUpdate=true; shadowStamp.time=-1; renderDirty=true;
  }
}
async function warmScene() {
  warmGroup=buildWarmGroup();
  try {
    compileWarm(false);
    progress(94,'Warming up lighting and effects'); await paintFrame();
    if(!composer&&!plain)renderer.setSize(128,96,false);
    compileWarm(true);
    await gpuIdle(12000);
  } finally {
    resetOrdnance();
    if(!composer&&!plain)renderer.setSize(VW,VH,false);
  }
}
// Resolves once the GPU has finished everything sent so far (or after `limit` ms).
async function gpuIdle(limit) {
  const gl=renderer.getContext();
  if(!gl.fenceSync)return;
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
  if(!fence)return;
  const deadline=performance.now()+limit;
  while(performance.now()<deadline && gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)await paintFrame();
  gl.deleteSync(fence);
}

// Space.js owns map layout and the canvas fallbacks. Install texture providers only for available files.
function spaceTexture(original, pick) {
  return (...args)=>{
    const tex=library[pick(...args)]; if(!tex)return original(...args);
    // Clones share the uploaded source but resetSpace can dispose them independently.
    const copy=tex.clone();copy.needsUpdate=true;return copy;
  };
}
sunSurfaceTex=spaceTexture(sunSurfaceTex,h=>'sun_surface_'+({44:1,28:2,12:3,200:4}[h]||1));
// The deep field replaces the old planet meshes and distant billboards.
// Skip their canvas generation, keeping the procedural sky for offline play.
planetTex=ringTex=()=>null;
function fallbackSkyTexture(create) {
  return (...args)=>horizon?null:create(...args);
}
galaxyTex=fallbackSkyTexture(galaxyTex);
cloudTex=fallbackSkyTexture(cloudTex);
dustTex=spaceTexture(dustTex,c=>'dust_'+(c.seed%3+1));
glowTex=spaceTexture(glowTex,(h,n)=>n>=12?'sun_corona':'glow');     // suns use the corona, small background stars the plain glow
const sphereVS=`varying vec3 viewDir,norm,pos;varying vec2 coords;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.);pos=position;coords=uv;
  viewDir=-mv.xyz;norm=normalMatrix*normal;gl_Position=projectionMatrix*mv;
}`;
// Share a mipmapped, tileable turbulence field with the distant sky.
let solarNoise;
function starUniforms(hue,seed){
  return {gas:{value:solarNoise??=cloudNoise()},time:marrowClock,
    phase:{value:seed*.177},tint:{value:new THREE.Color().setHSL(hue/360,.98,.53)}};
}
function makeSun(tex,hue=44,seed=0){
  return new THREE.ShaderMaterial({uniforms:{surface:{value:tex},...starUniforms(hue,seed)},vertexShader:sphereVS,
    fragmentShader:`varying vec2 coords; varying vec3 viewDir,norm,pos;
    uniform sampler2D surface,gas;uniform float time,phase;uniform vec3 tint;
    void main(){
      vec3 n=normalize(pos);
      float t=time*.011;
      // Two oblique projections avoid pinching at the poles and a wrapping longitude seam.
      vec2 p=n.xy+.41*n.z+phase,q=n.zy-.53*n.x-phase;
      vec2 drift=texture2D(gas,p*.41+t).rg-.5;
      vec2 curl=texture2D(gas,q*.85+drift*.42-t).gr-.5;
      vec2 plasma=texture2D(gas,p*1.7+drift*.38+curl*.26+t).rg;
      float fleck=texture2D(gas,q*6.8+plasma*.39-t*2.).r;
      float field=plasma.r+.52*curl.x+.37*drift.y+.31*(fleck-.5);
      float filament=1.-smoothstep(.008,.055+fwidth(field),abs(field-.61));
      float mu=clamp(dot(normalize(viewDir),normalize(norm)),0.,1.);
      vec3 base=texture2D(surface,coords).rgb;
      vec3 hot=mix(tint,vec3(1.),.62);
      vec3 c=mix(base,tint,.42)*(.36+1.14*smoothstep(.17,.78,field));
      c+=hot*(.54*filament*plasma.g+1.65*smoothstep(.65,.98,field));
      c*=.63+.54*sqrt(mu);
      gl_FragColor=vec4(c+hot*1.35*pow(1.-mu,5.),1.);
    }`});
}
function prominence(hue=44,seed=0){
  return new THREE.ShaderMaterial({uniforms:starUniforms(hue,seed),
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec2 p;
    void main(){
      p=position.xy;
      vec4 center=modelViewMatrix[3];
      center.xy+=p*length(modelViewMatrix[0].xyz);
      gl_Position=projectionMatrix*center;
    }`,
    fragmentShader:`varying vec2 p;uniform sampler2D gas;uniform vec3 tint;uniform float phase,time;
    void main(){
      float r=length(p),h=max(0.,r-1.);
      if(r<.98||r>1.47)discard;
      vec2 dir=p/r;
      vec2 noise=texture2D(gas,dir*.72+phase+h*.35-time*.019).rg;
      float ray=texture2D(gas,dir*4.+noise*.24-time*.032).r;
      float a=atan(p.y,p.x)*1.9098593+phase+time*.036;
      float sector=floor(a)*.5235987756;
      float wave=.54+.46*sin(sector*5.+phase+time*.68+1.75*sin(sector*3.+phase));
      wave*=.82+.18*cos(sector*2.+phase);
      float arc=length(vec2((fract(a)-.5)*.54,h+.035))-.238*wave+.084*(noise.r-.5)+.021*(ray-.5);
      float loop=exp(-abs(arc)*74.)*wave*wave*(.3+ray)*smoothstep(.0,.04,h);
      float fire=exp(-h*(12.+24.*noise.g))*(.22+2.*ray*ray);
      gl_FragColor=vec4((tint+.24)*(fire+loop*(.88+ray)),1.);
    }`});
}
// The high orbit layer has no collision, light sources, minimap markers or simulation entities.
// Its parallax is deliberately much slower than a ship or the interactive solar corona.

let horizon, pinlights, seedSky;
function createHorizon() {
  const dims = { value:new THREE.Vector2(1,1) }, eye = { value:new THREE.Vector2() };
  const drift = { value:0 }, world = { value:new THREE.Vector3(.8,.78,.1) };
  const uniforms = {
    dims, eye, drift, world, mist:{value:library.veil}, globe:{value:library.planet_1},
    turbulence:{value:solarNoise??=cloudNoise()},phase:{value:new THREE.Vector2()},sector:{value:0},
    skyTier:surfaceLevel,shade:{value:new THREE.Color()},lit:{value:new THREE.Color()}, mirrored:{value:0}, zoom:{value:1}
  };
  seedSky=createDeepSky(uniforms);
  horizon = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
    depthTest:false, depthWrite:false, uniforms,
    vertexShader:`varying vec2 uv0;
      void main(){uv0=uv;gl_Position=vec4(position.xy, .99999, 1.);}`,
    fragmentShader:`
      varying vec2 uv0;
      uniform vec2 dims,eye;
      uniform vec3 world;
      uniform float drift,mirrored,zoom,skyTier;
      uniform sampler2D mist,globe;
      ${sectorGasShader}
      void main(){
        float aspect=dims.x/dims.y;
        vec2 st=uv0-.5;
        vec2 fit=min(vec2(1.),vec2(aspect/1.778,1.778/aspect));
        // Two slightly different depths in a single full-screen draw.
        vec2 uv=st*fit*(.91-.022*zoom)+.5+eye*.059;
        uv.x=mix(uv.x,1.-uv.x,mirrored);
        vec2 flow=.0024*sin(uv.yx*15.+drift*.046)+.004*cos(uv.yx*6.-drift*.026);
        vec3 farGas=texture2D(mist,uv+flow).rgb;
        vec3 nearGas=texture2D(mist,uv*.93+.035+eye*.04-flow*1.6).rgb;
        vec3 dust=(farGas*.65+nearGas*.22);
        float depth=dot(dust,vec3(.32,.53,.15));
        vec3 c=sectorGas(uv+flow*.45)+depth*mix(shade,lit,.45)*.21+vec3(.0016,.003,.006);
        if(skyTier>1.5){
          // Front-to-back integration through tilted layers of the distant cloud.
          float trans=1.;
          vec3 cloud=vec3(0.);
          for(int i=0;i<5;i++){
            float z=float(i)*.2;
            vec2 at=uv+eye*(.012+.046*z)+vec2(.029,-.04)*z+flow*(1.+z);
            vec2 gas=texture2D(turbulence,at*1.83+phase).rg;
            float rho=smoothstep(.49,.85,gas.x+.13*gas.y)*.19;
            cloud+=trans*rho*mix(shade,lit,gas.y)*.18;
            trans*=1.-rho;
          }
          c=c*trans+cloud;
          // A distant binary in the sky layer has no gameplay collection rings.
          vec2 center=mix(vec2(.79,.76),vec2(.21,.76),step(.5,world.x));
          vec2 delta=(uv0-center+.046*eye)*vec2(aspect,1.);
          float a=drift*.061+phase.x;
          vec2 orbit=vec2(cos(a),.49*sin(a))*.043;
          float hot=length(delta+orbit*.36),cool=length(delta-orbit*.64);
          c+=vec3(1.,.59,.19)*(.000058/(.000025+hot*hot)+.082*exp(-hot*19.));
          c+=vec3(.22,.6,1.)*.000024/(.000009+cool*cool);
        }
        vec2 q=(uv0-world.xy+eye*vec2(.22,.13))*vec2(aspect,1.)/(world.z*(1.+zoom*.04));
        float rad=length(q);
        if(rad<1.45){
          vec3 light=normalize(vec3(mix(-.9,.9,mirrored),.52,-.39));
          float edgeLight=max(0.,dot(light.xy,q/max(.001,rad)));
          float fringe=exp(-abs(rad-1.)*48.)+.18*exp(-abs(rad-1.)*9.);
          vec3 haze=mix(vec3(.135,.35,.57),lit,.28)*fringe*(.055+edgeLight*edgeLight);
          if(rad<1.){
            vec3 n=vec3(q,sqrt(max(0.,1.-rad*rad)));
            vec2 coord=vec2(atan(n.x,n.z)*.15915494+.5+drift*.0018,asin(n.y)*.31831+.5);
            vec3 land=texture2D(globe,coord).rgb;
            float cloudCover=smoothstep(.57,.79,texture2D(turbulence,coord*vec2(3.,2.)+phase+vec2(.002*drift,0.)).r);
            land=mix(land,vec3(.77,.87,.94),cloudCover*.32);
            float lightness=dot(n,light);
            float terminator=smoothstep(-.17,.22,lightness);
            vec3 dark=vec3(.002,.005,.011)+land*.009;
            vec3 day=mix(land,vec3(.32,.45,.59),.33)*(.035+.54*max(0.,lightness));
            vec3 air=vec3(.034,.103,.18)*pow(1.-n.z,2.)*terminator;
            c=mix(dark,day,terminator)+air+c*.12;
          }
          c+=haze;
        }
        c*=1.-.42*dot(st,st);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  }));
  horizon.renderOrder=-100; horizon.frustumCulled=false; scene.add(horizon);
  // One buffer for the stars and the nearer, drifting ice grains.
  const rng=makeRng(3971), data=[];
  for(let i=0;i<4800;i++)data.push(rng(),rng(),rng(),i<2040?Math.pow(rng(),4):i<2376?1+rng():.45*Math.pow(rng(),5));
  const geo=new THREE.BufferGeometry();
  pinlights = new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms:{dims,eye,drift,world,zoom:uniforms.zoom,pixelRatio:{value:1}},
    transparent:true,depthTest:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform vec2 dims,eye;
      uniform vec3 world;
      uniform float drift,zoom,pixelRatio;
      varying vec3 hue;
      varying float glint;
      void main(){
        float seed=position.z, intensity=weight;
        float grain=step(1.,intensity);
        float speed=mix(.018+seed*.12, .46+.33*seed,grain);
        vec2 offset=vec2(drift*(.0018+.002*seed),sin(drift*.08+seed*75.)*.008+drift*.0011);
        vec2 loc=fract(position.xy-eye*speed+offset*grain);
        float r=length((loc-world.xy+eye*vec2(.22,.13))*vec2(dims.x/dims.y,1.));
        float coverage=smoothstep(world.z*(1.+zoom*.04),world.z*(1.+zoom*.04)+.005,r);
        float pulse=.78+.22*sin(6.28*seed+drift*(.32+1.1*seed));
        float scattering=.048+.17*exp(-4.*abs(r-world.z))*(.3+.7*seed);
        float flux=mix((.19+intensity*1.94)*coverage,scattering*intensity,grain)*pulse;
        hue=mix(vec3(.48,.72,1.),vec3(1.,.72,.45),smoothstep(.74,.98,seed))*flux;
        glint=(1.-grain)*smoothstep(.89,1.,intensity);
        gl_Position=vec4(loc*2.-1.,mix(.9997,.997,grain),1.);
        gl_PointSize=(2.+intensity*2.3+glint*9.)*pixelRatio;
      }`,
    fragmentShader:`
      varying vec3 hue;varying float glint;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p);
        float core=exp(-d*(33.+glint*285.));
        float rays=(exp(-abs(p.x)*75.)+exp(-abs(p.y)*110.))*glint*.14*exp(-d*18.);
        gl_FragColor=vec4(hue*(core+rays+.034*exp(-d*13.)),1.);
        #include <encodings_fragment>
      }`
  }));
  pinlights.material.vertexShader='attribute float weight;\n'+pinlights.material.vertexShader;
  const packed=new THREE.InterleavedBuffer(new Float32Array(data),4);
  geo.setAttribute('position',new THREE.InterleavedBufferAttribute(packed,3,0));
  geo.setAttribute('weight',new THREE.InterleavedBufferAttribute(packed,1,3));
  pinlights.frustumCulled=false;pinlights.renderOrder=-20;scene.add(pinlights);
}

function positionHorizon(fresh) {
  if(!horizon)return;
  const u=horizon.material.uniforms;
  if(fresh){
    const {id,seed}=chooseSky(G),R=makeRng(seed);
    const [name,shade,lit,tile]=sectorSkies[id],side=R()>.5;
    seedSky(seed,side,tile);
    u.sector.value=id;
    u.phase.value.set(R(),R());
    u.shade.value.setHex(shade).convertSRGBToLinear();
    u.lit.value.setHex(lit).convertSRGBToLinear();
    $('seedLabel').title=name;
    u.mirrored.value=side?1:0;
    u.world.value.set(side ? .175 : .825,.68+.12*R(),.084+.052*R());
    u.globe.value=library['planet_'+(1+Math.floor(R()*8))]||library.planet_1;

  }
  u.drift.value=reducedMotion.matches?0:G.time;
  u.dims.value.set(VW,VH);
  u.eye.value.set(cam.x/G.size-.5,.5-cam.y/G.size);
  u.zoom.value=Math.log2(cam.zoom);
  pinlights.material.uniforms.pixelRatio.value=clamp(pipeW/VW||1,.6,2);
}

function removeBackdrop(){
  const retired=new Set();
  for(const body of [...spaceGroup.children]){
    if(body.position.y>=0 || (!horizon && !body.children.length))continue;
    body.traverse(o=>retired.add(o));
    spaceGroup.remove(body);
    disposeTree(body);
  }
  for(let i=spaceAnim.length-1;i>=0;i--){
    if(retired.has(spaceAnim[i].o))spaceAnim.splice(i,1);
  }
}

function upgradeSpace(){
  removeBackdrop();
  for(const body of spaceGroup.children){
    if(body.children.length){
      const ball=body.children[0], map=ball.material.map;

      const star=G.suns.find(s=>s.x===body.position.x && s.y===body.position.z);
      if(!star)continue;
      ball.material.dispose();ball.material=makeSun(map,star.hue,star.seed);ball.material.map=map;
      for(const corona of body.children.slice(1))corona.material.color.setHSL(star.hue/360,.9,.54);
      const rim=new THREE.Mesh(new THREE.PlaneGeometry(3,3),prominence(star.hue,star.seed));
      rim.scale.setScalar(star.r);rim.renderOrder=4;body.add(rim);
    }
  }
}

// Local shading for the existing PBR meshes. Derivatives remove subpixel detail at strategic zoom.
const marrowClock={value:0};
function finishSurface(mesh, rock, living, caravan, feeler=false) {
  const mat=mesh.material;
  if(!rock)mat.userData.coating=true;
  mat.roughness=rock ? .87 : living ? .37 : caravan ? .27 : .34;
  mat.metalness=rock ? .16 : living ? .05 : caravan ? .35 : .48;
  mat.customProgramCacheKey=()=>rock?'mineral':feeler?'feelers':living?'shell':caravan?'nacre':'alloy';
  {
    const g=mesh.geometry;
    if(!g.attributes.normal)g.computeVertexNormals();
    mat.flatShading=false;
  }
  mat.onBeforeCompile=shader=>{
    shader.uniforms.strata={value:library.strata};
    shader.uniforms.simTime=living?marrowClock:artClock;
    shader.uniforms.panelMap={value:library.titanium||null};
    shader.uniforms.hasPanels={value:!!library.titanium};
    shader.vertexShader='varying vec3 localPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n localPos=position;');
    shader.fragmentShader=`varying vec3 localPos;
      uniform float simTime;
      uniform sampler2D strata,panelMap;
      uniform bool hasPanels;
      float grainHash(vec3 p){
        p=fract(p*vec3(.1031,.11369,.13787));p+=dot(p,p.yzx+19.19);
        return fract((p.x+p.y)*p.z);
      }
      float ridges(vec3 p){
        vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(grainHash(i),grainHash(i+vec3(1,0,0)),f.x),
           mix(grainHash(i+vec3(0,1,0)),grainHash(i+vec3(1,1,0)),f.x),f.y),
           mix(mix(grainHash(i+vec3(0,0,1)),grainHash(i+vec3(1,0,1)),f.x),
           mix(grainHash(i+vec3(0,1,1)),grainHash(i+1.),f.x),f.y),f.z);
      }
    `+shader.fragmentShader;
    if(rock){
      shader.vertexShader='attribute float fissure; varying float stress;\n'+shader.vertexShader.replace('localPos=position;', 'localPos=position;stress=fissure;');
      shader.fragmentShader='varying float stress;\n'+shader.fragmentShader;
    }
    const surface=rock?`
      // Object-space strata and impact bowls, filtered as the camera pulls away.
      float footprint=length(fwidth(localPos));
      float closeUp=1.-smoothstep(.035,.16,footprint);
      float bed=ridges(localPos*3.8);
      float grit=ridges(localPos*14.+bed);
      float grain=mix(.5,ridges(localPos*48.),1.-smoothstep(.01,.046,footprint));
      float fault=abs(bed+.26*grit-.63);
      float crack=(1.-smoothstep(.006,.033+footprint*.22,fault))*closeUp*smoothstep(.16,.6,grit);
      float band=.5+.5*sin(localPos.y*32.+bed*13.+grit*3.);
      vec3 cell=localPos*3.6;
      vec3 center=vec3(grainHash(floor(cell)),grainHash(floor(cell)+4.),grainHash(floor(cell)-7.));
      float dist=length(fract(cell)-.32-.36*center)+.093*(grit-.5);
      dist*=1.+.82*center.y;
      float bowl=(1.-smoothstep(.08,.235,dist))*closeUp;
      float lip=(1.-smoothstep(.005,.058,abs(dist-.225)))*closeUp*(.42+.58*grain);
      // Triplanar ridged stone, with dark seams that gradually open under stress.
      vec3 projected=localPos*.83+bed*.065;
      vec3 weights=abs(cross(dFdx(localPos),dFdy(localPos)));
      weights*=weights;weights/=max(1.e-16,dot(weights,vec3(1.)));
      vec3 rockMap=texture2D(strata,projected.yz).rgb*weights.x+
        texture2D(strata,projected.zx).rgb*weights.y+texture2D(strata,projected.xy).rgb*weights.z;
      float seam=(1.-smoothstep(.035,.19+.17*stress,rockMap.g))*closeUp;
      float split=smoothstep(.34,.97,stress)*seam;
      float gritHeight=rockMap.r*.29+rockMap.b*.13-.24*seam;
      float relief=(gritHeight-.21)*closeUp+.42*bed+.22*grit+.13*grain+.05*band*closeUp-.15*crack-.21*bowl+.094*lip;
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 u=cross(dy,normal),v=cross(normal,dx);
      vec3 slope=u*dFdx(relief)+v*dFdy(relief);
      normal=normalize(normal-1.65*slope*inversesqrt(max(1.e-12,max(dot(u,u),dot(v,v)))));
      diffuseColor.rgb*=mix(vec3(.68,.74,.84),vec3(1.32,1.16,.98),bed);
      diffuseColor.rgb*=max(.21,.36+1.48*relief-.32*crack-.22*bowl+.27*lip);
      roughnessFactor=clamp(.97-.31*grain-.14*lip,.47,1.);
      // Exposed veins catch oblique light, leaving the surrounding stone matte.
      diffuseColor.rgb*=1.-.52*seam;
      float ore=smoothstep(.06,.29,diffuseColor.r-diffuseColor.b);
      float ice=smoothstep(.14,.43,diffuseColor.b-diffuseColor.r);
      vec3 core=mix(vec3(2.7,.68,.14),vec3(.17,1.25,2.7),ice);
      totalEmissiveRadiance+=core*split*split;
      float mineral=max(ore,ice);
      float glint=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
      roughnessFactor=mix(roughnessFactor,.24+.19*grain,mineral);
      metalnessFactor=mix(metalnessFactor,.63,ore);
      totalEmissiveRadiance+=ice*vec3(.025,.46,.78)*(.09+.6*glint+.24*lip);
    `:living?`
      // Wet elastic tissue, darker branching seams and drier mineral teeth.
      float tissue=ridges(localPos*6.);
      float cells=ridges(localPos*18.+tissue);
      float pores=mix(.5,ridges(localPos*67.),1.-smoothstep(.008,.032,length(fwidth(localPos))));
      float plates=abs(cells+.12*tissue-.58);
      float fold=1.-smoothstep(.005,.066,plates);
      diffuseColor.rgb*=1.-.24*fold;
      float capillary=abs(tissue+.19*cells-.57);
      float vein=1.-smoothstep(.005,.036,capillary);
      float flecks=1.-smoothstep(.015,.113,abs(pores-.46));
      float flesh=smoothstep(.03,.26,diffuseColor.r-diffuseColor.g*1.31);
      float pulse=.5+.5*sin(3.65*simTime-9.*localPos.x+2.*tissue);
      diffuseColor.rgb*=.42+.49*tissue+.48*cells+.37*pores-.33*vein;
      diffuseColor.rgb*=mix(vec3(1.),vec3(1.,.59,.57),flesh*vein);
      roughnessFactor=clamp(.42-.22*flesh+.17*(cells-.5)+.07*flecks,.14,.58);
      float ridge=.53*cells+.19*pores-.27*vein-.14*fold;
      normal=normalize(normal-vec3(dFdx(ridge),dFdy(ridge),0.)*.54);
      float slime=pow(max(0.,dot(normal,normalize(vec3(-.36,.56,.84)))),28.);
      totalEmissiveRadiance*=.49+.31*cells;
      // Lacquered shell over wine-dark tissue. Fine channels fade before
      // their width drops below a pixel to prevent shimmer while zooming.
      float groove=abs(cells-.53+.13*sin(22.*localPos.x+7.*tissue));
      float vessel=(1.-smoothstep(.004,.028,groove))*(1.-smoothstep(.03,.11,fwidth(groove)));
      diffuseColor.rgb*=mix(vec3(.69,.67,.72),vec3(.53,.31,.44),flesh)*(.73+.38*cells);
      diffuseColor.rgb*=1.-.5*vessel;
      roughnessFactor=mix(roughnessFactor,.14,vessel);
      totalEmissiveRadiance+=vec3(.31,.008,.045)*vessel*(.12+pulse*pulse);
      totalEmissiveRadiance+=vec3(.3,.017,.007)*flesh*vein*(.3+.7*pulse);
      totalEmissiveRadiance+=vec3(.38,.25,.19)*slime*(.2+flesh);
    `:caravan?`
      // Curved bands of nacre follow the hull. Fade the engraved lines at distance.
      vec3 q=localPos*vec3(.84,1.22,1.);
      float angle=dot(normal,normalize(vViewPosition));
      float rim=1.-clamp(angle,0.,1.);
      float phase=length(q.xz+vec2(.21,.0))+.32*q.x+.24*q.y+.025*sin(14.*q.z);
      float stripe=phase*13.;
      float visible=1.-smoothstep(.26,.82,fwidth(stripe));
      float engraving=visible*(1.-smoothstep(.023,.123,abs(fract(stripe)-.5)));
      float nacre=.5+.5*cos(phase*34.+angle*6.);
      float veins=phase*37.+.51*sin(q.x*9.-q.z*6.);
      float lines=(1.-smoothstep(.13,.43,fwidth(veins)))*(1.-smoothstep(.021,.136,abs(fract(veins)-.5)));
      float lip=visible*(1.-smoothstep(.01,.05,abs(fract(stripe)-.65)));
      diffuseColor.rgb*=1.-.34*lines;
      totalEmissiveRadiance+=vec3(.21,.137,.05)*lip;
      normal=normalize(normal+vec3(dFdx(lines),dFdy(lines),0.)*.105);
      vec3 interference=mix(vec3(.83,1.,.97),vec3(1.,.936,.812),nacre);
      diffuseColor.rgb*=interference*(1.-.67*engraving);
      roughnessFactor+=.14*engraving;
      totalEmissiveRadiance+=vec3(.02,.196,.206)*rim*rim;
      totalEmissiveRadiance+=vec3(.032,.148,.13)*engraving*(.5+.5*sin(phase*12.-simTime*1.7));
    `:`
      // Blend the geometric flats with the smoothed normals along rounded ribs.
      vec3 facet=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
      float curvature=dot(facet,normal);
      normal=normalize(mix(facet,normal,.72+.28*smoothstep(.93,.999,curvature)));
      vec2 pt=(localPos.xz+vec2(.17,.77)*localPos.y)*vec2(8.,14.);
      float fade=1.-smoothstep(.22,.75,max(fwidth(pt).x,fwidth(pt).y));
      vec2 seam=abs(fract(pt)-.5);
      float gap=smoothstep(.453,.499,max(seam.x,seam.y));
      float trim=smoothstep(.414,.456,max(seam.x,seam.y))*(1.-gap);
      float panel=grainHash(vec3(floor(pt),1.));
      diffuseColor.rgb*=1.+fade*(panel*.225-.103-gap*.68+trim*.21);
      roughnessFactor+=fade*(panel-.5)*.17;
      // Project onto the dominant local plane. Mipmaps remove distant shimmer.
      vec3 n=abs(cross(dFdx(localPos),dFdy(localPos)));
      vec2 atlasUV=n.y>max(n.x,n.z)?localPos.xz:(n.x>n.z?localPos.zy:localPos.xy);
      vec3 plate=hasPanels ? texture2D(panelMap,atlasUV*1.87+.36).rgb : vec3(.68);
      float detail=dot(plate,vec3(.25,.62,.13));
      float recess=1.-smoothstep(.12,.58,detail);
      vec3 tint=clamp(plate*1.47+.015,.29,1.36);
      diffuseColor.rgb*=mix(vec3(.92),tint,.45+.55*fade);
      totalEmissiveRadiance*=mix(vec3(.63),tint*.69,.59+.41*fade);
      roughnessFactor=clamp(roughnessFactor+.24*recess-.07*detail,.17,.84);
      // Height gradients and a polished rim on service panels.
      vec2 slope=vec2(dFdx(detail),dFdy(detail));
      normal=normalize(normal-vec3(slope,0.)*(.56*fade));
      totalEmissiveRadiance+=vec3(.1,.118,.15)*length(slope)*fade;
    `;
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n'+surface)
      .replace('#include <output_fragment>',`
        float edgeLight=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
        outgoingLight+=vec3(.082,.155,.27)*edgeLight*(.61+.39*normal.y);
        #include <output_fragment>`);
    if(feeler){
      shader.vertexShader='uniform float simTime;\n'+shader.vertexShader.replace('localPos=position;',`
        localPos=position;
        float flex=smoothstep(.015,.54,-position.x);
        float beat=simTime*3.7+position.z*8.+position.x*10.;
        transformed.y+=.079*flex*sin(beat);
        transformed.z+=.106*flex*cos(beat*.86+position.y*2.);
      `);
    }
    if(!rock)coatShader(shader,living?'marrow':caravan?'caravan':'charter');
  };
}

function makeShield(){
  return new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:sphereVS,
    uniforms:{grid:{value:library.shield_hex||null},hasGrid:{value:!!library.shield_hex},clockT:artClock,
      sectorAim:{value:new THREE.Vector2()},fracture:{value:0},surge:{value:0},
      tint:{value:new THREE.Color()},power:{value:1},hit:{value:new THREE.Vector3(0,0,1)},age:{value:1}},
    fragmentShader:`varying vec2 coords;varying vec3 viewDir,norm,pos;uniform sampler2D grid;
      uniform vec3 tint,hit;uniform float clockT,power,age,fracture,surge;uniform vec2 sectorAim;uniform bool hasGrid;
      void main(){
        vec2 uv=coords*vec2(10.,2.)+vec2(clockT*.009,0.);
        float tile=hasGrid?texture2D(grid,uv).a:0.;
        float rim=pow(1.-abs(dot(normalize(viewDir),normalize(norm))),3.4);
        float sweep=pow(max(0.,cos(15.*pos.y-clockT*1.45)),14.);
        tile*=.48+sweep*1.7;
        float band=pow(max(0.,1.-pos.y),36.);
        float ripple=exp(-24.*abs(distance(pos,hit)-age*3.2))*max(0.,1.-age*1.55);
        float edge=pow(1.-pos.y,14.);
        float front=smoothstep(.48,.52,dot(sectorAim,pos.xz/max(length(pos.xz),.001)));
        vec2 gridUV=coords*vec2(42.,13.);
        float seam=abs(fract(gridUV.x+.18*sin(gridUV.y*5.)+.06*sin(gridUV.y*17.))-.5);
        float crack=fracture*(1.-smoothstep(.008,.039,seam))*smoothstep(.23,.8,sin(gridUV.y*1.7+floor(gridUV.x)*31.));
        vec3 glow=tint*(1.1+3.*rim+edge)+vec3(2.*ripple+.33*band)+vec3(.12,.91,1.)*(front+surge);
        gl_FragColor=vec4(mix(glow,vec3(2.5,.42,.19),crack),power*(.017+.085*tile+.41*rim+.22*edge+.6*ripple+.12*front+.34*crack+.06*surge));
      }`});
}

/* A loaded model is scaled to the entity radius. Naming conventions inside the file (all optional):
     material named "team..."  -> tinted with the owner's colour
     node named "spin"         -> rotates all the time (rings, dishes)      node named "head"  -> turns to aim (turrets)
     node named "core"         -> pulses; hidden while a shield or reactor is down
     node named "flame"        -> shown only while the ship is moving       node named "cargo" -> shown only while carrying ore */
const livery = new Map();
const MOVING_PARTS = new Set(['legs','sails','booms','gullet','feelers','finl','finr','slide','tail','spin','head','core','flame','cargo']);
function variant(e) {
  const key = e.type + '_' + (1 + e.id % 6);
  return (e.type==='ore'||e.type==='crystal') && loadedModels[key] ? key : e.type;
}
// Looks only: how much bigger than the game radius a loaded model is drawn (MODEL_SCALE in config.js).
const modelScale = e => MODEL_SCALE[e.type] || MODEL_SCALE[e.kind] || 1;
function useModelFile(e) {
  const o = new THREE.Group(), m = loadedModels[variant(e)].clone(true);
  m.scale.setScalar(e.def.radius * modelScale(e)); o.add(m); o.userData.file = true;
  const col = e.owner >= 0 ? new THREE.Color(G.players[e.owner].color) : null;
  m.traverse(n => {
    if (n.isMesh && col && n.material && /^team/i.test(n.material.name || '')) {
      const id = e.owner+'-'+col.getHexString()+'-'+n.material.customProgramCacheKey();
      if(!livery.has(id)){
        const m=n.material.clone(); m.color.copy(col).multiplyScalar(.55); m.emissive.copy(col); m.emissiveIntensity=.28;
        if(e.def.faction==='marrow'){
          m.color.multiplyScalar(.62);
          m.emissiveIntensity=.119;
        }
        m.onBeforeCompile=n.material.onBeforeCompile; m.customProgramCacheKey=n.material.customProgramCacheKey;
        livery.set(id,m);
      }
      n.material=livery.get(id);
    }
    if(n.isMesh){
      n.castShadow=e.kind==='building'||!!e.def.supreme;
      n.receiveShadow=true;
    }
    const k = (n.name || '').toLowerCase();
    if (MOVING_PARTS.has(k)) o.userData[k] = n;
    else if (n !== m) { n.updateMatrix(); n.matrixAutoUpdate = false; }     // parts that never move keep the matrix they were loaded with
  });
  m.updateMatrix(); m.matrixAutoUpdate = false;
  if (o.userData.flame) {
    o.userData.flame.visible = false;
    o.userData.nozzle=clamp(-o.userData.flame.position.x*modelScale(e),.45,1.86);
  }
  if(e.owner>=0)bindHull(o);
  return o;
}

/* ---------------- camera ---------------- */

function aimCamera() {
  if (!camera3) return;
  // Keep the strategic range and ease into a close inspection view at the final scroll steps.
  const close = Math.max(0, cam.zoom - 1);
  const D = LIGHTING.camDistance / (cam.zoom + 3 * close * close), t = LIGHTING.camTilt;
  camera3.position.set(cam.x, D * Math.sin(t), cam.y + D * Math.cos(t));
  camera3.lookAt(cam.x, 0, cam.y);
  camera3.updateMatrixWorld(); camera3.matrixWorldInverse.copy(camera3.matrixWorld).invert();
  viewTan = Math.tan(camera3.fov * Math.PI / 360);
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
function worldToScreen(x, y, h) { return projectTo({ x: 0, y: 0, s: 0 }, x, y, h); }
// The same, written into `out` (hot loops keep one scratch point instead of making an object per call).
function projectTo(out, x, y, h) {
  _v.set(x, h || 0, y).applyMatrix4(camera3.matrixWorldInverse);
  const depth = -_v.z;
  _v.applyMatrix4(camera3.projectionMatrix);
  out.x = (_v.x + 1) / 2 * VW; out.y = (1 - _v.y) / 2 * VH; out.s = depth > 1 ? VH / (2 * viewTan * depth) : 0;
  return out;
}
let viewTan = 0.364;                                // tan(fov / 2), refreshed by aimCamera
const _p = { x: 0, y: 0, s: 0 };
// View-side fog rule: like isVisible, except that wreckage is only shown once it has actually been in sight.
// (Asteroids show in explored fog; a fresh wreck there would give away a battle the player cannot see.)
const seenWrecks = new WeakSet();
function inSight(e) {
  if (!isVisible(e)) return false;
  if (e.type !== 'wreck' || G.revealAll || seenWrecks.has(e)) return true;
  if (!G.fog.visible[fogIndex(e.x, e.y)]) return false;
  seenWrecks.add(e); return true;
}
function viewPoly() { return [[0, 0], [VW, 0], [VW, VH], [0, VH]].map(([x, y]) => screenToWorld(x, y)); }

/* ---------------- overlay helpers: shapes lying on the map plane ---------------- */

// Builds a path through map points, clipped against the camera near plane in view space (a point behind the camera would project mirrored).
// The points are first written into one scratch buffer (gPut), so rings and arcs make no garbage.
let gBuf = new Float32Array(3 * 96), gN = 0;
function gPut(x, y, h) {
  if (gN * 3 >= gBuf.length) { const b = new Float32Array(gBuf.length * 2); b.set(gBuf); gBuf = b; }
  const e = camera3.matrixWorldInverse.elements, i = gN++ * 3;
  gBuf[i] = e[0] * x + e[4] * h + e[8] * y + e[12];
  gBuf[i + 1] = e[1] * x + e[5] * h + e[9] * y + e[13];
  gBuf[i + 2] = -(e[2] * x + e[6] * h + e[10] * y + e[14]);
}
function gStroke(closed, keep) {
  const N = camera3.near, f = VH / (2 * viewTan), n = gN, v = gBuf, cx = VW / 2, cy = VH / 2;
  let pen = false;
  if (!keep) ctx.beginPath();
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = i * 3, b = (i + 1) % n * 3, az = v[a + 2], bz = v[b + 2], ia = az >= N, ib = bz >= N;
    if (closed) {
      if (ia) { const x = cx + v[a] / az * f, y = cy - v[a + 1] / az * f; pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; }
      if (ia !== ib) { const k = (N - az) / (bz - az), x = cx + (v[a] + (v[b] - v[a]) * k) / N * f, y = cy - (v[a + 1] + (v[b + 1] - v[a + 1]) * k) / N * f; pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; }
      continue;
    }
    if (ia && !pen) { ctx.moveTo(cx + v[a] / az * f, cy - v[a + 1] / az * f); pen = true; }
    if (ia && ib) ctx.lineTo(cx + v[b] / bz * f, cy - v[b + 1] / bz * f);
    else if (ia !== ib) {
      const k = (N - az) / (bz - az), x = cx + (v[a] + (v[b] - v[a]) * k) / N * f, y = cy - (v[a + 1] + (v[b + 1] - v[a + 1]) * k) / N * f;
      if (ia) { ctx.lineTo(x, y); pen = false; } else { ctx.moveTo(x, y); ctx.lineTo(cx + v[b] / bz * f, cy - v[b + 1] / bz * f); pen = true; }
    }
  }
  if (closed && pen) ctx.closePath();
}
function gPoly(pts, closed, h) {
  gN = 0; for (const p of pts) gPut(p[0], p[1], h || 0);
  gStroke(closed);
}
function gPath(pts) { gPoly(pts, true); }
// A ring on the map, or the arc from a0 to a1. `keep` adds it to the current path instead of starting a new one.
function gCircle(x, y, r, a0, a1, keep) {
  const ring = r > 300 ? 48 : 28, full = a0 === undefined;
  const from = full ? 0 : a0, to = a1 === undefined ? 6.2832 : a1;
  const n = full ? ring : Math.max(3, Math.ceil(ring * Math.abs(to - from) / 6.2832));   // an arc gets its share of the ring's corners
  gN = 0;
  for (let i = 0; i < (full ? n : n + 1); i++) { const a = from + (to - from) * i / n; gPut(x + Math.cos(a) * r, y + Math.sin(a) * r, 0); }
  gStroke(full, keep);
}
function gLine(x0, y0, x1, y1, h) { gN = 0; gPut(x0, y0, h || 0); gPut(x1, y1, h || 0); gStroke(false); }
const flyH = e => e.kind === 'unit' ? 16 + e.r * 0.25 : 0;      // ships hover a little above the plane

/* ---------------- 3D object sync ---------------- */


// A field can contain hundreds of rocks but only twelve rock meshes.
// Batch the visible transforms by variant, leaving unique wrecks and stations interactive.
const rockBatches = new Map();
const rockPose = typeof THREE !== 'undefined' ? new THREE.Object3D() : null;
// Fractured blue-grey stone with no luminous mineral deposits.
function basaltModel(key){
  const phase=Number(key.slice(-1))*2.38;
  const g=new THREE.IcosahedronGeometry(1,5),v=g.attributes.position;
  for(let i=0;i<v.count;i++){
    const x=v.getX(i),y=v.getY(i),z=v.getZ(i);
    const chips=.035*Math.sin(13*x+phase)*Math.cos(11*y+6*z)+.022*Math.sin(19*z-7*x+phase);
    const scale=.92+chips+.095*Math.sin(4*x+phase)*Math.sin(5*z-3*y)+.081*Math.cos(6*y+3*z+phase);
    v.setXYZ(i,x*scale,.82*y*scale,z*scale*(.93+.08*Math.cos(phase)));
  }
  g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x637186}));
  finishSurface(mesh,true,false,false);
  return mesh;
}
function rockBatch(key) {
  let group = rockBatches.get(key);
  if (!group) {
    group = [];
    const model=key.startsWith('basalt_')?basaltModel(key):loadedModels[key];
    model.updateMatrixWorld();
    model.traverse(n => {
      if (!n.isMesh) return;
      // Each batch owns the per-instance attribute, including its upload lifecycle.
      const geometry=new THREE.BufferGeometry();
      for(const [name,attr] of Object.entries(n.geometry.attributes))geometry.setAttribute(name,attr);
      geometry.setIndex(n.geometry.index);
      geometry.setAttribute('fissure',new THREE.InstancedBufferAttribute(new Float32Array(256),1).setUsage(THREE.DynamicDrawUsage));
      const mesh = new THREE.InstancedMesh(geometry,n.material,256);
      mesh.count=0;
      mesh.frustumCulled=false;
      mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      group.push({mesh,offset:n.matrixWorld.clone(),matrix:new THREE.Matrix4()});
    });
    rockBatches.set(key,group);
  }
  return group;
}
// The asteroid sinks beneath the emerging tissue as the Grub builds.
// An explored rock in fog must not reveal a hidden station.
function rootDepth(e){
  const organ=e.host && getEnt(e.host);
  return organ && isVisible(organ) ? (organ.built ? 1 : organ.progress) : 0;
}
function submitRock(e,key){
  const group=rockBatch(key);
  if(!group.length || group[0].mesh.count>=256)return false;
  const r=e.type==='basalt'?e.r:e.r*(.6+.4*e.amount/(e.maxAmount||1))*modelScale(e);
  const depth=rootDepth(e);
  rockPose.position.set(e.x,-depth*r*.41,e.y);
  rockPose.rotation.y=e.held?-(e.orbA||0):e.id*1.7+e.spin*G.time*1.2;
  rockPose.scale.set(e.held?r*1.85:r,r*(1-.49*depth),e.held?r*.56:r);
  rockPose.updateMatrix();
  for(const {mesh,offset,matrix} of group){
    mesh.geometry.attributes.fissure.setX(mesh.count,1-clamp(e.type==='basalt'?e.hp/e.maxHp:e.amount/(e.maxAmount||1),0,1));
    mesh.setMatrixAt(mesh.count++,matrix.multiplyMatrices(rockPose.matrix,offset));
  }
  return true;
}
function flushRocks() {
  for(const group of rockBatches.values())for(const {mesh} of group){
    mesh.visible=mesh.count>0;
    if(mesh.visible){
      mesh.geometry.attributes.fissure.needsUpdate=true;
      mesh.instanceMatrix.updateRange.count=mesh.count*16;
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
}

/* Ships and stations built from model files are drawn in batches: every visible copy of the same part with the same
   material (one material per owner colour) goes into one instanced draw, so a fleet of 150 costs a few dozen draw
   calls instead of one per part. Each entity keeps its own posed object (moving parts, flames, cores, team colour);
   it is only no longer drawn piece by piece. */
const partBatches = new Map();                    // geometry + material + shadow -> { mesh, n }
function partBatch(n) {
  const key = n.geometry.id + ':' + n.material.id + (n.castShadow ? 's' : '');
  let b = partBatches.get(key);
  if (!b) { b = { mesh: null, n: 0 }; partBatches.set(key, b); }
  if (!b.mesh || b.n >= b.mesh.instanceMatrix.count) {
    const old = b.mesh, mesh = new THREE.InstancedMesh(n.geometry, n.material, old ? old.instanceMatrix.count * 2 : 16);
    mesh.frustumCulled = false; mesh.castShadow = n.castShadow; mesh.receiveShadow = true; mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, b.n * 16)); scene.remove(old); old.dispose(); }
    scene.add(mesh); b.mesh = mesh;
  }
  return b;
}
function submitParts(o) {
  o.updateMatrixWorld(true);
  o.traverseVisible(n => { if (n.isMesh) { const b = partBatch(n); n.matrixWorld.toArray(b.mesh.instanceMatrix.array, b.n++ * 16); } });
}
function flushParts() {
  for (const b of partBatches.values()) {
    const m = b.mesh; m.count = b.n; m.visible = b.n > 0;
    if (b.n) { m.instanceMatrix.updateRange.offset = 0; m.instanceMatrix.updateRange.count = b.n * 16; m.instanceMatrix.needsUpdate = true; }
    b.n = 0;
  }
}

let syncPass = 0;
function syncEntities() {
  inspectionLeft=inspectionLimit;
  for(const group of rockBatches.values())for(const {mesh} of group)mesh.count=0;
  const pass = ++syncPass;                          // objects not stamped with this number afterwards belong to entities that are gone
  for (const e of G.ents) {
    if (e.dead) continue;
    const view=projectTo(_p,e.x,e.y,flyH(e));
    const pad=(e.r+80)*view.s+40;
    const show=!!view.s&&view.x>=-pad&&view.x<=VW+pad&&view.y>=-pad&&view.y<=VH+pad&&inSight(e);
    if(show&&e.type==='basalt'&&submitRock(e,'basalt_'+(1+e.id%6)))continue;
    if (show && (e.type==='ore'||e.type==='crystal'||e.type==='iridium') && loadedModels[variant(e)] && submitRock(e,variant(e))) continue;
    let o = objs.get(e.id);
    if (o && (o.userData.type !== e.type||o.userData.owner!==e.owner)) { if (o.parent) scene.remove(o); objs.delete(e.id); o = null; }       // a station-ship changed form
    if (!show) {
      // off screen or in fog: the object is kept (rebuilding it is slow) but taken out of the scene, so three.js
      // spends nothing on it; its trackers follow the entity quietly so no puff or "+ore" label pops when it comes back
      if (o) { o.userData.pass = pass; o.visible = false; if (o.parent) scene.remove(o); const u = o.userData; u.carry = null; u.kids = e.kids?.length || 0; u.buried = !!e.def.ambush && hidden(e); }
      continue;
    }
    if (!o) {
      if (loadedModels[variant(e)]) o = useModelFile(e);
      else o = buildModel(e);
      if(e.kind==='building')attachStationAnchors(o,e,loadedModels[variant(e)]);
      o.userData.type = e.type;o.userData.owner=e.owner;
      if (e.kind === 'unit') o.rotation.order = 'YXZ';   // heading first, so rotation.x banks about the ship's own length (moveHull)
      objs.set(e.id, o);
    }
    if (!o.parent && !o.userData.file) scene.add(o);        // model-file objects are drawn through the part batches
    o.userData.pass = pass;
    o.visible = true;
    updateHullDetail(o,e,view.s*e.r);
    // The culling margin also includes ships just outside the viewport.
    // Reserve the extra triangle budget for hulls actually in the picture.
    const radius=view.s*e.r;
    const onScreen=view.x>=-radius&&view.x<=VW+radius&&view.y>=-radius&&view.y<=VH+radius;
    inspectHull(o,e,onScreen?radius:0);
    if(G.front)stationKit(o,e);
    const u = o.userData, t = G.time;
    o.position.set(e.x, e.def.ambush && e.braced ? 4 : flyH(e), e.y);
    if (e.def.ambush) o.scale.y = e.braced ? 0.35 : 1;                                       // a burrowed Lurk lies flat
    if (e.kind === 'unit') { o.rotation.y = -e.angle; if (u.flame) { u.flame.visible = e.moving && e.def.faction!=='marrow'; u.flame.scale.y = (u.flameBase || (u.flameBase = u.flame.scale.y)) * (0.85 + 0.25 * Math.sin(t * 40 + e.id)) * (e.hasteUntil > t ? 1.8 : 1); } }
    else if (e.kind === 'building') {
      o.scale.y = e.built ? 1 : 0.12 + 0.88 * e.progress;                                    // stations rise as they are built
      if (u.head) u.head.rotation.y = -e.angle;
    } else {
      const k = 0.6 + 0.4 * e.amount / (e.maxAmount || 1), s = e.r / e.def.radius * k;
      const depth=rootDepth(e);
      o.position.y-=depth*e.r*.41;
      o.scale.set(s, s*(1-.49*depth), s); o.rotation.y = e.id * 1.7 + e.spin * t * 1.2;
    }
    if (u.spin && !e.husk) { const rate = (u.spinRate || 1) * (e.gorgeUntil > t ? 5 : 1); if (u.spinFlat) u.spin.rotation.z = t * rate; else u.spin.rotation.y = t * rate; }
    const living=e.def.faction==='marrow';
    const pumping=living && !e.husk && !reducedMotion.matches;
    const pulse=pumping ? marrowPulse(t-(e.kind==='building'?conduits.delay(e.id):e.id*.37)) : 0;
    if (u.core) {
      const size=living && !(e.armT>0) ? .91+.16*pulse : .85+.15*Math.sin(t*(e.armT>0?30:3)+e.id);
      u.core.userData.base ??= u.core.scale.x;
      u.core.scale.setScalar(u.core.userData.base*size);
      if(living)u.core.scale.y*=1+.115*pulse;
      u.core.visible=!(e.def.shield && !shieldUp(e)) && !(e.def.field && isDark(e)) && !e.husk;
    }
    if(pumping && e.kind==='building' && e.built)o.scale.y*=1+.077*pulse;
    if(u.gullet){
      const opening=pumping ? .5+.5*Math.sin(t*2.23+e.id) : .5;
      u.gullet.scale.set(1,.84+opening*.21,.86+opening*.19);
      u.gullet.rotation.x=.072*pulse;
    }
    if(u.feelers){
      u.feelers.rotation.y=pumping ? .085*Math.sin(t*3.25+e.id):0;
      u.feelers.rotation.z=pumping ? .071*Math.sin(t*2.72+e.id):0;
    }
    if (u.cargo) u.cargo.visible = e.carry > 0;
    if (u.flame && u.file) {
      u.flame.visible=false; // No solid exhaust cones over the projected plumes.
      u.flame.scale.x=u.flame.scale.y; u.flame.scale.y=1;
    }
    if(e.held){o.scale.x*=1.85;o.scale.z*=.56;o.rotation.y=-(e.orbA||0);}
    if(e.kind==='unit')moveHull(o,e,t);
    if(e.type==='hulk')o.rotation.x=Math.sin(t*.36)*.54;
    if(e.sling){o.position.x+=Math.cos(48*t)*4; o.position.z+=Math.sin(57*t)*4;}
    const change=e.switchT>0?1-e.switchT/(e.switchTotal||ABILITIES.brace.switchTime):0;
    if(u.legs){u.legs.scale.z=.32+.68*(e.braced?1-change:change);u.legs.visible=e.braced||change>0;}
    for(const n of [u.sails,u.booms]) if(n)n.scale.z=e.kind==='building'?1-.7*change:1+.65*change;
    if(e.kind==='unit') articulate(o,e,t);
    poseMounts(o,e);
    if(living&&e.kind==='unit')lashPose(o,e,t,view.s*e.r);
    if(u.core && e.armT>0) u.core.scale.multiplyScalar(1.3+.36*Math.sin(t*37));
    if(u.core && e.boostUntil>t)u.core.scale.multiplyScalar(1.32);
    if(u.carry && !e.carry){
      bursts.push({x:e.x,y:e.y,t,size:22,label:u.carry});
      if(onScreen&&cam.zoom>.7)playCue('cargo',view);
    }
    u.carry=e.carry&&e.owner===G.human?'+'+Math.round(e.carry*e.carryMult*G.players[e.owner].gather)+' '+e.carryType:null;
    if(e.def.ambush && u.buried!==undefined && u.buried!==hidden(e))bursts.push({x:e.x,y:e.y,t,size:32});
    u.buried=!!e.def.ambush&&hidden(e);
    if(e.kids && u.kids!==undefined && e.kids.length>u.kids)bursts.push({x:e.x,y:e.y,t,size:20,pink:true});
    u.kids=e.kids?.length||0;                                   // undefined only on first sight: no puff then
    poseExterior(o,e,onScreen?radius:0);
    if(onScreen)shipyardArt(e,radius);
    u.entity=e;
    if (u.file) submitParts(o);
  }
  battleWorld();fractureWorld();driftPanels();flushRocks(); flushParts();
  for (const [id, o] of objs) if (o.userData.pass !== pass) {
    const e=o.userData.entity;
    if(e?.exploded && o.visible && seen(e.x,e.y) && !reducedMotion.matches){
      breakHull(e,o);
      for(const m of o.userData.exterior?.plates||[])if(m.visible&&m.parent.visible)detachPanel(m,e);
    }
    if(e?.exploded && e.def.supreme && o.visible && seen(e.x,e.y))bursts.push({x:e.x,y:e.y,t:G.time,size:e.r,supreme:true,angle:e.angle,pink:e.type==='worldeater'});
    if (o.parent) scene.remove(o); objs.delete(id);
  }
}

function pooled(pool, i, make) { let o = pool[i]; if (!o) { o = make(); pool[i] = o; scene.add(o); } o.visible = true; return o; }
function hideRest(pool, n) { for (let i = n; i < pool.length; i++) pool[i].visible = false; }
const seen = (x, y) => G.revealAll || G.fog.visible[fogIndex(x, y)];

function syncEffects() {
  const t = G.time;
  syncOrdnance();
  let n = 0;
  for (const s of G.shots) {
    if (!seen(s.x, s.y)) continue;
    if(s.kind==="missile"||s.source==="lancer")continue;
    const o = pooled(shotPool, n++, () => new THREE.Mesh(GEO.sph, glow('#ffffff', 2)));
    const plasma = s.kind === 'plasma';
    o.material = plasma ? glow('#bb99ff', 2.2) : glow('#ffb347', 2);
    const arc=shotCurve(s);
    o.position.set(arc.x, arc.height, arc.y); o.rotation.y = -(s.angle || 0);
    plasma ? o.scale.setScalar((5 + (s.splash || 0) * 0.05)*(1+.17*Math.sin(t*21))) : o.scale.set(8, 2, 2);
  }
  hideRest(shotPool, n);
  // falling meteors and flying Slingstones
  n = 0;
  for (const b of G.blasts) {
    if (!(b.owner === G.human || seen(b.x, b.y)) || (b.kind !== 'meteor' && b.kind !== 'stone')) continue;
    const o = pooled(blastPool, n++, () => new THREE.Mesh(GEO.rocks[0], mat('#8d7b68', { emissive: '#ff6a1c', emissiveIntensity: 0.9, roughness: 0.9, metalness: 0 })));
    const k = 1 - b.t / b.total;
    if (b.r===UNITS.worldeater.deathBlast.r) { o.visible=false; continue; }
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
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, 6.2832, 0, Math.PI / 2), makeShield());
      m.renderOrder = 5; return m;
    });
    const flash = clamp(1 - (t - s.shieldHit) / 0.4, 0, 1), f = clamp(s.shieldHp / S.hp, 0, 1);
    o.position.set(s.x, 0, s.y); o.scale.set(S.radius, S.radius * 0.55, S.radius);
    const uniforms=o.material.uniforms;
    uniforms.tint.value.set(G.players[s.owner].color);
    uniforms.age.value=t-s.shieldHit;
    uniforms.sectorAim.value.set(s.focus==null?0:Math.cos(s.focus),s.focus==null?0:Math.sin(s.focus));
    uniforms.fracture.value=clamp((.48-f)*3,0,1);
    uniforms.surge.value=s.overShield>t?1:0;
    const restart=G.fx.find(f=>f.type==='ring' && !f.shrink && f.size===S.radius && f.x===s.x && f.y===s.y);
    uniforms.power.value=up?(.35+.65*f)*(restart?restart.t/restart.life:1):0;
    o.visible=up;
    if(flash&&s.impact)uniforms.hit.value.set(s.impact[0],0,s.impact[1]);
    else if(flash){
      const impact=G.fx.find(a=>a.type==='spark' && a.color==='#7fd4ff' && Math.abs(Math.hypot(a.x-s.x,a.y-s.y)-S.radius)<2);
      if(impact)uniforms.hit.value.set((impact.x-s.x)/S.radius,0,(impact.y-s.y)/S.radius);
    }
  }
  hideRest(domePool, n);
  flashPool(t);
}

// event materials are made once per kind and kept, so a new event never compiles a shader
const EVM = {}, evMat = (k, o) => EVM[k] || (EVM[k] = new THREE.MeshBasicMaterial(o));
function syncEvents() {
  const t = G.time;
  if(finishPass){finishPass.uniforms.lens.value.z=0;}
  let nl = 0;
  const lit = (color, k, dist, x, h, y) => { const l = nl < Q.lights[1] ? evLights[nl] : null; if (!l) return; nl++; l.color.set(color); l.intensity = k*.62; l.distance = dist; l.position.set(x, h, y); };
  for (const ev of G.events) {
    let o = evObjs.get(ev);
    if (!o) {
      o = new THREE.Group(); const C = EVENTS[ev.type];
      if (ev.type === 'blackhole') {
        P(o, 'sph', evMat('hole', { color: 0x000000 }), C.core, C.core, C.core, 0, 30);
        const disk = new THREE.Mesh(new THREE.RingGeometry(C.core * 1.05, C.burnR * 1.5, 48), evMat('disk', { color: '#ffb060', transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        if(library.accretion){
          disk.geometry.dispose(); disk.geometry=new THREE.PlaneGeometry(C.core*10.4,C.core*10.4);
          disk.material.map=library.accretion;disk.material.color.setScalar(1.32);
        }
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
      }
      scene.add(o); evObjs.set(ev, o);
    }
    const u = o.userData, active = ev.state === 'active';
    if(active && ev.type==='surge')lit('#ffd468',2+Math.sin(t*5),EVENTS.surge.radius*1.7,ev.x,65,ev.y);
    if(active && ev.type==='blackhole' && finishPass){
      const q=worldToScreen(ev.x,ev.y,30);
      finishPass.uniforms.lens.value.set(q.x/VW,1-q.y/VH,EVENTS.blackhole.core*q.s/VH);
    }
    if (ev.type === 'blackhole') { o.visible = active; o.position.set(ev.x, 0, ev.y); u.disk.rotation.z = t * 1.5; if (active) lit('#9b49ff', 3.2, 900, ev.x, 80, ev.y); }
    else if (ev.type === 'wormhole') u.mouths.forEach((g, i) => { g.children.forEach((c, j) => { if (j < 3) c.rotation.z = t * (2 - j * 0.5) * (i ? -1 : 1); }); g.scale.setScalar(active ? 1 : 0.45 + 0.1 * Math.sin(t * 4)); lit(EVENTS.wormhole.color, 1.5, 500, g.position.x, 26 + 40 * g.scale.y, g.position.z); });
    else if (ev.type === 'comet') {
      o.visible = active; o.position.set(ev.x, 0, ev.y); if (active) lit('#9fe8ff', 2, 800, ev.x, 60, ev.y);
      const a = Math.atan2(ev.y1 - ev.y0, ev.x1 - ev.x0);
      u.tail.rotation.set(0, -a, AX); u.tail.position.set(-Math.cos(a) * 270, 40, -Math.sin(a) * 270);
    }
  }
  for (let i = nl; i < evLights.length; i++) evLights[i].intensity = 0;
  if (evObjs.size) for (const [ev, o] of evObjs) if (!G.events.includes(ev)) { drop(o); evObjs.delete(ev); }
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
    setHaze();
    fogPlane.rotation.x = -AX; fogPlane.position.set(G.size / 2, 0, G.size / 2); fogPlane.renderOrder = 20; fogPlane.userData.g = G;
    scene.add(fogPlane);
    const S = G.size, pts = [[0, 0], [S, 0], [S, S], [0, S], [0, 0]].map(p => new THREE.Vector3(p[0], 0, p[1]));
    border = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: LIGHTING.borderColor })); scene.add(border);
  }
  const fresh = spaceFor!==G;
  syncSpace(); if(fresh)upgradeSpace();                                          // backdrop, suns and dust clouds (space.js)
  fogPlane.visible = !G.revealAll;
  // Normally the whole frame goes through the film curve at the end. Drawn straight to the screen (WebGL 1)
  // the fog must take the renderer's curve itself, or it comes out brighter than the space it covers.
  const fm = fogPlane.material, direct = !composer && !plain;
  if (fm.toneMapped !== direct) { fm.toneMapped = direct; fm.needsUpdate = true; }
  if (!G.revealAll && updateFogCanvas()) fogTex.needsUpdate = true;
  starField.position.copy(camera3.position);
  positionHorizon(fresh);
}

function updateFogCanvas(force) {
  const f = G.fog;
  if (!force && !f.dirty && fogImg && fogCv.width === f.w) return false;
  if (fogCv.width !== f.w || !fogImg) { fogCv.width = fogCv.height = f.w; fogImg = fogCtx.createImageData(f.w, f.w); }
  const d = fogImg.data;
  for (let i = 0; i < f.visible.length; i++) {
    const shade=f.explored[i]?18:7;                       // kept below the brightness of open space, so fog always darkens
    d[i*4]=shade;d[i*4+1]=shade*1.48;d[i*4+2]=shade*2.11;
    d[i * 4 + 3] = f.visible[i] ? 0 : f.explored[i] ? 80 : 175;
  }
  fogCtx.putImageData(fogImg, 0, 0);
  f.dirty = false;
  return true;
}

/* ---------------- overlay: effects (swap these for real FX later) ---------------- */

function drawFx(f) {
  if (artFx(f)) return;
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
  if (e.kind === 'asteroid'&&!bareRock(e)) return;
  const p = worldToScreen(e.x, e.y, flyH(e) + e.r * 0.9 + 14); if (!p.s) return;
  const w = clamp(e.r * 2 * p.s, 26, e.def.supreme ? 116 : 84), x = p.x - w / 2;
  let y = p.y - 8;
  const bar = (f, color) => { ctx.fillStyle = '#000a'; ctx.fillRect(x - 1, y - 1, w + 2, 6); ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(f, 0, 1), 4); y -= 7; };
  if (selected || e.hp < e.maxHp) { const f = e.hp / e.maxHp; bar(f, f > 0.6 ? '#64eacc' : f > 0.3 ? '#f2c53d' : '#ff4a3d'); }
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
      ctx.globalAlpha = .64+.3*Math.sin(t*5); ctx.setLineDash([14, 10]); gLine(ev.x, ev.y, ev.x1, ev.y1); ctx.stroke();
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
      ctx.save();
      ctx.globalAlpha=warn?.76:.42;
      ctx.setLineDash([10,8]);gCircle(ev.x,ev.y,C.radius);ctx.stroke();ctx.setLineDash([]);
      const radius=coronaRadius(ev.star);
      ctx.globalAlpha=.08+.07*(ev.star.pulse||0);
      gCircle(ev.x,ev.y,radius);ctx.fill();
      ctx.globalAlpha=.95;ctx.lineWidth=2.3;ctx.strokeStyle='#ff7c39';ctx.stroke();
      if(!warn){
        ctx.strokeStyle='#ffdf91';ctx.lineWidth=4;
        const phase=reducedMotion.matches?0:t*.36;
        for(let i=0;i<12;i++){
          const angle=phase+i*Math.PI/6;
          gCircle(ev.x,ev.y,radius-5,angle,angle+.19);ctx.stroke();
        }
      }
      ctx.restore();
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
      if (warn || !ev.hulk?.claimed) { ctx.globalAlpha = warn ? 0.5 + 0.4 * Math.sin(t * 4) : .75; ctx.setLineDash([8, 8]); gCircle(ev.x, ev.y, C.radius); ctx.stroke(); ctx.setLineDash([]); }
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
  return { x: ev.x, y: ev.y };
}

/* ---------------- frame ---------------- */

// Draws one complete frame, whatever changed (used by the loading screen and by tests).
function render() { drawScene(); drawOverlay(); renderDirty = false; }

// The game loop's frame. Everything in the 3D scene is a function of the game clock and the camera, and the sim
// runs at 30 steps a second: on a 60 Hz (or 144 Hz) screen most frames would redraw an identical picture. Those
// frames are skipped, the GPU keeps showing the last one. The 2D overlay also follows the mouse and the selection.
const frameStamp = { g: null, time: -1, x: 0, y: 0, zoom: 0, reveal: false, at: 0, overlay: '', overlayAt: 0 };
function renderFrame(now) {
  const f = frameStamp, m = UI.mouse;
  const moved = f.g !== G || f.time !== G.time || f.x !== cam.x || f.y !== cam.y || f.zoom !== cam.zoom || f.reveal !== !!G.revealAll || renderDirty;
  const scene3d = moved || now - f.at > 250;         // a safety refresh four times a second
  if (scene3d) { drawScene(); f.at = now; f.g = G; f.time = G.time; f.x = cam.x; f.y = cam.y; f.zoom = cam.zoom; f.reveal = !!G.revealAll; }
  let key = UI.sel.length; for (const e of UI.sel) key = (key * 31 + e.id) | 0;
  const mode = UI.mode, hand = mode || UI.drag ? m.x + ',' + m.y + (mode ? mode.type + (mode.btype || mode.key || '') : '') + (UI.drag && UI.drag.active ? 'd' : '') : '';
  const sig = key + hand;
  if (scene3d || sig !== f.overlay) { drawOverlay(); f.overlay = sig; }
  renderDirty = false;
  return scene3d;
}

const shadowStamp = { g: null, x: 0, y: 0, time: -1, seen: -1, tick: 0 };
function drawScene() {
  aimCamera();
  artClock.value=G.time;
  marrowClock.value=reducedMotion.matches?0:G.time;
  // The shadow box follows the camera in steps, and the shadow map is redrawn only when the game clock moved
  // (everything that casts a shadow is posed from the clock) or the box did.
  const ss=shadowStamp;
  // Quantized zoom bands keep the shadow projection still between steps.
  // Allow extra room for the far edge of the tilted camera and offscreen casters.
  if(renderer.shadowMap.enabled){
    const halfWidth=camera3.position.y/Math.sin(LIGHTING.camTilt)*viewTan*Math.max(camera3.aspect,1.3);
    const span=Math.min(1350,Math.ceil((halfWidth*1.46+175)/96)*96);
    if(ss.span!==span){
      ss.span=span;ss.time=-1;
      Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span});
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.normalBias=.55*Math.sqrt(span/1350);
    }
  }
  if(ss.g!==G || Math.abs(cam.x-ss.x)+Math.abs(cam.y-ss.y)>40){ss.g=G;ss.x=cam.x;ss.y=cam.y;ss.time=-1;}
  sun.target.position.set(ss.x,0,ss.y);
  sun.position.set(LIGHTING.sunDir[0],LIGHTING.sunDir[1],LIGHTING.sunDir[2]).multiplyScalar(2100).add(sun.target.position);
  if(renderer.shadowMap.enabled){
    let redraw=ss.time<0;
    // zoomed out to the map the stations' shadows are a few pixels: refresh them four times less often
    if(!redraw && G.time!==ss.seen)redraw=++ss.tick%(cam.zoom<.45?Q.shadowEvery*4:Q.shadowEvery)===0;
    ss.seen=G.time;
    if(redraw){renderer.shadowMap.needsUpdate=true;ss.time=G.time;}
  }
  updateRegion();
  syncWorld(); conduits.sync(); syncEntities(); syncEffects(); syncEvents();
  present();
}

const visList = [], selList = [], selSet = new Set();
const onScreen = (x, y, r) => { const p = projectTo(_p, x, y, 0); return p.s > 0 && p.x > -r * p.s - 60 && p.x < VW + r * p.s + 60 && p.y > -r * p.s - 60 && p.y < VH + r * p.s + 60; };
function drawOverlay() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, VW, VH);
  ctx.lineJoin = 'round';
  selSet.clear(); for (const e of UI.sel) selSet.add(e.id);
  const vis = visList; vis.length = 0;
  for (const e of G.ents) if (!e.dead && inSight(e) && onScreen(e.x, e.y, e.r)) vis.push(e);

  // Charter power fields: shown while placing a station that needs one, or with a field source selected
  const placing = UI.mode && UI.mode.type === 'place' ? BUILDINGS[UI.mode.btype] : null;
  if ((placing && placing.needsField) || UI.sel.some(e => e.owner === G.human && e.def.field)) {
    for (const s of G.ents) {
      if (s.owner !== G.human || s.kind !== 'building' || !s.def.field || !s.built || !onScreen(s.x, s.y, s.def.field)) continue;
      const dark = isDark(s);
      ctx.fillStyle = dark ? 'rgba(255,90,74,0.05)' : 'rgba(116,196,255,0.019)'; ctx.strokeStyle = dark ? 'rgba(255,90,74,0.6)' : 'rgba(114,212,255,0.4)'; ctx.lineWidth = 1.5;
      gCircle(s.x, s.y, s.def.field); ctx.fill();
      fieldGrid(s,dark); ctx.setLineDash([6, 8]); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  if(G.front)drawOperations(vis);
  // selection rings, rally lines, weapon ranges
  const picked = selList; picked.length = 0;
  for (const e of vis) if (selSet.has(e.id)) picked.push(e);
  selectionHalos(picked);
  for (const e of picked) {
    if (e.owner !== G.human) continue;
    if (e.kind === 'building' && e.rally) { ctx.setLineDash([6, 6]); gLine(e.x, e.y, e.rally.x, e.rally.y); ctx.stroke(); ctx.setLineDash([]); gCircle(e.rally.x, e.rally.y, 8); ctx.stroke(); }
    if (e.kind === 'unit' && e.order && e.order.type === 'build') { ctx.globalAlpha = 0.5; gCircle(e.order.x, e.order.y, BUILDINGS[e.order.btype].radius); ctx.stroke(); ctx.globalAlpha = 1; }
    if (e.def.dmg && e.def.range > 100 && UI.sel.length <= 12) { ctx.globalAlpha = 0.22; ctx.setLineDash([4, 8]); gCircle(e.x, e.y, rangeOf(e) + e.r); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  }
  if (!matchLoading) mixSpace(vis);
  drawDetails(vis);
  researchOverlay(placing);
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
  for (let i = Math.max(0, G.fx.length - Q.maxFx); i < G.fx.length; i++) {   // only the newest when there are more than the preset draws
    const f = G.fx[i], beam = f.type === 'laser';        // a beam is drawn if either end (or its middle) is in view
    if (!(f.ui || seen(f.x, f.y) || (beam && seen(f.x2, f.y2)))) continue;
    if (onScreen(f.x, f.y, f.size || 60) || (beam && (onScreen(f.x2, f.y2, 60) || onScreen((f.x + f.x2) / 2, (f.y + f.y2) / 2, 60)))) drawFx(f);
  }
  for (const e of vis) drawBars(e, selSet.has(e.id));
  for (const ev of G.events) {drawEvent(ev); eventDetails(ev,vis);}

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
    if (placing.needsSun) drawSunBands();
  }
  if (UI.sel.some(e => e.def.deploysTo && BUILDINGS[e.def.deploysTo].needsSun)) drawSunBands();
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
  c.fillStyle = '#08131f'; c.fillRect(0, 0, S, S);
  if(G.front?.hazard){const a=G.front.hazard;
    if(a.kind==='rogue'){c.fillStyle='#ffa6504a';c.fillRect(0,(a.y-a.r)*k,G.size*k,2*a.r*k);}
    c.strokeStyle=a.nova?'#ff934f':'#80caff';c.beginPath();c.arc(a.x*k,a.y*k,a.r*k,0,Math.PI*2);c.stroke();}
  c.strokeStyle='#83bada29'; c.lineWidth=1;
  c.beginPath();
  for(let i=1;i<5;i++){
    const q=i*S/5;
    c.moveTo(q,0);c.lineTo(q,S);c.moveTo(0,q);c.lineTo(S,q);
  }
  c.stroke();
  for (const e of G.ents) {
    if (!inSight(e)) continue;
    if (e.kind === 'asteroid') { c.fillStyle = e.type === 'ore' ? '#6f6254' : e.def.color; c.fillRect(e.x * k - 1, e.y * k - 1, 2, 2); continue; }
    c.fillStyle = G.players[e.owner].color;
    const s = e.kind === 'building' ? Math.max(4, e.r * k * 2) : e.def.supreme ? 5 : 2.5;
    c.fillRect(e.x * k - s / 2, e.y * k - s / 2, s, s);
  }
  if (!G.revealAll) { updateFogCanvas(); c.imageSmoothingEnabled = false; c.drawImage(fogCv, 0, 0, S, S); }
  drawSpaceMinimap(c, k);
  for(const r of G.ents)if(r.type==='iridium' && !r.dead && isVisible(r)){
    const x=r.x*k,y=r.y*k;
    c.strokeStyle='#122e22';c.fillStyle=r.def.color;c.lineWidth=1;
    c.beginPath();c.moveTo(x,y-4);c.lineTo(x+4,y+3);c.lineTo(x-4,y+3);c.closePath();
    c.fill();c.stroke();
  }
  for (const ev of G.events) {                         // events are marked for everyone
    const C = EVENTS[ev.type], blink = ev.state === 'warn' && Math.floor(t * 3) % 2;
    c.strokeStyle = c.fillStyle = C.color; c.lineWidth = 1.5; c.globalAlpha = blink ? 0.4 : 1;
    const line = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0 * k, y0 * k); c.lineTo(x1 * k, y1 * k); c.stroke(); };
    if (ev.type === 'blackhole') { c.setLineDash([3, 3]); line(ev.x, ev.y, ev.x1, ev.y1); c.setLineDash([]); c.fillStyle = '#000'; c.beginPath(); c.arc(ev.x * k, ev.y * k, 4.5, 0, 6.2832); c.fill(); c.stroke(); }
    else if (ev.type === 'comet') { c.setLineDash([2, 3]); line(ev.x, ev.y, ev.x1, ev.y1); c.setLineDash([]); c.fillRect(ev.x * k - 2, ev.y * k - 2, 4, 4); }
    else if (ev.type === 'flare') {
      c.save();c.setLineDash([3,2]);c.beginPath();c.arc(ev.x*k,ev.y*k,C.radius*k,0,Math.PI*2);c.stroke();
      c.setLineDash([]);c.strokeStyle='#ff773c';c.lineWidth=2;
      c.beginPath();c.arc(ev.x*k,ev.y*k,coronaRadius(ev.star)*k,0,Math.PI*2);c.stroke();c.restore();
    }
    else if (ev.type === 'wormhole') { c.globalAlpha=.35;line(ev.m[0].x,ev.m[0].y,ev.m[1].x,ev.m[1].y);c.globalAlpha=1; for (const m of ev.m) { c.beginPath(); c.arc(m.x * k, m.y * k, 4, 0, 6.2832); c.stroke(); } }
    else if (ev.type === 'meteors') { c.save(); c.translate(ev.x * k, ev.y * k); c.rotate(ev.a); c.strokeRect(-C.halfLen * k, -C.halfWid * k, C.halfLen * 2 * k, C.halfWid * 2 * k); c.restore(); }
    else { c.beginPath(); c.arc(ev.x * k, ev.y * k, ev.type === 'surge' ? C.radius * k : 5, 0, 6.2832); c.stroke(); }
    c.globalAlpha = 1;
  }
  const p = G.players[G.human];
  if (p.alert && G.time - p.alert.time < 4 && Math.floor(G.time * 4) % 2) { c.strokeStyle = '#ff4a3d'; c.lineWidth = 2; c.strokeRect(p.alert.x * k - 6, p.alert.y * k - 6, 12, 12); }
  c.strokeStyle = '#b5e8ff'; c.lineWidth = 1.2; c.beginPath();              // what the camera sees
  viewPoly().forEach((q, i) => { const x = clamp(q.x, -G.size, G.size * 2) * k, y = clamp(q.y, -G.size, G.size * 2) * k; i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.closePath(); c.fillStyle='#81dcff1f'; c.fill(); c.stroke();
}

// called when a match ends or restarts: drop every 3D object of the old game
function resetRender() {
  resetBattleArt();shards.length=0;
  invalidateHistory();
  resetOrdnance();
  conduits?.reset();
  for (const [, o] of objs) if (o.parent) scene.remove(o); objs.clear();
  for (const b of partBatches.values()) { b.n = 0; b.mesh.count = 0; b.mesh.visible = false; }
  for (const [, o] of evObjs) drop(o); evObjs.clear();
  for (const l of evLights) l.intensity = 0;
  bursts.length=0; visualTimers.clear(); resetSpace();
  dropWorld();                                          // fog, border and nebulae are rebuilt for the new map by syncWorld
  for (const pool of [shotPool, blastPool, domePool]) for (const o of pool) o.visible = false;
}


// Overlay particles share the same timebase as the simulation. No game state or game RNG is touched.
const bursts=[], visualTimers=new Map(), trajectories=new WeakMap(), visitedFx=new WeakSet();
function shotCurve(s) {
  let e=trajectories.get(s);
  if(!e) {
    e={originX:s.ox??s.x,originY:s.oy??s.y,artillery:s.source==='lancer'};
    const src=getEnt(s.srcId);
    e.start=src&&isVisible(src)?muzzlePoint(src,s.port,s.slot):{x:e.originX,y:e.originY,h:18};
    trajectories.set(s,e);
  }
  const a=Math.hypot(s.x-e.originX,s.y-e.originY),b=Math.hypot(s.tx-s.x,s.ty-s.y);
  const k=a/(a+b||1);
  e.progress=k;
  // Keep simulation time of flight and interception rules unchanged.
  e.x=s.x+(e.start.x-e.originX)*(1-k);
  e.y=s.y+(e.start.y-e.originY)*(1-k);
  e.height=18+(e.start.h-18)*(1-k)+Math.sin(k*Math.PI)*(e.artillery?110:s.kind==='missile'?29:0);
  return e;
}
function flashPool(t) {
  const lights=[];
  for(const b of G.blasts) {
    if(b.owner!==G.human && !seen(b.x,b.y))continue;
    if(b.t<.45)visualTimers.set(b,{x:b.x,y:b.y,t:t+b.t,kind:b.kind==='stone'?'stone':b.r===UNITS.worldeater.deathBlast.r?'eruption':'fire'});
  }
  for(const [id,f] of visualTimers) {
    if(t>f.t+.8){visualTimers.delete(id);continue;}
    if(t>=f.t)lights.push([f.x,f.y,f.kind==='stone'?'#ff43aa':f.kind==='eruption'?'#ffeafa':'#ff8724',5*(1-(t-f.t)/.8),540]);
  }
  for(const f of G.fx) {
    if(!seen(f.x,f.y))continue;
    if((f.type==='laser'||f.type==='muzzle')&&!reducedMotion.matches){
      const e=getEnt(f.srcId),m=e&&isVisible(e)?muzzlePoint(e,f.port,f.slot):f;
      lights.push([m.x,m.y,f.color||'#bb99ff',f.source==='sovereign'?7:f.wide?3.5:1.45,f.wide?430:170]);
    }
    if(f.type==='shatter'&&f.t>.14&&f.t<.48&&!reducedMotion.matches)lights.push([f.x,f.y,fractureTints[f.rock],5*(.48-f.t)/.34,240]);
    if(f.type==='explosion')lights.push([f.x,f.y,'#ff9948',LIGHTING.explosionLight*(1-f.t/f.life)*Math.min(3,f.size/20),300+f.size*8]);
    if(f.type==='ring' && f.size>=240 && (f.color==='#ff8a7a'||f.life===.6))lights.push([f.x,f.y,f.shrink?'#ff352c':'#59eaff',4*(1-f.t/f.life),620]);
  }
  for(const s of G.shots)if(seen(s.x,s.y)){
    const arc=shotCurve(s);lights.push([arc.x,arc.y,s.kind==='plasma'?'#ab68ff':'#ffb166',1.45,190]);
  }
  lights.sort((a,b)=>(Math.abs(a[0]-cam.x)+Math.abs(a[1]-cam.y))-(Math.abs(b[0]-cam.x)+Math.abs(b[1]-cam.y)));
  flashLights.forEach((l,i)=>{
    const a=i<Q.lights[0]?lights[i]:null;if(!a){l.intensity=0;return;}
    l.position.set(a[0],42,a[1]);l.color.set(a[2]);l.intensity=a[3]*.43;l.distance=a[4];
  });
}
// A soft additive glow. The gradient is painted once per colour into a small sprite and stretched from then on:
// a battle draws hundreds of these a frame.
const glowSprites=new Map();
function glowSprite(color) {
  let sprite=glowSprites.get(color);
  if(sprite===undefined){
    if(glowSprites.size>=160){glowSprites.set(color,null);return null;}     // odd colours beyond the cache fall back to a gradient
    sprite=document.createElement('canvas');sprite.width=sprite.height=128;
    const c=sprite.getContext('2d'),grad=c.createRadialGradient(64,64,0,64,64,64);
    grad.addColorStop(0,color);grad.addColorStop(1,'transparent');
    c.fillStyle=grad;c.fillRect(0,0,128,128);
    glowSprites.set(color,sprite);
  }
  return sprite;
}
function halo(p,r,color,alpha=1) {
  if(!p.s||r<=0)return;
  const a=clamp(alpha,0,1);
  if(!(a>0))return;
  const sprite=glowSprite(color),oldAlpha=ctx.globalAlpha,oldMode=ctx.globalCompositeOperation;
  ctx.globalCompositeOperation='lighter';ctx.globalAlpha=a;
  if(sprite)ctx.drawImage(sprite,p.x-r,p.y-r,r*2,r*2);
  else{
    const grad=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r),oldFill=ctx.fillStyle;
    grad.addColorStop(0,color);grad.addColorStop(1,'transparent');
    ctx.fillStyle=grad;ctx.fillRect(p.x-r,p.y-r,r*2,r*2);ctx.fillStyle=oldFill;
  }
  ctx.globalAlpha=oldAlpha;ctx.globalCompositeOperation=oldMode;
}
function trail(a,b,c,w,opacity=1) {
  if(!a.s||!b.s)return;
  ctx.globalAlpha=clamp(opacity,0,1);ctx.strokeStyle=c;ctx.lineWidth=w;
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
}
function beam(a,b,c,w,k) {
  trail(a,b,c,w*4,k*.16);trail(a,b,c,w*1.8,k*.56);trail(a,b,'#fff',Math.max(.8,w*.52),k);
  halo(a,4*w+4,c,k);halo(b,5*w+5,c,k);
}
// Sparks flying out from p. They come in two widths, so each width is one path (two strokes, not one per spark).
function flecks(p,r,k,c,n=6) {
  if(!p.s)return;
  ctx.globalAlpha=clamp(1-k,0,1);ctx.strokeStyle=c;
  for(let w=1;w<=2;w++){
    ctx.lineWidth=w;ctx.beginPath();
    for(let j=w-1;j<n;j+=2){
      const a=j*2.4+p.x*.019,d=r*(.65+.34*Math.sin(j*14)),dx=Math.cos(a)*d,dy=Math.sin(a)*d;
      ctx.moveTo(p.x+dx*k*.77,p.y+dy*k*.77);ctx.lineTo(p.x+dx*(k+.08),p.y+dy*(k+.08));
    }
    ctx.stroke();
  }
}
// a line through screen points, as one stroke
function polyline(pts,c,w,opacity){
  ctx.globalAlpha=clamp(opacity,0,1);ctx.strokeStyle=c;ctx.lineWidth=w;
  ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.stroke();
}
function sheet(name,p,r,k,alpha=1) {
  const img=sheets[name]?.image;
  if(!img||!p.s)return;
  const n=name==='smoke'?4:8, i=Math.floor(clamp(k,0,.999)*n*n);
  ctx.globalAlpha=alpha;ctx.drawImage(img,i%n*128,Math.floor(i/n)*128,128,128,p.x-r,p.y-r,2*r,2*r);
}
function detonation(p,size,k,pink=false){
  const r=size*p.s,c=pink?'#ff428f':'#ffb358';
  halo(p,r*(1+k),pink?'#ff6fa9':'#ffefcb',1-k);
  sheet('explosion',p,r*1.63,k,pink?.43:1);
  flecks(p,r*2.35,k,c,9);
  ctx.globalAlpha=(1-k)*.76;ctx.strokeStyle=c;ctx.lineWidth=1.5;
  ctx.beginPath();ctx.ellipse(p.x,p.y,r*(.28+2.1*k),r*(.24+1.64*k),0,0,Math.PI*2);ctx.stroke();
}
// Instant weapons keep a fading path after the hit. Drain pulses travel back
// toward the attacker. Secondary filaments never apply additional damage.
function weaponRay(f,p,q,k) {
  const dx=q.x-p.x, dy=q.y-p.y, length=Math.hypot(dx,dy)||1;
  const organic=f.faction==='marrow', prism=f.faction==='caravan';
  const c=organic?(f.drain?'#d4ff54':'#ff4563'):prism?'#4affef':'#60beff';
  const w=clamp(p.s*(f.wide?4:f.source==='harpooner'?3:1.45),1.35,7);
  const at=(v,h=0)=>({x:p.x+dx*v-h*dy/length,y:p.y+dy*v+h*dx/length,s:p.s});
  const alpha=1-k*k;
  if(organic){
    for(let side=-1;side<=1;side+=2){
      const pts=[p], n=Q.fx>=2?12:6;                                // Low and Medium bend the ray in fewer steps
      for(let i=1;i<=n;i++){const v=i/n;pts.push(at(v,Math.sin(v*Math.PI)*(side*3+Math.sin(v*13-k*6)*3)*w));}
      polyline(pts,'#8a092f',w*2.4,alpha*.8);                    // the dark sheath has one width: one stroke
      for(let i=1;i<=n;i++){
        const v=i/n;
        trail(pts[i-1],pts[i],c,w*(.62+.38*Math.sin(v*8+k*9)),alpha);
        if(f.drain&&Math.abs(v+k-1)<.06)halo(pts[i],11,c,alpha);
      }
    }
  }else{
    beam(p,q,c,w,alpha);
    if(prism){
      for(let side=-1;side<=1;side+=2){
        const pts=[p], n=Q.fx>=2?10:5;
        for(let i=1;i<=n;i++){const v=i/n;pts.push(at(v,side*Math.sin(Math.PI*v)*Math.cos(v*11-k*9)*w*2.6));}
        polyline(pts,side>0?'#fff6ac':'#8efaff',w*.54,alpha*.87);
      }
    }else trail(at(.04,3),at(.96,3),f.color,1.25,alpha);
  }
  halo(p,6+w*4,c,alpha);halo(q,10+w*5,c,alpha);
  flecks(q,10+w*5,k,c,7);
}

function drawPayload(s,arc,p,a){
  if(s.kind==='missile'||arc.artillery){rocketFX(s,arc);return;}
  // No graphic symbols on plasma. Its hot core is a lit mesh, with a
  // chromatic wake and small streaks peeling away from the outer sheath.
  const color=s.faction==='caravan'?'#44ffde':'#a776ff';
  const at=(d,z)=>worldToScreen(arc.x-d*Math.cos(a)-z*Math.sin(a),arc.y-d*Math.sin(a)+z*Math.cos(a),arc.height);
  const len=Math.min(66,Math.hypot(arc.x-arc.start.x,arc.y-arc.start.y));
  const w=(5+s.splash*.05)*p.s;
  halo(p,w*2.6,color,.76);
  plumeFX(p,at(len,0),w*.77,color,.7);
  ctx.save();
  if(!reducedMotion.matches)for(let j=0;j<6;j++){
    const k=(G.time*2.9+j/6)%1,z=Math.sin(j*7.34)*(.5+k)*7;
    trail(at(len*k,z),at(len*k+6,z),color,p.s,.72*(1-k));
  }
  ctx.restore();
}
function artFx(f) {
  const k=f.t/f.life,p=worldToScreen(f.x,f.y,16),fresh=!visitedFx.has(f);
  visitedFx.add(f);
  if(fresh&&p.s&&p.x>=0&&p.x<VW&&p.y>=0&&p.y<VH)playCue(effectSound(f),p);
  ctx.save();
  if(f.type==='shatter'){drawFracture(f);ctx.restore();return true;}
  if(f.type==='muzzle'){drawMuzzle(f,k);ctx.restore();return true;}
  if(f.type==='laser') {
    const target=getEnt(f.target), src=getEnt(f.srcId);
    if(src&&isVisible(src)){
      const m=muzzlePoint(src,f.port,f.slot);
      f.muzzle=m;Object.assign(p,worldToScreen(m.x,m.y,m.h));
    }else if(f.muzzle)Object.assign(p,worldToScreen(f.muzzle.x,f.muzzle.y,f.muzzle.h));
    const q=target&&isVisible(target)?worldToScreen(target.x,target.y,flyH(target)):worldToScreen(f.x2,f.y2,16);
    if(!q.s||!p.s){ctx.restore();return false;}
    if(fresh) {
      const sender=src&&isVisible(src)?src:null;
      if(sender?.type==='harpooner'||sender?.type==='leech'||sender?.frenzyUntil>G.time)bursts.push({x:f.muzzle.x,y:f.muzzle.y,x2:f.x2,y2:f.y2,t:G.time,weapon:sender.type,color:f.color,angle:sender.angle});
      if(f.wide&&f.color==='#78ffdc')bursts.push({x:f.x,y:f.y,x2:f.x2,y2:f.y2,t:G.time,weapon:'devour'});
    }
    if(f.source) weaponRay(f,p,q,k);
    else beam(p,q,f.color,Math.max(1.8,p.s*(f.wide?5:2.4)),1-k);
    if(f.color==='#6dffa0')flecks(q,22,k,'#aeffbc');
  }else if(f.type==='hit')flecks(p,22*p.s,k,'#ffdf9f',5);
  else if(f.type==='explosion' && sheets.explosion){
    const pink=f.size===UNITS.fuse.blastR*.55||[...visualTimers.values()].some(b=>b.kind!=='fire'&&Math.hypot(b.x-f.x,b.y-f.y)<4);
    if(f.impact)flecks(p,Math.max(18,f.size*p.s*1.55),k,f.impact==='marrow'?'#caff6a':f.impact==='caravan'?'#75ffed':'#ffba66',10);
    detonation(p,f.size*(f.size<18?1:f.size<32?1.2:1.44),k,pink);
    if(fresh && f.size>150)bursts.push({x:f.x,y:f.y,t:G.time,size:f.size*.42,supreme:true,angle:0,pink});
  }else if(f.type==='spark'){
    halo(p,10,f.color,1-k);flecks(p,14,k,f.color,4);
  }else if(f.type==='ring'){
    if(fresh && f.color==='#9fd8ff'&&f.shrink)bursts.push({x:f.x,y:f.y,size:f.size,t:G.time,vortex:true});
    if(fresh&&f.color==='#c9a6ff')bursts.push({x:f.x,y:f.y,t:G.time,size:20});
    if(f.shrink&&f.color==='#ff8a7a'){
      for(let j=0;j<36;j++){
        const a=j*2.4,r=f.size*(.44+.56*(j%7)/6+k*.26),h=f.size*.4*(1-k)*(1-j%5/6);
        const q=worldToScreen(f.x+r*Math.cos(a),f.y+r*Math.sin(a),h);
        ctx.beginPath();
        for(let i=0;i<6;i++)ctx.lineTo(q.x+12*q.s*Math.sin(i*1.047+k*3),q.y+10*q.s*Math.cos(i*1.047+k*3));
        ctx.closePath();ctx.strokeStyle='#ff7166';ctx.globalAlpha=1-k;ctx.stroke();
      }
    }
    if(f.size===40&&f.color===EVENTS.wormhole.color)halo(p,52,f.color,1-k);
    if(f.ui||(!f.shrink&&f.life===.6&&f.size>=240)){
      const h=f.ui?0:k*f.size*.55,r=f.ui?f.size*(.38+k):f.size*Math.sqrt(1-k*k);
      ctx.globalAlpha=1-k;ctx.strokeStyle=f.color;ctx.lineWidth=2;
      gPoly(Array.from({length:40},(_,j)=>[f.x+r*Math.cos(j*.15708),f.y+r*Math.sin(j*.15708)]),true,h);
      ctx.stroke();ctx.restore();return true;
    }
    ctx.restore();return false;
  }else{ctx.restore();return false;}
  ctx.restore();return true;
}
function showBursts() {
  for(let i=bursts.length-1;i>=0;i--){
    const b=bursts[i],age=G.time-b.t,k=age/(b.supreme?2.65:b.vortex?ABILITIES.becalm.dur:b.weapon?.4:.85);
    if(k>=1){bursts.splice(i,1);continue;}
    const p=worldToScreen(b.x,b.y,19),r=b.size*p.s;
    if(!p.s)continue;
    if(b.label){
      halo(p,26,'#7af6ff',1-k);ctx.globalAlpha=1-k;ctx.fillStyle='#bafffe';ctx.font='bold 12px system-ui';ctx.fillText(b.label,p.x-10,p.y-18-k*24);
    }else if(b.supreme){
      if(age<2){
        for(let j=0;j<8;j++){
          const a=age-j*.205;
          if(a<0||a>.57)continue;
          const d=(j/4-1)*b.size;
          detonation(worldToScreen(b.x+d*Math.cos(b.angle),b.y+d*Math.sin(b.angle),20),b.size*.5,a/.57,b.pink);
        }
        if(b.pink){flecks(p,r*1.8,k,'#ffcdee',16);halo(p,r*1.8,'#ffa6da',k);}
      }else{detonation(p,b.size*2.75,(age-2)/.65,b.pink);halo(p,r*4,'#ffffff',1-(age-2)/.65);}
    }else if(b.vortex){
      for(let j=0;j<20;j++){
        const d=r*(1-j/21),a=age*2+j*.47;
        ctx.strokeStyle='#b4eaff';ctx.globalAlpha=.39*(1-k*k);ctx.lineWidth=2.3;
        ctx.beginPath();ctx.ellipse(p.x,p.y,d,d*.8,0,a,a+1.82);ctx.stroke();
      }
    }else if(b.weapon){
      const q=worldToScreen(b.x2,b.y2,16);
      if(b.weapon==='leviathan'){
        for(let j=0;j<6;j++){
          const x=((j%3)-1)*23,z=j<3?-26:26,cs=Math.cos(b.angle),sn=Math.sin(b.angle);
          beam(worldToScreen(b.x+x*cs-z*sn,b.y+x*sn+z*cs,25),q,b.color,1.45,(1-k)*.55);
        }
      }else if(b.weapon==='harpooner')beam(p,q,'#ffdfa4',3,1-k);
      else {
        const eat=b.weapon==='devour';
        for(let j=0;j<7;j++){const a=clamp(k*1.45-j*.073,0,1),m={x:q.x+(p.x-q.x)*a+Math.sin(j*6.61)*4,y:q.y+(p.y-q.y)*a+Math.cos(j*5)*4,s:q.s};
          if(eat){ctx.fillStyle='#957c71';ctx.globalAlpha=1-k;ctx.fillRect(m.x,m.y,11*(1-k),9*(1-k));}
          else halo(m,8,'#ff3377',.82);
        }
        if(eat)halo(p,80*p.s,'#64ffb7',Math.sin(k*Math.PI));
      }
    }else{sheet('smoke',p,r*2,k);if(b.pink)halo(p,r,'#ff64ca',1-k);}
  }
}

function fieldGrid(e,dark) {
  ctx.save();ctx.clip();
  const w=e.def.field;
  ctx.fillStyle=dark?'#030614':'#63ccfc';ctx.globalAlpha=dark?.45+.12*Math.sin(G.time*19):.025;ctx.fill();
  ctx.beginPath();ctx.lineWidth=1;ctx.globalAlpha=dark?.04:.058;ctx.strokeStyle='#92faff';
  for(let i=-Math.ceil(w/50);i<=Math.ceil(w/50);i++){
    for(let j=0;j<2;j++){
      const v=50*i+G.time*5%50;
      const a=worldToScreen(e.x+(j?v:-w),e.y+(j?-w:v)),b=worldToScreen(e.x+(j?v:w),e.y+(j?w:v));
      ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    }
  }
  ctx.stroke();ctx.restore();gCircle(e.x,e.y,w);
}
// Each extractor has its own flow pattern. Project both ends in world
// space so streams follow drifting rocks and stay attached at every zoom.
function extraction(e,a,p,along){
  const c=a.def.color||'#ffe8a6', t=(reducedMotion.matches?0:G.time)+e.id*.47;
  const r=e.r*p.s;
  ctx.save();
  if(e.type==='bore'){
    const pulse=(t*(e.gorgeUntil>G.time?2.5:1))%1;
    halo(p,r*1.1,c,.24+.33*pulse);
    for(let j=0;j<9;j++){
      const k=(pulse+j*.33)%1, ang=j*2.4+k*.45;
      const pos=d=>worldToScreen(e.x+Math.cos(ang)*d*e.r,e.y+Math.sin(ang)*d*e.r,5+k*16);
      trail(pos(1.12-k*.83),pos(1.23-k*.83),c,clamp(r*.064,1,4),Math.sin(k*Math.PI));
    }
  }else{
    const dir=Math.atan2(a.y-e.y,a.x-e.x);
    const rockR=a.r*(.6+.4*a.amount/(a.maxAmount||1));
    const contact=offset=>worldToScreen(a.x-rockR*.69*Math.cos(dir+offset),a.y-rockR*.69*Math.sin(dir+offset),9);
    const tug=e.type==='tug', q=contact(0), intake=along(e.r*.68);
    if(tug){
      const left=contact(-.58),right=contact(.58);
      ctx.fillStyle=c;ctx.globalAlpha=.24;ctx.beginPath();ctx.moveTo(left.x,left.y);
      ctx.lineTo(intake.x,intake.y);ctx.lineTo(right.x,right.y);ctx.fill();
      for(let j=0;j<4;j++){
        const k=(t*1.45+j*.25)%1, w=rockR*p.s*.38*(1-k)+1;
        ctx.strokeStyle=c;ctx.lineWidth=1.6;ctx.globalAlpha=Math.sin(Math.PI*k);
        ctx.beginPath();ctx.ellipse(q.x+(intake.x-q.x)*k,q.y+(intake.y-q.y)*k,
          w*.34,w,Math.atan2(intake.y-q.y,intake.x-q.x),0,Math.PI*2);ctx.stroke();
      }
    }else{
      for(let side=-1;side<=1;side+=2){
        const sweep=Math.sin(7*t+side*.34);
        const tip=along(e.r*.93,side*e.r*(.48+.1*sweep));
        const hit=contact(side*.28+.14*sweep);
        beam(tip,hit,c,clamp(p.s*.77,1,2.4),.85+.15*sweep);
        flecks(hit,clamp(r,7,22),(t*4+side*.25)%1,c,6);
      }
    }
    halo(intake,r*.78,c,.66);
    for(let j=0;j<8;j++){
      const k=(t*1.53+j*.125)%1, width=(1-k)*Math.sin(j*17+k*6)*(tug?8:4);
      const v=d=>({s:p.s,x:q.x+(intake.x-q.x)*d+width*Math.sin(dir),
        y:q.y+(intake.y-q.y)*d-width*Math.cos(dir)});
      trail(v(k),v(k+.09),j%3?c:'#fff',clamp(p.s*1.2,1,3),.88);
    }
  }
  ctx.restore();
}
function drawDetails(vis){
  const t=G.time;
  drawWakes(vis,t);
  ctx.save();
  for (const e of vis) {
    const p=worldToScreen(e.x,e.y,flyH(e)), r=p.s*e.r;
    if(!p.s)continue;
    const dir=e.angle||0, along=(d,z=0)=>worldToScreen(e.x+Math.cos(dir)*d-Math.sin(dir)*z,e.y+Math.sin(dir)*d+Math.cos(dir)*z,flyH(e));
    if(e.kind==='unit'&&Q.fx){ctx.save();ctx.globalCompositeOperation='lighter';engineFX(e,p,r,t,along,objs.get(e.id)?.userData);ctx.restore();}
    traffic(e,p,r,t,along);
    closeDetails(e,r,t,along);
    breachFX(e,r,along);
    if(e.type==='bore'&&e.built&&!e.husk){
      const rock=getEnt(e.host);
      if(rock)extraction(e,rock,p,along);
    }
    if(e.type==='iridium' && !(e.host && isVisible(getEnt(e.host)||e))){
      ctx.save();
      const y=p.y-r-11;
      halo(p,r*1.66,e.def.color,.13);
      ctx.globalAlpha=1;ctx.fillStyle='#081b19';ctx.beginPath();ctx.roundRect(p.x-12,y-9,24,17,5);ctx.fill();
      ctx.fillStyle=e.def.color;ctx.textAlign='center';ctx.font='700 12px Space';ctx.fillText('Ir',p.x,y+4);
      ctx.restore();
    }
    if(e.kind==='unit'){
      if(e.moving&&e.def.faction!=='marrow'){
        const fast=e.hasteUntil>t,frost=e.slowUntil>t;
        const c=frost||fast?'#91eaff':e.def.faction==='caravan'?'#57ffdb':'#80dfff';
        const q=along(-wakeOffset(e));halo(q,clamp(r*.68,4,34),c,.58);
        if(fast||frost)for(let i=-1;i<=1;i++)trail(along(-e.r,i*e.r*.42),along(-e.r-(fast?86:38)*(1+i*.14),i*e.r*.52),c,1+i%2*.4,.54);
      }
      if(e.order?.phase==='mine'){
        const rock=getEnt(e.order.target);
        if(rock&&isVisible(rock)) extraction(e,rock,p,along);
      }
      if(e.carry){
        const c=ASTEROIDS[e.carryType]?.color||'#ffe8a6';
        halo(along(-e.r*.28),r*.86,c,.62);
        if(e.order?.dock){
          const k=clamp(e.order.dock/UNLOAD_TIME,0,1);
          ctx.save();ctx.strokeStyle=c;ctx.lineWidth=2;ctx.globalAlpha=1-k;
          gCircle(e.x,e.y,e.r*(1+k));ctx.stroke();ctx.restore();
        }
      }
      if(inCloud(e))haloShade(p,r);
      if(G.suns.some(s=>Math.hypot(s.x-e.x,s.y-e.y)<coronaRadius(s))){
        halo(p,r*2,'#ff7124',.9);sheet('smoke',p,r*2,t%1);flecks(p,38,(t*2)%1,'#ffbc61');
      }
      if(e.braced && !e.def.ambush)trail(along(e.r),along(e.r+68),'#ffd77f',1,.84);
      if(e.def.ambush&&hidden(e)){
        ctx.strokeStyle='#d5acff';ctx.globalAlpha=.55+.38*Math.sin(t*5);
        gCircle(e.x,e.y,e.r+1,t,t+4.1);ctx.stroke();
      }
      if(e.def.mine && e.owner===G.human)halo(p,10,'#ffbb5a',.5+.45*Math.sin(t*3));
      if(e.armT>0)halo(p,r*2.7,'#ff2547',.6+.39*Math.sin(t*38));
      if(e.def.mark){
        const a=t*1.5+e.id;
        ctx.fillStyle='#67d5ff';ctx.globalAlpha=.1;
        gPath([[e.x,e.y],...[a,a+.16].map(b=>[e.x+Math.cos(b)*e.def.mark.range,e.y+Math.sin(b)*e.def.mark.range])]);ctx.fill();
      }
    }
    if(e.markedUntil>t){
      ctx.strokeStyle='#ff665b';ctx.globalAlpha=1;ctx.lineWidth=1.7;
      for(let d of [-1,1]){ctx.beginPath();ctx.moveTo(p.x+d*4,p.y-r-10);ctx.lineTo(p.x+d*9,p.y-r-10);ctx.lineTo(p.x+d*9,p.y-r-5);ctx.stroke();}
    }
    if(e.guardUntil>t)halo(p,r*1.4,'#e1f6ff',.2+.19*Math.sin(t*8+e.id));
    if(e.boostUntil>t){
      halo(p,r*1.35,'#ffffff',.88);
      for(const b of vis)if(e!==b&&b.owner===e.owner&&b.kind==='building'&&dist(e,b)<e.def.field){
        ctx.beginPath();ctx.moveTo(p.x,p.y);
        for(let i=1;i<=9;i++){const q=worldToScreen(e.x+(b.x-e.x)*i/9,e.y+(b.y-e.y)*i/9,9);
          ctx.lineTo(q.x,q.y+(i<9?Math.sin(t*54+i*17)*7:0));}
        ctx.strokeStyle='#a4eeff';ctx.globalAlpha=.48;ctx.lineWidth=1.2;ctx.stroke();
      }
    }
    if(e.def.field&&isDark(e))sheet('smoke',p,r*2,t%1);
    if(e.gorgeUntil>t||e.sling){halo(p,r*2,'#ff497d',.72);flecks(p,42,(t*3)%1,'#d3a88f',11);}
    if(e.switchKind==='anchor'||e.switchKind==='pack'||(e.switchT>0&&(e.def.deploysTo||e.def.mobile))){
      const k=1-e.switchT/(e.switchTotal||5);
      for(let j=0;j<4;j++){const a=.785+j*Math.PI/2;trail(p,along(Math.cos(a)*e.r*(1+k),Math.sin(a)*e.r*(1+k)),'#ffca70',1.4,.8);}
      ctx.globalAlpha=1-k;ctx.strokeStyle='#ffcf88';gCircle(e.x,e.y,e.r*(1+k*1.6));ctx.stroke();
    }
    if(e.kind==='building'&&!e.built) {
      ctx.globalAlpha=.6;ctx.strokeStyle=e.def.needsHost?'#f072ad':'#8edbff';ctx.lineWidth=1;
      for(let j=0;j<3;j++)gScaffold(e,j*e.r*.35);
      if(e.def.needsHost){sheet('smoke',p,r*2,(t*.8)%1);halo(p,r*e.progress*1.6,'#ff559e',.47);}
      flecks({x:p.x+Math.sin(t*5)*r*.7,y:p.y-r*e.progress,s:p.s},14,t*4%1,'#ffe3a0');
    }
    if(e.def.sunYield&&e.built&&e.powered&&!e.switchT){
      const s=sunAt(e.x,e.y);
      if(s){
        const q=worldToScreen(s.x,s.y,20);trail(q,p,'#ffdf87',1,.62);
        const k=t%1;halo({x:q.x+(p.x-q.x)*k,y:q.y+(p.y-q.y)*k,s:p.s},8,'#fff6ae');halo(p,r*1.7,'#ffda76',.42);
      }
    }
    if(e.surgeUntil>t){halo(p,r*1.9,'#ffcb44',.56+.22*Math.cos(t*6));flecks(p,r*2,(t+e.id*.13)%1,'#ffd467',5);}
    if(e.type==='hulk'){halo(p,r,'#ffd395',.27+.22*Math.sin(29*t));ctx.globalAlpha=1-t%1;ctx.strokeStyle='#ffb970';gCircle(e.x,e.y,e.r*(1+t%1));ctx.stroke();}
  }
  for(const s of G.shots) {
    if(!seen(s.x,s.y))continue;
    const e=shotCurve(s),a=s.angle||0,p=worldToScreen(e.x,e.y,e.height);
    if(!p.s)continue;
    drawPayload(s,e,p,a);
  }
  for(const b of G.blasts){
    if(b.kind==='rupture'||b.owner!==G.human&&!seen(b.x,b.y))continue;
    const k=1-b.t/b.total,stone=b.kind==='stone';
    const path=v=>stone?worldToScreen(b.sx+(b.x-b.sx)*v,b.sy+(b.y-b.sy)*v,30+260*Math.sin(Math.PI*v)):worldToScreen(b.x+(1-v)*315,b.y-(1-v)*180,(1-v)*900);
    const p=path(k);
    if(b.r===UNITS.worldeater.deathBlast.r){halo(worldToScreen(b.x,b.y,15),b.r*.42*p.s,'#ffb1ec',k);continue;}
    const c=stone?'#ff5ca9':'#ffa14c';
    trail(p,path(Math.max(0,k-.14)),c,5,.47);trail(p,path(Math.max(0,k-.08)),'#fff3df',2,.9);halo(p,34*p.s,c,.87);
  }
  for(const c of G.clouds){
    const p=worldToScreen(c.x,c.y),r=c.r*p.s;
    if(p.x< -r||p.x>VW+r||p.y< -r||p.y>VH+r)continue;
    ctx.fillStyle='#ffe6ba';
    for(let i=0;i<32;i++){const a=t*.043+i*2.4,d=r*Math.sqrt(i/32);ctx.globalAlpha=.36+.26*Math.sin(i+t);ctx.fillRect(p.x+d*Math.cos(a),p.y+d*.81*Math.sin(a),1.6,1.6);}
  }
  showBursts();
  ctx.restore();
}
function haloShade(p,r){
  ctx.save();ctx.fillStyle='#11162a';ctx.globalAlpha=.23;ctx.beginPath();ctx.ellipse(p.x,p.y,r,r*.76,0,0,Math.PI*2);ctx.fill();ctx.restore();
}
function gScaffold(e,h) {
  gPoly(Array.from({length:8},(_,i)=>[e.x+e.r*Math.cos(i*.7854),e.y+e.r*Math.sin(i*.7854)]),true,h);ctx.stroke();
}
function eventDetails(ev,vis){
  const t=G.time,a=ev.state==='active';
  ctx.save();
  if(a&&ev.type==='blackhole'){
    const p=worldToScreen(ev.x,ev.y,30);ctx.fillStyle='#ffc581';
    for(let i=0;i<85;i++){
      const k=(i*.077+t*.29)%1,b=2.4*i+k*5,r=(76+225*(1-k))*p.s;
      ctx.globalAlpha=k;ctx.fillRect(p.x+r*Math.cos(b),p.y+r*.86*Math.sin(b),2,2);
    }
  }else if(a&&ev.type==='comet'){
    const p=worldToScreen(ev.x,ev.y,40),angle=Math.atan2(ev.y1-ev.y0,ev.x1-ev.x0);
    halo(p,62*p.s,'#a8ecff');
    for(let i=0;i<18;i++){
      const k=(t*.82+i/18)%1,d=k*420;
      const q=worldToScreen(ev.x-d*Math.cos(angle)+Math.sin(i)*k*62,ev.y-d*Math.sin(angle),40*(1-k));
      halo(q,20*p.s,i%2?'#4ccaff':'#ffffff',(1-k)*.6);
      ctx.fillStyle='#bdefff';ctx.globalAlpha=1-k;ctx.fillRect(q.x,q.y,3,3);
    }
  }else if(a&&ev.type==='wormhole'){
    for(const m of ev.m){
      const p=worldToScreen(m.x,m.y,26);
      for(let i=0;i<11;i++){
        const k=(i/11+t*.6)%1,b=t*2+k*5;
        ctx.strokeStyle=i%2?'#a474ff':'#88dbff';ctx.globalAlpha=.8*k;
        ctx.beginPath();ctx.arc(p.x,p.y,58*p.s*k,b,b+4.4);ctx.stroke();
      }
    }
  }
  ctx.restore();
}


const fogShader = shader=>{
      shader.uniforms.artTime=artClock;
      shader.fragmentShader='uniform float artTime;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 p=vUv*54.+artTime*vec2(.035,.023);
        float haze=sin(p.x+cos(p.y*1.6))+cos(p.y+sin(p.x*2.));
        diffuseColor.rgb+=vec3(.005,.012,.024)*(.5+.25*haze)*smoothstep(.4,.68,diffuseColor.a);
      `);
    };

// A short wake in world coordinates follows an actual turn, even while the camera pans.
function wakeOffset(e) {
  return e.r*(objs.get(e.id)?.userData.nozzle ?? .78);
}
// Joint transforms are absolute poses on the simulation clock. No animation
// state enters the simulation or changes the unit's collision footprint.
function articulate(o,e,t) {
  const u=o.userData, motion=!reducedMotion.matches, time=motion?t:0;
  const phase=e.id*2.39996, travel=e.moving?1:0;
  const shot=motion&&e.firedAt!=null?Math.exp(-11*(t-e.firedAt)):0;
  const mine=e.order?.phase==='mine', work=mine || !!e.repId;
  if(u.slide){
    u.restX??=u.slide.position.x;
    u.slide.position.x=u.restX+.021*Math.sin(time*2+phase)-.071*shot;
  }
  if(u.finl&&u.finr){
    const sail=e.def.faction==='caravan';
    for(let side=-1;side<=1;side+=2){
      const fin=side<0?u.finl:u.finr;
      const beat=Math.sin(time*(work?7:2.1+travel*1.6)+phase+side*.34);
      if(sail){
        fin.rotation.x=-side*((.15+.16*travel)*beat+.26*shot);
        fin.rotation.y=side*(.09*beat+.18*travel-(mine?.24:0));
        fin.rotation.z=.07*Math.cos(time*2.2+phase);
      }else{
        fin.rotation.y=-side*(work?.32+.21*beat:.056*beat-.13*travel);
        fin.rotation.z=work?-.27+.13*Math.sin(time*9+side*1.57+phase):.047*beat;
      }
    }
  }
  if(u.sails||u.booms){
    const swell=Math.sin(time*(2+travel)+phase);
    for(const n of [u.sails,u.booms])if(n){
      n.scale.z*=1+swell*(.055+.045*travel);
      n.rotation.z=.055*swell;
    }
  }
  if(u.tail){
    u.tail.rotation.y=(.15+travel*.21)*Math.sin(time*(3.5+3.1*travel)+phase);
    u.tail.rotation.z=.105*Math.cos(time*4.1+phase)+.32*shot;
  }
  if(u.gullet)u.gullet.scale.y+=.4*shot;
  if(u.feelers)u.feelers.rotation.z+=.27*shot;
  if(u.cargo&&e.carry)u.cargo.rotation.y=time*2.4;
  if(shot>.001){
    o.position.x-=Math.cos(e.angle)*e.r*shot*.1;
    o.position.z-=Math.sin(e.angle)*e.r*shot*.1;
    o.rotation.z+=shot*.065;
  }
}
function moveHull(o,e,t) {
  const state=o.userData;
  if(reducedMotion.matches){o.rotation.x=o.rotation.z=0;return;}
  const phase=e.id*2.39996;
  const dt=clamp(t-(state.lastTime??t),0,.12);
  const turn=e.angle-(state.yaw??e.angle);
  const roll=e.moving?clamp(Math.atan2(Math.sin(turn),Math.cos(turn))*.065/Math.max(.015,dt),-.28,.28):0;
  updateDrive(state,e,t,dt,roll);
  o.rotation.x+=(roll-o.rotation.x)*(1-Math.exp(-dt*6));
  o.rotation.z=.022*Math.sin(phase+t*1.8);
  o.position.y+=Math.min(1.8,e.r*.13)*Math.sin(t*1.55+phase);
  state.lastTime=t;state.yaw=e.angle;
  if(e.def.faction==='marrow'||(!e.moving&&!state.wake))return;
  const wake=state.wake||(state.wake=[]), last=wake[wake.length-1];
  if(last && Math.hypot(last.x-e.x,last.y-e.y)>e.r*2+65)wake.length=0;
  if(e.moving&&(!last||t-last.t>.036)){
    const d=wakeOffset(e);
    wake.push({x:e.x-d*Math.cos(e.angle),y:e.y-d*Math.sin(e.angle),h:o.position.y,t});
  }
  while(wake.length&&(t-wake[0].t>.39||wake.length>11))wake.shift();
  if(!wake.length)state.wake=null;
}
// Wakes, station running lights and rock sparkles: decoration only, scaled by the quality preset (Q.fx) and
// left out for anything too small on screen to show it.
// Wakes: every ship's segments are gathered first and drawn as a few strokes, one per colour, layer (wide glow or
// bright core), brightness step and width step, instead of two strokes per segment (thousands in a battle).
// Medium keeps the newest few segments, Low draws none.
const WAKE_COLORS=['#83dcff','#53fce1'], wakeBins=new Map(), wakeA={x:0,y:0,s:1}, wakeB={x:0,y:0,s:1};
function wakeBin(color,layer,a8,w4){
  const key=((color*2+layer)*9+a8)*128+w4;
  let bin=wakeBins.get(key); if(!bin)wakeBins.set(key,bin=[]);
  return bin;
}
function drawWakes(vis,t){
  if(reducedMotion.matches||!Q.fx)return;
  let any=false;
  for(const e of vis){
    if(e.kind!=='unit'||e.def.faction==='marrow')continue;
    const wake=objs.get(e.id)?.userData.wake;
    if(!wake||wake.length<2)continue;
    const h=flyH(e), p=projectTo(wakeA,e.x,e.y,h), r=p.s*e.r;
    if(r<6)continue;
    const color=e.def.faction==='caravan'?1:0, d=wakeOffset(e), dir=e.angle||0;
    let prev=projectTo(wakeA,e.x-Math.cos(dir)*d,e.y-Math.sin(dir)*d,h), next=wakeB;
    for(let i=wake.length-1,first=Q.fx<2?Math.max(0,wake.length-6):0;i>=first;i--){
      const v=wake[i], a=1-(t-v.t)/.39;
      projectTo(next,v.x,v.y,v.h);
      if(Math.hypot(next.x-prev.x,next.y-prev.y)<.24)continue;
      const a8=Math.round(clamp(a,0,1)*8);
      if(a8>0){
        wakeBin(color,0,a8,Math.round(clamp(r*.48*a,1,24)*4)).push(prev.x,prev.y,next.x,next.y);
        wakeBin(color,1,a8,Math.round(clamp(r*.17*a,.6,9)*4)).push(prev.x,prev.y,next.x,next.y);
        any=true;
      }
      const swap=prev;prev=next;next=swap;
    }
  }
  if(!any)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(const [key,bin] of wakeBins){
    if(!bin.length)continue;
    const w4=key%128, rest=(key-w4)/128, a8=rest%9, cl=(rest-a8)/9, layer=cl%2;
    ctx.strokeStyle=WAKE_COLORS[(cl-layer)/2];ctx.globalAlpha=a8/8*(layer?.26:.095);ctx.lineWidth=w4/4;
    ctx.beginPath();
    for(let i=0;i<bin.length;i+=4){ctx.moveTo(bin[i],bin[i+1]);ctx.lineTo(bin[i+2],bin[i+3]);}
    ctx.stroke();bin.length=0;
  }
  ctx.restore();
}
// Station running lights and rock sparkles: decoration only, left out on Low and for anything too small on screen to show it.
function traffic(e,p,r,t,along) {
  if(reducedMotion.matches||r<4||!Q.fx)return;
  const station=e.kind==='building'&&e.built&&e.powered&&!e.switchT&&r>14;
  const rock=e.kind==='asteroid' && (e.type==='crystal'||e.type==='ore') && r>9;
  if(!station&&!rock)return;
  const color=e.def.faction==='marrow'?'#ff6337':e.def.faction==='caravan'?'#53fce1':'#83dcff';
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  if(station){
    const bio=e.def.faction==='marrow', hub=e.def.produces||e.def.dropoff;
    const light=hub?3:1;
    for(let j=0;j<light;j++){
      const phase=e.id*1.987+j*2.4, a=phase+t*(.39+j*.095);
      const dist=e.r*(.92+.18*Math.cos(t*.49+phase));
      const orbit=u=>worldToScreen(e.x+Math.cos(u)*dist,e.y+Math.sin(u)*dist,
        e.r*(.19+.2*Math.sin(2*u+phase)));
      const q=orbit(a);
      if(!bio)trail(orbit(a-.105),q,color,1.1,.54);
      const blink=.62+.35*Math.cos(phase+t*3.2);
      halo(q,4+blink*3,color,blink);ctx.fillStyle='#defaff';ctx.globalAlpha=blink;
      ctx.beginPath();ctx.arc(q.x,q.y,bio?1.4:.95,0,Math.PI*2);ctx.fill();
    }
    if(hub){
      const blink=bio?marrowPulse(t-conduits.delay(e.id)):Math.pow(Math.max(0,Math.cos(t*2.25+e.id)),12);
      const beacon=worldToScreen(e.x,e.y,e.r*.66);
      halo(beacon,Math.min(r*.47,17),bio?'#ff6a23':'#ffd08f',blink*.85);
    }
  }
  if(rock){
    const seed=e.id*5.78;
    for(let i=0;i<3;i++){
      const a=seed+i*2.1+t*(.087+.045*i),d=r*(1.09+.24*Math.cos(seed+i*3.3));
      ctx.fillStyle=e.type==='ore'?'#e5ba87':'#70edff';ctx.globalAlpha=.38+.18*Math.cos(a*5);
      ctx.beginPath();ctx.arc(p.x+d*Math.cos(a),p.y+d*.81*Math.sin(a),.66+i*.19,0,Math.PI*2);ctx.fill();
    }
    if(e.type==='crystal')halo(p,r*1.24,'#40ccff',.13+.1*Math.sin(seed+t*1.7));
  }
  ctx.restore();
}

// Every selected entity of one colour shares two strokes: the thin ring, then the four bright ticks.
const selGroups=new Map();
function selectionHalos(list){
  for(const g of selGroups.values())g.length=0;
  for(const e of list){
    const c=e.owner<0?'#ffc87c':G.players[e.owner].color;
    let g=selGroups.get(c); if(!g)selGroups.set(c,g=[]);
    g.push(e);
  }
  ctx.save();ctx.lineCap='round';
  for(const [c,g] of selGroups){
    if(!g.length)continue;
    ctx.strokeStyle=c;ctx.globalAlpha=.54;ctx.lineWidth=1.25;ctx.beginPath();
    for(const e of g)gCircle(e.x,e.y,e.r+5,undefined,undefined,true);
    ctx.stroke();
    ctx.globalAlpha=1;ctx.lineWidth=2.3;ctx.beginPath();
    for(const e of g)for(let i=0;i<4;i++){const a=i*Math.PI/2+.26;gCircle(e.x,e.y,e.r+5,a,a+.55,true);}
    ctx.stroke();
  }
  ctx.restore();
}


// Keep the original control nodes and listeners, including seed generation and keyboard shortcuts.
function setUpFlightDeck() {
  const panel=document.querySelector('#menu .panel');
  const [factions,scale,opponents,seed]=panel.querySelectorAll(':scope > .row');
  const [factionLabel,sizeLabel,layoutLabel,controlLabel]=panel.querySelectorAll('h3');
  const title=panel.querySelector('h1'), desc=document.getElementById('factionDesc');
  const launch=document.getElementById('start');
  title.innerHTML='<span>Starflight</span><small>Conquerors</small>';
  panel.querySelector('.tag').remove();
  const nav=document.createElement('nav');
  nav.setAttribute('aria-label','Game setup');
  const pages=[
    ['Skirmish',[factions,desc,sizeLabel,scale,opponents]],
    ['Map settings',[document.getElementById('mapOptions'),seed]],
    ['Controls',[panel.querySelector('.help')]]
  ];
  factionLabel.remove();layoutLabel.remove();controlLabel.remove();
  title.after(nav);
  const areas=pages.map(([name,nodes],i)=>{
    const tab=document.createElement('button'),section=document.createElement('section');
    tab.type='button'; tab.textContent=name;
    section.id='setup-'+i;section.className='setup';section.setAttribute('aria-label',name);
    tab.setAttribute('aria-controls',section.id);
    nav.append(tab);section.append(...nodes);panel.insertBefore(section,launch);
    tab.addEventListener('click',()=>show(i));
    return {tab,section};
  });
  function show(active){
    areas.forEach(({tab,section},i)=>{
      section.hidden=i!==active;tab.setAttribute('aria-pressed',String(i===active));
      section.scrollTop=0;
    });
    panel.dataset.pane=active;
  }
  show(0);
  document.getElementById('seed').placeholder='Random';
  launch.innerHTML='Launch skirmish <svg aria-hidden="true" width="24" height="20" viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1 10h19m-7-7 7 7-7 7"/></svg>';
  // The three insignia follow the wheel, crescent and jaws of their respective flagships.
  const sigils={
    charter:'M20 3 36 12V29L20 38 4 29V12ZM20 9 30 15V26L20 32 10 26V15ZM20 3V14M4 29 14 23M36 29 26 23M20 17 23 22H17Z',
    caravan:'M20 3Q18 12 10 17Q3 22 3 34Q7 25 16 25L20 36L24 25Q33 25 37 34Q37 22 30 17Q22 12 20 3ZM20 14A4 4 0 1 0 20 22A4 4 0 1 0 20 14Z',
    marrow:'M20 2Q10 4 6 12L12 13 3 21Q7 34 20 38Q33 34 37 21L28 13 34 12Q30 4 20 2ZM12 17Q19 17 17 28Q12 24 12 17ZM28 17Q21 17 23 28Q28 24 28 17ZM20 5V12M10 30 15 29M30 30 25 29',
    random:'M4 10H12L28 30H36M30 24 36 30 30 36M4 30H12L28 10H36M30 4 36 10 30 16'
  };
  const insignia=document.createElement('span');
  insignia.className='insignia';
  desc.before(insignia);insignia.append(desc);
  const path=document.createElementNS('http://www.w3.org/2000/svg','svg');
  path.setAttribute('viewBox','0 0 40 40');path.innerHTML='<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>';
  insignia.prepend(path);path.setAttribute('aria-hidden','true');
  const faction=document.getElementById('faction');
  function selectFaction(){
    const key=faction.value||'charter';insignia.dataset.faction=key;
    path.firstChild.setAttribute('d',sigils[key]||sigils.random);
  }
  faction.addEventListener('change',selectFaction);selectFaction();
  const top=document.getElementById('topbar');
  const resources=document.createElement('div');resources.className='resources';
  const timing=document.createElement('div');timing.className='timing';
  const rows=top.querySelectorAll('.res');
  resources.append(rows[0],rows[1],rows[2],rows[3]);
  timing.append(rows[5],rows[4],document.getElementById('quit'));top.append(resources,timing);
  const sector=document.createElement('div');sector.className='sector';
  const map=document.getElementById('minimap');
  map.before(sector);sector.append(map);
  const info=document.getElementById('info');
  const data=document.createElement('section');data.className='readout';
  info.before(data);data.append(info);
  const portrait=document.createElement('div');portrait.className='portrait';data.prepend(portrait);
  const actions=document.createElement('section');actions.className='actions';
  const card=document.getElementById('card');
  card.before(actions);actions.append(card);
  const modify=()=>{
    const e=UI.sel.length===1?UI.sel[0]:null;
    data.classList.toggle('single',!!e);
    data.classList.toggle('idle',!UI.sel.length);
    data.style.setProperty('--owner',info.firstElementChild?.style.color || '#84dfff');
    if(e && portrait.dataset.key!==e.type){
      portrait.dataset.key=e.type;
      portrait.style.backgroundImage='url(assets/icons/'+e.type+(e.type==='basalt'?'.svg)':'.png)');
    }
  };
  new MutationObserver(modify).observe(info,{childList:true});
  modify();
}
document.addEventListener("DOMContentLoaded",setUpFlightDeck);
