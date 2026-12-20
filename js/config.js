'use strict';
/* ------------------------------------------------------------------
   Starflight Conquerors - game data.
   Everything balance-related lives here: tweak numbers freely.
   Distances are pixels, speeds pixels/second, times seconds.
------------------------------------------------------------------- */

const MAP_SIZES = {
  small:    { label: 'Small',    size: 4200,  fields: 6,  maxAI: 2 },
  medium:   { label: 'Medium',   size: 6800,  fields: 12, maxAI: 3 },
  large:    { label: 'Large',    size: 9600,  fields: 20, maxAI: 5 },
  huge:     { label: 'Huge',     size: 13000, fields: 32, maxAI: 7 },
  colossal: { label: 'Colossal', size: 17000, fields: 50, maxAI: 7 },
};

/* AI difficulty. Deliberately gentle: the AI gets no head start and attacks late.
     gather   - resource multiplier (1 = same as the player)
     grace    - seconds before it may launch its first attack
     wave     - fleet supply it gathers before the first attack (later waves grow by waveGrow, up to waveMax)
     think    - seconds between decisions (higher = slower to react)
     yards    - most warship factories it will build;  workers - most harvesters
     fleet0 / fleetRate / fleetMax - the fleet supply it may have at the start, how much that allowance grows per minute, and its ceiling
     abilities / supremeAt - whether it uses active abilities, and from when it may build a supreme unit (0 = never) */
const DIFFICULTY = {
  easy:   { label: 'Easy',   gather: 0.7, grace: 600, wave: 10, waveGrow: 3, waveMax: 26, think: 2.5, yards: 1, workers: 14, fleet0: 6, fleetRate: 1.5, fleetMax: 30, abilities: false, supremeAt: 0 },
  normal: { label: 'Normal', gather: 0.9, grace: 420, wave: 12, waveGrow: 4, waveMax: 38, think: 1.2, yards: 2, workers: 20, fleet0: 10, fleetRate: 2.5, fleetMax: 70, abilities: true,  supremeAt: 960 },
  hard:   { label: 'Hard',   gather: 1.1, grace: 300, wave: 14, waveGrow: 5, waveMax: 50, think: 0.8, yards: 3, workers: 26, fleet0: 12, fleetRate: 4, fleetMax: 999, abilities: true,  supremeAt: 660 },
};

/* Map generator options shown in the menu. `v` is the value the generator uses. */
const MAP_OPTIONS = {
  layout:   { label: 'Start positions', def: 'ring',    choices: { ring: 'Ring (evenly spaced)', scattered: 'Scattered (random)' } },
  pattern:  { label: 'Asteroid pattern', def: 'clusters', choices: { clusters: 'Clusters', belt: 'Asteroid belt', scattered: 'Scattered rocks', mixed: 'Mixed' } },
  basalt:   { label: 'Barren ridges', def: 'normal', choices: { off:'Off', few:'Sparse', normal:'Normal', many:'Dense' }, v:{off:0,few:.45,normal:1,many:2} },
  fields:   { label: 'Asteroid density', def: 'normal', choices: { few: 'Sparse', normal: 'Normal', many: 'Dense' },           v: { few: 0.5, normal: 1, many: 1.7 } },
  rich:     { label: 'Asteroid richness', def: 'normal', choices: { poor: 'Poor', normal: 'Normal', rich: 'Rich' },            v: { poor: 0.5, normal: 1, rich: 2 } },
  crystal:  { label: 'Crystal',          def: 'normal', choices: { scarce: 'Scarce', normal: 'Normal', abundant: 'Abundant' }, v: { scarce: 0.4, normal: 1, abundant: 2 } },
  home:     { label: 'Home field',       def: 'normal', choices: { small: 'Small', normal: 'Normal', large: 'Large' },        v: { small: 5, normal: 8, large: 12 } },
  centre:   { label: 'Rich centre field', def: 'on',    choices: { on: 'Yes', off: 'No' } },
  startRes: { label: 'Starting ore',     def: 'normal', choices: { low: '50', normal: '150', high: '500', huge: '2000' },     v: { low: 50, normal: 150, high: 500, huge: 2000 } },
  suns:     { label: 'Suns',             def: 'normal', choices: { none: 'None', few: 'Few', normal: 'Normal', many: 'Many' },         v: { none: 0, few: 0.5, normal: 1, many: 2 } },
  details:  { label: 'Dust and debris',  def: 'normal', choices: { none: 'None', normal: 'Normal', many: 'Lots' },                    v: { none: 0, normal: 1, many: 2 } },
  events:   { label: 'Space events',     def: 'normal', choices: { off: 'Off', calm: 'Calm', normal: 'Normal', chaotic: 'Chaotic' } },
};

const PLAYER_COLORS = ['#4aa8ff', '#ff5a4a', '#59d66a', '#f2c53d', '#c06bff', '#ff8ad0', '#3fe0d0', '#ff9a3d'];
const PLAYER_NAMES = ['You', 'Crimson Fleet', 'Verdant Pact', 'Solar Union', 'Violet Order', 'Rose Armada', 'Teal Syndicate', 'Amber Clan'];

const MAX_SUPPLY = 100;
const MAX_QUEUE = 5;
const SUPREME_UNLOCK = 600;     // seconds of play before any supreme unit can be ordered
const FOG_CELL = 100;

/* ------------------------------------------------------------------
   FACTIONS. Each has ONE defining rule:
     grid   - stations must be placed inside a power field
     anchor - stations are ships: built at the Ark, then anchored anywhere
     burrow - stations are grown inside asteroids and consume the worker
   `roles` lets the AI play every faction with the same logic.
------------------------------------------------------------------- */
const FACTIONS = {
  charter: {
    name: 'Meridian Charter', rule: 'grid', hq: 'command', worker: 'miner', startWorkers: 5,
    builds: ['command', 'reactor', 'refinery', 'shipyard', 'lab', 'turret', 'aegis', 'solar'], supplyHint: 'build Power Reactors',
    roles: { supply: 'reactor', yard: 'shipyard', lab: 'lab', turret: 'turret', shield: 'aegis', light: 'fighter', mid: 'frigate', heavy: 'cruiser', supreme: 'sovereign', sun: 'solar' },
    extras: ['lancer', 'warden', 'picket'], spawned: [],
    ai: { mix: { light: 0.3, mid: 0.4, heavy: 0.3 }, waveMult: 1.0 },
    desc: 'Builders. Stations only work inside the power grid, so Reactors chain your base outward. Sturdy ships that Brace into long-range siege lines.',
  },
  caravan: {
    name: 'Driftwake Caravan', rule: 'anchor', hq: 'ark', worker: 'tug', startWorkers: 5,
    builds: [], supplyHint: 'build Haulers',
    roles: { supply: 'hauler', yard: 'foundry', lab: 'chartroom', turret: 'gunraft', shield: 'veil', light: 'skiff', mid: 'cutter', heavy: 'windjammer', supreme: 'leviathan', sun: 'sunsail' },
    extras: ['sower', 'harpooner', 'squall'], spawned: ['driftmine'],
    ai: { mix: { light: 0.45, mid: 0.3, heavy: 0.25 }, waveMult: 0.9 },
    desc: 'Alien nomads who carry entire cities between stars. Build stations at the Ark, fly them anywhere and anchor. Fast, fragile raiders salvage wrecks.',
  },
  marrow: {
    name: 'The Marrow', rule: 'burrow', hq: 'heartrock', worker: 'grub', startWorkers: 5,
    builds: ['bore', 'cradle', 'deepvein', 'spine', 'carapace', 'heartrock', 'sunroot'], supplyHint: 'grow more stations',
    roles: { supply: 'bore', yard: 'cradle', lab: 'deepvein', turret: 'spine', shield: 'carapace', light: 'mite', mid: 'shard', heavy: 'maw', extra: 'fuse', supreme: 'worldeater', sun: 'sunroot' },
    extras: ['brood', 'leech', 'lurk'], spawned: ['larva'],
    ai: { mix: { light: 0.35, mid: 0.35, extra: 0.1, heavy: 0.2 }, waveMult: 1.3 },
    desc: 'A colony with one heartbeat. Grubs burrow into asteroids and grow connected organs. Bores feed on rock and can hurl it at enemies. Overwhelm fleets with swarms and explosive Fuses.',
  },
};

// weapon: 'laser' = instant beam, 'missile' / 'plasma' = homing projectile, 'fuse' = suicide blast
const UNITS = {
  /* ---- Meridian Charter ---- */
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
    buildTime: 18, sight: 420, dmg: 18, range: 230, cooldown: 1.1, weapon: 'missile', shotSpeed: 420, ability: ['brace'],
    desc: 'Mid-range missile ship. Can Brace for extra range.',
  },
  cruiser: {
    name: 'Battlecruiser', key: 'c', cost: { ore: 300, crystal: 150, iridium: 8 }, supply: 4, hp: 560, speed: 78, radius: 23,
    buildTime: 36, sight: 460, dmg: 48, range: 310, cooldown: 1.8, weapon: 'plasma', shotSpeed: 360, splash: 45,
    requires: 'lab', ability: ['brace'],
    desc: 'Heavy capital ship with splash damage. Requires a Research Lab.',
  },
  sovereign: {
    name: 'Sovereign', key: 'v', cost: { ore: 1500, crystal: 900, iridium: 32 }, supply: 10, hp: 6500, speed: 55, radius: 56,
    buildTime: 120, sight: 560, dmg: 170, range: 430, cooldown: 2.4, weapon: 'plasma', shotSpeed: 340, splash: 110,
    requires: 'lab', supreme: true, ability: ['barrage'],
    desc: 'SUPREME UNIT. Dreadnought with a siege cannon and an orbital Barrage. Requires a Research Lab. Cannot be ordered before 10:00.',
  },
  lancer: {
    name: 'Lancer', key: 'n', cost: { ore: 200, crystal: 100 }, supply: 3, hp: 220, speed: 80, radius: 16,
    buildTime: 28, sight: 460, dmg: 60, range: 400, cooldown: 3.2, weapon: 'plasma', shotSpeed: 300, splash: 60, vsStation: 1.5,
    minRange: 150, braceOnly: true, requires: 'lab', ability: ['brace'],
    desc: 'Artillery. Braces by itself to fire slow shells from very far away (+50% to stations). Cannot hit anything close to it. Requires a Research Lab.',
  },
  warden: {
    name: 'Warden', key: 'w', cost: { ore: 110, crystal: 40 }, supply: 2, hp: 160, speed: 135, radius: 12,
    buildTime: 16, sight: 400, support: true, repair: { range: 180, rate: 14 },
    desc: 'Unarmed repair ship. Mends the most damaged ship or station near it.',
  },
  picket: {
    name: 'Picket', key: 'k', cost: { ore: 90, crystal: 20 }, supply: 1, hp: 90, speed: 230, radius: 9,
    buildTime: 12, sight: 680, support: true, mark: { range: 320, mult: 1.25 },
    desc: 'Unarmed scout with huge sight. Enemies near it are marked and take 25% more damage. Reveals hidden units.',
  },
  /* ---- Driftwake Caravan ---- */
  tug: {
    name: 'Tug', key: 't', cost: { ore: 50 }, supply: 1, hp: 55, speed: 125, radius: 10,
    buildTime: 9, sight: 320, carry: 5, mineTime: 2.0, salvage: 2,
    desc: 'Harvests asteroids. Salvages wrecks twice as fast.',
  },
  skiff: {
    name: 'Skiff', key: 'k', cost: { ore: 70 }, supply: 1, hp: 60, speed: 225, radius: 9,
    buildTime: 10, sight: 400, dmg: 5, range: 130, cooldown: 0.45, weapon: 'laser', vsWorker: 2,
    desc: 'Raider. Fires while moving and deals double damage to workers.',
  },
  cutter: {
    name: 'Cutter', key: 'c', cost: { ore: 120, crystal: 25 }, supply: 2, hp: 150, speed: 150, radius: 13,
    buildTime: 17, sight: 420, dmg: 16, range: 220, cooldown: 1.1, weapon: 'missile', shotSpeed: 440,
    desc: 'Fast missile ship.',
  },
  windjammer: {
    name: 'Windjammer', key: 'w', cost: { ore: 280, crystal: 140, iridium: 8 }, supply: 4, hp: 440, speed: 100, radius: 22,
    buildTime: 34, sight: 460, dmg: 40, range: 280, cooldown: 1.7, weapon: 'plasma', shotSpeed: 380, splash: 40,
    requires: 'chartroom',
    desc: 'Quick capital ship. Requires an anchored Chartroom.',
  },
  leviathan: {
    name: 'Leviathan', key: 'l', cost: { ore: 1400, crystal: 850, iridium: 32 }, supply: 10, hp: 6000, speed: 86, radius: 54,
    buildTime: 115, sight: 600, dmg: 15, range: 310, cooldown: 0.4, weapon: 'laser', salvo: 6,
    requires: 'chartroom', supreme: true, ability: ['broadside'],
    desc: 'SUPREME UNIT. Gunship that fires six beams at once, even while moving. Requires a Chartroom. Cannot be ordered before 10:00.',
  },
  sower: {
    name: 'Sower', key: 'o', cost: { ore: 130, crystal: 40 }, supply: 2, hp: 130, speed: 160, radius: 12,
    buildTime: 16, sight: 400, dmg: 5, range: 150, cooldown: 0.6, weapon: 'laser', ability: ['sow'],
    desc: 'Minelayer. Drops hidden Drift Mines that blow up when an enemy comes close.',
  },
  driftmine: {
    name: 'Drift Mine', cost: {}, supply: 0, hp: 25, speed: 0, radius: 6, buildTime: 1, sight: 110,
    dmg: 110, range: 55, cooldown: 99, weapon: 'fuse', blastR: 95, armTime: 0.6, vsStation: 0.3, mine: true, life: 200,
    desc: 'Hidden until an enemy is close. Explodes 0.6 s after one comes near.',
  },
  harpooner: {
    name: 'Harpooner', key: 'h', cost: { ore: 160, crystal: 70 }, supply: 2, hp: 120, speed: 150, radius: 12,
    buildTime: 20, sight: 480, dmg: 75, range: 350, cooldown: 3.0, weapon: 'laser', vsHeavy: 1.6,
    desc: 'Long-range marksman. One heavy shot every 3 s, +60% against capital ships and supreme units.',
  },
  squall: {
    name: 'Squall', key: 'q', cost: { ore: 150, crystal: 90 }, supply: 2, hp: 170, speed: 140, radius: 13,
    buildTime: 20, sight: 440, support: true, ability: ['becalm'], requires: 'chartroom',
    desc: 'Unarmed storm ship. Becalm pins enemy ships in place so raiders can run them down. Requires a Chartroom.',
  },
  /* ---- The Marrow ---- */
  grub: {
    name: 'Grub', key: 'g', cost: { ore: 40 }, supply: 1, hp: 45, speed: 120, radius: 9,
    buildTime: 8, sight: 320, builder: true,
    desc: 'Burrows into an asteroid to grow a station. It is consumed.',
  },
  mite: {
    name: 'Mite pair', key: 'm', cost: { ore: 70 }, supply: 1, hp: 40, speed: 210, radius: 7, count: 2,
    buildTime: 10, sight: 360, dmg: 4, range: 110, cooldown: 0.45, weapon: 'laser',
    desc: 'Two tiny, fast biters per order.',
  },
  shard: {
    name: 'Shard pair', key: 'r', cost: { ore: 140, crystal: 30 }, supply: 1, hp: 100, speed: 135, radius: 10, count: 2,
    buildTime: 16, sight: 400, dmg: 9, range: 210, cooldown: 1.1, weapon: 'missile', shotSpeed: 400,
    desc: 'Two spine-throwers per order.',
  },
  fuse: {
    name: 'Fuse', key: 'f', cost: { ore: 60, crystal: 15 }, supply: 1, hp: 50, speed: 200, radius: 8,
    buildTime: 9, sight: 340, dmg: 70, range: 30, cooldown: 99, weapon: 'fuse', blastR: 85, armTime: 1.0, vsStation: 0.5,
    ability: ['detonate'],
    desc: 'Suicide drone. Arms for 1 second, then blasts everything nearby.',
  },
  maw: {
    name: 'Maw', key: 'w', cost: { ore: 260, crystal: 120, iridium: 8 }, supply: 4, hp: 620, speed: 85, radius: 22,
    buildTime: 32, sight: 420, dmg: 30, range: 150, cooldown: 0.8, weapon: 'laser', requires: 'deepvein',
    desc: 'Short-range brawler with a huge hull. Requires a Deepvein.',
  },
  leech: {
    name: 'Leech', key: 'l', cost: { ore: 110, crystal: 30 }, supply: 2, hp: 200, speed: 170, radius: 11,
    buildTime: 15, sight: 380, dmg: 12, range: 115, cooldown: 0.6, weapon: 'laser', lifesteal: 1,
    desc: 'Fast biter that heals itself for all the damage it deals.',
  },
  lurk: {
    name: 'Lurk', key: 'k', cost: { ore: 150, crystal: 60 }, supply: 2, hp: 180, speed: 120, radius: 12,
    buildTime: 20, sight: 420, dmg: 34, range: 260, cooldown: 1.4, weapon: 'missile', shotSpeed: 460, ambush: 2.5, ability: ['burrow'],
    desc: 'Ambusher. Burrow to become invisible; its first volley from hiding deals 2.5 times the damage.',
  },
  brood: {
    name: 'Broodmother', key: 'b', cost: { ore: 220, crystal: 110 }, supply: 3, hp: 380, speed: 90, radius: 18,
    buildTime: 30, sight: 460, dmg: 8, range: 380, cooldown: 1.5, weapon: 'missile', shotSpeed: 380, requires: 'deepvein',
    spawner: { type: 'larva', every: 5, max: 6, life: 16 },
    desc: 'Living carrier. While fighting it births free short-lived Larvae, up to six at a time. Requires a Deepvein.',
  },
  larva: {
    name: 'Larva', cost: {}, supply: 0, hp: 30, speed: 220, radius: 6, buildTime: 1, sight: 300,
    dmg: 5, range: 90, cooldown: 0.5, weapon: 'laser', temp: true,
    desc: 'Short-lived biter born from a Broodmother.',
  },
  worldeater: {
    name: 'Worldeater', key: 'e', cost: { ore: 1300, crystal: 800, iridium: 32 }, supply: 10, hp: 8500, speed: 50, radius: 58,
    buildTime: 125, sight: 520, dmg: 95, range: 190, cooldown: 0.6, weapon: 'laser', vsStation: 1.5,
    requires: 'deepvein', supreme: true, ability: ['devour'], deathBlast: { r: 230, dmg: 320 },
    desc: 'SUPREME UNIT. A living moon that chews through stations, eats asteroids to heal, and erupts when it dies. Requires a Deepvein. Cannot be ordered before 10:00.',
  },
};

const BUILDINGS = {
  /* ---- Meridian Charter: `field` projects power, `needsField` requires it ---- */
  command: {
    name: 'Command Station', key: 'c', cost: { ore: 400 }, hp: 2600, radius: 48, buildTime: 45, sight: 480,
    produces: ['miner'], dropoff: true, supplyGive: 10, field: 520,
    dmg: 6, range: 300, cooldown: 1.0, weapon: 'laser', lowThreat: true, ability: ['bulkheads'],
    desc: 'Main base. Builds miners, receives cargo, +10 supply, projects a power field.',
  },
  reactor: {
    name: 'Power Reactor', key: 'r', cost: { ore: 100 }, hp: 600, radius: 26, buildTime: 16, sight: 300,
    supplyGive: 8, field: 400, needsField: true, ability: ['overcharge'], raidWeight: 0.7,
    desc: '+8 supply and extends the power field. Two overlapping Reactors reinforce stations.',
  },
  refinery: {
    name: 'Refinery', key: 'f', cost: { ore: 150 }, hp: 900, radius: 32, buildTime: 20, sight: 320,
    dropoff: true, needsField: true,
    desc: 'Cargo drop-off point. Build it next to distant asteroids.',
  },
  shipyard: {
    name: 'Shipyard', key: 'y', cost: { ore: 150 }, hp: 1400, radius: 40, buildTime: 26, sight: 360,
    produces: ['fighter', 'frigate', 'picket', 'warden', 'lancer', 'cruiser', 'sovereign'], needsField: true,
    desc: 'Builds warships.',
  },
  lab: {
    name: 'Research Lab', key: 'l', cost: { ore: 150, crystal: 100 }, hp: 800, radius: 30, buildTime: 30, sight: 320,
    requires: 'shipyard', needsField: true,
    desc: 'Unlocks Battlecruisers. +1.75 RP/s, or +2.5 when linked; the next two labs add 0.25 each, more add nothing. Requires a Shipyard.',
  },
  turret: {
    name: 'Defense Turret', key: 't', cost: { ore: 125 }, hp: 650, radius: 18, buildTime: 16, sight: 380,
    dmg: 16, range: 290, cooldown: 0.6, weapon: 'laser', needsField: true, aims: true,
    desc: 'Static laser defense.',
  },
  aegis: {
    name: 'Aegis Pylon', key: 'e', cost: { ore: 200, crystal: 75 }, hp: 700, radius: 22, buildTime: 28, sight: 320,
    requires: 'shipyard', needsField: true, shield: { radius: 280, hp: 1000, regen: 30, delay: 5, down: 22 },
    desc: 'Projects a shield bubble that absorbs damage to everything of yours inside. It collapses when drained and reboots after 22 s.',
  },
  solar: {
    name: 'Solar Array', key: 'o', cost: { ore: 150 }, hp: 500, radius: 24, buildTime: 25, sight: 320,
    needsSun: true, sunYield: 1,
    desc: 'Sun collector. Must be built close to a sun, with or without a power field. Gives 1 crystal per second, forever.',
  },
  /* ---- Driftwake Caravan: `mobile` stations are trained as ships and anchored ---- */
  ark: {
    name: 'Ark', key: 'r', cost: { ore: 400 }, hp: 2200, radius: 48, buildTime: 45, sight: 480,
    produces: ['tug', 'hauler_p', 'foundry_p', 'chartroom_p', 'gunraft_p', 'veil_p', 'sunsail_p'], dropoff: true, supplyGive: 12,
    dmg: 6, range: 300, cooldown: 1.0, weapon: 'laser', lowThreat: true,
    mobile: { speed: 40, radius: 30 }, ability: ['anchor', 'slipstream'],
    desc: 'Mothership. Builds Tugs and station-ships, receives cargo, +12 supply.',
  },
  hauler: {
    name: 'Hauler', key: 'h', cost: { ore: 125 }, hp: 550, radius: 26, buildTime: 16, sight: 320,
    supplyGive: 8, dropoff: true, raidWeight: 0.6, mobile: { speed: 70, radius: 16 }, ability: ['anchor'],
    desc: '+8 supply and a cargo drop-off you can anchor right beside the rocks.',
  },
  foundry: {
    name: 'Foundry Barge', key: 'f', cost: { ore: 175 }, hp: 1000, radius: 38, buildTime: 26, sight: 360,
    produces: ['skiff', 'cutter', 'sower', 'harpooner', 'squall', 'windjammer', 'leviathan', 'ark_p'], mobile: { speed: 55, radius: 24 }, ability: ['anchor'],
    desc: 'Builds warships while anchored. Can also build a new Ark.',
  },
  chartroom: {
    name: 'Chartroom', key: 'c', cost: { ore: 150, crystal: 100 }, hp: 600, radius: 28, buildTime: 30, sight: 320,
    requires: 'foundry', mobile: { speed: 55, radius: 18 }, ability: ['anchor'],
    desc: 'Unlocks Windjammers while anchored. +1.75 RP/s, or +2.5 when linked; the next two Chartrooms add 0.25 each, more add nothing. Requires a Foundry.',
  },
  gunraft: {
    name: 'Gun Raft', key: 'g', cost: { ore: 125 }, hp: 500, radius: 18, buildTime: 16, sight: 380,
    dmg: 14, range: 270, cooldown: 0.6, weapon: 'laser', aims: true, mobile: { speed: 60, radius: 14 }, ability: ['anchor'],
    desc: 'Mobile turret. Only fires while anchored.',
  },
  veil: {
    name: 'Veil Raft', key: 'e', cost: { ore: 200, crystal: 75 }, hp: 550, radius: 22, buildTime: 28, sight: 320,
    requires: 'foundry', mobile: { speed: 60, radius: 15 }, ability: ['anchor'], shield: { radius: 250, hp: 800, regen: 30, delay: 5, down: 20 },
    desc: 'Mobile shield bubble. Only projects while anchored; collapses when drained and reboots after 20 s.',
  },
  sunsail: {
    name: 'Sunsail', key: 'u', cost: { ore: 150 }, hp: 420, radius: 24, buildTime: 25, sight: 320,
    needsSun: true, sunYield: 1, mobile: { speed: 70, radius: 15 }, ability: ['anchor'],
    desc: 'Sun collector. Anchor it close to a sun for 1 crystal per second, forever.',
  },
  /* ---- The Marrow: `needsHost` stations grow inside an asteroid ---- */
  heartrock: {
    name: 'Heartrock', key: 'h', cost: { ore: 300 }, hp: 2400, radius: 44, buildTime: 45, sight: 480,
    produces: ['grub'], supplyGive: 10, trickle: 1, needsHost: true,
    dmg: 6, range: 300, cooldown: 1.0, weapon: 'laser', lowThreat: true,
    desc: 'Hive core. Hatches Grubs, +10 supply, trickles 1 ore per second.',
  },
  bore: {
    name: 'Bore', key: 'b', cost: {}, hp: 300, radius: 20, buildTime: 12, sight: 300,
    supplyGive: 4, yield: 1.0, needsHost: true, raidWeight: 0.7, ability: ['gorge', 'slingstone'],
    desc: 'Eats its asteroid for 1 resource per second. +4 supply. Free to grow.',
  },
  cradle: {
    name: 'Cradle', key: 'c', cost: { ore: 150 }, hp: 1200, radius: 30, buildTime: 26, sight: 360,
    produces: ['mite', 'shard', 'fuse', 'leech', 'lurk', 'brood', 'maw', 'worldeater'], supplyGive: 4, needsHost: true,
    desc: 'Hatches warships. +4 supply.',
  },
  deepvein: {
    name: 'Deepvein', key: 'd', cost: { ore: 150, crystal: 100 }, hp: 700, radius: 26, buildTime: 30, sight: 320,
    supplyGive: 4, needsHost: true, requires: 'cradle',
    desc: 'Unlocks the Maw. +4 supply and +1.75 RP/s, or +2.5 when linked; the next two Deepveins add 0.25 each, more add nothing. Requires a Cradle.',
  },
  spine: {
    name: 'Spine', key: 'n', cost: { ore: 100 }, hp: 550, radius: 18, buildTime: 16, sight: 380,
    dmg: 20, range: 280, cooldown: 0.9, weapon: 'missile', shotSpeed: 420, supplyGive: 4, needsHost: true, aims: true,
    desc: 'Defensive spine-thrower. +4 supply.',
  },
  carapace: {
    name: 'Carapace', key: 'e', cost: { ore: 180, crystal: 60 }, hp: 650, radius: 22, buildTime: 28, sight: 320,
    supplyGive: 4, needsHost: true, requires: 'cradle', shield: { radius: 260, hp: 900, regen: 35, delay: 5, down: 24 },
    desc: 'Grows a shield shell over nearby stations and ships. It cracks when drained and regrows after 24 s. +4 supply.',
  },
  sunroot: {
    name: 'Sunroot', key: 'u', cost: { ore: 120 }, hp: 450, radius: 20, buildTime: 25, sight: 320,
    supplyGive: 4, needsHost: true, needsSun: true, sunYield: 1,
    desc: 'Sun collector. Grow it in one of the ember rocks circling a sun for 1 crystal per second, forever. It does not eat its rock. +4 supply.',
  },
};

// Each branch has two station blueprints. Use the normal build / train / anchor
// paths so costs, construction, destruction and fog work just like other stations.
const BLUEPRINTS = {
  charter: ['forge','slipway','depot','bastion'],
  caravan: ['market','corsair','tender','tempest'],
  marrow: ['gland','hatchery','mender','thorns']
};
Object.assign(BUILDINGS, {
  forge: {name:'Ore Forge', income:{ore:1.5}, desc:'Refines interstellar dust into 1.5 ore per second while linked.'},
  slipway: {name:'Orbital Slipway', factory:1.35, desc:'Builds Charter warships 35% faster. Ship prerequisites still apply.'},
  depot: {name:'Repair Depot', mend:12, desc:'Repairs the most damaged friendly ship or station within 270 for 12 hull per second.'},
  bastion: {name:'Rail Bastion', dmg:75, range:485, cooldown:2.15, weapon:'plasma', shotSpeed:660, splash:44,
    desc:'Long-range rail artillery. Plasma bursts hit enemies within 44 of impact.'},
  market: {name:'Drift Market', income:{crystal:0.65}, dropoff:true, desc:'A cargo drop-off that generates 0.65 crystal per second while linked.'},
  corsair: {name:'Corsair Dock', factory:1.4, desc:'A mobile dock. Builds Caravan warships 40% faster while anchored.'},
  tender: {name:'Fleet Tender', mend:18, mendKind:'unit', desc:'Repairs the most damaged friendly ship within 270 for 18 hull per second.'},
  tempest: {name:'Storm Battery', dmg:14, range:355, cooldown:0.85, weapon:'laser', salvo:3,
    desc:'Splits a broadside between up to three different targets while anchored.'},
  gland: {name:'Sap Gland', income:{ore:1, crystal:0.35}, desc:'Grows 1 ore and 0.35 crystal per second while linked. Preserves its host rock.'},
  hatchery: {name:'Brood Nest', factory:1.45, desc:'Hatches Marrow warships 45% faster. Heavy creatures still need a Deepvein.'},
  mender: {name:'Mender Sac', mend:22, mendKind:'building', desc:'Regrows the most damaged neighboring station within 270 for 22 hull per second.'},
  thorns: {name:'Thorn Crown', dmg:38, range:390, cooldown:1.25, weapon:'laser', lifesteal:0.4,
    desc:'Drains enemy hull to heal itself for 40% of the damage dealt.'}
});
for (const [f, keys] of Object.entries(BLUEPRINTS)) {
  const F = FACTIONS[f];
  keys.forEach((k,i) => {
    const d = BUILDINGS[k], size = [26,39,25,30][i];
    Object.assign(d, { faction:f, tech:k, key:['i','j','m','z'][i], radius:size, sight:Math.max(360,(d.range||0)+50),
      hp:[650,1250,780,950][i], buildTime:[18,32,22,30][i],
      cost:[{ore:160},{ore:260,crystal:95},{ore:135,crystal:25},{ore:225,crystal:80}][i] });
    if (d.factory) d.produces = BUILDINGS[F.roles.yard].produces.filter(u => !u.endsWith('_p'));
    if (d.dmg) d.aims = true;
    if (F.rule === 'anchor') {
      d.mobile = {speed:60,radius:Math.round(size*.64)};
      d.ability = ['anchor'];
      BUILDINGS.ark.produces.push(k+'_p');
    } else {
      F.builds.push(k);
      if (F.rule === 'grid') d.needsField = true;
      else { d.needsHost = true; d.supplyGive = 4; }
    }
  });
}


// Tag every definition with its faction, and generate the "under way" ship form of each mobile station.
for (const f in FACTIONS) {
  const F = FACTIONS[f], r = F.roles;
  for (const k of [F.hq, r.supply, r.yard, r.lab, r.turret, r.shield, r.sun].concat(F.builds)) BUILDINGS[k].faction = f;
  for (const k of [F.worker, r.light, r.mid, r.heavy, r.extra, r.supreme].concat(F.extras, F.spawned)) if (k) UNITS[k].faction = f;
}
for (const k in BUILDINGS) {
  const b = BUILDINGS[k]; if (!b.mobile) continue;
  b.packsTo = k + '_p';
  UNITS[k + '_p'] = {
    name: b.name + ' (under way)', key: b.key, cost: b.cost, supply: 0, hp: b.hp, speed: b.mobile.speed, radius: b.mobile.radius,
    buildTime: b.buildTime, sight: b.sight, supplyGive: b.supplyGive, requires: b.requires, deploysTo: k,
    ability: b.ability, raidWeight: b.raidWeight, faction: b.faction, desc: b.desc + ' Press D to anchor.',
  };
}

/* Active abilities. `cd` is the cooldown, `target: true` means "then click a point". */
const ABILITIES = {
  brace:      { name: 'Brace', key: 'b', switchTime: 2, rangeMult: 1.35, taken: 0.75,
                tip: 'Toggle. Braced: +35% range, -25% damage taken, cannot move. Takes 2 s to switch.' },
  overcharge: { name: 'Overcharge', key: 'o', cd: 90, cost: { crystal: 25 }, dur: 20, dark: 15, rate: 1.5,
                tip: '20 s: stations in this field build and fire 50% faster. Then the Reactor goes dark for 15 s.' },
  bulkheads:  { name: 'Bulkheads', key: 'g', cd: 120, cost: { crystal: 50 }, dur: 8, radius: 900,
                tip: '8 s: your stations within 900 take half damage.' },
  anchor:     { name: 'Anchor', key: 'd', anchorTime: 5, weighTime: 7, taken: 1.5,
                tip: 'Toggle. Anchor here (5 s) to start working, or weigh anchor (7 s) to move. Vulnerable while switching.' },
  slipstream: { name: 'Slipstream', key: 'v', cd: 75, dur: 6, radius: 650, speed: 1.6,
                tip: '6 s: your ships within 650 move 60% faster, weapons offline. An escape tool.' },
  gorge:      { name: 'Gorge', key: 'g', cd: 60, dur: 15, mult: 3, taken: 2,
                tip: '15 s: triple yield, but the Bore takes double damage.' },
  slingstone: { name: 'Slingstone', key: 'l', cost: { crystal: 50 }, range: 1800, windup: 2.5, speed: 160, radius: 130, dmg: 260, vsStation: 1.5, target: true,
                tip: 'Hurl this Bore and its rock at a point (range 1800). 260 area damage, +50% to stations. Free from an empty Husk.' },
  barrage:    { name: 'Barrage', key: 'r', cd: 45, range: 700, count: 9, spread: 190, radius: 80, dmg: 150, vsStation: 1.5, target: true,
                tip: 'Then click a point within 700: nine shells rain on the area over 3 seconds. 150 damage each, +50% to stations.' },
  broadside:  { name: 'Broadside', key: 'b', cd: 40, dur: 7, rate: 3,
                tip: '7 s: all guns fire three times as fast.' },
  devour:     { name: 'Devour', key: 'e', cd: 25, range: 260, heal: 1200,
                tip: 'Eat the nearest free asteroid within 260 to restore 1200 hull.' },
  detonate:   { name: 'Detonate', key: 't', tip: 'Arm now: explodes after 1 second.' },
  sow:        { name: 'Sow mine', key: 'e', cd: 14,
                tip: 'Drop a hidden Drift Mine here. It lasts 200 s and explodes when an enemy comes close.' },
  becalm:     { name: 'Becalm', key: 'c', cd: 35, range: 520, radius: 180, dur: 6, slow: 0.25, target: true,
                tip: 'Then click a point within 520: enemy ships there move at a quarter speed for 6 s.' },
  burrow:     { name: 'Burrow', key: 'u', switchTime: 1.5,
                tip: 'Toggle. Burrowed: invisible until an enemy is very close, cannot move, first volley deals 2.5 times damage.' },
};

const ASTEROIDS = {
  basalt: {name:'Basalt outcrop',radius:34,hp:136,amount:0,color:'#8494aa',
    desc:'Barren terrain. Attack to clear a route or use a Grub to grow a permanent station.'},
  iridium: { name:'Iridium Vein', radius:26, amount:112, color:'#b6ff79',
    load:2, mineTime:3, boreRate:.25, desc:'Rare metal for heavy and supreme units.' },
  ore:     { name: 'Ore Asteroid',     radius: 24, amount: 1500, color: '#8d7b68' },
  crystal: { name: 'Crystal Asteroid', radius: 20, amount: 1000, color: '#52d9ff' },
  wreck:   { name: 'Wreckage',         radius: 12, amount: 0,    color: '#9aa3ad', gives: 'ore' },
  hulk:    { name: 'Derelict Hulk',    radius: 38, amount: 900,  color: '#aab4c0', gives: 'ore' },
};
const WRECK_VALUE = 0.3, WRECK_LIFE = 150;
/* Map features.
     SUN   - a star in neutral space. Sun collectors placed between its corona and `ring` give crystal forever
             (at most `slots` collectors per sun, all players together). Ships inside the corona burn.
     CLOUD - a dust cloud: ships inside take `cover` times the normal damage.
     HIDE  - how close an enemy must come to see a Drift Mine or a burrowed Lurk. */
const SUN = { radius: 150, corona: 185, ring: 440, slots: 4, burn: 14, embers: 5 };
const CLOUD = { cover: 0.7 };
const HIDE = { reveal: 130, shown: 2.5 };
const UNLOAD_TIME = 0.8;      // seconds a harvester spends docked at a drop-off

/* ------------------------------------------------------------------
   SPACE EVENTS. Every event is announced `warn` seconds ahead and drawn
   on the map and minimap for all players. `hazard` events never come
   within 900 px of a start position.
------------------------------------------------------------------- */
const EVENT_RATES = {
  calm:    { first: 360, gap: [200, 280], hazardsFrom: 480, holeFrom: 720, holeGap: 99999, overlap: false },
  normal:  { first: 240, gap: [120, 170], hazardsFrom: 360, holeFrom: 480, holeGap: 300,   overlap: false },
  chaotic: { first: 150, gap: [60, 90],   hazardsFrom: 240, holeFrom: 300, holeGap: 150,   overlap: true },
};
const EVENTS = {
  blackhole: { name: 'Black hole',      hazard: true,  color: '#ff5a4a', weight: 2, warn: 45, speed: 34, pull: 560, pullSpeed: 100, capture: 320, orbit: 110, core: 70, burnR: 150, burn: 30, swallowBelow: 300,
               msg: 'Singularity detected: a black hole will cross the marked path' },
  comet:     { name: 'Comet',           hazard: false, color: '#52d9ff', weight: 3, warn: 30, speed: 140, every: 400, amount: 350, cool: 8, bonus: 75,
               msg: 'Comet inbound: crystals cool in 8s then yield double for 75s' },
  flare:     { name: 'Solar pulse',     hazard: true,  color: '#f2c53d', weight: 3, warn: 18, period: 8, pulses: 3, radius: 620, growth: .95,
               msg: 'Solar pulse incoming · move ships outside the dashed ring' },
  wormhole:  { name: 'Wormhole',        hazard: false, color: '#c06bff', weight: 2, warn: 40, dur: 150, mouth: 60, trigger: 60, lock: 6, offline: 2,
               msg: 'A wormhole pair is forming: a shortcut across the map' },
  meteors:   { name: 'Meteor shower',   hazard: true,  color: '#f2c53d', weight: 3, warn: 25, dur: 20, rate: 2.5, halfLen: 800, halfWid: 250, blastR: 70, fuse: 1.2, dmg: 60, vsStation: 0.5, leave: 400,
               msg: 'Meteor shower incoming on the marked band' },
  hulk:      { name: 'Derelict hulk',   hazard: false, color: '#aab4c0', weight: 2, warn: 30, radius: 180, hold: 15,
               msg: 'Derelict hulk · hold within 180 for 15s to claim +5% weapon damage' },
  surge:     { name: 'Resonance surge', hazard: false, color: '#78ffdc', weight: 3, warn: 45, dur: 120, radius: 420,
               msg: 'An asteroid field is starting to resonate: double yield there soon' },
};

/* ------------------------------------------------------------------
   LIGHTING and camera. Change these to restyle the whole scene.
------------------------------------------------------------------- */
const LIGHTING = {
  background: '#03050b',
  exposure: 0.83, shadows: true, bloomStrength: 0.36, bloomRadius: 0.23, bloomThreshold: 1.41,                       // overall brightness
  skyColor: '#9fb6ff', groundColor: '#1a1026', ambient: .76,     // soft fill light from above / below
  sunColor: '#ffe4bd', sun: 2.07, sunDir: [-1, .83, .33],          // the main star: colour, strength, direction (x, up, z)
  rimColor: '#8ccfff', rim: 1.34,                                   // cool back light that outlines hulls
  explosionColor: '#ffb060', explosionLight: 2.2,                   // flash cast on nearby ships by explosions
  shieldOpacity: 0.11,
  nebula: 0.11,                                                     // strength of the nebulae and colour washes in the backdrop
  sunGlow: 1.1,                                                     // light a map sun casts on ships near it
  borderColor: '#2b5a8a',
  fov: 40, camDistance: 1140, camTilt: 0.97,                         // camera: field of view, distance at zoom 1, tilt in radians (1.57 = straight down)
};

/* ------------------------------------------------------------------
   GRAPHICS QUALITY presets (Settings > Display > Graphics quality).
   Looks and speed only: the simulation never reads this table.
   "Auto" starts from `QUALITY_AUTO.start` and lowers the render scale by
   itself while the frame rate is below target (see render.js).
     scale        share of the window resolution the 3D scene is drawn at
     maxW, maxH   the 3D scene is never drawn larger than this
     msaa         anti-aliasing samples (0 = off)
     bloom        glow around bright things; bloomScale = its size compared
                  with the scene, bloomMips = how many blur steps (3 to 5)
     shadows      shadow map size (0 = no shadows); shadowSoft = soft edges;
                  shadowEvery = redraw the shadows every n-th game tick
     lights       [explosion flashes, event lights, sun lights] lit at once
     sky          0 = planet and gas only, 1 = + deep-sky objects and fog haze
     stars        share of the background stars that are drawn
     fx           0 = no wakes / station lights / rock sparkles, 1 = short
                  wakes; below 2 the weapon rays and missile trails are drawn
                  in fewer steps; 2 and 3 = everything
     maxFx        most hit / spark / beam effects drawn per frame
     links        'low' = plain station links, 'high' = full detail (read by conduits.js)
     aniso        texture sharpness at a slant
     overlayDpr   most device pixels per CSS pixel for rings, bars and beams
     occlusion, heat, shafts, temporal   contact shadows, engine/explosion heat haze, sun light
                  shafts and temporal anti-aliasing (js/optics.js, HDR pipeline only)
     detail       hull surface detail tier 0-3 (js/surfaces.js)
------------------------------------------------------------------- */
const QUALITY = {
  low:    { label: 'Low',    scale: 0.6, maxW: 1920, maxH: 1200, msaa: 0, bloom: false, bloomScale: 0.5, bloomMips: 3, shadows: 0,    shadowSoft: false, shadowEvery: 2, lights: [2, 1, 1], sky: 0, stars: 0.5, fx: 0, maxFx: 60,  links: 'low',  aniso: 1,  overlayDpr: 1,   occlusion: false, heat: false, shafts: false, temporal: false, detail: 0 },
  medium: { label: 'Medium', scale: 0.8, maxW: 1920, maxH: 1200, msaa: 2, bloom: true,  bloomScale: 0.5, bloomMips: 3, shadows: 1024, shadowSoft: false, shadowEvery: 2, lights: [4, 2, 2], sky: 1, stars: 1,   fx: 1, maxFx: 160, links: 'high', aniso: 4,  overlayDpr: 1.5, occlusion: false, heat: true,  shafts: false, temporal: false, detail: 1 },
  high:   { label: 'High',   scale: 1,   maxW: 1920, maxH: 1200, msaa: 4, bloom: true,  bloomScale: 1,   bloomMips: 5, shadows: 2048, shadowSoft: true,  shadowEvery: 1, lights: [6, 3, 2], sky: 1, stars: 1,   fx: 2, maxFx: 400, links: 'high', aniso: 8,  overlayDpr: 1.5, occlusion: true,  heat: true,  shafts: true,  temporal: false, detail: 2 },
  ultra:  { label: 'Ultra',  scale: 1,   maxW: 2560, maxH: 1440, msaa: 4, bloom: true,  bloomScale: 1,   bloomMips: 5, shadows: 4096, shadowSoft: true,  shadowEvery: 1, lights: [8, 6, 3], sky: 1, stars: 1,   fx: 3, maxFx: 999, links: 'high', aniso: 16, overlayDpr: 2,   occlusion: true,  heat: true,  shafts: true,  temporal: true,  detail: 3 },
};
// Auto: where it starts, how far the render scale may drop (share of the window), and how patient it is (seconds).
const QUALITY_AUTO = { start: 'medium', software: 'low', floor: 0.6, step: 0.1, rise: 0.05, slowFor: 2, calmFor: 4, dropAfter: 6 };

/* ------------------------------------------------------------------
   STATION LINKS: the look of the conduits between stations (js/conduits.js).
   The link rules (range, bonuses) live in research.js; this is looks only.
   Sizes are world units (a turret is 36 across); times are seconds.
     grow, lock   a new link reaches across in `grow`, then both sockets flash for `lock`
     flicker, retract   a broken link flickers, then pulls back into its sockets
     edge         where a link leaves a station, as a share of its radius
     width        radius of the tube / cable / vein; socket = radius of the end fitting
     lit          colour of the glowing parts, mixed with the player's colour by `owner`
     glow         brightness of the glowing parts (above about 1.4 they bloom slightly)
     flow, every  speed and spacing of the light running toward the headquarters
------------------------------------------------------------------- */
const LINKS = {
  grow: 0.65, lock: 0.35, flicker: 0.2, retract: 0.45, owner: 0.6,
  charter: { edge: .9,  height: -1, width: .9,  socket: 2.3, clamp: 1.3, metal: '#8297ad', shade: '#455976', trim: '#bacbe1', lit: '#58caff', glow: 1.6, flow: 60, every: 48 },
  caravan: { edge: .86, height: 1,  width: .42, socket: 1.2, sag: 5, sway: 1.2, metal: '#9bc4cb', shade: '#4b6a72', trim: '#ffdfa2', lit: '#45efd9', glow: 1.8, flow: 35, every: 30 },
  marrow:  { edge: .78, height: 0,  width: 1.2, socket: 2.6, grow: 0.85, metal: '#73101e', shade: '#2a0510', trim: '#b55a36', lit: '#ff2a3a', glow: 1, flow: 0, every: 1 },
};

/* ------------------------------------------------------------------
   ART HOOK: to replace a placeholder with a real 3D model, add an entry
   here, e.g.  fighter: 'assets/models/fighter.glb'
   Models must face +X with Y up and fit inside a sphere of radius 1;
   they are scaled to the entity radius (times MODEL_SCALE, below).
   Keys: any unit / station type, 'wreck', 'hulk', and six rock variants
   each: 'ore_1'..'ore_6', 'crystal_1'..'crystal_6'. See ASSET_REQUESTS.md.
   (Loading files needs the page served over http, e.g. GitHub Pages or
   "python3 -m http.server"; opening index.html directly shows placeholders.)
------------------------------------------------------------------- */
const MODEL_FILES = {
  ...Object.fromEntries(['iridium',...Object.values(BLUEPRINTS).flat(),...BLUEPRINTS.caravan.map(k=>k+'_p')]
    .map(k=>[k,'assets/models/'+k+'.glb'])),
  aegis: 'assets/models/aegis.glb',
  ark: 'assets/models/ark.glb',
  ark_p: 'assets/models/ark_p.glb',
  bore: 'assets/models/bore.glb',
  brood: 'assets/models/brood.glb',
  carapace: 'assets/models/carapace.glb',
  chartroom: 'assets/models/chartroom.glb',
  chartroom_p: 'assets/models/chartroom_p.glb',
  command: 'assets/models/command.glb',
  cradle: 'assets/models/cradle.glb',
  cruiser: 'assets/models/cruiser.glb',
  crystal_1: 'assets/models/crystal_1.glb',
  crystal_2: 'assets/models/crystal_2.glb',
  crystal_3: 'assets/models/crystal_3.glb',
  crystal_4: 'assets/models/crystal_4.glb',
  crystal_5: 'assets/models/crystal_5.glb',
  crystal_6: 'assets/models/crystal_6.glb',
  cutter: 'assets/models/cutter.glb',
  deepvein: 'assets/models/deepvein.glb',
  driftmine: 'assets/models/driftmine.glb',
  fighter: 'assets/models/fighter.glb',
  foundry: 'assets/models/foundry.glb',
  foundry_p: 'assets/models/foundry_p.glb',
  frigate: 'assets/models/frigate.glb',
  fuse: 'assets/models/fuse.glb',
  grub: 'assets/models/grub.glb',
  gunraft: 'assets/models/gunraft.glb',
  gunraft_p: 'assets/models/gunraft_p.glb',
  harpooner: 'assets/models/harpooner.glb',
  hauler: 'assets/models/hauler.glb',
  hauler_p: 'assets/models/hauler_p.glb',
  heartrock: 'assets/models/heartrock.glb',
  hulk: 'assets/models/hulk.glb',
  lab: 'assets/models/lab.glb',
  lancer: 'assets/models/lancer.glb',
  larva: 'assets/models/larva.glb',
  leech: 'assets/models/leech.glb',
  leviathan: 'assets/models/leviathan.glb',
  lurk: 'assets/models/lurk.glb',
  maw: 'assets/models/maw.glb',
  miner: 'assets/models/miner.glb',
  mite: 'assets/models/mite.glb',
  ore_1: 'assets/models/ore_1.glb',
  ore_2: 'assets/models/ore_2.glb',
  ore_3: 'assets/models/ore_3.glb',
  ore_4: 'assets/models/ore_4.glb',
  ore_5: 'assets/models/ore_5.glb',
  ore_6: 'assets/models/ore_6.glb',
  picket: 'assets/models/picket.glb',
  reactor: 'assets/models/reactor.glb',
  refinery: 'assets/models/refinery.glb',
  shard: 'assets/models/shard.glb',
  shipyard: 'assets/models/shipyard.glb',
  skiff: 'assets/models/skiff.glb',
  solar: 'assets/models/solar.glb',
  sovereign: 'assets/models/sovereign.glb',
  sower: 'assets/models/sower.glb',
  spine: 'assets/models/spine.glb',
  squall: 'assets/models/squall.glb',
  sunroot: 'assets/models/sunroot.glb',
  sunsail: 'assets/models/sunsail.glb',
  sunsail_p: 'assets/models/sunsail_p.glb',
  tug: 'assets/models/tug.glb',
  turret: 'assets/models/turret.glb',
  veil: 'assets/models/veil.glb',
  veil_p: 'assets/models/veil_p.glb',
  warden: 'assets/models/warden.glb',
  windjammer: 'assets/models/windjammer.glb',
  worldeater: 'assets/models/worldeater.glb',
  wreck: 'assets/models/wreck.glb',
};

/* ------------------------------------------------------------------
   Looks only: how much bigger than the game radius a loaded model is
   drawn. Model files fit inside a sphere of radius 1, but the built-in
   placeholders are longer than their radius, so files drawn at 1.0 look
   small next to the selection ring. `unit` and `building` are the
   defaults; a type listed by name overrides them. Stations are capped so
   they never reach further than their placeholder or footprint did.
   The simulation never reads this table.
------------------------------------------------------------------- */
const MODEL_SCALE = {
  unit: 1.6, building: 1.25,
  // ships that differ from the default by more than a tenth
  miner: 1.15, fighter: 1.25, cruiser: 1.8, lancer: 1.85,
  tug: 1.25, windjammer: 1.95, sower: 1.9, harpooner: 1.95,
  grub: 1.3, mite: 1.25, fuse: 1.25, lurk: 1.15, larva: 1.35, worldeater: 1.3,
  ark_p: 2, hauler_p: 1.95, foundry_p: 1.85, chartroom_p: 1.95, gunraft_p: 1.8, veil_p: 2.15, sunsail_p: 1.95,
  market_p: 1.9, corsair_p: 1.9, tender_p: 1.9, tempest_p: 1.9, driftmine: 1.4,
  // stations
  aegis: 1.45, solar: 1.4, ark: 1.2, gunraft: 1.45, sunsail: 1.1, bore: 1.41, spine: 1.45, sunroot: 1.45,
  command: 1.15, chartroom: 1.2, veil: 1.15, heartrock: 1.38, cradle: 1.42, carapace: 1.36, deepvein: 1.39, hatchery: 1.36,
  // rocks and wrecks (anything not listed is drawn at 1)
  ore: 1.25, crystal: 1.35, hulk: 1.2,
};
