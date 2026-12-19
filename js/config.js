'use strict';
/* ------------------------------------------------------------------
   Starflight Conquerors - game data.
   Everything balance-related lives here: tweak numbers freely.
------------------------------------------------------------------- */

const MAP_SIZES = {
  small:  { label: 'Small',  size: 3200,  fields: 4,  maxAI: 2 },
  medium: { label: 'Medium', size: 5200,  fields: 9,  maxAI: 3 },
  large:  { label: 'Large',  size: 7600,  fields: 16, maxAI: 5 },
  huge:   { label: 'Huge',   size: 10000, fields: 26, maxAI: 7 },
};

const DIFFICULTY = {
  easy:   { label: 'Easy',   gather: 0.75, wave: 10, grace: 420, think: 2.0 },
  normal: { label: 'Normal', gather: 1.0,  wave: 10, grace: 300, think: 1.0 },
  hard:   { label: 'Hard',   gather: 1.35, wave: 12, grace: 210, think: 0.7 },
};

/* Map generator options shown in the menu. `v` is the value the generator uses. */
const MAP_OPTIONS = {
  layout:   { label: 'Start positions', def: 'ring',    choices: { ring: 'Ring (evenly spaced)', scattered: 'Scattered (random)' } },
  pattern:  { label: 'Asteroid pattern', def: 'clusters', choices: { clusters: 'Clusters', belt: 'Asteroid belt', scattered: 'Scattered rocks', mixed: 'Mixed' } },
  fields:   { label: 'Asteroid density', def: 'normal', choices: { few: 'Sparse', normal: 'Normal', many: 'Dense' },           v: { few: 0.5, normal: 1, many: 1.7 } },
  rich:     { label: 'Asteroid richness', def: 'normal', choices: { poor: 'Poor', normal: 'Normal', rich: 'Rich' },            v: { poor: 0.5, normal: 1, rich: 2 } },
  crystal:  { label: 'Crystal',          def: 'normal', choices: { scarce: 'Scarce', normal: 'Normal', abundant: 'Abundant' }, v: { scarce: 0.4, normal: 1, abundant: 2 } },
  home:     { label: 'Home field',       def: 'normal', choices: { small: 'Small', normal: 'Normal', large: 'Large' },        v: { small: 5, normal: 8, large: 12 } },
  centre:   { label: 'Rich centre field', def: 'on',    choices: { on: 'Yes', off: 'No' } },
  startRes: { label: 'Starting ore',     def: 'normal', choices: { low: '50', normal: '150', high: '500', huge: '2000' },     v: { low: 50, normal: 150, high: 500, huge: 2000 } },
};

const PLAYER_COLORS = ['#4aa8ff', '#ff5a4a', '#59d66a', '#f2c53d', '#c06bff', '#ff8ad0', '#3fe0d0', '#ff9a3d'];
const PLAYER_NAMES = ['You', 'Crimson Fleet', 'Verdant Pact', 'Solar Union', 'Violet Order', 'Rose Armada', 'Teal Syndicate', 'Amber Clan'];

const MAX_SUPPLY = 100;
const MAX_QUEUE = 5;
const FOG_CELL = 100;
const START_RES = { ore: 150, crystal: 0 };

// weapon: 'laser' = instant beam, 'missile' / 'plasma' = homing projectile
const UNITS = {
  miner: {
    name: 'Miner Drone', key: 'm', cost: { ore: 50 }, supply: 1, hp: 60, speed: 115, radius: 10,
    buildTime: 9, sight: 320, carry: 5, mineTime: 2.0, builder: true,
    desc: 'Harvests asteroids and constructs stations.',
  },
  fighter: {
    name: 'Interceptor', key: 'i', cost: { ore: 75 }, supply: 1, hp: 75, speed: 195, radius: 9,
    buildTime: 11, sight: 380, dmg: 6, range: 140, cooldown: 0.5, weapon: 'laser',
    desc: 'Fast, cheap laser fighter.',
  },
  frigate: {
    name: 'Frigate', key: 'f', cost: { ore: 125, crystal: 25 }, supply: 2, hp: 190, speed: 125, radius: 14,
    buildTime: 18, sight: 420, dmg: 18, range: 230, cooldown: 1.1, weapon: 'missile', shotSpeed: 420,
    desc: 'Mid-range missile ship.',
  },
  cruiser: {
    name: 'Battlecruiser', key: 'c', cost: { ore: 300, crystal: 150 }, supply: 4, hp: 560, speed: 78, radius: 23,
    buildTime: 36, sight: 460, dmg: 48, range: 310, cooldown: 1.8, weapon: 'plasma', shotSpeed: 360,
    requires: 'lab',
    desc: 'Heavy capital ship. Requires a Research Lab.',
  },
};

const BUILDINGS = {
  command: {
    name: 'Command Station', key: 'c', cost: { ore: 400 }, hp: 2600, radius: 48, buildTime: 45, sight: 480,
    produces: ['miner'], dropoff: true, supplyGive: 10,
    desc: 'Main base. Builds miners, receives cargo, +10 supply.',
  },
  reactor: {
    name: 'Power Reactor', key: 'r', cost: { ore: 100 }, hp: 600, radius: 26, buildTime: 16, sight: 300,
    supplyGive: 8,
    desc: 'Powers your fleet: +8 supply.',
  },
  refinery: {
    name: 'Refinery', key: 'f', cost: { ore: 150 }, hp: 900, radius: 32, buildTime: 20, sight: 320,
    dropoff: true,
    desc: 'Cargo drop-off point. Build it next to distant asteroids.',
  },
  shipyard: {
    name: 'Shipyard', key: 'y', cost: { ore: 150 }, hp: 1400, radius: 40, buildTime: 26, sight: 360,
    produces: ['fighter', 'frigate', 'cruiser'],
    desc: 'Builds warships.',
  },
  lab: {
    name: 'Research Lab', key: 'l', cost: { ore: 150, crystal: 100 }, hp: 800, radius: 30, buildTime: 30, sight: 320,
    requires: 'shipyard',
    desc: 'Unlocks Battlecruisers. Requires a Shipyard.',
  },
  turret: {
    name: 'Defense Turret', key: 't', cost: { ore: 125 }, hp: 650, radius: 18, buildTime: 16, sight: 380,
    dmg: 16, range: 290, cooldown: 0.6, weapon: 'laser',
    desc: 'Static laser defense.',
  },
};

const ASTEROIDS = {
  ore:     { name: 'Ore Asteroid',     radius: 24, amount: 1500, color: '#8d7b68' },
  crystal: { name: 'Crystal Asteroid', radius: 20, amount: 1000, color: '#52d9ff' },
};

/* ------------------------------------------------------------------
   ART HOOK: to replace a code-drawn placeholder with real art, add an
   entry here, e.g.  fighter: 'assets/fighter.png'
   Sprites must face RIGHT (+x). They are scaled to the entity radius.
   Keys: any unit / building type, plus 'ore' and 'crystal'.
------------------------------------------------------------------- */
const SPRITES = {
};
