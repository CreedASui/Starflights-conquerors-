# Starflight Conquerors

A 3D real-time strategy game set in space. Mine asteroids, build a base, raise a fleet and wipe out the rival factions,
while black holes, comets and solar pulses rearrange the map around you.

## Iridium and capital ships

Click the lime Iridium counter to cycle through known free veins while keeping your selection. Right-click a vein with a Charter Miner Drone or Caravan Tug to haul 2 Ir per trip. Marrow Grubs grow into Bores and extract 0.25 Ir per second. A starting deposit holds 64 Ir. Scout for richer veins to sustain a large fleet.

Battlecruisers, Windjammers and Maws cost 8 Ir each. Sovereigns, Leviathans and Worldeaters cost 32 Ir each and cannot be ordered before 10:00 of play. Cancel a queued ship to recover its resources.

Move the cursor toward the top, bottom or sides of the game window to pan. The closer you get to the edge, the faster the camera travels.

## Running the game

**Desktop app (the real game).** Download the latest `Starflight Conquerors Setup` installer from this repository's
Releases page and run it once. The app opens in its own window with all models, textures and effects, needs no browser
and no web server, and **updates itself**: on launch it checks GitHub for a newer release, downloads it in the
background and offers to restart (or installs it when you close the game). The desktop game opens in fullscreen. Press F11 or use Settings to switch modes. The web version requests fullscreen on the first Play skirmish click.

A new release is built and published automatically on every push (`.github/workflows/release.yml`).

For development: `npm install`, then `npm start` runs the app from this folder; `npm run dist` builds the Windows installer
into `dist/`. The app shell is `desktop/main.js`.

Opening `index.html` directly in a browser still works for a quick look, but browsers do not let a page opened from disk
read other files, so it shows the simple built-in models instead of the delivered art.

The game needs WebGL; if it is unavailable the menu says so instead of loading.
The art work order, with what each file is and where it plugs in, is in [ASSET_REQUESTS.md](ASSET_REQUESTS.md).

## Playing

Choose **Play skirmish** to pick a faction, map size, rivals and difficulty. Open **Map settings** to change the layout or seed, then **Launch skirmish**.

Open **Settings** on the home screen or from the in-game **Menu** to change graphics quality, render resolution, bloom, the frame rate limit, motion, edge scrolling, camera speed, menu music and effects volume. Graphics quality **Auto** (the default) picks a preset for your graphics card and lowers the render resolution by itself when the frame rate drops; **Low**, **Medium**, **High** and **Ultra** are fixed. Changes apply at once, even mid-match. **F3** (or *Show frame rate*) shows frames per second, the time one frame takes and the height the 3D scene is drawn at, next to the clock. If the game is running without a graphics card (an old or broken driver), the menu says so. A short loading screen covers the start of every skirmish while the map is built. Zoom toward ships, mining operations, stars and rifts to hear their individual sounds. The original menu track *Outer Meridian* starts after interaction if the browser blocks autoplay. Preferences are stored locally when storage is available. Fullscreen is available on supported displays. Opening the in-game menu pauses the match until you resume.
**Image quality** — Display offers **125% · Fine**, which renders 25% more pixels on each axis than the preset’s standard scale. This can cost about 56% more pixels per frame. The preset, hardware limits and Auto adjustments still apply. Effects includes **Sharpness** (65% by default). Set it to zero to disable sharpening. The HUD stays at its own resolution. High and Ultra use stronger filtering on angled hull surfaces where supported.

**Close-up detail** — Select High or Ultra and zoom in on a ship or headquarters. Meridian pistons recoil, Caravan panels float around a crystal core, and Marrow ribs flex over translucent membranes. Damaged panels break away to expose the structure beneath. Repairs restore them. Reduced motion suppresses flying fragments and moving sparks. The orbiting binary and layered nebulae in the background are decorative.

**Ultra** adds horizon-based ambient occlusion and short screen-space reflections on nearby surfaces with the HDR renderer. Close-ups refine the loaded hull meshes. The triangle budgets for painted surfaces are 15,000 for workers, 25,000 for light ships, 60,000 for medium ships, 100,000 for heavy ships and regular stations, 150,000 for headquarters and 200,000 for supreme ships. These are ceilings. Actual counts depend on the source mesh and zoom. Refined surfaces share a budget of 650,000 triangles per frame. Moving attachments and the base meshes of unrefined ships are counted separately.

You win when every rival is out, and lose when you are. A player is out with no stations left, or once nothing they own can build, train or fight any more: a spent Bore husk, a lone Solar Array, Gun Raft or Hauler with no warships does not keep anyone in the match, but a packed Ark or Foundry under way, or stations with a fleet still flying, does.
A Command Station or Ark whose owner has lost every harvester, has none on order and cannot afford one hands out one free harvester. Over the supply cap you can still order station-ships (they cost no supply) and, if you have none left, one worker.

| Input | Action |
| --- | --- |
| Left click / drag | Select (double-click: all of that type on screen, Shift: add) |
| Right click | Move, attack, harvest an asteroid, or set a rally point |
| A, S | Attack-move, stop |
| Letter on a button | Hotkey for that build, train or ability command |
| Arrows, screen edge, minimap | Scroll the camera |
| Mouse wheel | Zoom |
| Space | Jump to your main base |
| Ctrl+1-9 / 1-9 | Save / recall a control group |
| Tab | Open the tech tree. Esc returns to play |
| F4 | Follow a selected ship with the battle camera. Esc restores the previous view |
| P, Esc | P pauses. Esc cancels the current command, clears selection or opens the pause menu. |
| F2 | Operations, including station upgrades under Orders |
| F3 | Show or hide the frame rate |

## Research and connected bases

Armed ships fire at nearby visible enemies while moving without chasing. Artillery needs to brace and Fuses need an attack order.

Open **Research** or press **Tab**. The simulation pauses while you inspect the tree. Choose a station and unlock its blueprint with research points (RP). You still need ore and sometimes crystal to construct it. Research lasts for this match, even if you lose a lab.

* Only active labs generate points. Your best Research Lab, Chartroom or Deepvein earns 1.75 RP/s, rising to 2.5 when linked. The next two each add 0.25 RP/s.

* Friendly stations within 360 automatically connect and produce units 10% faster. Power failures, packing up and destruction can sever links. The Charter still needs power fields.
* Unlock either first station for 150 RP, then its successor for 350 RP. Completing both paths opens a 700 RP network upgrade that raises the linked production bonus to 25%. Infrastructure costs 1700 RP. Fleet systems costs another 1480 RP. Research income stops when all ten technologies are unlocked.
* The income stations (Ore Forge, Drift Market, Sap Gland) are limited to one per headquarters you own (Command Station, Ark, Heartrock), counting ones on order. If you lose a headquarters the extra stations stay, but only the oldest linked ones, one per remaining headquarters, pay out.

| Faction | Industry | Defense | How to build |
| --- | --- | --- | --- |
| Meridian Charter | Ore Forge → Orbital Slipway | Repair Depot → Rail Bastion | Order a Miner Drone to build inside your power field |
| Driftwake Caravan | Drift Market → Corsair Dock | Fleet Tender → Storm Battery | Train at an anchored Ark, fly to the site, then press D |
| The Marrow | Sap Gland → Brood Nest | Mender Sac → Thorn Crown | Send a Grub to grow inside a free asteroid |

### Fleet systems

Press **Tab → Fleet systems**. You can invest in either path from the start. Both use the same RP as Infrastructure.

| Path | First upgrade · 180 RP | Second upgrade · 320 RP |
| --- | --- | --- |
| Shields | Rapid reboot shortens shield downtime by 30% | Energy recovery turns 5% of absorbed damage into crystal, capped at 3 per second per generator |
| Ship systems | Damage control halves gun and engine outage times | Flight deck crews adds two fighters per carrier and cuts rearming from 18 seconds to 12 |

Finish both paths to unlock your faction doctrine for 480 RP. **Reserve capacitors** lets Charter generators restore 50% charge and overcharge for 18 seconds. **Slipstream relays** lets Caravan fleets jump 1250 units every 40 seconds. **Living armor** heals permanent Marrow warships for 0.6% of maximum hull per second after six seconds out of combat.

## Station tiers and fleet behavior

Select a permanent station and open **F2 → Orders**. Tier upgrades share the project slot with megastructures. They pause without power, can be canceled for a full refund, and leave the production queue running. A packed Caravan retains its tier when it anchors again.

| Upgrade | Cost | Time | Total bonus over Tier I |
| --- | --- | --- | --- |
| II | 180 ore, 60 crystal | 32 s | +25% hull, +12% assembly and standard weapon rate |
| III | 370 ore, 150 crystal, 4 iridium | 55 s | +50% hull, +24% assembly and standard weapon rate |

Each step adds 30 range and 6 recharge per second to shield generators. A link between two upgraded stations intercepts an enemy missile, then both ends recharge for two seconds. Tier III needs a link to begin. While linked it repairs one stationary ship within 125 at 24 hull per second and deploys two temporary defenders during raids. They last 18 seconds, use no supply and recharge in 48 seconds.

* Meridian arcs electricity between up to three enemies and launches interceptor drones.
* Caravan cloaks silent ships. Its top tier also slows approaching ships and projects decoy Cutters.
* Marrow eats wreckage to mend its hull and attacks with corrosive spores. Brood hearts spawn Mites and can move nearby ships to another online Brood heart through Orders.

Moving light combat ships can break a missile lock once every 12 seconds if there is room to dodge. Larger ships track targets with deck weapons. Damage strips armor panels, and repairs restore them.

### Fleet command

* Use **F2 → Orders** to rotate a formation and adjust spacing before the next move order. Capital ships within 220 of an online shipyard can fit a shield lance, siege artillery, jammer or boarding bay. To capture a regular warship, keep it unshielded at 35% hull or less and remain within 160 for four seconds.
* Finish the Infrastructure network upgrade and select a shipyard under **F2 → Projects** to build a carrier. It reserves eight supply. Its fighters launch automatically and can be recalled under Orders.
* The Charter can build a planetary railgun or fortress shield network. Caravan stations can create singularities, distort time or cloak fleets. Marrow can grow a living planet, Hive Leviathan, evolution chamber or infestation.
* Use **F2** to locate a forecast. Watch for ion storms, supernovas, fractures, eclipses, rogue planets, neutron star collisions and ancient fleets.

## Factions

Each faction builds its base in a different way.

### Meridian Charter: the power grid

Stations only work inside the power field of a Command Station or Power Reactor, so the base grows outward as a chain of Reactors.
Stations covered by two fields are reinforced. Kill a Reactor and everything it powered goes dark.

- Ships: Miner Drone, Interceptor, Frigate, Battlecruiser.
- **Brace** (Frigate, Battlecruiser): lock in place for more range and less damage taken. A move, attack-move or attack order given after bracing packs it up again; a ship that braced while under its order holds there.
- **Overcharge** (Reactor): stations in the field work 50% faster for 20 s, then the Reactor goes dark for 15 s.
- **Bulkheads** (Command Station): nearby stations take half damage for 8 s.
- Specialists: **Lancer** (artillery that braces by itself and shells from very far away, but cannot hit anything close), **Warden** (unarmed repair ship), **Picket** (unarmed scout: enemies near it take 25% more damage, and it reveals hidden units).
- Shield: **Aegis Pylon**. Supreme unit: **Sovereign**, a dreadnought with a siege cannon and an orbital **Barrage**.

### Driftwake Caravan: a base that flies

Every station is a ship. Build it at the Ark, fly it anywhere and **Anchor** it to start working; weigh anchor to move the whole base.
Haulers anchor right beside the rocks, and Tugs salvage wrecks twice as fast.

- Ships: Tug, Skiff (fires while moving, double damage to workers), Cutter, Windjammer.
- **Slipstream** (Ark): nearby ships move 60% faster for 6 s with weapons offline. An escape tool.
- Specialists: **Sower** (lays hidden Drift Mines), **Harpooner** (long-range marksman, +60% against capital ships and supreme units), **Squall** (unarmed; **Becalm** slows enemy ships in an area to a quarter speed).
- Shield: **Veil Raft** (works only while anchored). Supreme unit: **Leviathan**, six beams at once, with a **Broadside** that triples its fire rate.

### The Marrow: a hive inside the rocks

Grubs burrow into asteroids and grow into stations; the Grub is consumed. Bores eat their own asteroid for income, with no harvesters at all.

- Swarm: Mite pairs, Shard pairs, the Maw, and the **Fuse**, a suicide drone that arms and explodes.
- **Gorge** (Bore): triple yield for 15 s, but it takes double damage.
- **Slingstone** (Bore): hurl the Bore and its rock across the map as an area bomb.
- Specialists: **Leech** (heals itself for the damage it deals), **Lurk** (**Burrow** to turn invisible; its first volley from hiding deals 2.5 times the damage), **Broodmother** (births free, short-lived Larvae while it fights).
- Shield: **Carapace**. Supreme unit: **Worldeater**, a living moon that chews through stations, **Devours** asteroids (not iridium veins) to heal and erupts when it dies.

## Shields and supreme units

- A generator protects friendly ships and stations in its bubble. A shield lance bypasses 40% of that protection. Under **F2 → Orders**, aim a 120° sector toward incoming fire to reduce shield damage from that direction by 48%. Other angles take 19% more. You can also share charge with nearby linked generators or spend 65 crystal to overcharge.
  By default a drained shield stays down for 20 to 24 seconds, then reboots at half strength and recharges.
  A shield that is not being hit recharges after 5 seconds.
- Each faction has one supreme unit. It costs 1300 to 1500 ore, 800 to 900 crystal and 32 iridium, takes 10 supply and two minutes to build,
  cannot be ordered before 10:00 of play, and can break a defended base on its own.

## Suns, dust and debris

**Barren fields** adds irregular clusters of blue-grey basalt with passages between them. Choose Off, Sparse, Normal or Dense in map setup. Right-click a free outcrop with armed ships or use attack-move directly on it to open a route. Ships ignore basalt when choosing targets automatically. Destroying it gives no resources or experience.

As Marrow, select a Grub, choose a permanent station and click a free outcrop. This preserves mineral deposits for Bores. An occupied outcrop is protected until the station falls.

- **Suns** sit in neutral space. A sun collector built in the band around a sun gives 1 crystal per second forever.
  Each sun has room for four collectors, shared by all players, so suns are worth fighting over. Ships inside the corona burn.
  - Meridian Charter: **Solar Array** (built by a Miner Drone, needs no power field).
  - Driftwake Caravan: **Sunsail** (built at the Ark, flown to the sun and anchored).
  - The Marrow: **Sunroot** (grown by a Grub in one of the ember rocks that circle every sun; it does not eat the rock).
- **Dust clouds**: ships inside take 30% less damage.
- **Debris fields**: neutral wreckage that harvesters can salvage for ore.
- Hidden units (Drift Mines, burrowed Lurks) are only seen from very close, or by a Picket.

The map seed determines the distant scenery, including spiral galaxies, supernova filaments, planetary nebulae, star clusters, pulsar winds and passing comets. These background objects have no collision or damage. Interactive events have forecast chips and minimap markings. Reduced motion freezes the drifting sky.

## Space events

Random events are announced in advance by a warning chip at the top of the screen; click the chip to jump to where it will hit.
Dangerous events never start close to a starting base.

| Event | What it does |
| --- | --- |
| Black hole | Crosses the map along a marked path. Pulls ships in, destroys what reaches the core, burns stations, and carries asteroids away to drop them as a new field where it evaporates (iridium veins stay put) |
| Comet | Drops crystals that cool in 8 seconds and yield double for the following 75 seconds |
| Solar pulse | One random sun swells three times after an 18-second warning. The dashed ring marks maximum reach. The solid orange ring marks the current burning corona. |
| Wormhole | Opens a shortcut for 150 seconds, favoring busy routes |
| Meteor shower | Bombards a marked band, favoring active lanes away from starting bases |
| Derelict hulk | Salvage its ore or hold a ship within 180 uncontested for 15 seconds to claim a +5% weapon damage archive |
| Resonance surge | A mining field gives double yield for 120 seconds (iridium veins never double) |

The **Space events** menu option sets how often they happen: Off, Calm, Normal or Chaotic.

## Maps

| Size | Width | Asteroid fields | Most rivals |
| --- | --- | --- | --- |
| Small | 4200 | 6 | 2 |
| Medium | 6800 | 12 | 3 |
| Large | 9600 | 20 | 5 |
| Huge | 13000 | 32 | 7 |
| Colossal | 17000 | 50 | 7 |

Every game generates a new random map. The **Map layout** section of the menu controls how:

| Option | Choices |
| --- | --- |
| Start positions | Ring (evenly spaced around the map) or Scattered (random) |
| Barren fields | Off, Sparse, Normal or Dense. Irregular pockets of destructible basalt with clear passages |
| Asteroid pattern | Clusters, Asteroid belt, Scattered rocks, or Mixed |
| Asteroid density | Sparse, Normal, Dense |
| Asteroid richness | Poor, Normal, Rich (how much each asteroid holds) |
| Crystal | Scarce, Normal, Abundant |
| Home field | Small, Normal, Large (asteroids next to each start) |
| Rich centre field | Yes / No |
| Starting ore | 50, 150, 500, 2000 |
| Suns | None, Few, Normal, Many |
| Dust and debris | None, Normal, Lots |
| Space events | Off, Calm, Normal, Chaotic |
| Map seed | Leave blank for a new map each game, or type a number or word to get the same map again |

The seed of the current map is shown in the top bar. **Randomize options** rolls every layout option at once.

## Sound and combat detail

Use **Settings → Effects volume** to adjust weapons, impacts, mining, construction and ambient sounds. The Sovereign has distinct deployment, cannon and impact cues. The game synthesizes these sounds during loading. Weapon flashes track moving barrels and Marrow claws. The visual paths follow those mounts while damage, flight time and interception still use the combat simulation.

Basalt fractures under weapons fire. Ore, crystal and iridium crack as they are mined and break apart on depletion. The fragments are visual and do not block navigation or grant extra resources. Reduced motion suppresses flying fragments and the expanding shockwave.

## AI difficulty

The AI plays all three factions by the same rules as the player, with no free units.
Bots launch when enough healthy combat ships have gathered near home. Raiders prefer smaller strikes against economic targets. Bastions keep more defenders at home. Admirals favor a wedge. Reports of enemy ships, shields and guns influence the target and the force required, then fade over 100 seconds.

An attacking fleet moves at escort speed until it closes on the enemy. Newly built units gather for the next attack. A fleet that takes heavy losses, stalls or faces overwhelming defense falls back. A raid on home stations can trigger a recall.

| | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Income compared with the player | 70% | 90% | 110% |
| Starting attack strength before faction and personality modifiers | 10 | 12 | 14 |
| Regular fleet production ceiling (supply) | 30 | 70 | Global supply limit |
| Uses abilities | No | Yes | Yes |
| Builds a supreme unit | Never | After 16 min | After 11 min |

Attack strength is the sum of combat ship supply weighted by remaining hull. Support vessels travel with the group and do not count toward the threshold. See `DIFFICULTY` in `js/config.js` for the base values.

## Code layout

| File | Contents |
| --- | --- |
| `js/config.js` | All game data: map sizes and options, factions, units, stations, abilities, events, difficulty, and the look settings `LIGHTING`, `MODEL_FILES`, `MODEL_SCALE` |
| `js/game.js` | Simulation: map generation, orders, movement, combat, shields, abilities, economy, fog of war |
| `js/features.js` | Suns, dust clouds, debris, and the specialist unit rules (repair, marking, mines, hidden units, spawners) |
| `js/events.js` | Space events |
| `js/ai.js` | Computer opponents |
| `js/impact.js` | Weapon mounts, surface detail and asteroid fracture effects |
| `js/research.js` | Blueprint purchases, connected bases, research income and station effects |
| `js/conduits.js` | Instanced station links, placement preview and placement guidance |
| `js/research-ui.js` | Research HUD and tech tree |
| `js/warfare.js` | Fleet projects, shield controls, ship systems and sector hazards |
| `js/battle-art.js` | Assembly, hull breakup, battle camera, effects and GPU warm-up |
| `tests/research.test.cjs`, `tests/marrow.test.cjs` | Rules and station-link tests: `npm test`, or `node tests/research.test.cjs` from the project root |
| `js/inspection.js` | Close-up hull subdivision, animated exterior parts, damage and drifting fragments |
| `js/models.js` | Built-in 3D models, one builder per unit and station type (used from disk, or when a model file is missing) |
| `js/menu.js` | Main menu, pause screen, local preferences and sound cues |
| `js/sky.js` | Seeded deep sky, star clusters and distant comets |
| `js/space.js` | Backdrop (nebulae, planets, galaxy, stars), suns and dust clouds |
| `js/render.js` | three.js scene, asset loading, camera, lighting, bloom, effects, fog, HUD overlay, minimap |
| `js/ui.js` | Mouse / keyboard input, selection, command card |
| `js/main.js` | Menu and main loop |
| `lib/` | three.js r147 (`three.min.js`), its model loader (`GLTFLoader.js`) and the bloom files (`EffectComposer.js`, `RenderPass.js`, `ShaderPass.js`, `Pass.js`, `CopyShader.js`, `LuminosityHighPassShader.js`, `UnrealBloomPass.js`), all MIT licence (`THREE-LICENSE`) |
| `assets/` | `models/` (one `.glb` per unit, station and rock variant), `textures/` (sky, suns, planets, nebulae, effect sheets), `icons/` |

The simulation is flat: a position `(x, y)` in the game is `(x, 0, y)` in the 3D scene.
`render.js` and `models.js` only read the game state, so art and effects can change without touching the rules.

## Look settings

All of these are at the bottom of `js/config.js` and change looks only, never the rules.

| Setting | What it does |
| --- | --- |
| `LIGHTING.exposure`, `sun`, `rim`, `ambient` and the colours | Overall brightness and the three lights on every hull |
| `LIGHTING.bloomStrength`, `bloomRadius`, `bloomThreshold` | The glow around bright things (engines, shots, suns). Strength 0 turns it off; a higher threshold makes fewer things glow. Bloom needs WebGL 2 with float render targets; without them the game draws the same picture with no glow |
| `LIGHTING.shadows` | `true` or `false`: shadows cast by stations and supreme units. Turn off on slow machines |
| `LIGHTING.fov`, `camDistance`, `camTilt` | The camera |
| `MODEL_FILES` | Which model file is used for each type. A type with no line keeps its built-in model |
| `MODEL_SCALE` | How large each model file is drawn compared with the game radius, so it matches its selection ring |

If a file is missing or the connection is slow the game still starts: a missing file falls back to its built-in
version, and after 45 seconds the menu opens while the rest keeps loading in the background.
