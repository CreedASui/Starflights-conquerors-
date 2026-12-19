# Starflight Conquerors

A real-time strategy game set in space. Mine asteroids, build stations, raise a fleet and wipe out the rival fleets.

No build step and no dependencies: open `index.html` in a browser.

## Playing

- Pick a map size (Small / Medium / Large / Huge), the number of AI opponents and the difficulty, then **Launch**.
- **Miner Drones** harvest ore and crystal from asteroids and construct stations.
- **Power Reactors** raise your supply limit; **Shipyards** build warships; a **Research Lab** unlocks Battlecruisers.
- You win when every rival has no stations left. You lose when you have none.

| Input | Action |
| --- | --- |
| Left click / drag | Select (double-click: all of that type on screen, Shift: add) |
| Right click | Move, attack, harvest, or set a rally point for a station |
| A, S | Attack-move, stop |
| Letter on a button | Hotkey for that build / train command |
| Arrows, screen edge, minimap | Scroll the camera |
| Mouse wheel | Zoom |
| Space | Jump to your Command Station |
| Ctrl+1-9 / 1-9 | Save / recall a control group |
| P, Esc | Pause, cancel |

## Code layout

| File | Contents |
| --- | --- |
| `js/config.js` | All game data: map sizes, units, stations, costs, difficulty, sprite table |
| `js/game.js` | Simulation: map generation, orders, movement, combat, economy, fog of war |
| `js/ai.js` | Computer opponent |
| `js/render.js` | Drawing: placeholder models, effects, fog, minimap |
| `js/ui.js` | Mouse / keyboard input, selection, HUD, command card |
| `js/main.js` | Menu and main loop |

## Replacing the placeholder art and effects

Everything on screen is drawn with simple shapes so real art can be dropped in later.

- **Ships, stations, asteroids:** add an image path per type to `SPRITES` in `js/config.js`
  (for example `fighter: 'assets/fighter.png'`). Sprites must face right and are scaled to the entity's radius.
  Types without an entry keep their code-drawn model from `MODELS` in `js/render.js`.
- **Effects:** lasers, hits, mining sparks, explosions and build rings are each one `case` in `drawFx()` in
  `js/render.js`; missiles and plasma bolts are in `drawShot()`. The simulation only calls `addFx(type, x, y, options)`.
