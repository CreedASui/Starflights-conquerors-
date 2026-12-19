# Asset and effect requests for Astra 6.3 / ChatGPT

This file is the work order for the art pass on **Starflight Conquerors**. The game is fully playable with
placeholder models built in code. Each numbered request below is one generation or one code task, with the exact
file to produce and the exact place in the repo where it plugs in.

**Status:** a first full pass has been delivered and is in the repo: every model in sections A to D, the textures in
section E, bloom and shadows (F1, F3), the HUD skin and the icons. It shows when the game is served over http;
opening `index.html` from disk still shows the built-in placeholders. The requests stay here as the spec for
replacing or improving any single file.

Read `README.md` first for what each faction, unit and event does.

## Ground rules

1. **Do not change the rules of the game.** Work only in `js/models.js`, `js/render.js`, `style.css`, the `LIGHTING`,
   `MODEL_FILES` and `MODEL_SCALE` blocks at the bottom of `js/config.js`, and new files under `assets/` and `lib/`.
   Do not edit `js/game.js`, `js/events.js`, `js/ai.js` or the unit numbers in `js/config.js`.
2. **No build step.** Plain `<script>` files, no npm, no bundler, no ES modules. three.js is r147 in `lib/three.min.js`
   (global `THREE`). Any extra three.js helper must be the r147 non-module version from `examples/js/`, saved into `lib/`
   and added to `index.html` before `js/config.js`.
3. **The game is flat.** A game position `(x, y)` is the 3D point `(x, 0, y)`. Y is up. The camera looks down at a tilt.
4. **Keep it fast.** A Colossal map has about 1500 objects on screen at once. Budgets are given per request.
5. **Original designs only.** Do not copy ships, logos or creatures from existing games, films or shows.
6. After each batch, open the game over http (`python3 -m http.server`, then `http://localhost:8000`), start a game with
   each faction and confirm there are no console errors.

## Art direction

- Readable from far above. Strong silhouettes matter more than surface detail; a player must tell a Frigate from a
  Battlecruiser at a glance when it is 30 pixels wide.
- Stylised, clean, slightly chunky. Not photoreal.
- Three factions with three different shape languages:
  - **Meridian Charter**: engineered. Grey-white plated hulls, rings, struts, radiator fins, sharp wedge noses.
  - **Driftwake Caravan**: improvised. Rust, copper and canvas tones, patched hulls, solar sails, tied-on cargo pods, outriggers.
  - **The Marrow**: alive. Pale bone and purple-pink flesh growing out of dark rock, glowing organs, spines, no straight lines.
- **Team colour:** every model needs clearly visible team-colour parts (stripes, lights, sails, organs) covering about
  15 to 25% of the surface seen from above. Players are blue, red, green, yellow, purple, orange, cyan and pink.

## Model file format (applies to every model request)

| Rule | Value |
| --- | --- |
| Format | binary glTF, `.glb`, PBR metallic-roughness materials, textures embedded, at most 1024 x 1024 |
| Path | `assets/models/<type>.glb`, where `<type>` is the exact key in the tables below |
| Orientation | nose points along **+X**, **+Y is up**, centred on the origin |
| Size | must fit inside a sphere of radius 1. The game scales it to the unit's radius times its entry in `MODEL_SCALE` (`js/config.js`), which is tuned so the model is as long as the placeholder it replaces and fits its selection ring. After replacing a model, check it against its ring and adjust that one number if needed |
| Triangles | small units at most 1,500; capital ships and stations at most 5,000; supreme units at most 12,000; asteroids at most 600 |
| Team colour | give the team-colour material a name that starts with `team` (for example `team_stripe`). The game tints it per player |
| Moving parts (optional) | name a node `spin` to make it rotate (rings, dishes, drills), `head` to make it aim (turret tops), `core` to make it pulse (it is hidden when a shield or reactor is offline), `flame` for engine exhaust (shown only while moving), `cargo` for a cargo pod (shown only while carrying) |

To install a model, add one line to `MODEL_FILES` at the bottom of `js/config.js`:

```js
const MODEL_FILES = {
  fighter: 'assets/models/fighter.glb',
};
```

Types without a line keep their placeholder from `BUILD` in `js/models.js`. The loader is `loadModelFiles()` and
`useModelFile()` in `js/render.js`. A file that fails to load only costs that one model: its placeholder is used.

## A. Models: Meridian Charter

| # | File key | Name | Game radius | Generate |
| --- | --- | --- | --- | --- |
| A1 | `miner` | Miner Drone | 10 | Small boxy utility drone, two manipulator arms at the front, mining laser between them, one cargo pod at the back (node `cargo`) |
| A2 | `fighter` | Interceptor | 9 | Tiny dart fighter, swept wings, single engine, twin laser barrels |
| A3 | `frigate` | Frigate | 14 | Narrow missile ship, two missile racks on the sides, fold-out stabiliser legs for its Brace stance |
| A4 | `cruiser` | Battlecruiser | 23 | Heavy wedge capital ship, armoured prow, one large plasma cannon on top, bridge tower at the rear |
| A5 | `sovereign` | Sovereign (supreme) | 56 | Enormous dreadnought, four times the length of the Battlecruiser. Long spinal siege cannon running the full hull, tiered armour decks, rows of lit windows, two rotating sensor rings (node `spin`). Must look like the most expensive thing on the map |
| A6 | `command` | Command Station | 48 | Wheel-shaped space station, central hub with a tall antenna, rotating habitat ring (node `spin`), four docking arms |
| A7 | `reactor` | Power Reactor | 26 | Compact fusion reactor, glowing core held between two caps (node `core`), three radiator fins |
| A8 | `refinery` | Refinery | 32 | Industrial platform, two storage tanks, a smelter stack, an open docking bay |
| A9 | `shipyard` | Shipyard | 40 | Open construction frame, two long gantry arms with cranes, half-built hull ribs inside |
| A10 | `lab` | Research Lab | 30 | Cluster of domes with a large dish antenna (node `spin`) |
| A11 | `turret` | Defense Turret | 18 | Small armoured base with a twin-barrel laser top that rotates (node `head`) |
| A13 | `lancer` | Lancer | 16 | Self-propelled artillery: low chassis, one barrel twice the length of the hull, fold-out outrigger legs for firing |
| A14 | `warden` | Warden | 12 | Round repair tender, two welding arms at the front, green repair emitter between them (node `core`) |
| A15 | `picket` | Picket | 9 | Needle-thin scout under a large spinning sensor dish (node `spin`) |
| A16 | `solar` | Solar Array | 24 | Sun collector: small hub with four wide golden panels and a glowing collector lens (node `core`) |
| A12 | `aegis` | Aegis Pylon | 22 | Tall slim pylon, three emitter prongs around a bright shield crystal at the top (node `core`) |

## B. Models: Driftwake Caravan

Every Caravan station is a ship with two forms: **anchored** (working) and **packed** (flying). Generate both.
The packed file key ends in `_p`.

| # | File key | Name | Game radius | Generate |
| --- | --- | --- | --- | --- |
| B1 | `tug` | Tug | 10 | Stubby tugboat, oversized engine, grapple claw at the front, net of salvage behind (node `cargo`) |
| B2 | `skiff` | Skiff | 9 | Fast raider, one triangular solar sail, a single forward gun |
| B3 | `cutter` | Cutter | 13 | Sleek twin-hull missile boat joined by a deck, small sail fin |
| B4 | `windjammer` | Windjammer | 22 | Tall-masted capital ship, three large solar sails, broadside gun ports |
| B5 | `leviathan` | Leviathan (supreme) | 54 | Vast gunship built from several lashed-together hulls, six heavy beam turrets (three per side), huge tattered solar sails, chains and gantries between hulls |
| B6 | `ark`, `ark_p` | Ark | 48 | Mothership. Anchored: sails spread, docking booms out, anchor spikes deployed. Packed: sails furled, booms folded, engines lit |
| B7 | `hauler`, `hauler_p` | Hauler | 26 | Cargo barge. Anchored: cargo bay doors open, receiving arms out. Packed: closed container stack with an engine |
| B8 | `foundry`, `foundry_p` | Foundry Barge | 38 | Floating shipyard. Anchored: unfolded slipway with cranes. Packed: folded flat on the deck |
| B9 | `chartroom`, `chartroom_p` | Chartroom | 28 | Navigator's ship. Anchored: a large rotating star-chart orrery (node `spin`) raised on a mast. Packed: orrery lowered and covered |
| B10 | `gunraft`, `gunraft_p` | Gun Raft | 18 | Small raft with one big gun (node `head`). Anchored: stabiliser spikes out. Packed: gun locked forward |
| B12 | `sower` | Sower | 12 | Flat minelayer barge with a rack of round mines on the stern |
| B13 | `driftmine` | Drift Mine | 6 | Small dark spiked mine with one team-colour warning light (node `core`) |
| B14 | `harpooner` | Harpooner | 12 | Slim marksman ship built around one very long harpoon rail, tall sail fin |
| B15 | `squall` | Squall | 13 | Storm ship: ring of wind vanes spinning (node `spin`) around a pale glowing storm core (node `core`) |
| B16 | `sunsail`, `sunsail_p` | Sunsail | 24 | Sun collector raft. Anchored: one huge golden sail spread to the sun. Packed: sail furled along the mast |
| B11 | `veil`, `veil_p` | Veil Raft | 22 | Raft carrying a shield lantern (node `core`). Anchored: four emitter petals open. Packed: petals closed |

## C. Models: The Marrow

Marrow stations grow **inside an asteroid**, so each station model is a rock with the organism bursting out of it.

| # | File key | Name | Game radius | Generate |
| --- | --- | --- | --- | --- |
| C1 | `grub` | Grub | 9 | Fat segmented larva with a drill mouth |
| C2 | `mite` | Mite | 7 | Tiny flea-like biter, big jaws, two fins |
| C3 | `shard` | Shard | 10 | Floating bone spike launcher, a cluster of quills pointing forward |
| C4 | `fuse` | Fuse | 8 | Swollen glowing bladder with small steering fins, obviously about to burst (node `core`) |
| C5 | `maw` | Maw | 22 | Heavy armoured brawler, nearly all mouth, ring of teeth at the front, thick bone plates |
| C6 | `worldeater` | Worldeater (supreme) | 58 | A living moon. Cratered rock sphere split open at the front into a colossal toothed maw with a glowing throat (node `core`), bone ridges, trailing tendrils, smaller rocks embedded in its hide |
| C7 | `heartrock` | Heartrock | 44 | Large asteroid with a beating heart organ exposed on top (node `core`), veins spreading over the rock, hatching pits |
| C8 | `bore` | Bore | 20 | Asteroid with a rotating drill-worm head chewing into it (node `spin`), glowing ore sacs |
| C9 | `cradle` | Cradle | 30 | Asteroid covered in egg pods around a birthing opening |
| C10 | `deepvein` | Deepvein | 26 | Asteroid wrapped in thick pulsing veins and a crystal growth (node `core`) |
| C11 | `spine` | Spine | 18 | Asteroid with a single long barbed launcher spine that aims (node `head`) |
| C13 | `leech` | Leech | 11 | Long segmented parasite with a ring mouth of teeth |
| C14 | `lurk` | Lurk | 12 | Low flat ambusher with a fan of long back spines. It is drawn flattened to a third of its height when burrowed |
| C15 | `brood` | Broodmother | 18 | Bloated living carrier covered in egg sacs, birthing opening at the front |
| C16 | `larva` | Larva | 6 | Tiny short-lived biter, mostly jaws |
| C17 | `sunroot` | Sunroot | 20 | Sun collector: golden fronds opening like a flower toward the light, growing out of a rock |
| C12 | `carapace` | Carapace | 22 | Asteroid under a ribbed bone shell with a glowing gland in the middle (node `core`) |

## D. Models: neutral objects

Asteroids come in **6 variants** each so fields do not look repeated: `ore_1.glb` to `ore_6.glb` and `crystal_1.glb`
to `crystal_6.glb`, each with its own line in `MODEL_FILES`. Each asteroid picks a variant from its id (`variant()` in
`js/render.js`). There is no plain `ore.glb` / `crystal.glb` any more.

| # | File key | Name | Generate |
| --- | --- | --- | --- |
| D1 | `ore` | Ore asteroid | Lumpy brown-grey rock with dull metallic ore veins |
| D2 | `crystal` | Crystal asteroid | Dark rock with bright cyan crystal shards growing out of it |
| D3 | `wreck` | Wreck | Twisted, scorched ship debris, no faction markings |
| D4 | `hulk` | Derelict hulk | Large ancient dead freighter, broken in the middle, cargo spilling out |

## D2. Suns, planets and dust

These are drawn by `js/space.js`, not by `MODEL_FILES`. Each is painted in code by a `...Tex()` function at the top of
that file; replace the function body with a texture load, keeping the code version as the fallback.

| # | File | Size | Generate | Hook in `js/space.js` |
| --- | --- | --- | --- | --- |
| D5 | `assets/textures/sun_surface_1.jpg` to `_4.jpg` | 1024 x 512, wraps left to right | Boiling star surface with granulation and a few bright flares, no dark background. Four colours: yellow, orange, red, blue-white | `sunSurfaceTex()` |
| D6 | `assets/textures/sun_corona.png` | 1024, transparent | Soft round corona with fine irregular rays, white centre, fully transparent edge | `glowTex()` |
| D7 | `assets/textures/planet_1.jpg` to `planet_8.jpg` | 1024 x 512, wraps left to right | Planet surface maps: four gas giants with bands and storms, four rocky worlds (ice, desert, ocean, lava) | `planetTex()` |
| D8 | `assets/textures/planet_ring.png` | 1024, transparent | Top-down planetary ring: many thin concentric bands with gaps, empty centre | `ringTex()` |
| D9 | `assets/textures/dust_1.png` to `dust_3.png` | 1024, transparent | Top-down brown-grey dust cloud, wispy, soft edges | `dustTex()` |
| D10 | `assets/textures/galaxy.png` | 1024, transparent | Distant spiral galaxy seen at a slight angle, bright core, faint blue arms | `galaxyTex()` |
| D11 | `assets/textures/nebula_1.png` to `nebula_6.png` | 1024, transparent | Wispy emission nebulae with filaments and dark lanes, each in two related colours, transparent edges | `cloudTex()` |

Also wanted here: a shader for the sun (animated surface, flickering corona, occasional prominence arcs) and an
atmosphere rim shader for planets. Hook: section 4 and section 6 of `buildSpace()`.

## E. Textures and backdrop

| # | File | Size | Generate |
| --- | --- | --- | --- |
| E1 | `assets/textures/skybox_px.jpg`, `_nx`, `_py`, `_ny`, `_pz`, `_nz` | 2048 each | Seamless deep-space cube map. Dense small stars, one soft blue-violet nebula, one distant galaxy. Dark overall: average brightness under 12% so ships stay readable. No planets, no sun |
| E2 | `assets/textures/nebula_1.png` to `nebula_4.png` | 1024, transparent | Soft cloud sprites in four colours (blue, magenta, teal, amber), fading to fully transparent at the edges |
| E3 | `assets/textures/glow.png` | 256, transparent | Round soft glow, white centre fading to transparent. Used for engines, shots and lights |
| E4 | `assets/textures/smoke.png` | 512, transparent | 4 x 4 sheet of smoke puff frames |
| E5 | `assets/textures/explosion.png` | 1024, transparent | 8 x 8 sheet, 64 frames of a fireball expanding and fading, no ground shadow |
| E6 | `assets/textures/shield_hex.png` | 512, tileable | White hexagon grid lines on transparent, for the shield dome |
| E7 | `assets/textures/accretion.png` | 1024, transparent | Top-down black hole accretion disc, orange-white inner edge to purple outer edge, empty black centre |

How these are wired (all in `js/render.js`): the sky (E1) is loaded by `loadSky()` after the menu opens and replaces the
plain background colour when it arrives. The other textures are listed in `loadModelFiles()` and handed to the
backdrop builders in `js/space.js` through `spaceTexture()`; the smoke and explosion sheets are drawn on the 2D
overlay by `sheet()`. Every one keeps its code-drawn fallback when a file is missing, because the page must still
work when opened straight from disk.

Rules for any transparent PNG: save it as **32-bit RGBA** (not a palette / indexed PNG, which bands the soft edges),
and make the alpha fall to exactly 0 before the border of the image (for a sheet: before the border of every cell),
or the square outline of the sprite shows in game. `shield_hex.png` is the one exception: it tiles.
The delivered clouds (`nebula_*`, `dust_*`, `galaxy`) are stored at 512 and the corona at 768: they are soft shapes, and the
smaller size saves video memory. Textures drawn with additive blending (nebulae, galaxy, glow, corona, accretion disc)
also fade their colour to black toward the edge, which hides the last faint alpha step.

## F. Lighting

All light settings live in `LIGHTING` in `js/config.js`; the lights are created in `initRender()` in `js/render.js`.

| # | Request |
| --- | --- |
| F1 | **Bloom.** Add `EffectComposer`, `RenderPass` and `UnrealBloomPass` (r147 `examples/js` versions, into `lib/`). Add `bloomStrength`, `bloomRadius`, `bloomThreshold` to `LIGHTING`. Only glowing things should bloom: engines, shots, shield domes, cores, crystals, explosions. Hulls must not wash out. Replace the `renderer.render(scene, camera3)` call in `render()` |
| F2 | **Key, fill and rim.** Tune `sunColor`, `sun`, `sunDir`, `rimColor`, `rim`, `ambient` and `exposure` so hulls have a bright warm side, a dark side that is still readable, and a cool rim outline against black space. Check all three factions and all eight team colours |
| F3 | **Sun shadows.** Turn on shadow maps for the sun light so stations and supreme units shadow the ships under them. One 2048 shadow map that follows the camera target. Add `shadows: true` to `LIGHTING` so it can be switched off |
| F4 | **Dynamic lights.** The game has four pooled point lights for explosions (`flashLights` in `syncEffects()`). Extend the pool to eight and also use it for: plasma bolts in flight (violet), Barrage impacts (orange), Slingstone impact (pink), Worldeater death blast (white-pink), shield collapse (red flash) and shield reboot (cyan flash) |
| F5 | **Emissive pass.** Every model needs lit windows, engine glow and running lights in its emissive map so fleets read against the dark. Team-colour parts glow faintly |
| F6 | **Event lighting.** Solar flare: the whole scene shifts to hot orange-white and the sun intensity triples for the duration, easing in and out over one second. Black hole: nearby objects pick up a purple rim light. Resonance surge: the field pulses with gold light. Hook: `syncEvents()` |
| F7 | **Fog of war.** The fog is a single plane textured from the fog grid (`updateFogCanvas()`). Give explored-but-unseen space a soft desaturated blue haze and unexplored space a slowly drifting dark cloud texture, with soft edges |

## G. Effects

The simulation calls `addFx(type, x, y, options)` for one-off effects; they are drawn by `drawFx()` (2D overlay) in
`js/render.js`. Shots, blasts, shield domes and engine flames are 3D objects managed in `syncEffects()` and
`syncEntities()`. Event visuals are in `syncEvents()` and `drawEvent()`. Replace the placeholder inside each hook.

**Weapons**

| # | Effect | Hook | Request |
| --- | --- | --- | --- |
| G1 | Laser beam | `drawFx` case `laser` | Bright core with a soft coloured halo, 0.15 s flash, small flare at both ends. Wide version for the Leviathan (`f.wide`) |
| G2 | Missile | `syncEffects`, shots with `kind` `missile` | Small bright head, tapering smoke trail of 8 to 12 fading sprites (E4) |
| G3 | Plasma bolt | `syncEffects`, shots with `kind` `plasma` | Pulsing violet orb with a short comet tail and a travelling point light |
| G4 | Hit spark | `drawFx` case `hit` | 4 to 6 sparks flying off the impact point for 0.25 s |
| G5 | Explosion | `drawFx` case `explosion` and the flash lights | Sprite sheet E5, shockwave ring, 6 to 10 glowing debris pieces. Size comes from `f.size`: three clear tiers for small ships, capital ships and stations |
| G6 | Supreme unit death | same hook, `f.size` over 150 | Chain of secondary explosions along the hull over 2 s, then one large white blast and an expanding ring |
| G7 | Engine exhaust | `flame` in `buildModel()` / node `flame` | Additive cone with flicker, longer under Slipstream. Blue-white for Charter, amber for Caravan, pink spores for Marrow |

**Shields**

| # | Effect | Hook | Request |
| --- | --- | --- | --- |
| G8 | Shield dome | `domePool` in `syncEffects` | Shader material on the dome: hexagon texture E6 scrolling slowly, bright fresnel edge, nearly invisible in the middle. Opacity follows shield strength. Team-tinted |
| G9 | Shield impact | `drawFx` case `spark` | Ripple spreading across the dome from the hit point |
| G10 | Shield collapse | `drawFx` case `ring` with `f.shrink` | The dome shatters into fading hexagon fragments with a red flash |
| G11 | Shield reboot | `drawFx` case `ring` | A ring sweeps up from the generator and the dome fades back in over 0.6 s |

**Faction abilities**

| # | Effect | Request |
| --- | --- | --- |
| G12 | Power field (Charter) | Soft animated grid on the play plane inside each field, brighter where two fields overlap. Dark, flickering patch when a Reactor is offline |
| G13 | Brace | Stabiliser legs deploy, a short targeting line appears in front of the ship |
| G14 | Overcharge | Reactor core turns white-hot with electric arcs to nearby stations; goes dark and smokes afterwards |
| G15 | Bulkheads | Brief metallic shimmer over the affected stations |
| G16 | Anchor / weigh anchor (Caravan) | Anchor spikes fire into space with a ring pulse; sails unfurl or furl during the 5 to 7 s switch |
| G17 | Slipstream | Speed streaks and a stretched blue wake behind every affected ship |
| G18 | Salvage | Tug draws a stream of scrap pieces from the wreck |
| G19 | Burrow (Marrow) | Grub drills in with rock dust, then flesh spreads across the asteroid as the station grows |
| G20 | Gorge | Bore glows and throws out chewed rock fast |
| G21 | Slingstone | 2.5 s wind-up with the rock shaking loose, flaming rock in flight with a pink trail, heavy impact with a crater ring. Hook: `G.blasts` in `syncEffects` |
| G22 | Fuse detonation | 1 s of fast pulsing, then a wet pink blast |
| G23 | Barrage (Sovereign) | Target circles on the plane, nine shells streaking down from above, staggered orange blasts |
| G24 | Broadside (Leviathan) | All six turrets firing continuous beams with muzzle flashes |
| G25 | Devour (Worldeater) | The asteroid is dragged into the maw and crushed; green healing pulse across the body |
| G26 | Worldeater eruption | Body cracks with light from inside, then a huge blast with flying rock |

**Specialist units**

| # | Effect | Request |
| --- | --- | --- |
| G40 | Lancer shell | Slow, heavy glowing shell on a visible arc with a long smoke trail and a large ground-burst on impact |
| G41 | Warden repair | Green welding beam with sparks at the hull being mended. Hook: `updateFeatures()` calls `addFx('laser', ...)` in green |
| G42 | Picket mark | Thin scanning cone sweeping from the dish; marked enemies get a small red bracket above them. Hook: `drawMarks()`, test `e.markedUntil > G.time` |
| G43 | Drift Mine | Slow blink while hidden (own mines only), fast red flashing during the 0.6 s arming, sharp blast |
| G44 | Harpooner shot | A bright lance that crosses the gap in one frame and leaves a fading streak for 0.4 s |
| G45 | Becalm | A swirling pale-blue vortex over the area for 6 s; slowed ships trail frost streaks. Test `e.slowUntil > G.time` |
| G46 | Leech drain | Red-pink stream flowing from the victim back to the Leech |
| G47 | Burrow | Rock dust as the Lurk digs in; a faint shimmer outline when it is hidden; a burst of dust on its ambush volley. Test `hidden(e)` |
| G48 | Brood birth | A sac swells and bursts on the Broodmother for each Larva; Larvae dissolve into mist when they expire |

**Suns and map features**

| # | Effect | Request |
| --- | --- | --- |
| G49 | Sun collectors | A thin stream of golden light flowing from the sun into each working collector; panels and sails glow brighter while collecting |
| G50 | Corona burn | Ships inside the corona glow orange, smoke, and shed sparks |
| G51 | Dust cloud | Slow drifting volumetric look with motes that catch the light; ships inside are slightly dimmed |

**Space events** (hooks: `syncEvents()` for 3D objects, `drawEvent()` for the warning markers)

| # | Event | Request |
| --- | --- | --- |
| G27 | Black hole | Pure black sphere, rotating accretion disc (E7), gravitational lensing of the starfield behind it (screen-space distortion shader), captured asteroids visibly stretching as they orbit, particles spiralling in. Warning: pulsing red path line on the plane |
| G28 | Comet | Bright icy head, long two-part tail (white dust, blue gas), crystals dropping off and settling along the trail |
| G29 | Solar flare | A visible wave front sweeping across the map from the sun direction, heat shimmer, and clear dark "shadow" wedges behind asteroids and stations showing where ships are safe |
| G30 | Wormhole | Two swirling portals with a tunnel look in the middle, a faint thread linking them on the minimap, a flash on each ship that passes through |
| G31 | Meteor shower | Many small burning rocks crossing the marked band at an angle, each with a trail and a small impact flash |
| G32 | Derelict hulk | Slow tumbling drift, flickering dead lights, a faint beacon pulse |
| G33 | Resonance surge | Asteroids in the field hum with gold light and throw off bright motes |

**Economy and interface**

| # | Effect | Request |
| --- | --- | --- |
| G34 | Mining beam | Thin beam from the harvester to the rock with rock chips flying back |
| G35 | Cargo drop-off | Short flash and floating "+ore" number at the drop-off |
| G36 | Construction | Scaffold wireframe that fills in as the station rises; welding sparks |
| G37 | Selection and orders | Clean team-coloured ring under selected units, a small ripple where a move order lands (green) or an attack order lands (red) |
| G38 | HUD skin | Restyle `style.css` only: top resource bar, command card buttons, minimap frame, warning chips. Keep every element id. Keep the layout centred and uncluttered; anything shown inside a round frame must fill the whole circle |
| G39 | Icons | 64 x 64 transparent PNG per unit, station and ability, in `assets/icons/<key>.png`, using the keys in the tables above and in `ABILITIES` in `js/config.js` |

## Suggested order

1. F2 and F5 (lighting baseline), then F1 (bloom). Everything else is judged against this.
2. One full faction of models (A1 to A12) to lock the style, then B and C.
3. G1 to G11 (weapons and shields).
4. E1, E2, G27 to G33 (backdrop and events).
5. The rest.

## Done means

- Every file is at the stated path and listed in `MODEL_FILES`.
- A Colossal map with 7 rivals still runs smoothly in the late game.
- Opening `index.html` straight from disk still works, falling back to placeholders.
- No file outside the list in rule 1 has changed.
