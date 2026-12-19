'use strict';
/* ------------------------------------------------------------------
   3D placeholder models, built from simple shapes (boxes, cylinders,
   cones, spheres). One builder per unit / station type, facing +X,
   Y up, sized from the entity radius `r`.

   Faction look:  Charter = angular grey metal,
                  Caravan = long copper hulls with engine pods and fins,
                  Marrow  = lumpy living rock with glowing organs.

   ART HOOK: to replace a placeholder with a real model, add the file to
   MODEL_FILES in config.js (see ASSET_REQUESTS.md). Anything not listed
   there keeps the builder below.
------------------------------------------------------------------- */

const GEO = {}, MATS = {};
function initModelLib() {
  GEO.box = new THREE.BoxGeometry(1, 1, 1);
  GEO.cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  GEO.hex = new THREE.CylinderGeometry(1, 1, 1, 6);
  GEO.oct = new THREE.CylinderGeometry(1, 1, 1, 8);
  GEO.taper = new THREE.CylinderGeometry(0.45, 1, 1, 10);
  GEO.cone = new THREE.ConeGeometry(1, 1, 12);
  GEO.wedge = new THREE.ConeGeometry(1, 1, 4);
  GEO.sph = new THREE.SphereGeometry(1, 16, 12);
  GEO.lump = new THREE.IcosahedronGeometry(1, 1);
  GEO.gem = new THREE.OctahedronGeometry(1, 0);
  GEO.ring = new THREE.TorusGeometry(1, 0.1, 8, 32);
  GEO.thick = new THREE.TorusGeometry(1, 0.2, 8, 32);
  // a few lumpy rock shapes shared by all asteroids
  GEO.rocks = [];
  const R = makeRng(99);
  for (let k = 0; k < 6; k++) {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, seen = {};
    for (let i = 0; i < p.count; i++) {
      const key = p.getX(i).toFixed(2) + p.getY(i).toFixed(2) + p.getZ(i).toFixed(2);
      const s = seen[key] || (seen[key] = 0.72 + R() * 0.5);
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.7, p.getZ(i) * s);
    }
    g.computeVertexNormals(); GEO.rocks.push(g);
  }
}
function mat(color, o) {
  const key = color + JSON.stringify(o || {});
  return MATS[key] || (MATS[key] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0.5, flatShading: true }, o)));
}
const glow = (color, k) => mat(color, { emissive: color, emissiveIntensity: k || 1, roughness: 0.4, metalness: 0 });
// add a shape to group g: size (sx,sy,sz), position (x,y,z), rotation (rx,ry,rz)
function P(g, geo, m, sx, sy, sz, x, y, z, rx, ry, rz) {
  const o = new THREE.Mesh(GEO[geo] || geo, m);
  o.scale.set(sx, sy, sz); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0);
  g.add(o); return o;
}
const AX = Math.PI / 2;         // rotate a Y-axis shape to lie along X: rz = -AX points a cone at +X

const STEEL = () => mat('#56627a', { metalness: 0.7, roughness: 0.45 });
const STEEL2 = () => mat('#8793a8', { metalness: 0.7, roughness: 0.4 });
const DARKM = () => mat('#1c222d', { metalness: 0.4, roughness: 0.7 });
const COPPER = () => mat('#8a6a4e', { metalness: 0.75, roughness: 0.4 });
const COPPER2 = () => mat('#c9a27a', { metalness: 0.7, roughness: 0.35 });
const FLESHM = () => mat('#6a4a6e', { metalness: 0.05, roughness: 0.85 });
const FLESH2M = () => mat('#9a6f96', { metalness: 0.05, roughness: 0.8 });
const BONE = () => mat('#efe6c8', { metalness: 0, roughness: 0.6 });

/* Each builder returns nothing; it fills group g. `team` is the player's glowing colour material.
   g.userData may get: spin (object that rotates), core (pulsing glow), head (turret part that aims). */
const BUILD = {
  /* ---------- Meridian Charter ---------- */
  miner(g, r, team) {
    P(g, 'box', STEEL(), r * 1.7, r * 0.7, r * 1.2); P(g, 'box', team, r * 0.5, r * 0.75, r * 0.5, r * 0.3);
    P(g, 'box', STEEL2(), r * 0.6, r * 0.2, r * 0.2, r * 1.0, 0, r * 0.45); P(g, 'box', STEEL2(), r * 0.6, r * 0.2, r * 0.2, r * 1.0, 0, -r * 0.45);
    g.userData.cargo = P(g, 'box', DARKM(), r * 0.7, r * 0.5, r * 0.8, -r * 0.4, r * 0.4);
  },
  fighter(g, r, team) {
    P(g, 'wedge', STEEL(), r * 0.55, r * 2.4, r * 0.3, 0, 0, 0, 0, AX / 2, -AX);
    P(g, 'box', STEEL2(), r * 0.7, r * 0.12, r * 2.0, -r * 0.5); P(g, 'box', team, r * 0.8, r * 0.3, r * 0.3, 0, r * 0.15);
  },
  frigate(g, r, team) {
    P(g, 'box', STEEL(), r * 2.0, r * 0.6, r * 0.9); P(g, 'wedge', STEEL(), r * 0.5, r * 0.9, r * 0.32, r * 1.4, 0, 0, 0, AX / 2, -AX);
    P(g, 'box', STEEL2(), r * 0.9, r * 0.16, r * 2.1, -r * 0.5); P(g, 'box', team, r * 1.2, r * 0.25, r * 0.35, -r * 0.1, r * 0.35);
    P(g, 'box', DARKM(), r * 0.5, r * 0.3, r * 0.3, r * 0.3, r * 0.3, r * 0.75); P(g, 'box', DARKM(), r * 0.5, r * 0.3, r * 0.3, r * 0.3, r * 0.3, -r * 0.75);
  },
  cruiser(g, r, team) {
    P(g, 'box', STEEL(), r * 2.0, r * 0.6, r * 1.0); P(g, 'wedge', STEEL(), r * 0.6, r * 1.0, r * 0.32, r * 1.45, 0, 0, 0, AX / 2, -AX);
    P(g, 'box', STEEL2(), r * 0.8, r * 0.5, r * 0.6, -r * 0.3, r * 0.5); P(g, 'box', team, r * 1.6, r * 0.14, r * 0.3, 0, r * 0.33);
    P(g, 'box', STEEL2(), r * 0.9, r * 0.4, r * 0.4, -r * 0.6, 0, r * 0.75); P(g, 'box', STEEL2(), r * 0.9, r * 0.4, r * 0.4, -r * 0.6, 0, -r * 0.75);
    P(g, 'cyl', DARKM(), r * 0.09, r * 0.9, r * 0.09, r * 0.9, r * 0.3, 0, 0, 0, AX);
  },
  sovereign(g, r, team) {
    P(g, 'box', STEEL(), r * 1.9, r * 0.5, r * 1.0); P(g, 'wedge', STEEL(), r * 0.62, r * 0.9, r * 0.28, r * 1.35, 0, 0, 0, AX / 2, -AX);
    P(g, 'box', STEEL2(), r * 1.2, r * 0.3, r * 0.34, -r * 0.4, 0, r * 0.66); P(g, 'box', STEEL2(), r * 1.2, r * 0.3, r * 0.34, -r * 0.4, 0, -r * 0.66);
    P(g, 'box', STEEL2(), r * 0.7, r * 0.34, r * 0.6, -r * 0.35, r * 0.4); P(g, 'box', STEEL(), r * 0.3, r * 0.3, r * 0.34, -r * 0.45, r * 0.72);
    P(g, 'cyl', DARKM(), r * 0.1, r * 1.5, r * 0.1, r * 0.75, r * 0.34, 0, 0, 0, AX);            // siege cannon
    g.userData.core = P(g, 'sph', glow('#ffd27a', 1.4), r * 0.12, r * 0.12, r * 0.12, r * 1.5, r * 0.34);
    P(g, 'box', team, r * 1.7, r * 0.06, r * 0.18, -r * 0.1, r * 0.27, r * 0.3); P(g, 'box', team, r * 1.7, r * 0.06, r * 0.18, -r * 0.1, r * 0.27, -r * 0.3);
    for (const z of [-0.5, 0.5]) for (const x of [-0.6, 0, 0.5]) P(g, 'cyl', DARKM(), r * 0.07, r * 0.14, r * 0.07, r * x, r * 0.32, r * z);
  },
  command(g, r, team) {
    P(g, 'thick', STEEL(), r * 0.82, r * 0.82, r * 1.2, 0, r * 0.25, 0, AX);
    P(g, 'cyl', STEEL2(), r * 0.38, r * 0.7, r * 0.38, 0, r * 0.35); P(g, 'sph', team, r * 0.2, r * 0.2, r * 0.2, 0, r * 0.78);
    const spin = new THREE.Group(); spin.position.y = r * 0.25; g.add(spin); g.userData.spin = spin; g.userData.spinRate = 0.25;
    for (let i = 0; i < 4; i++) P(spin, 'box', STEEL2(), r * 1.6, r * 0.1, r * 0.12, 0, 0, 0, 0, i * AX / 2);
    P(g, 'ring', team, r * 0.96, r * 0.96, r * 0.5, 0, r * 0.25, 0, AX);
  },
  reactor(g, r, team) {
    P(g, 'hex', STEEL(), r * 0.95, r * 0.5, r * 0.95, 0, r * 0.25); P(g, 'hex', team, r, r * 0.08, r, 0, r * 0.1);
    g.userData.core = P(g, 'sph', glow('#78ffdc', 1.6), r * 0.42, r * 0.42, r * 0.42, 0, r * 0.62);
    for (let i = 0; i < 3; i++) P(g, 'box', STEEL2(), r * 0.12, r * 0.9, r * 0.12, Math.cos(i * 2.09) * r * 0.7, r * 0.45, Math.sin(i * 2.09) * r * 0.7);
  },
  refinery(g, r, team) {
    P(g, 'box', STEEL(), r * 1.6, r * 0.4, r * 1.6, 0, r * 0.2); P(g, 'box', team, r * 1.65, r * 0.07, r * 1.65, 0, r * 0.08);
    P(g, 'cyl', STEEL2(), r * 0.3, r * 0.7, r * 0.3, -r * 0.38, r * 0.55, -r * 0.38); P(g, 'cyl', STEEL2(), r * 0.3, r * 0.7, r * 0.3, r * 0.38, r * 0.55, -r * 0.38);
    P(g, 'box', mat('#b59a7a'), r * 1.2, r * 0.25, r * 0.45, 0, r * 0.5, r * 0.4);
  },
  shipyard(g, r, team) {
    P(g, 'box', STEEL(), r * 2.0, r * 0.4, r * 0.4, 0, r * 0.2, r * 0.65); P(g, 'box', STEEL(), r * 2.0, r * 0.4, r * 0.4, 0, r * 0.2, -r * 0.65);
    P(g, 'box', STEEL2(), r * 0.6, r * 0.55, r * 1.7, -r * 0.7, r * 0.28);
    P(g, 'box', team, r * 1.9, r * 0.08, r * 0.12, 0, r * 0.44, r * 0.65); P(g, 'box', team, r * 1.9, r * 0.08, r * 0.12, 0, r * 0.44, -r * 0.65);
    P(g, 'box', DARKM(), r * 1.2, r * 0.06, r * 0.9, r * 0.2, r * 0.04);
  },
  lab(g, r, team) {
    P(g, 'cyl', STEEL(), r * 0.9, r * 0.35, r * 0.9, 0, r * 0.18); P(g, 'cyl', team, r * 0.93, r * 0.07, r * 0.93, 0, r * 0.08);
    g.userData.core = P(g, 'sph', glow('#c9a6ff', 1.3), r * 0.45, r * 0.45, r * 0.45, 0, r * 0.45);
    g.userData.spin = P(g, 'ring', STEEL2(), r * 0.7, r * 0.7, r * 0.7, 0, r * 0.5, 0, AX * 0.7); g.userData.spinRate = 0.6;
  },
  turret(g, r, team) {
    P(g, 'oct', STEEL(), r, r * 0.4, r, 0, r * 0.2); P(g, 'oct', team, r * 1.05, r * 0.07, r * 1.05, 0, r * 0.06);
    const h = new THREE.Group(); h.position.y = r * 0.6; g.add(h); g.userData.head = h;
    P(h, 'sph', STEEL2(), r * 0.5, r * 0.4, r * 0.5); P(h, 'cyl', DARKM(), r * 0.12, r * 1.1, r * 0.12, r * 0.7, 0, 0, 0, 0, AX);
  },
  aegis(g, r, team) {
    P(g, 'oct', STEEL(), r, r * 0.3, r, 0, r * 0.15); P(g, 'taper', STEEL2(), r * 0.5, r * 1.6, r * 0.5, 0, r * 1.0);
    g.userData.core = P(g, 'sph', glow('#bfe9ff', 1.8), r * 0.42, r * 0.42, r * 0.42, 0, r * 2.0);
    P(g, 'ring', team, r * 0.8, r * 0.8, r * 0.8, 0, r * 0.9, 0, AX);
  },

  /* ---------- Driftwake Caravan ---------- */
  tug(g, r, team) {
    P(g, 'cyl', COPPER(), r * 0.5, r * 1.7, r * 0.5, 0, 0, 0, 0, 0, AX); P(g, 'box', team, r * 0.4, r * 0.55, r * 1.05, r * 0.5);
    P(g, 'box', COPPER2(), r * 0.5, r * 0.35, r * 0.3, -r * 0.8, 0, r * 0.5); P(g, 'box', COPPER2(), r * 0.5, r * 0.35, r * 0.3, -r * 0.8, 0, -r * 0.5);
    g.userData.cargo = P(g, 'box', DARKM(), r * 0.7, r * 0.5, r * 0.7, -r * 0.2, r * 0.45);
  },
  skiff(g, r, team) {
    P(g, 'cone', COPPER(), r * 0.35, r * 2.4, r * 0.35, 0, 0, 0, 0, 0, -AX);
    P(g, 'cyl', COPPER2(), r * 0.2, r * 0.9, r * 0.2, -r * 0.6, 0, r * 0.6, 0, 0, AX); P(g, 'cyl', COPPER2(), r * 0.2, r * 0.9, r * 0.2, -r * 0.6, 0, -r * 0.6, 0, 0, AX);
    P(g, 'box', team, r * 0.3, r * 0.1, r * 1.3, -r * 0.5);
  },
  cutter(g, r, team) {
    P(g, 'cyl', COPPER(), r * 0.42, r * 2.0, r * 0.42, 0, 0, 0, 0, 0, AX); P(g, 'cone', COPPER(), r * 0.42, r * 0.7, r * 0.42, r * 1.35, 0, 0, 0, 0, -AX);
    P(g, 'cyl', COPPER2(), r * 0.24, r * 1.0, r * 0.24, -r * 0.6, 0, r * 0.7, 0, 0, AX); P(g, 'cyl', COPPER2(), r * 0.24, r * 1.0, r * 0.24, -r * 0.6, 0, -r * 0.7, 0, 0, AX);
    P(g, 'box', team, r * 1.2, r * 0.9, r * 0.08, -r * 0.1, r * 0.5);                                  // dorsal fin
  },
  windjammer(g, r, team) {
    P(g, 'cyl', COPPER(), r * 0.45, r * 2.2, r * 0.45, 0, 0, 0, 0, 0, AX); P(g, 'cone', COPPER(), r * 0.45, r * 0.7, r * 0.45, r * 1.45, 0, 0, 0, 0, -AX);
    P(g, 'box', team, r * 1.4, r * 1.1, r * 0.07, -r * 0.1, r * 0.6); P(g, 'box', COPPER2(), r * 0.9, r * 0.07, r * 2.0, -r * 0.3);
    P(g, 'cyl', COPPER2(), r * 0.26, r * 0.9, r * 0.26, -r * 0.9, 0, r * 0.8, 0, 0, AX); P(g, 'cyl', COPPER2(), r * 0.26, r * 0.9, r * 0.26, -r * 0.9, 0, -r * 0.8, 0, 0, AX);
  },
  leviathan(g, r, team) {
    P(g, 'cyl', COPPER(), r * 0.34, r * 2.1, r * 0.34, 0, 0, 0, 0, 0, AX); P(g, 'cone', COPPER(), r * 0.34, r * 0.6, r * 0.34, r * 1.35, 0, 0, 0, 0, -AX);
    for (const z of [-0.7, 0.7]) {                                                                     // two outrigger hulls
      P(g, 'cyl', COPPER2(), r * 0.2, r * 1.5, r * 0.2, -r * 0.2, 0, r * z, 0, 0, AX); P(g, 'cone', COPPER2(), r * 0.2, r * 0.4, r * 0.2, r * 0.75, 0, r * z, 0, 0, -AX);
      P(g, 'box', COPPER(), r * 0.5, r * 0.08, r * 0.6, -r * 0.2, 0, r * z * 0.5);
      for (const x of [-0.6, -0.1, 0.4]) P(g, 'sph', glow('#ffd27a', 1.2), r * 0.07, r * 0.07, r * 0.07, r * x, r * 0.22, r * z);
    }
    P(g, 'box', team, r * 1.5, r * 0.9, r * 0.06, -r * 0.2, r * 0.55); P(g, 'box', COPPER2(), r * 0.5, r * 0.3, r * 0.4, r * 0.3, r * 0.4);
  },
  ark(g, r, team) {
    P(g, 'box', COPPER(), r * 1.7, r * 0.6, r * 1.1, 0, r * 0.3); P(g, 'wedge', COPPER(), r * 0.75, r * 0.6, r * 0.42, r * 1.1, r * 0.3, 0, 0, AX / 2, -AX);
    P(g, 'box', COPPER2(), r * 0.7, r * 0.4, r * 0.7, -r * 0.2, r * 0.75); P(g, 'box', team, r * 1.6, r * 0.08, r * 1.15, 0, r * 0.12);
    P(g, 'box', COPPER2(), r * 0.4, r * 0.4, r * 0.4, -r * 0.95, r * 0.3, r * 0.35); P(g, 'box', COPPER2(), r * 0.4, r * 0.4, r * 0.4, -r * 0.95, r * 0.3, -r * 0.35);
    P(g, 'sph', team, r * 0.16, r * 0.16, r * 0.16, r * 0.1, r * 1.0);
  },
  hauler(g, r, team) {
    P(g, 'box', COPPER(), r * 1.8, r * 0.25, r * 1.4, 0, r * 0.13); P(g, 'box', team, r * 0.3, r * 0.5, r * 1.3, r * 0.75, r * 0.4);
    for (let i = 0; i < 3; i++) P(g, 'box', mat('#b59a7a'), r * 0.36, r * 0.42, r * 1.0, -r * 0.65 + i * r * 0.45, r * 0.45);
  },
  foundry(g, r, team) {
    P(g, 'box', COPPER(), r * 1.9, r * 0.35, r * 0.36, 0, r * 0.18, r * 0.55); P(g, 'box', COPPER(), r * 1.9, r * 0.35, r * 0.36, 0, r * 0.18, -r * 0.55);
    P(g, 'box', COPPER2(), r * 0.55, r * 0.6, r * 1.45, -r * 0.7, r * 0.3); P(g, 'box', team, r * 1.6, r * 0.07, r * 0.12, r * 0.1, r * 0.4, r * 0.55); P(g, 'box', team, r * 1.6, r * 0.07, r * 0.12, r * 0.1, r * 0.4, -r * 0.55);
    P(g, 'box', COPPER2(), r * 0.1, r * 0.7, r * 0.1, r * 0.8, r * 0.5, r * 0.55); P(g, 'box', COPPER2(), r * 0.1, r * 0.7, r * 0.1, r * 0.8, r * 0.5, -r * 0.55);
  },
  chartroom(g, r, team) {
    P(g, 'box', COPPER(), r * 1.5, r * 0.4, r * 1.2, 0, r * 0.2); P(g, 'box', team, r * 1.55, r * 0.07, r * 1.25, 0, r * 0.08);
    g.userData.core = P(g, 'sph', glow('#c9a6ff', 1.3), r * 0.3, r * 0.3, r * 0.3, 0, r * 0.7);
    g.userData.spin = P(g, 'ring', COPPER2(), r * 0.6, r * 0.6, r * 0.6, 0, r * 0.7, 0, AX * 0.6); g.userData.spinRate = 0.5;
  },
  gunraft(g, r, team) {
    P(g, 'hex', COPPER(), r, r * 0.35, r, 0, r * 0.18); P(g, 'hex', team, r * 1.05, r * 0.07, r * 1.05, 0, r * 0.06);
    const h = new THREE.Group(); h.position.y = r * 0.55; g.add(h); g.userData.head = h;
    P(h, 'box', COPPER2(), r * 0.7, r * 0.4, r * 0.7);
    P(h, 'cyl', DARKM(), r * 0.09, r * 1.1, r * 0.09, r * 0.7, 0, r * 0.2, 0, 0, AX); P(h, 'cyl', DARKM(), r * 0.09, r * 1.1, r * 0.09, r * 0.7, 0, -r * 0.2, 0, 0, AX);
  },
  veil(g, r, team) {
    P(g, 'box', COPPER(), r * 1.6, r * 0.3, r * 1.2, 0, r * 0.15); P(g, 'taper', COPPER2(), r * 0.45, r * 1.2, r * 0.45, 0, r * 0.8);
    g.userData.core = P(g, 'sph', glow('#bfe9ff', 1.8), r * 0.4, r * 0.4, r * 0.4, 0, r * 1.6);
    P(g, 'box', team, r * 1.65, r * 0.07, r * 1.25, 0, r * 0.06);
  },
  // a station-ship under way
  packed(g, r, team) {
    P(g, 'cyl', COPPER(), r * 0.5, r * 2.0, r * 0.5, 0, 0, 0, 0, 0, AX); P(g, 'cone', COPPER(), r * 0.5, r * 0.6, r * 0.5, r * 1.3, 0, 0, 0, 0, -AX);
    P(g, 'box', COPPER2(), r * 1.0, r * 0.5, r * 0.8, -r * 0.1, r * 0.4); P(g, 'box', team, r * 1.3, r * 0.1, r * 1.05);
    P(g, 'box', COPPER2(), r * 0.5, r * 0.4, r * 0.35, -r * 1.0, 0, r * 0.5); P(g, 'box', COPPER2(), r * 0.5, r * 0.4, r * 0.35, -r * 1.0, 0, -r * 0.5);
  },

  /* ---------- The Marrow ---------- */
  grub(g, r, team) {
    for (let i = 0; i < 3; i++) P(g, 'lump', FLESHM(), r * (0.62 - i * 0.07), r * 0.5, r * (0.62 - i * 0.07), -r * 0.75 + i * r * 0.7);
    P(g, 'sph', team, r * 0.22, r * 0.22, r * 0.22, r * 0.85, r * 0.15);
  },
  mite(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.7, r * 0.85); P(g, 'cone', BONE(), r * 0.2, r * 0.8, r * 0.2, r * 0.9, 0, r * 0.3, 0, 0, -AX); P(g, 'cone', BONE(), r * 0.2, r * 0.8, r * 0.2, r * 0.9, 0, -r * 0.3, 0, 0, -AX);
    P(g, 'sph', team, r * 0.28, r * 0.28, r * 0.28, r * 0.3, r * 0.5);
  },
  shard(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.7, r * 0.9); P(g, 'cone', BONE(), r * 0.22, r * 1.6, r * 0.22, r * 0.9, r * 0.1, 0, 0, 0, -AX);
    P(g, 'sph', team, r * 0.3, r * 0.3, r * 0.3, -r * 0.1, r * 0.6);
  },
  fuse(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.9, r); g.userData.core = P(g, 'sph', glow('#ff8a3c', 2), r * 0.62, r * 0.62, r * 0.62, 0, r * 0.35);
    P(g, 'ring', team, r * 0.95, r * 0.95, r * 0.95, 0, 0, 0, AX);
  },
  maw(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.65, r * 0.95); P(g, 'lump', FLESH2M(), r * 0.5, r * 0.4, r * 0.5, -r * 0.5, r * 0.4);
    for (const z of [-0.45, 0.45]) { P(g, 'cone', BONE(), r * 0.16, r * 0.9, r * 0.16, r * 1.0, 0, r * z, 0, 0, -AX); P(g, 'sph', team, r * 0.14, r * 0.14, r * 0.14, r * 0.3, r * 0.5, r * z); }
    P(g, 'sph', DARKM(), r * 0.4, r * 0.25, r * 0.5, r * 0.75);
  },
  worldeater(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.6, r);
    for (let i = 0; i < 6; i++) { const a = 1.2 + i * 0.75; P(g, 'lump', FLESH2M(), r * 0.26, r * 0.22, r * 0.26, Math.cos(a) * r * 0.6, r * 0.42, Math.sin(a) * r * 0.6); }
    P(g, 'sph', DARKM(), r * 0.5, r * 0.3, r * 0.6, r * 0.7, r * 0.05);                                 // the mouth
    for (let i = 0; i < 7; i++) { const z = -0.5 + i / 6; P(g, 'cone', BONE(), r * 0.07, r * 0.42, r * 0.07, r * (1.0 - Math.abs(z) * 0.35), r * 0.12, r * z * 0.95, 0, 0, -AX); }
    for (const z of [-0.55, 0.55]) g.userData.core = P(g, 'sph', team, r * 0.12, r * 0.12, r * 0.12, r * 0.15, r * 0.52, r * z);
    P(g, 'ring', team, r * 0.98, r * 0.98, r * 0.6, 0, 0, 0, AX);
  },
  heartrock(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.6, r, 0, r * 0.2);
    for (let i = 0; i < 5; i++) P(g, 'lump', FLESH2M(), r * 0.3, r * 0.3, r * 0.3, Math.cos(i * 1.257) * r * 0.62, r * 0.55, Math.sin(i * 1.257) * r * 0.62);
    g.userData.core = P(g, 'sph', team, r * 0.36, r * 0.36, r * 0.36, 0, r * 0.85);
  },
  bore(g, r, team) {
    g.userData.spin = P(g, 'thick', FLESH2M(), r * 0.75, r * 0.75, r * 0.75, 0, r * 1.0, 0, AX); g.userData.spinRate = 1.2; g.userData.spinFlat = true;
    P(g, 'cone', BONE(), r * 0.4, r * 0.9, r * 0.4, 0, r * 0.75, 0, Math.PI); g.userData.core = P(g, 'sph', team, r * 0.3, r * 0.3, r * 0.3, 0, r * 1.25);
  },
  cradle(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.55, r, 0, r * 0.2);
    for (let i = 0; i < 5; i++) P(g, 'sph', FLESH2M(), r * 0.24, r * 0.32, r * 0.24, Math.cos(i * 1.257) * r * 0.55, r * 0.6, Math.sin(i * 1.257) * r * 0.55);
    P(g, 'sph', team, r * 0.22, r * 0.22, r * 0.22, 0, r * 0.75);
  },
  deepvein(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.55, r, 0, r * 0.2);
    for (let i = 0; i < 4; i++) P(g, 'cone', glow('#c9a6ff', 0.9), r * 0.14, r * 1.1, r * 0.14, Math.cos(i * AX + 0.4) * r * 0.5, r * 0.8, Math.sin(i * AX + 0.4) * r * 0.5);
    P(g, 'ring', team, r * 0.9, r * 0.9, r * 0.9, 0, r * 0.2, 0, AX);
  },
  spine(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.6, r, 0, r * 0.2); P(g, 'ring', team, r * 0.9, r * 0.9, r * 0.9, 0, r * 0.15, 0, AX);
    const h = new THREE.Group(); h.position.y = r * 0.8; g.add(h); g.userData.head = h;
    P(h, 'lump', FLESH2M(), r * 0.5, r * 0.4, r * 0.5); P(h, 'cone', BONE(), r * 0.18, r * 1.4, r * 0.18, r * 0.8, 0, 0, 0, 0, -AX);
  },
  carapace(g, r, team) {
    P(g, 'lump', FLESHM(), r, r * 0.5, r, 0, r * 0.2); P(g, 'cone', BONE(), r * 0.4, r * 1.3, r * 0.4, 0, r * 0.9);
    g.userData.core = P(g, 'sph', glow('#bfe9ff', 1.8), r * 0.4, r * 0.4, r * 0.4, 0, r * 1.65); P(g, 'ring', team, r * 0.9, r * 0.9, r * 0.9, 0, r * 0.2, 0, AX);
  },

  /* ---------- neutral ---------- */
  /* ---------- specialist ships ---------- */
  lancer(g, r, team) {              // artillery: one very long barrel on a low chassis with outriggers
    P(g, 'box', STEEL(), r * 1.6, r * 0.5, r * 0.9, -r * 0.3); P(g, 'cyl', DARKM(), r * 0.16, r * 2.6, r * 0.16, r * 0.7, r * 0.4, 0, 0, 0, AX);
    P(g, 'cyl', STEEL2(), r * 0.26, r * 0.5, r * 0.26, r * 1.9, r * 0.4, 0, 0, 0, AX); P(g, 'box', team, r * 0.6, r * 0.3, r * 0.95, -r * 0.6, r * 0.3);
    for (const z of [-1, 1]) P(g, 'box', STEEL2(), r * 0.25, r * 0.15, r * 1.0, -r * 0.3, -r * 0.15, r * 0.8 * z, 0, 0.5 * z);
  },
  warden(g, r, team) {              // repair ship: round hull, two arms, green repair emitter
    P(g, 'sph', STEEL2(), r * 0.85, r * 0.6, r * 0.85); P(g, 'ring', team, r * 0.95, r * 0.95, r * 0.95, 0, 0, 0, AX);
    for (const z of [-1, 1]) P(g, 'box', STEEL(), r * 1.3, r * 0.14, r * 0.14, r * 0.5, 0, r * 0.55 * z, 0, -0.35 * z);
    g.userData.core = P(g, 'sph', glow('#6dffa0', 1.8), r * 0.28, r * 0.28, r * 0.28, r * 1.15);
  },
  picket(g, r, team) {              // scout: needle hull under a big spinning sensor dish
    P(g, 'cone', STEEL(), r * 0.28, r * 2.6, r * 0.28, 0, 0, 0, 0, 0, -AX); P(g, 'box', team, r * 0.5, r * 0.08, r * 1.5, -r * 0.7);
    g.userData.spin = P(g, 'ring', STEEL2(), r * 0.9, r * 0.9, r * 0.9, 0, r * 0.55, 0, AX); g.userData.spinRate = 2.5; g.userData.spinFlat = true;
    P(g, 'sph', glow('#ffe27a', 1.6), r * 0.2, r * 0.2, r * 0.2, 0, r * 0.55);
  },
  sower(g, r, team) {               // minelayer: flat barge with a rack of mines on the stern
    P(g, 'box', COPPER(), r * 2.0, r * 0.4, r * 1.1); P(g, 'wedge', COPPER2(), r * 0.55, r * 0.8, r * 0.3, r * 1.3, 0, 0, 0, AX / 2, -AX);
    for (const z of [-0.35, 0.35]) for (const x of [-0.7, -0.2]) P(g, 'sph', DARKM(), r * 0.22, r * 0.22, r * 0.22, r * x, r * 0.38, r * z);
    P(g, 'box', team, r * 0.3, r * 0.45, r * 1.15, r * 0.5);
  },
  driftmine(g, r, team) {
    P(g, 'lump', DARKM(), r, r, r); g.userData.core = P(g, 'sph', team, r * 0.45, r * 0.45, r * 0.45, 0, r * 0.75);
    for (let i = 0; i < 4; i++) P(g, 'cone', COPPER2(), r * 0.2, r * 0.9, r * 0.2, Math.cos(i * AX) * r, 0, Math.sin(i * AX) * r, i % 2 ? (i === 1 ? AX : -AX) : 0, 0, i % 2 ? 0 : (i === 0 ? -AX : AX));
  },
  harpooner(g, r, team) {           // marksman: slim hull, one long harpoon rail, tall sail fin
    P(g, 'box', COPPER(), r * 1.8, r * 0.4, r * 0.5); P(g, 'cyl', COPPER2(), r * 0.09, r * 3.0, r * 0.09, r * 0.6, r * 0.3, 0, 0, 0, AX);
    P(g, 'cone', BONE(), r * 0.16, r * 0.5, r * 0.16, r * 2.2, r * 0.3, 0, 0, 0, -AX); P(g, 'box', team, r * 0.9, r * 1.1, r * 0.06, -r * 0.5, r * 0.7);
  },
  squall(g, r, team) {              // storm ship: ring of vanes spinning around a glowing storm core
    P(g, 'cyl', COPPER(), r * 0.45, r * 1.8, r * 0.45, 0, 0, 0, 0, 0, AX);
    g.userData.spin = P(g, 'thick', COPPER2(), r * 0.95, r * 0.95, r * 0.95, 0, r * 0.1, 0, AX); g.userData.spinRate = 1.8; g.userData.spinFlat = true;
    g.userData.core = P(g, 'sph', glow('#9fd8ff', 1.8), r * 0.4, r * 0.4, r * 0.4, 0, r * 0.45); P(g, 'box', team, r * 0.4, r * 0.1, r * 1.2, -r * 0.8);
  },
  leech(g, r, team) {               // long segmented body with a ring mouth
    for (let i = 0; i < 4; i++) P(g, 'sph', i % 2 ? FLESH2M() : FLESHM(), r * (0.6 - i * 0.08), r * (0.5 - i * 0.07), r * (0.6 - i * 0.08), r * (0.7 - i * 0.6));
    P(g, 'ring', BONE(), r * 0.42, r * 0.42, r * 0.42, r * 1.2, 0, 0, 0, AX); P(g, 'sph', team, r * 0.2, r * 0.2, r * 0.2, r * 0.6, r * 0.45);
  },
  lurk(g, r, team) {                // low flat body, fan of back spines
    P(g, 'lump', FLESHM(), r * 1.1, r * 0.4, r * 0.9);
    for (let i = -2; i <= 2; i++) P(g, 'cone', BONE(), r * 0.12, r * 1.3, r * 0.12, -r * 0.2, r * 0.5, r * 0.3 * i, 0.35 * i, 0, -0.5);
    P(g, 'sph', team, r * 0.22, r * 0.18, r * 0.22, r * 0.75, r * 0.25, r * 0.3); P(g, 'sph', team, r * 0.22, r * 0.18, r * 0.22, r * 0.75, r * 0.25, -r * 0.3);
  },
  brood(g, r, team) {               // bloated carrier covered in egg sacs
    P(g, 'lump', FLESHM(), r * 1.1, r * 0.8, r * 0.95, -r * 0.1); P(g, 'lump', FLESH2M(), r * 0.5, r * 0.45, r * 0.5, r * 0.9);
    for (let i = 0; i < 6; i++) { const a = i * 1.05; P(g, 'sph', i % 2 ? team : BONE(), r * 0.3, r * 0.3, r * 0.3, -r * 0.2 + Math.cos(a) * r * 0.6, r * 0.6, Math.sin(a) * r * 0.6); }
  },
  larva(g, r, team) {
    P(g, 'sph', FLESH2M(), r * 1.1, r * 0.7, r * 0.7); P(g, 'sph', team, r * 0.4, r * 0.4, r * 0.4, r * 0.8);
  },
  /* ---------- sun collectors ---------- */
  solar(g, r, team) {               // hub with four big golden panels
    P(g, 'cyl', STEEL(), r * 0.4, r * 0.7, r * 0.4, 0, r * 0.35); g.userData.core = P(g, 'sph', glow('#ffd76a', 1.6), r * 0.3, r * 0.3, r * 0.3, 0, r * 0.9);
    for (let i = 0; i < 4; i++) P(g, 'box', mat('#c9952a', { metalness: 0.9, roughness: 0.25 }), r * 0.9, r * 0.05, r * 0.6, Math.cos(i * AX) * r * 0.85, r * 0.45, Math.sin(i * AX) * r * 0.85, 0, -i * AX);
    P(g, 'cyl', team, r * 0.45, r * 0.08, r * 0.45, 0, r * 0.08);
  },
  sunsail(g, r, team) {             // raft with one huge golden sail
    P(g, 'box', COPPER(), r * 1.4, r * 0.25, r * 0.9, 0, r * 0.12); P(g, 'cyl', COPPER2(), r * 0.07, r * 2.0, r * 0.07, 0, r * 1.1);
    P(g, 'box', mat('#e0b040', { metalness: 0.8, roughness: 0.3, emissive: '#6a4a00', emissiveIntensity: 0.5 }), r * 0.05, r * 1.6, r * 1.9, 0, r * 1.2);
    P(g, 'box', team, r * 1.45, r * 0.07, r * 0.95, 0, r * 0.04);
  },
  sunroot(g, r, team) {             // golden fronds opening toward the light
    for (let i = 0; i < 5; i++) { const a = i * 1.257; P(g, 'cone', mat('#d8a63a', { metalness: 0.2, roughness: 0.6, emissive: '#5a3a00', emissiveIntensity: 0.6 }), r * 0.3, r * 1.4, r * 0.3, Math.cos(a) * r * 0.45, r * 1.2, Math.sin(a) * r * 0.45, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); }
    g.userData.core = P(g, 'sph', team, r * 0.35, r * 0.35, r * 0.35, 0, r * 0.9); P(g, 'lump', FLESHM(), r * 0.6, r * 0.4, r * 0.6, 0, r * 0.6);
  },
  ore(g, r, team, e) {
    P(g, GEO.rocks[e.id % 6], mat('#6a5a49', { metalness: 0.15, roughness: 0.95 }), r * 1.1, r * 1.1, r * 1.1);
    for (let i = 0; i < 3; i++) P(g, 'box', mat('#d1b086', { metalness: 0.8, roughness: 0.3 }), r * 0.2, r * 0.2, r * 0.2, Math.cos(i * 2.1 + e.id) * r * 0.55, r * 0.45, Math.sin(i * 2.1 + e.id) * r * 0.55, i, i, 0);
  },
  crystal(g, r, team, e) {
    P(g, GEO.rocks[e.id % 6], mat('#2f5568', { metalness: 0.2, roughness: 0.9 }), r, r, r);
    for (let i = 0; i < 4; i++) P(g, 'gem', glow('#52d9ff', 0.9), r * 0.22, r * (0.7 + (i % 2) * 0.35), r * 0.22, Math.cos(i * 1.7 + e.id) * r * 0.42, r * 0.6, Math.sin(i * 1.7 + e.id) * r * 0.42, 0.25 * (i - 1.5), 0, 0.2 * (i - 1.5));
  },
  wreck(g, r) {
    P(g, 'box', mat('#59606b', { metalness: 0.6 }), r * 1.4, r * 0.3, r * 0.6, 0, 0, 0, 0.3, 0.5, 0.2); P(g, 'box', mat('#3b424d', { metalness: 0.6 }), r * 0.7, r * 0.3, r * 0.9, r * 0.4, r * 0.2, r * 0.3, 0.6, 1.2, 0.1);
    P(g, 'sph', glow('#ff9a3d', 1.2), r * 0.14, r * 0.14, r * 0.14, -r * 0.2, r * 0.3);
  },
  hulk(g, r) {
    const m1 = mat('#6c7684', { metalness: 0.65, roughness: 0.5 }), m2 = mat('#3b424d', { metalness: 0.6, roughness: 0.6 });
    P(g, 'box', m1, r * 1.5, r * 0.45, r * 0.7, -r * 0.2, 0, 0, 0.12, 0.2, 0.1); P(g, 'wedge', m1, r * 0.4, r * 0.7, r * 0.26, r * 0.9, r * 0.05, r * 0.25, 0, AX / 2 + 0.5, -AX);
    P(g, 'box', m2, r * 0.6, r * 0.35, r * 0.5, -r * 0.6, r * 0.35, -r * 0.3, 0.4, 0.3, 0.3); P(g, 'box', m2, r * 0.4, r * 0.2, r * 0.9, r * 0.2, -r * 0.1, -r * 0.5, 0.2, 0.9, 0.1);
    for (let i = 0; i < 3; i++) P(g, 'box', mat('#d1b086', { metalness: 0.8, roughness: 0.3 }), r * 0.14, r * 0.14, r * 0.14, -r * 0.5 + i * r * 0.4, r * 0.3, r * 0.2);
  },
};

function buildModel(e) {
  const g = new THREE.Group(), col = e.owner >= 0 ? G.players[e.owner].color : '#999999';
  const team = glow(col, 0.9);
  const fallback = {forge:'reactor',slipway:'shipyard',depot:'lab',bastion:'turret',
    market:'hauler',corsair:'foundry',tender:'chartroom',tempest:'gunraft',
    gland:'bore',hatchery:'cradle',mender:'carapace',thorns:'spine',relic:'crystal'};
  const fn = BUILD[e.type] || BUILD[fallback[e.type]] || (e.def.deploysTo ? BUILD.packed : BUILD.ore);
  fn(g, e.def.radius, team, e);
  if (e.kind === 'unit') {                       // engine flame, shown while moving
    const f = P(g, 'cone', glow('#8cd2ff', 2), e.r * 0.3, e.r * 1.1, e.r * 0.3, -e.r * (e.def.supreme ? 1.5 : 1.45), 0, 0, 0, 0, AX);
    f.visible = false; g.userData.flame = f;
  }
  return g;
}
