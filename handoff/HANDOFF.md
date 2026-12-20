> **Status 2026-12-20:** the work below was finished and merged with GPT's station/material update (commit after 43e8f31). The sim fixes have tests; the graphics, loading screen and links were checked in a browser (no errors, memory stable over 3 matches and all presets). Not yet independently re-verified: the full performance before/after table and the Electron GPU flags on real hardware.

# Handoff notes (2026-12-20)

These are the results of four read-only investigations of the game as of commit `058a5c1`, written for whoever continues the work. Nothing in this folder is loaded by the game.

`partial-work.patch` is UNFINISHED, UNVERIFIED work that was interrupted mid-way (simulation bug fixes; render optimisation, graphics settings and a match loading screen). It passes `node --check` and `npm test` but was never reviewed or play-tested. Apply with `git apply handoff/partial-work.patch` on `058a5c1` to continue it, or ignore it and start from the findings below.

Scratch paths mentioned below (`/tmp/...`) no longer exist.


## Simulation bugs and exploits

Read-only scout of the simulation and AI; no repo files were edited. The sim is stable and deterministic, but I found one blocker against the owner's pacing wish, two major bugs and several minor ones.

**What I ran**
- All bulk testing loaded the six real sim scripts (config, research, game, features, events, ai) headless in node, the same way `tests/*.cjs` do.
- I cross-checked that harness against the real page in Chromium on port 8801: same seed, 5 simulated minutes, identical state hash (1719217995) twice in the browser and in node.
- I did not run `npm test`, since nothing in the repo changed.
- I did not play through the UI by clicks; UI paths were only read in `js/ui.js`.

**Main findings**
- **Supreme unit near minute 5 (blocker):** a scripted greedy build through the real commands finishes a Worldeater at 4:42–4:51, a Leviathan at 5:41–5:59 and a Sovereign at about 7:00 on a default medium map. Nothing gates supremes except the lab-tier station and resources.
- **Supply soft-lock (major):** a player over the supply cap cannot train supply-0 station-ships or Marrow Grubs, so Caravan and Marrow cannot rebuild supply. A Caravan that lost its Ark cannot order a new one from the Foundry. I saw an AI Caravan stall 2.5 minutes on this with ore climbing from 270 to 2721.
- **Ships wedge between rocks (major):** in 3 of 3 traced all-AI matches, units on move or attack-move orders jammed against touching rocks, debris or stations for 25–309 s, and some never got free.

**Checked and clean**
- **Crashes:** 6 all-AI matches (20 min, all factions and difficulties, medium and large, events chaotic in two) and 6 fuzz runs (about 16,500 random commands with dead, own, asteroid and off-map targets) gave no exceptions, no NaN and no negative resources.
- **Determinism:** same seed gives the same hash with `Math.random` and `Date.now` poisoned after `newGame`; view code never touches `G.rand` or sim state.
- **Refund loops:** build, re-target, stop, harvest and attack loops net 0 ore.
- **Income-station cap:** held against 5 builders in one step, queue-then-cancel, and packed forms. The lost-HQ payout rule was checked by reading the code only; my scripted case did not exercise it.
- **Iridium:** cannot be skipped, and cancelling refunds exactly the cost.
- **Unit behaviour:** turrets (including the blueprint ones), shields, Lurk ambush (85 first volley), Warden repair, Leech lifesteal, attack-move engagement and miner re-targeting all behaved as described.
- **AI attack timing:** first AI attacks were launched at 10:05 / 7:05 / 5:05 against other AIs, consistent with the grace periods; not over-tuned.

Nothing from memory was relevant to this task. My scripts and outputs are in `/tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/`.


### Measurements

**Earliest supreme** (medium map, default options, events off, AI frozen, fog on, real `cmd*` only; my scripts are greedy, not optimal, so these are upper bounds on the true earliest time):

| Faction | Ordered | Finished | With 2000 starting ore |
| --- | --- | --- | --- |
| Marrow (Worldeater) | 2:49–2:58 | 4:42–4:51 (seeds 3, 17, 101; 4:50 with the AI active) | 4:50 |
| Caravan (Leviathan) | 3:56–4:15 | 5:41–5:59 | 4:25 |
| Charter (Sovereign) | 5:44 | 6:59–7:01 | 4:33 |

- **Marrow constraints:** 800 crystal (5 crystal Bores plus free Gorge), 32 Ir from the home seam (0.25/s, 0.75/s gorged), then the 125 s build.
- **Caravan constraints:** 850 crystal and the 115 s build (about 105 s when linked).
- **Charter constraints:** 900 crystal and 1500 ore through 20–24 miners, then 120 s (about 76 s with link, double-Reactor boost and Overcharge).

**All-AI matches** (6 matches, 20 min each): 0 exceptions, 0 NaN.
- First attack launched (AI vs AI) at 10:05 easy, 7:00–7:05 normal, 5:00–5:05 hard.
- AI supremes at 15:35 and 18:55 (hard) and 19:50 (normal).
- Charter AI fleets peaked at 15–27 supply against Marrow's 69–100, with Charter banking 1100–2200 crystal at about 0 ore.

**Stuck units** (three 16-min matches): 6, 13 and 10 episodes of 20 s or more; the longest were 309 s, 279 s and 164 s, and 4 units were still stuck at the end.

**Other measurements**
- 4 labs give 6.2 RP/s, so the 1700 RP tree takes 4.6 min.
- A relic with 2 stations still pays 0.8 RP/s.
- A surging iridium vein lost 6 Ir while the player gained 12.
- Medium map iridium: 2 home veins of 64 and 4 neutral veins of 112.
- Shield: a 150 hit took the Aegis from 1000 to 850 with the hull untouched; it rebooted to about 530 after 23 s.
- Fuzz: 16,538 commands, minimum resources never below 0.
- Determinism hash for seed 3, 5 min, 4 players, chaotic events: 1719217995 in node (three runs) and in the browser (two runs).


### Findings


**[blocker] Supreme unit obtainable before minute 5 (Marrow 4:42, Caravan 5:41, Charter about 7:00)**

- Where: js/game.js cmdTrain (no gate on d.supreme); js/config.js UNITS.sovereign/leviathan/worldeater (requires only the lab-tier station), ABILITIES.gorge (free triple yield)
- What: A scripted human using only cmdBuild/cmdTrain/cmdHarvest/cmdAbility, with fog on, finishes a Worldeater at 4:42-4:51 on a default medium map (ordered at 2:49-2:58; seeds 3, 17 and 101; same result with the normal AI active). A Leviathan finishes at 5:41-5:59 (ordered 3:56-4:15) and a Sovereign at 6:59-7:01 (ordered 5:44). With the menu option Starting ore 2000 the times are Caravan 4:25, Charter 4:33, Marrow 4:50. The scripts are greedy, not optimal, so a good player can be at least this fast. This contradicts the owner's wish that nobody gets a supreme around minute 5.

Binding constraints: Marrow needs 800 crystal (5 crystal Bores plus Gorge, which is free and triples yield 15 s out of every 60), 32 Ir from the home seam (a Bore gives 0.25 Ir/s, 0.75 gorged, so 32 Ir is banked by about 2:50), then the 125 s build. Cradle plus Deepvein take only 56 s. Caravan needs 850 crystal and the 115 s build; Charter needs 900 crystal and 1500 ore through miners, then about 76-91 s with link, boost and Overcharge. The research tree does not gate supremes at all, and iridium is not a brake because every home vein holds 64.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/b_rush.js marrow (or caravan / charter); more seeds and variants in b2.js in the same folder. Saved outputs: r_marrow.txt, r_caravan.txt, r_charter.txt.
- Suggested fix: Add one explicit gate rather than retuning costs. For example, add SUPREME_UNLOCK = 600 in config.js and in cmdTrain return 'Supreme units unlock at 10:00' when d.supreme && G.time < SUPREME_UNLOCK, and grey the card button in ui.js getCard with the same text. The AI is unaffected because its supremeAt is 660 / 960. An alternative is to require the 700 RP 'network' research for supremes, but then Research Lab income must be capped first (see the lab-stacking finding), or it is reachable in about 5 minutes too.


**[major] Over the supply cap, Caravan cannot train Haulers or a new Ark and Marrow cannot hatch Grubs**

- Where: js/game.js cmdTrain: `if (s.used + d.supply * n > s.cap) return ... 'Not enough supply'`
- What: The supply check runs even for units that cost 0 supply. Once used > cap (Haulers, the Ark, Bores or Reactors were destroyed while the fleet survived), every order is refused, including the station-ships that would restore supply.

- Caravan at 29/12: 'Not enough supply - build Haulers' when training a Hauler.
- Caravan that lost its only Ark but kept a Foundry and 5 Tugs (5/0): cannot order ark_p, so it can never rebuild anything.
- Marrow at 40/30 with no Grub alive: cannot hatch a Grub (supply 1), so it cannot grow any station to raise the cap. It is stuck until its own units die.

Charter is not affected because Reactors are built by existing miners. The AI hits this: in the all-AI match medium / hard / seed 44, the Caravan AI sat at 27-29 supply used against a cap of 20 from 10:00 to 12:29 with an idle Ark while ore rose from 270 to 2721, and only recovered when enough ships had died.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/v_checks.js (lines 'A ...' and 'J caravan lost Ark'); AI stall trace: node g_car.js in the same folder.
- Suggested fix: In cmdTrain only apply the supply test when the order needs supply: `if (d.supply * n > 0 && s.used + d.supply * n > s.cap)`. For the Marrow, also let the Grub through when over the cap (for example exempt `d.builder && !d.carry`, or allow it when the player has no Grub alive or queued), since a Grub turns into a +4 supply station.


**[major] Ships wedge between touching rocks, debris or stations for minutes on move and attack-move orders**

- Where: js/game.js moveTo (per-obstacle tangent steering, no unstick) and formation / cmdMove (slots can land in gaps a hull cannot enter)
- What: moveTo blends a sideways tangent for each nearby obstacle independently, so in the V between two rocks the pushes cancel and separate() pins the hull. Home asteroid arcs space rocks about 70 px apart with radius 24, leaving a 22 px gap; a Maw or Windjammer is 44 px wide and tugs and fighters fit, so it is the fleet that jams when it crosses a field.

In three 16-minute all-AI matches I counted 6, 13 and 10 episodes of a unit with a move, attack-move or build order making under 12 px of progress for 20 s or more. Longest: Maw 309 s, Windjammer 279 s (still stuck at the end), 164 s, 156 s, Maw 134 s and 126 s, Fuse 126 s. Mites, Shards, Cutters (in a debris field) and a Grub on a build order were affected too.

A second form: a formation slot 74-103 px away that lies in a gap the hull cannot reach never completes, so the unit keeps its order forever and the AI, which only re-tasks units with no order, never uses it again. A human sees heavies left behind inside asteroid fields.
- Reproduce: cd /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim && node f2.js '{"map":"large","ai":4,"diff":"normal","seed":55,"f0":"charter","f1":"caravan","events":"normal","mins":16}' — prints each episode with position and neighbouring obstacles. Saved outputs: st1b.txt, st2b.txt, st3b.txt.
- Suggested fix: Add an unstick rule in moveTo / updateUnit. Track progress per unit (for example u.stuckT grows while it has moved less than about 0.3 x speed over the last second with a move, amove, attack-chase or build order). After about 1.5 s pick one side (u.detour = ±1 for 2-3 s) and steer with the full tangent of the nearest blocking obstacle on that side only, so it wall-follows around the pair instead of into the V. Also end a move or amove order when the unit is within about r+30 of its slot and blocked, so it is not parked forever. Optionally treat two obstacles whose gap is smaller than the hull as one when choosing the tangent.


**[minor] Iridium veins can be destroyed or doubled by events and Devour**

- Where: js/events.js blackhole.tick (swallowBelow test) and surge.place / surge.start; js/game.js cmdAbility 'devour'; harvest carryMult and the Bore yield line
- What: Three related gaps in the new iridium rules:

- A black hole kills any asteroid with amount < 300 that it captures. Every vein holds 64 or 112, so veins are swallowed outright instead of carried (verified: a vein on the path is gone, 6 veins become 5). A medium map has only 4 neutral veins of 112, and a chaotic game can lose most of the map's iridium. Home veins are safe only because the path stays 1000 from starts.
- Devour excludes relics and hosted rocks but not veins, so a Worldeater eats the nearest vein, including an enemy's home vein, for 1200 hull (verified).
- A Resonance surge can pick a vein and doubles what is delivered: the vein lost 6 Ir and the player gained 12 (verified by setting surgeUntil). Bores double too.

Relics are correctly excluded in all three places.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/v_checks.js (lines starting 'D').
- Suggested fix: In blackhole.tick add `e.type !== 'iridium'` next to the relic test (or always carry veins instead of swallowing them). In devour add `a.type === 'iridium'` to the skip list. In surge.place and surge.start skip iridium, or apply carryMult and the Bore's x2 only when the rock is not iridium.


**[minor] Research Labs stack without limit: whole tech tree in under 5 minutes**

- Where: js/research.js refreshNetwork: `if (b.type===F.roles.lab) p.rpSources.labs += ...` for every lab
- What: Each Research Lab, Chartroom or Deepvein adds 1 RP/s (1.5 when linked). Four linked labs give 6.2 RP/s, so the full 1700 RP tree takes 4.6 minutes for 600 ore and 400 crystal. The README says the tree is about a quarter of an hour with one lab, and research asteroids explicitly do not multiply per station (verified: 2 stations at one relic still give 0.8). This matters more if research is ever used to gate supreme units.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/v_checks.js (line 'C').
- Suggested fix: Pay only the first lab in full, for example the best lab at 1 / 1.5 and each further lab at 0.25, or count just one. Update the README sentence and the lab descriptions to match.


**[minor] A braced Frigate or Battlecruiser ignores attack-move and attack orders**

- Where: js/game.js updateUnit case 'amove' (`else if (!u.braced && moveTo(...))`) and engage (`if (!u.braced) moveTo`)
- What: A plain move un-braces first, but attack-move does not: a braced Frigate given attack-move 600 px away moved 0 px in 10 s and kept the amove order forever. Only braceOnly artillery and Lurks un-brace by themselves. The same happens with a right-click attack on a target outside braced range. A player who box-selects a mixed fleet and attack-moves leaves every braced ship behind with no message.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/v_checks.js (line 'B': 'moved 0 braced true order amove').
- Suggested fix: In case 'amove', when the unit is braced (not braceOnly, not ambush) and has no target in braced range, call cmdAbility([u], 'brace') the same way case 'move' does. Do the same in case 'attack' when the ordered target is out of braced range and the order is not auto.


**[minor] Charter AI banks 1100-2200 crystal while starved of ore and stays at 15-27 fleet supply**

- Where: js/ai.js aiThink: wantCrystal = floor(harvesters / 4) regardless of the bank; fleet pick spends ore on whatever is affordable now
- What: In every all-AI match the Charter AIs sat at 10-76 ore with crystal climbing (for example 759 at 6:00, 1508 at 10:00, 2197 at 12:00), 12 miners with 3 on crystal plus solar arrays, and a fleet that peaked at 15-27 supply. Marrow AIs in the same matches reached 69-100 supply and eliminated them. It is not a hard stall, since it keeps building Interceptors, but a quarter of its income is wasted and it never saves 300 ore for a Battlecruiser. This is the opposite of over-tuned; I flag it so nobody strengthens the AI globally to fix what is a Charter-only allocation issue.
- Reproduce: cd /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim && node c_ai.js '{"map":"large","ai":4,"diff":"normal","seed":55,"f0":"charter","f1":"charter","events":"normal"}' — the per-2-minute timeline shows o (ore) near 0 and c (crystal) rising. Saved outputs: ai1.txt, ai5.txt.
- Suggested fix: Set wantCrystal to 0 (and move crystal miners back to ore) while p.res.crystal > about 400 and ore < about 200. No change to DIFFICULTY numbers is needed.


**[minor] Unrecoverable positions that do not end the match**

- Where: js/game.js cmdTrain / checkVictory; js/config.js (Ark only from the Foundry, Foundry only from the Ark; no ore trickle for Charter or Caravan)
- What: Three dead ends where the player stays 'alive' with nothing to do:

- Charter or Caravan with no workers and under 50 ore can never earn again (verified: 40 ore, 'Not enough resources', still alive after 60 s). Marrow is safe thanks to the Heartrock trickle.
- Caravan that loses the Ark and every Foundry keeps Gun Rafts, Haulers and so on but can never build anything again. With a Foundry left it is blocked by the supply bug above.
- A rival whose only remaining station is a spent husk Bore (or a lone Solar Array or packed ship) stays alive (verified: alive true, over null), so the human must hunt the last husk to win.

These are standard RTS behaviour rather than crashes, listed so the owner can decide.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_sim/v_checks.js (lines starting 'J').
- Suggested fix: Optional: let a headquarters train one worker for free when the player has no worker and cannot afford one. Do not count husk Bores (e.husk) as a base in isBase, or reveal a player's last stations on the minimap when they have no headquarters and no production left.


## Player-facing bugs (menus, HUD, renderer, audio)

Read-only scout of the player-facing layer: no blocker or major bug found, and no repo file was touched (git status clean). I found 10 minor issues, 7 reproduced by running and 3 from code or screenshots only.

**What I ran** (Playwright + Chromium over http on port 8802, plus file://; server stopped by pid afterwards):
- **Full flow at 1024x640, 1400x850 and 1920x1080 with real clicks and keys:** splash, home, skirmish setup, match, Tab research, Esc pause menu, leave, second match, forced victory, end dialog, home, third match. No page errors, no failed or 404 requests at any size. One gap: the 1920 run never reached the end dialog (victory had not registered within the 3 s wait), so the end screen was exercised only at 1024 and 1400.
- **State reset:** listener counts are identical after three matches, there are no intervals, and one AudioContext is created only after the first gesture. `renderer.info.memory` stays at 518 geometries / 38 textures and 42 programs.
- **Longer matches:** four back-to-back 5-minute matches with 3 AI and events on stayed at 521–523 geometries / 37 textures with a flat heap.
- **Every unit and building of every faction, spawned for two players, 300 steps with render, minimap and HUD:** zero exceptions over http and over file://. 3D objects are removed on death (5–6 left, all neutral).
- **Command cards for every own-faction type at all three sizes, rich and poor:** no duplicate or reserved hotkeys, no missing icons, nothing off-screen. Iridium cost is shown on the buttons, and a click says how much iridium is missing. Only one cosmetic clip: the "Attack-move" label on Lancer and Worldeater at 1024.
- **Settings:** all seven persist to localStorage, survive a reload, apply (bloom pass, render target size, reduced motion) and restore to defaults.
- **Input:** drag-select, Ctrl+1 / 1, build hotkey and Esc cancel, P pause, research during pause, minimap jump, edge scroll, wheel zoom limits and resize all behave.
- **Research screen:** Tab toggles it, the sim is frozen, it is labelled "Game paused", buying by mouse works, and a backdrop click closes it.
- **Fog:** with a full enemy base and a third-party battle hidden in fog, nothing of the enemy is drawn: no links, pulses, domes, shots, relic ownership, minimap dots or audio cues. The one leak is wrecks (finding 3).
- **Audio:** no crash without AudioContext. Cues are rate-limited: 104 oscillators over a 600-step 140-ship battle.
- **WebGL:** context loss recovers fully on restore, but gives no message while lost (finding 2). With no WebGL at all, the menu shows a clear message and Launch is disabled.
- **Packaging:** package.json "files" covers everything loaded. Every unit, building, ability and asteroid type has an icon and every model file exists.

**Not verified:** nothing was run inside Electron, so the fullscreen/Esc finding and the desktop shell are assessed from code only. The AZERTY finding is also from code only.

**Loading screen:** a boot splash with a progress bar already exists (#launchBay in js/render.js). Match launch itself costs 7–14 ms in `startGame` plus a 9–39 ms first frame even on Colossal with 7 AI, so a match-start loading screen would be cosmetic, not needed to hide a freeze.

**Owner's rules:** there are no circular frames in the current UI (portrait and tech icons are rounded squares), so the fill-the-circle rule is not violated. The main menu and splash are left-aligned over the key art, which is GPT's design, and I left that as a note, not a finding.

**From memory:** only the two index lines were used (circular frames must be filled and UI kept centred; SpriteCook is no longer used). Nothing in memory asked for any action.

Scripts and screenshots are in /tmp/claude-0/s/321836984129/scratchpad/w4_bugs_view/ (flow.js, cards.js, interact.js, misc.js, fog.js, spawnall.js, ctxloss.js, audio.js, mem3.js, paused.js, focus.js, nowebgl.js, launch.js, splash.js; PNGs prefixed f_, card_, i_, m_, fog_, ctx_, menu_).


### Measurements

Boot to menu (software GL): 5.5 s at 1024x640, 5.7 s at 1400x850, 23 s at 1920x1080; 0 failed requests.
renderer.info.memory: 516/23 (geometries/textures) at menu, 518/38 in a match, unchanged across 3 short matches; 521–523/37 across four 5-minute 3-AI matches; programs 42 throughout; JS heap flat at 103 MB.
Spawn-all: 144 spawned entities x 3 factions, 300 steps, 0 step/render/HUD errors over http and file://; 5–6 objects left after killing everything.
Launch cost (JS CPU): startGame 7 ms medium/1 AI, 10 ms huge/7 AI, 14 ms colossal/7 AI; first render 39/15/9 ms; second render 2–3 ms.
Audio: 16 oscillators at match start (voices); a 600-step 140-ship battle added 104 oscillators for 1102 cue requests; 1 AudioContext, created on first gesture.
Listeners: identical counts after 3 matches (3 window keydown, 2 mousemove, 2 pointerdown); 0 setInterval.
Fog test: 0 enemy objects, links, domes, shots or cues in fog; up to 13 wrecks visible in explored fog.


### Findings


**[minor] Esc and P still act behind the Victory/Defeat dialog**

- Where: js/ui.js onKey (lines 370-371); js/menu.js pauseMenu (line 37)
- What: While the end dialog is up the keyboard handler still runs. Esc opens the pause menu underneath the dialog (#end is drawn above #menu), starts the menu music and makes the HUD inert. Clicking 'Keep watching' then reveals a 'Paused / Resume / Leave match - progress will be lost' menu on a finished game. P also toggles the pause overlay under the dialog, so 'Keep watching' can land on a frozen, blurred game. Tab is correctly blocked. Reproduced at 1024 and 1400 (victory did not register in the 1920 run); screenshot f_1400_m1_end_esc.png.
- Reproduce: Start a skirmish, destroy the last enemy station (or run kill(e) on every enemy building), wait for 'Victory', press Esc. menuOpen() is true and the panel page is 'breakMenu' while #end is still shown. Script: flow.js.
- Suggested fix: In onKey, return early while $('end').style.display==='flex' (optionally map Esc to 'Keep watching'). In pauseMenu(), return if the end dialog is shown. After 'Keep watching', open the menu on a page without 'progress will be lost' wording.


**[minor] WebGL context loss: black battlefield, sim keeps running, no message**

- Where: js/render.js startRender (no webglcontextlost/restored handlers; only three.js's own)
- What: When the GL context is lost (driver reset, GPU process crash, sleep/resume) the 3D canvas goes black but the HUD, 2D overlay and simulation carry on; the clock advanced from 0:05 to 0:07 while lost. The player can lose units to an invisible fight and is told nothing. On restore, three.js rebuilt everything and the picture came back correctly, a new match also rendered, and only harmless 'delete: object does not belong to this context' warnings were logged. If the context never comes back there is no hint to restart.
- Reproduce: In a match: const x=renderer.getContext().getExtension('WEBGL_lose_context'); x.loseContext(). Screenshot ctx_1lost.png shows a black field with a live HUD; x.restoreContext() gives ctx_2restored.png. Script: ctxloss.js.
- Suggested fix: In startRender add glCv.addEventListener('webglcontextlost', ...) that sets UI.paused=true and shows a short centred notice ('Graphics were reset - restoring...'). On 'webglcontextrestored' call scalePipeline(), hide the notice and unpause. If not restored after about 10 s, change the notice to ask the player to restart.


**[minor] Fog leak: wrecks from battles in explored fog appear live**

- Where: js/game.js isVisible (lines 1012-1017), used by js/render.js syncEntities and renderMinimap
- What: Wrecks are kind 'asteroid', and asteroids are shown whenever their fog cell was ever explored. A battle between other players in an explored but currently unseen area therefore drops wreck models on the ground and dots on the minimap in real time, revealing where and when fights happen. Everything else was clean in the same test: enemy stations, links, arteries, shield domes, shots, blasts, relic ownership labels, lasers, explosions and audio cues are all hidden in fog.
- Reproduce: fog.js: start as Charter with 2 AI, spawn a player-2 fleet next to player 1's base, fill G.fog.explored with 1, run 150 steps. The visible-object list contains 'neutral:wreck' (13 for charter and caravan rivals, 3 for marrow) while fog.visible at that base is 0. Screenshot fog_charter.png shows the wreck sprites; fog_charter_revealed.png shows the hidden battle.
- Suggested fix: Treat temporary neutrals (wreck, hulk; anything with decayAt) as visible only once they have been seen: keep a view-side WeakSet in render.js that records a wreck when its cell is in fog.visible, and have isVisible return false for unrecorded wrecks. Ore and crystal rocks can keep the explored rule.


**[minor] Suns and dust keep animating while paused and with Motion: Reduced; spin speed depends on frame rate**

- Where: js/space.js syncSpace (lines 188-195)
- What: The scenery animation uses performance.now() instead of G.time and never checks reducedMotion. With the game paused by P, all 8 'turn', 2 'spin' and 4 'pulse' objects still changed between two frames 0.7 s apart, and the result was identical with Motion set to Reduced. The README says reduced motion freezes the drifting sky. The 'turn' kind adds rate*0.016 every frame, so it turns 2.4 times faster on a 144 Hz screen and slower when fps drops.
- Reproduce: paused.js: in a match set UI.paused=true, call render(), wait 700 ms, call render() again and compare the rotation/scale of every spaceAnim entry. Repeat with settings.motion='reduced'. Both runs report every turn/spin/pulse object changed.
- Suggested fix: Use const t = reducedMotion.matches ? 0 : G.time and make 'turn' absolute (rotation.z = base + rate * t * 60 * 0.016) instead of incrementing per frame. This freezes it on pause and in reduced motion and makes it frame-rate independent.


**[minor] HUD buttons keep keyboard focus after a click; Enter re-fires them**

- Where: js/ui.js initUI ($('findIr') click, lines 25-36; #forecast chips, lines 69-72)
- What: After clicking the Iridium counter, document.activeElement stays #findIr. Pressing Enter later jumps the camera back to an iridium vein and prints the hint again. Forecast chips are also <button> elements and inherit the same behaviour. Space is safe because its keydown is cancelled, and the Research and Menu buttons already blur themselves.
- Reproduce: focus.js: click the Iridium counter (camera goes to the vein at 1326,2150), press Space (camera goes to the base at 972,2179, focus still on findIr), press Enter: camera jumps back to 1326,2150.
- Suggested fix: Blur the button at the end of the findIr and forecast click handlers (ev.currentTarget.blur()), or stop HUD buttons taking focus with a mousedown preventDefault on #topbar and #forecast.


**[minor] Settings 'Enter fullscreen' uses HTML fullscreen, where Esc exits fullscreen (not run in Electron)**

- Where: js/menu.js initFrontMenu (lines 101-109); desktop/main.js F11 handler (line 22)
- What: The Settings button calls document.documentElement.requestFullscreen(). In Chromium, Esc is reserved for leaving element fullscreen, yet Esc is the game's key for cancel, clear selection and open menu, so a player who uses this button is likely thrown out of fullscreen on every Esc. F11 in the desktop shell uses window fullscreen instead and does not have this problem, but the button label ('Enter fullscreen') does not follow F11, and the two modes can stack. I could not run Electron here, so this is from code and known Chromium behaviour.
- Reproduce: In the desktop app: Settings > Enter fullscreen, start a match, select a ship, press Esc. Expected: selection clears. Likely: the window leaves fullscreen.
- Suggested fix: Smallest change: after requestFullscreen() succeeds call navigator.keyboard?.lock?.(['Escape']) and unlock on exit, so Esc reaches the game. Cleaner for the desktop app: add a small preload with an IPC 'toggle-fullscreen' that calls win.setFullScreen, use it from the button, and take the label from the window state so it also follows F11.


**[minor] Control groups read the typed character, so non-QWERTY number rows need Shift (from code)**

- Where: js/ui.js onKey (lines 378-387)
- What: Groups are detected with k >= '0' && k <= '9' on ev.key. On AZERTY and similar layouts the unshifted number row produces & é " ' ( and so on, so 1-9 does not recall a group and Ctrl+1-9 does not save one unless Shift is also held. Letter hotkeys are fine because they follow the printed letter. Not reproduced: the test browser uses a US layout.
- Reproduce: Switch the OS keyboard layout to French (AZERTY), select ships, press Ctrl+1, deselect, press 1: nothing is recalled.
- Suggested fix: Detect digits by physical key: const m = /^(Digit|Numpad)(\d)$/.exec(ev.code); const k = m ? m[2] : ev.key.toLowerCase(); then use k for the group logic.


**[minor] At the 1024x640 minimum window, menu pages cut content off with no scroll cue**

- Where: style.css .setup (line 63), #options (lines 404, 419-429); index.html start-positions select
- What: On Settings the 'Restore defaults' button is sliced in half at the bottom and the 'Saved on this device' status line is below the fold. On Map settings the seed field and 'Randomize options' are sliced mid-control, and the first select shows 'Ring (evenly sp' truncated. Both regions scroll with the wheel, but no scrollbar or fade tells the player there is more. With the no-WebGL notice showing, the Opponents/Difficulty row is also cut.
- Reproduce: Open the game at 1024x640, Home > Settings (screenshot menu_opt_1024.png), and Play skirmish > Map settings (screenshot menu_map_1024.png).
- Suggested fix: Give .setup and #options a visible thin scrollbar (scrollbar-width: thin with a themed colour) or a bottom fade mask, and trim the vertical rhythm in the max-height:720px block so Settings fits. Shorten the option label to 'Ring (even)' or let that select span two columns.


**[minor] Research button loses its 'Research' label and Tab hint at the minimum window width**

- Where: style.css @media(max-width:1080px) (lines 328-330)
- What: Below 1081 px wide, which includes the app's 1024 minimum, the button hides its text and the Tab key hint and shows only a small tree icon with '0 RP +0.2/s'. A first-time player on a small window has no visible cue that this opens the tech tree or that Tab does it; the only label is a hover tooltip. There is room: the top bar has about 50 px free between the button (ends at x=701) and the clock group (starts at x=752) at 1024.
- Reproduce: Run at 1024x640 and start a match; compare the top bar in i_1024_zoomout.png with f_1400_m0_hq.png.
- Suggested fix: Keep the 'Research' word (or at least the Tab hint) down to about 900 px by tightening the resource gaps first; hide the label only in the existing 800 px breakpoint.


**[minor] Locked and unaffordable command buttons look the same and do not say why until clicked**

- Where: js/ui.js getCard (lines 190-194 and 205-208); style.css .cmd.off (line 207)
- What: A build or train button is dimmed with the same style whether it needs another station first (for example Sovereign needs a Research Lab, Aegis Pylon needs a Shipyard) or the player is short of ore, crystal or iridium. The tooltip lists only description and cost. The reason appears only as a message after a click. Station orders say just 'Not enough resources' without naming the resource; training does name missing iridium ('Need 8 more iridium - find a lime Ir vein').
- Reproduce: As Charter with 150 ore, select a Miner Drone: every button except Stop is dimmed identically (card_1024_miner.png). Hover Aegis Pylon: the tooltip has no 'Requires Shipyard'. Click Research Lab with 150 ore and 0 crystal: the message is 'Not enough resources'.
- Suggested fix: In getCard add the reason to the tip and sub-line: when locked, tip += '\nRequires ' + BUILDINGS[d.requires].name and add a 'locked' class (small padlock, as the tech tree already has). When unaffordable, colour the short resource's number red in costHTML and have run() say which resource and how much is missing, reusing the iridium wording.


## Performance profile and graphics-quality proposal

Read-only scout complete; no repo files were edited, nothing committed, and my server on port 8803 is stopped.

**Verdict:** the simulation is not the fps problem. The cost is on the view side: an always-maximum GPU pipeline with no real quality settings, one draw call per ship part, and a heavy 2D overlay in battles.

**How far to trust the numbers:** nothing was measured on a real GPU or inside Electron.
- **JS milliseconds** come from Chromium with the ANGLE null backend (all WebGL calls are issued, nothing is rasterised), 640x360, tight loop, profilers on. They are JS-side CPU only.
- **GPU-side costs** are relative deltas on the SwiftShader CPU rasteriser at 1920x1080, plus reasoning from code. SwiftShader overstates trig-heavy shaders and understates memory bandwidth (MSAA on RGBA16F).
- **Not measured:** HUD compositor cost, and natural 20-minute late-game states. All-AI matches shrink or end by 9-20 minutes; the largest natural entity count was at 5 minutes.

**Simulation (A):** 0.12-1.4 ms mean per step in natural matches; 0.85 ms with 150 ships and 1.72 ms with 300 ships in a synthetic battle. That is under 6% of the 33 ms step. Spikes reach 12-43 ms and are mostly garbage collection.

**Render CPU (B), JS per frame (p50):**

| Scene | Frame JS (ms) | Draw calls |
| --- | --- | --- |
| Home at match start | 2.7 | 94 |
| Late-game base | 5.0 | 300 |
| Whole map | 5.8-6.4 | 228-446 |
| 150-ship battle | 10.5 | 855 |
| 150-ship battle, 147 selected | 12.8 | 842 |
| 300-ship battle | 16.2 | 1623 |

A 300-ship battle is already at the whole 60 fps budget on the main thread before any GPU time.

**GPU (C):**
- The scene always renders at up to 1920x1080 into a 4x MSAA half-float target, with bloom, a 2048² soft shadow map and 17 point lights unrolled into every lit shader.
- The only user knobs are resolution 100/85/70% and bloom on/off.
- The on-screen canvas additionally carries its own MSAA, depth and stencil at full device resolution, used only for one full-screen quad.

**Match start (D):** cheap. `newGame` takes 5-19 ms and the first frame 12-160 ms of JS, with no new shader programs. A match loading screen only has to cover about 0.1-0.3 s plus first-use GPU uploads; the long wait is the boot, which the existing splash already covers.

**Electron (E):** `desktop/main.js` sets no GPU switches, the renderer does not request the high-performance GPU, there is no software-renderer detection, and `backgroundThrottling:false` keeps rendering at full rate when the window is hidden.

**Graphics quality design** (Low / Medium / High / Ultra + Auto with dynamic resolution, fps cap, fps counter) is spelled out in the first finding's fix.

**From memory:** the stored "UI centred and clean" preference shaped the fps-counter placement (small, in the top bar). The stored SpriteCook note is marked superseded and was not used.

Everything is in `/tmp/claude-0/s/321836984129/scratchpad/w4_perf/`:
- **Scripts:** `simA.js`, `simB.js`, `viewB.js`, `viewC.js`, `gpuProxy.js`, `inv.js`, `misc.js`, `prog.js`, `counts.js`
- **Raw outputs:** `simA_medium.txt`, `simA_large.txt`, `simB.txt`, `viewB.txt`, `viewB_null.txt`, `viewC.txt`, `gpuProxy.txt`, `inv.txt`, `misc.txt`
- **Screenshots (SwiftShader, 1920x1080):** `s1_home_start.png`, `s2_lategame_base.png`, `s2b_lategame_wholemap.png`, `s3_battle150.png`, `s3b_battle150_selected.png`, `s4_battle300.png`, `s5_wholemap_start.png`


### Measurements

METHOD
- Dev VM, 4 cores. Absolute fps under SwiftShader is not used anywhere.
- Sim: stepGame timed in a tight loop, 600 steps per sample; CDP Profiler at 200 us.
- Render JS: ANGLE null backend, 640x360, tight loop of 90 frames after 30 warm-up, CPU and heap samplers on. Values are JS-side only and somewhat inflated by the samplers: stepGame reads 2.7-3.5 ms here versus 0.85-1.7 ms standalone.
- Earlier SwiftShader and rAF-paced runs (viewB.txt, viewB_small.txt, viewB_null.txt) are contaminated by rasteriser threads and cold caches; I use them only for draw-call, triangle and object counts.

(A) SIM, ms per stepGame (mean / p95 / max over 600 steps)
medium, 3 players, seed 3 (all Caravan):
- 5 min: 1.43 / 9.4 / 43.4 (114 units, 25 buildings, 183 asteroids); measured while other processes ran
- 10 min: 0.72 / 4.2 / 29.2 (75 units, 34 buildings)
- 20 min: match over at 14:37; 0.35 / 1.3 / 20.7
large, 4 players, seed 3:
- 5 min: 1.08 / 6.2 / 16.7
- 10 min: 0.79 / 3.2 / 21.3
- 20 min: 0.60 / 1.1 / 11.5
medium, seed 7 (all Charter), run alone:
- 5 min: 0.32 / 0.9 / 11.9 (71 units, 15 buildings)
- 10 min: 0.32 / 0.3 / 25.8
- 20 min: 0.13 / 0.2 / 25.8
large, seed 11 (Marrow + 3 Charter), run alone:
- 5 min: 0.37 / 0.6 / 13.8 (93 units, 31 buildings, 272 asteroids)
- 10 min: 0.12 / 0.2 / 4.9
- 20 min: 0.12 / 0.3 / 0.8 (over at 15:15)
Synthetic battles (HP x12 so the fight lasts):
- 150 ships: 0.85 / 2.1 / 8.1 (max 38 shots, 122 fx)
- 300 ships: 1.72 / 3.0 / 11.2 (max 65 shots, 194 fx)
Sim self-time, 300-ship battle: separate 48.0%, acquire 16.7%, updateUnit 6.4%, engage 2.4%, GC 2.2%, rebuildGrid 1.7%, dist 1.5%.
Sim self-time, economy phase (large, 5 min): separate 18%, nearestDropoff 7.4%, rebuildGrid 6.9%, moveTo 5.4%.
Per-part maxima seen: aiThink 9.7 ms, rebuildGrid 25.6 ms (GC landing inside it), updateEvents 15.4 ms.
Math.hypot micro-benchmark (node 22): 37 ns per call versus 7.5 ns for Math.sqrt(x*x+y*y); 36.7% of results differ in the last bit.

(B) RENDER JS, ms per frame (frame p50 / min; then parts)
- home at start: 2.7 / 1.5; render 2.72 (present 1.38, drawDetails 0.66, syncEntities 0.23, syncWorld 0.09), stepGame 0.45, updateHUD 0.12, minimap 0.05 every third frame; 218 KB allocated per frame
- whole map at start: 5.8 / 3.3; render 6.0 (present 3.71, drawDetails 1.21, syncEntities 0.60); 385 KB per frame
- late-game base (9 min, Charter, 9 buildings, 41 units): 5.0 / 2.4; render 5.2 (present 3.24, drawDetails 0.67, syncEntities 0.52); 285 KB per frame
- late-game whole map: 6.4 / 3.9; render 5.8 (present 3.02, drawDetails 1.20, syncEntities 0.60); 507 KB per frame
- 150-ship battle: 10.5 / 7.4; render 10.46 (present 5.08, drawDetails 1.74, syncEntities 1.07, other overlay about 2.3), stepGame 2.74; 1.2 MB per frame
- 150-ship battle with 147 selected: 12.8 / 10.3; render 12.88, of which the rest of the overlay including selection rings is about 6 ms; 1.98 MB per frame, 1.08 MB of it in gCircle
- 300-ship battle: 16.2 / 12.8; render 13.35 (present 6.75, drawDetails 2.29, syncEntities 1.22, other overlay about 2.9), stepGame 3.55; 2.33 MB per frame
Not broken out separately: syncEffects 0.01-0.19, conduits.sync at most 0.014, syncEvents under 0.03, mixSpace (audio) under 0.005, researchOverlay 0.02-0.09, fog update inside syncWorld under 0.1.
Top allocators in the 300-ship battle (KB per frame): separate 588, gCircle 263, acquire 252, Math.hypot 243, three renderBufferDirect 157, worldToScreen 95, drawPayload 77, syncEntities 64.
2D overlay calls per frame at 1920x1080:
- home: 37 stroke, 34 fill, 12 radial gradients, 12 fillRect
- 300-ship battle: 3435 stroke, 3533 beginPath, 583 fillRect, 265 createRadialGradient, 252 drawImage, 875 save
- with 147 selected: 4428 stroke, 843 fillRect
HUD: about 6 DOM mutations per frame even when nothing changes.

(C) GPU-SIDE DATA
renderer.info per frame (includes shadow and post passes):
- home: 94 calls, 20.9k triangles
- whole map at start: 228 calls, 133k triangles, 64 shadow casters (44k triangles)
- late base: 300 calls, 99k triangles, 46 casters (29k)
- late whole map: 446 calls, 183k triangles, 67-71 casters (43-45k)
- 150-ship battle: 855 calls, 246k triangles, 843 visible meshes for 145 ships
- 300-ship battle: 1623 calls, 481k triangles, 1609 visible meshes, 3334 scene objects
Constant: 2160 points, 20 lights of which 17 are point lights, 42-43 programs, 38 textures, 518-530 geometries.
Meshes per model: fighter 6, frigate 7, cruiser 7, lancer 9, miner 10, cutter 10, tug 9, skiff 8, mite 6, shard 6, maw 4, windjammer 13, leviathan 13 (11.8k triangles), sovereign 9 (11.6k), worldeater 7 (10.8k). Stations 3-10 meshes and 1.7-4.9k triangles. Materials per model: paint, team_livery, hot, lights.
Render targets (identical for 1080p, 1440p, 4K at 100%, 4K at 150%, 4K at 200%):
- scene 1920x1080 RGBA16F, 4x MSAA, with depth
- two composer buffers 1920x1080 RGBA16F, with depth
- bloom: bright 960x540 plus 5 horizontal and 5 vertical mips from 960x540 down to 60x34, RGBA8 with depth
- about 173 MB by my estimate, plus a 2048² shadow map (16 MB)
- passes: RenderPass (shadow, MSAA scene, resolve, copy), UnrealBloomPass (about 13 full-screen draws), finish ShaderPass to screen
Canvas sizes: the GL canvas and the 2D overlay are both VW*DPR, so 3840x2160 on any 4K setup and 2560x1440 at 1440p. The GL canvas is created with antialias on and default depth and stencil.
Textures: library about 59 MB with mips (veil 1672x941, titanium 1024² at aniso 8, accretion 1024², 8 planets and 4 sun surfaces at 1024x512, others); 2D sprite sheets are explosion 1024² and smoke 512².
HUD backdrop-filter blur(12px): 4 panels at idle (resources 512x46, timing 174x46, sector 226x226, readout 281x58), 98,930 px or 4.8% of 1080p, plus chips and the command card. Panel background alpha is 0.93-0.98.
SwiftShader proxy, ms for present() plus forced sync at 1920x1080 (home / 150-ship battle / whole map):
- baseline: 472 / 726 / 551
- bloom off: 385 / 628 / 473
- scale 70%: 320 / 478 / 389
- scale 50%: 236 / 344 / 288
- MSAA off: 372 / 512 / 419
- backdrop off: 355 / 592 / 433
- fog plane off: 429 / 674 / not applicable
- shadows off: 480 / 650 / 522
- 4 point lights instead of 17: 454 / 619 / 504
- combination (4 lights, no shadows, no bloom, 70%): 254 / 356 / 299
- the same plus no MSAA: 209 / 268 / 232
- baseline repeated: 476 / 697 / 532

(D) START-UP AND MATCH START
- Boot to interactive menu: 5.1-6.2 s with the null backend (JS, 88 GLB files, textures); 12-18 s on SwiftShader.
- Match start, JS only: startGame 13-41 ms (newGame 5-19 ms: medium 6.2, large with 5 AI 4.6, colossal with 7 AI 8.9).
- First render(): 59-160 ms for the first match of a session, 12 ms for later matches. In the 59 ms case: present 14, buildSpace 8, drawDetails 6, researchOverlay 18 (first font use), syncEntities 4.
- Second frame 4-36 ms, third 3-8 ms.
- New shader programs at match start: 0. New textures on the first match: 15.
- First 60 sim steps: max 3.2 ms.
- One program does compile mid-match: the sun surface shader, the first time a sun is on screen (42 to 43 programs in all three faction runs).
- No other new programs in 10 minutes of all-AI play with chaotic events.


### Findings


**[blocker] GPU pipeline is fixed at maximum quality with almost no settings**

- Where: js/render.js:44-58 (renderer, shadows), 136-192 (initBloom / makeSmoothTarget / scalePipeline), js/menu.js:3,71-75 (only resolution 100/85/70% and bloom)
- What: Every machine renders the scene at min(DPR,1.5,1920/VW,1200/VH) scale, i.e. up to 1920x1080, into a 4x MSAA RGBA16F target with depth. On top come a resolve, a copy pass, UnrealBloom (about 13 full-screen draws over 11 targets), a 2048² PCF-soft shadow map every frame, and a finish pass. I estimate the render targets at about 173 MB. A 1366x768 laptop still gets 4x MSAA half-float, bloom and shadows. SwiftShader proxy (home / 150-ship battle / whole map, ms): baseline 472/726/551; scale 70% 320/478/389; scale 50% 236/344/288; MSAA off 372/512/419; bloom off 385/628/473; combination of 4 lights, no shadows, no bloom, 70% 254/356/299; the same plus no MSAA 209/268/232. That is 2.2-2.7x less pixel work available from settings alone.
- Reproduce: node /tmp/claude-0/s/321836984129/scratchpad/w4_perf/gpuProxy.js and inv.js (server on 8803); results in gpuProxy.txt and inv.txt.
- Suggested fix: Add settings.quality = auto|low|medium|high|ultra in the existing Settings page, applied by one applyQuality() that calls scalePipeline and re-warms shaders once.

Knobs per preset:
- LOW: render scale 0.6; MSAA 0; bloom off; shadows off; point lights 2 flash + 1 event + 1 sun; backdrop = horizon only (no deep-sky quads, pinlights halved); overlay effects reduced (no wake trails, no orbit lights or asteroid sparkles, halos from a cached sprite, max 60 fx); station links on Low = the existing solid rails, without Charter collars or the Caravan helix; anisotropy 1; overlay canvas DPR 1.
- MEDIUM: scale 0.8; MSAA 2; bloom on at half internal resolution with 3 mips; shadows 1024, PCF, refreshed every 2nd frame; lights 4+2+2; full backdrop; wake trails capped at 5 segments; anisotropy 4.
- HIGH (today's look): scale 1.0; MSAA 4; bloom with 5 mips; shadows 2048 PCF-soft; lights 8+6+3; anisotropy 8.
- ULTRA: scale 1.0 with the internal cap raised to 2560x1440; MSAA 4; shadows 4096 on desktop GPUs; anisotropy 16; overlay DPR up to 2.

AUTO (default): start at Medium, or Low if WEBGL_debug_renderer_info reports SwiftShader, llvmpipe or Basic Render. Keep a smoothed frame time. If it stays above 1.15x target for 1 s, lower render scale by 0.1 (floor 0.5). If below 0.8x target for 3 s, raise by 0.05 (ceiling = preset scale). Only setSize on a 0.05 change so targets are not reallocated every frame. If scale sits at the floor for 5 s, drop one preset; never auto-raise a preset during a match.

Also:
- fps cap: Off / 30 / 60 / 120, implemented in loop() by skipping render() until the interval has elapsed (the sim accumulator is unchanged).
- fps counter: optional small readout in the top bar next to the clock (fps and ms, updated twice a second), keeping the HUD clean.

Make light counts, MSAA and shadow type preset-time constants, because changing them recompiles shaders; reuse warmScene behind the splash.

Expected gain: about 2-2.5x GPU headroom on Low/Medium machines. Risk: medium. Preset changes need a shader re-warm, and the MSAA target must be disposed and recreated.


**[major] On-screen canvas wastes GPU memory and fill at high resolution**

- Where: js/render.js:44 (new THREE.WebGLRenderer({canvas, antialias:true})), 76-82 (resize: setPixelRatio(DPR), cv.width = VW*DPR), 185-192
- What: The 3D scene is never drawn to the canvas when the composer or plain path is active; only one full-screen finish quad is. But the canvas is created with antialias:true and three's default depth and stencil, at VW*DPR. inv.txt shows 3840x2160 on every 4K setup and 2560x1440 at 1440p, while the internal scene stays 1920x1080. By my estimate that is roughly 300 MB at 4K and 75 MB at 1080p of multisampled colour, depth and stencil, resolved every frame. The finish shader (6 texture taps plus tone curve) also runs at full device resolution: 8.3 MP at 4K versus 2.1 MP internal. The 2D overlay canvas is likewise VW*DPR and is fully cleared and redrawn each frame. powerPreference is not set.
- Reproduce: node inv.js, see glCanvas / overlayCanvas / targets per monitor in inv.txt; read render.js:44 and 76-82.
- Suggested fix: Probe WebGL2 once on a throwaway canvas. If available, create the renderer with {antialias:false, depth:false, stencil:false, powerPreference:'high-performance'}; keep today's flags only for the WebGL1 direct path. Size the GL drawing buffer to the internal render size (renderer.setSize(w,h,false) with the scalePipeline size) and let CSS stretch it. Cap the overlay canvas DPR at 1 for Low and 1.5 otherwise.

Expected gain: removes a 4x MSAA resolve plus a 4K full-screen pass per frame, and hundreds of MB at 4K; noticeable on integrated GPUs and at 1440p/4K. Risk: low to medium. Overlay coordinates already go through VW/VH and DPR. Check that the black-hole lens uniform (uses VW/VH) and mouse picking are unaffected.


**[major] One draw call per ship part: 855 calls for 150 ships, 1623 for 300**

- Where: js/render.js:738-768 (useModelFile clones the whole glTF tree per entity), 882-970 (syncEntities), three.js renderBufferDirect
- What: Each ship is a Group of 4-13 meshes (fighter 6, frigate 7, lancer 9, miner 10, cutter 10, windjammer 13, mite 6) with 3-4 materials. Measured: 843 visible meshes for 145 ships, 1609 for 279; scene objects 1904 and 3334. present() costs 5.1 ms JS in the 150-ship battle and 6.75 ms in the 300-ship battle, the largest single part of the frame, before driver and GPU-process time. Rocks are already instanced; ships and stations are not. Triangles are fine (481k at 300 ships).
- Reproduce: NULLGL=1 node viewC.js (parts.present and info.calls in viewC.txt / viewB.txt); model table in misc.txt.
- Suggested fix: Step 1 (safe): at load, in loadModelFiles after prepareMesh/finishSurface, merge all meshes of a model that share a material and are not under an animated node (legs, sails, booms, gullet, feelers, finL, finR, slide, tail, spin, head, core, flame, cargo) into one geometry per material, with node transforms baked in. That gives about 3-5 draws per ship instead of 6-13, roughly 40% fewer calls.

Step 2 (bigger): InstancedMesh per (type, sub-mesh) for the mass units (fighter, frigate, mite, shard, skiff, cutter), with team colour in instanceColor and animated nodes as their own instanced batches. That gives about 40-80 draws for a 300-ship battle and present under 1.5 ms.

Step 3: LOD. When a unit is under about 14 px on screen, hide hot/lights/flame sub-meshes or draw the hull batch only.

Risk: step 1 low (vertex formats per material are identical within a model; keep userData node lookups). Step 2 medium-high because it touches the new animation code in articulate/moveHull; do it only for types without leg or brace states first.


**[major] 2D overlay issues thousands of canvas calls per frame in battles**

- Where: js/render.js:1459-1500 (halo/trail/beam/flecks/sheet), 1735-1860 (drawDetails), 1981-2027 (traffic: wake trails, orbit lights, asteroid sparkles), 1138-1170 and 1580-1672 (fx)
- What: 300-ship battle, per frame: 3435 stroke(), 3533 beginPath(), 583 fillRect, 265 createRadialGradient, 252 drawImage, 875 save/restore, mostly under globalCompositeOperation 'lighter'. Home view: 37 strokes. JS cost is about 5 ms of the 13.4 ms render (drawDetails 2.29 plus fx, bars and marks). The raster of about 4,000 small additive paths on a full-resolution canvas happens in the GPU process and is not in that number. The wake alone is up to 11 segments x 2 strokes per moving ship; every engine glow builds a new radial gradient each frame.
- Reproduce: NULLGL=1 node counts.js (per-frame 2D call counts); viewC.txt parts.
- Suggested fix: - Replace halo()'s per-call createRadialGradient with drawImage of a pre-rendered 64 px white glow sprite, tinted once per colour into a small cache (canvas keyed by colour). Same look, no gradient objects.
- Draw each ship's wake as one polyline (one beginPath and 2 strokes per ship instead of 22), or batch all wakes of one colour into a single path per width bucket.
- Cull by size: skip wake, orbit lights and sparkles when r is under about 6 px (zoomed out), and skip flecks under the same threshold.
- Hoist ctx.save/restore and the 'lighter' switch out of traffic() to once per drawDetails pass.
- Tie caps to the quality preset (see the first finding).

Expected gain: canvas calls drop about 5-8x in battles and overlay JS by about 3 ms at 300 ships. Risk: low, visual parity is easy to check by screenshot.


**[major] 17 point lights are unrolled into every lit fragment shader**

- Where: js/render.js:51-53 (8 flash + 6 event), js/space.js:185 / render.js:243-246 (3 sun lights); renderer.info shows pointLights 17 in every scene
- What: three.js r147 unrolls the point-light loop, so every MeshStandardMaterial fragment (all hulls, stations, rocks) evaluates 17 point lights plus 2 directional plus hemisphere plus PCF-soft shadow, plus the procedural surface code in finishSurface (render.js:597-703; 3-octave value noise is 24 hashes for rocks). Lights at intensity 0 still cost. SwiftShader proxy with 4 lights instead of 17: 150-ship battle 726 to 619 ms (-15%), whole map 551 to 504 (-9%), home 472 to 454 (-4%). The same unrolling makes each of the 42 programs larger to compile at boot on Windows (ANGLE to HLSL); that part is reasoned, not measured.
- Reproduce: node gpuProxy.js (pointLights4 row); viewB.txt info.pointLights.
- Suggested fix: Make pool sizes a start-up or preset constant: High 4 flash + 2 event + 2 sun (8), Medium 3+1+1, Low 2+1+1. flashPool already sorts by distance to the camera and takes the first N, so nothing else changes. Keep the count constant within a session so shaders never recompile mid-match.

Expected gain: 5-15% of lit-pixel cost and faster boot shader compile. Risk: low; slightly fewer simultaneous explosion lights.


**[major] No fps cap, and rendering continues at full rate when hidden**

- Where: js/main.js:35-50 (loop), desktop/main.js:17 (backgroundThrottling:false), js/render.js:1269 (artClock = G.time)
- What: The sim advances at 30 Hz and render() draws entity positions straight from sim state with no interpolation; ship animation clocks use G.time. On a 60 Hz display every second frame shows the same ship positions; on 144 Hz four of five do. Only camera pan, the backdrop spin and UI are new. Full GPU and CPU cost is paid per display frame with no cap. With backgroundThrottling:false the app keeps doing so while minimised or unfocused. This is reasoned from code, not measured.
- Reproduce: Read main.js:35-50 and render.js:882-900 (o.position.set(e.x, …) from sim state).
- Suggested fix: - Add the fps cap setting (Off/30/60/120) and default it to 60. Auto mode may drop to 30 when even Low at scale 0.5 misses target.
- Skip render() entirely when document.hidden, and drop to about 10 fps (or pause the match) when the window is blurred.
- Later, as a quality win rather than a perf one: keep prevX/prevY per unit and lerp with acc/STEP in syncEntities so 60 Hz+ frames actually show new motion.

Risk: low for the cap and hidden-skip. Interpolation is medium, since wakes and overlays must use the same lerped position.


**[major] Selection rings cost about 6 ms and 1 MB per frame with a large army selected**

- Where: js/render.js:801-823 (gPoly/gCircle), 2029-2040 (selectionHalo), 1296-1303
- What: With 147 ships selected in the 150-ship battle, frame JS rises from 10.5 to 12.8 ms and allocation from 1.2 to 1.98 MB per frame; 1.08 MB of that is gCircle (28-48 [x,y] arrays, then a mapped copy in gPoly, for 5 circles or arcs per unit). gCircle and the gPoly closure are the top two JS self-time entries in that scene. The same helper is used for range rings, shield edges, blast rings and power fields.
- Reproduce: viewC.js scene s3b_battle150_selected versus s3_battle150 in viewC.txt.
- Suggested fix: Give gCircle a fast path. When the whole circle is in front of the near plane (the centre projects with s > 0 and r*s is small against the screen), draw it as ctx.ellipse(p.x, p.y, r*s, r*s*k, …), where k is the plane foreshortening computed once per frame, or reuse one precomputed unit-circle Float32Array and a scratch buffer instead of nested arrays. Keep the clipped polygon path only for huge rings (fields, shields at the screen edge). Draw the 4 selection ticks as one path with 4 arcs and one stroke().

Expected gain: selection cost drops about 5x and about 1 MB per frame of garbage goes away. Risk: low; perspective ellipses differ from the exact projection by under a pixel for unit-size rings.


**[major] Electron shell sets no GPU switches and does not detect software rendering**

- Where: desktop/main.js:1-30; js/render.js:26-35 (bootFailed only handles 'no WebGL')
- What: - There are no app.commandLine switches. On dual-GPU Windows laptops Chromium normally starts on the integrated GPU unless told otherwise, and the renderer does not request 'high-performance' either.
- If the GPU is blocklisted or the driver crashes, Chromium silently falls back to SwiftShader and the game runs at a few fps with no explanation.
- backgroundThrottling:false keeps full-rate rendering when the window is hidden.
- Vsync is the Chromium default, with no option.
- Reproduce: Read desktop/main.js; grep finds no powerPreference in js/.
- Suggested fix: In desktop/main.js before app.whenReady:
- app.commandLine.appendSwitch('force_high_performance_gpu')
- optionally appendSwitch('enable-zero-copy')
- optionally appendSwitch('ignore-gpu-blocklist'), reasonable for a game on old drivers
- for an 'uncapped' fps option only: 'disable-frame-rate-limit' (needs a restart)

Keep backgroundThrottling:false only if the game pauses or skips render itself when hidden (see the fps-cap finding); otherwise set it true.

In render.js after creating the renderer, read WEBGL_debug_renderer_info. If UNMASKED_RENDERER matches /SwiftShader|llvmpipe|Basic Render/i, force the Low preset and show a one-line notice in the menu ('Running without hardware acceleration: update your graphics driver').

Risk: low. ignore-gpu-blocklist can expose driver bugs, so make it the only optional one.


**[minor] Shadow map is re-rendered every frame for mostly static casters**

- Where: js/render.js:54-60 (2048², PCFSoftShadowMap, ortho ±1350), 757 (castShadow for buildings and supreme units), 1271-1272
- What: 46-71 casters (29-45k triangles) are redrawn into a 2048² depth target every frame; they are stations, which only spin small parts. Proxy with shadows off: 150-ship battle 726 to 650 ms (-10%), whole map 551 to 522 (-5%), home no change. Every lit pixel also pays the PCF-soft lookup. When zoomed out to the whole map the ±1350 shadow box covers only the middle of the view.
- Reproduce: gpuProxy.txt shadowsOff rows; viewB.txt info.shadowCasters.
- Suggested fix: Set sun.shadow.autoUpdate=false and set needsUpdate only when the camera target moved more than about 40 units, a caster appeared or disappeared, or every 3rd frame otherwise. Switch shadows off automatically when cam.zoom is under about 0.45. Map size and filter by preset (off / 1024 PCF / 2048 soft).

Expected gain: about 50-70 draws and a 4 MP depth pass saved on most frames. Risk: low; spinning station parts get slightly stale shadows.


**[minor] Per-frame garbage: 0.2 MB at idle, 1.2-2.3 MB in battles**

- Where: js/game.js:229-240 (near), 609-628 (separate), 565-575 (acquire), 220-227 (rebuildGrid); js/render.js:790-795 (worldToScreen returns a new object), 883 (new Set), 1280-1281 (vis filter, selSet), 1466-1480 (flecks closures), 1536 (drawPayload)
- What: Heap sampling per frame: home 218 KB, late base 285 KB, 150-ship battle 1.2 MB, 300-ship battle 2.33 MB. At 60 fps that is 70-140 MB/s, which means frequent minor collections. The 12-43 ms sim spikes and 20-50 ms frame maxima in my runs line up with GC: the garbage-collector row is 1-6% of samples, and rebuildGrid's 25.6 ms maximum is a GC pause landing inside it. Top sources at 300 ships (KB per frame): separate 588 (arrays from near), gCircle 263, acquire 252, Math.hypot 243, three renderBufferDirect 157, worldToScreen 95.
- Reproduce: viewC.txt allocTop / allocKBperFrame; simB.txt parts maxima.
- Suggested fix: - near(x,y,r,out): fill a caller-supplied scratch array (module-level per call site, length reset). Semantics are identical.
- rebuildGrid: keep the cell arrays and set length=0 instead of a new Map of new arrays each step.
- worldToScreen: add worldToScreenInto(out,…) for the hot loops (syncEntities visibility test, drawDetails, traffic) and keep the allocating version for cold callers.
- syncEntities: reuse one Set, or a per-entity frame stamp.

Expected gain: about 70% less garbage, fewer hitches, about 10-20% less sim time. Risk: low if scratch arrays are never held across a nested near() call; check separate, acquire and moveTo, which each consume their result immediately.


**[minor] Small per-frame CPU waste in render and HUD**

- Where: js/menu.js:10-12 (reducedMotion.matches getter), js/render.js:882-970, 1916, 1960, 1981; js/ui.js:245-250; js/space.js:196-201; js/render.js:1031
- What: - reducedMotion.matches goes through a getter and a MediaQueryList read; it is called several times per entity per frame (syncEntities, articulate, moveHull, traffic, marrowPulse) and shows as 21-34 ms per 120 frames, about 0.2-0.3 ms per frame, in battles.
- updateHUD assigns textContent for ore, crystal, iridium, supply and clock, and style.color, every frame even when unchanged: about 6 DOM mutations per frame.
- syncSpace copies and sorts G.suns and parses an hsl() string per sun light every frame; syncEvents parses the sun colour string every frame.
- Entity objects that were seen once stay in the scene with visible=false, so three's updateMatrixWorld still composes matrices for all of them and their children every frame (3334 objects at 300 ships).
- Reproduce: viewC.txt profileTop ('get matches menu.js:11', compose, updateMatrixWorld, setFromEuler); counts.js domMutationsPerFrame.
- Suggested fix: - Read reducedMotion.matches once at the top of render() into a module variable and use it in the per-entity code.
- In updateHUD compare against the last written value (a tiny setText(el,v) helper).
- Recompute the nearest three suns only when the camera moved more than about 100 units, and cache THREE.Color per sun.
- For off-screen or fogged entities, scene.remove(o) and re-add on show (the object is kept in objs, so nothing is rebuilt), or set matrixAutoUpdate=false on non-animated child meshes at clone time.

Expected gain: about 0.5-1 ms per frame in large fights. Risk: low.


**[minor] Sun shader compiles the first time a sun comes on screen**

- Where: js/render.js:588 (ball.material=makeSun(map); ball.material.map=map) versus 366-368 (warmScene sample: makeSun(...) without .map)
- What: In all three faction runs the program count goes 42 to 43 the first time a sun is in view; the new program is the opaque ShaderMaterial of the sun ball. The warm-up sample differs from the real material because the match code also assigns .map, which adds USE_MAP and so changes the program key. Nothing else compiled during 10 minutes of all-AI play with chaotic events, and none at match start.
- Reproduce: NULLGL=1 node prog.js prints the new program per faction.
- Suggested fix: In warmScene build the sample the same way: const s=makeSun(tex); s.map=tex. Alternatively stop assigning .map at 588 and dispose the texture explicitly in disposeTree.

Expected gain: removes one mid-match shader-compile hitch (typically tens to hundreds of ms on Windows). Risk: none.


**[minor] HUD backdrop blur costs compositor work for an effect that is barely visible**

- Where: style.css:140-143 (backdrop-filter:blur(12px) on .resources,.timing,.readout,.sector,.actions,.chip,#msgs), :root --sheet (alpha 0.93-0.98), style.css:26 (#paused / #end blur(6px) full screen)
- What: 4 blurred panels at idle cover 98,930 px (4.8% of 1080p), more with the command card, chips and messages. They sit over two canvases that change every frame, so the compositor re-blurs the backdrop every frame. The panel background is 93-98% opaque, so the blur contributes at most 2-7% of the pixel colour. The paused overlay blurs the whole screen. The cost itself was not measurable here; this is reasoned from the CSS.
- Reproduce: NULLGL=1 node counts.js (blurPanels, blurAreaPx); read style.css:140-143.
- Suggested fix: Remove backdrop-filter from the in-match HUD panels and keep the gradient; the visual change is negligible. Keep the blur on #paused and #end if liked, since the scene is static there, or drop it on Low. No layout change, so the HUD stays as clean as it is. Risk: none.


**[minor] Backdrop shaders: modest on a GPU but worth a Low variant**

- Where: js/render.js:449-548 (horizon full-screen shader, 2160 pinlight points), js/sky.js:110-190 (32 deep-sky quads), render.js:1900-1908 (fog plane haze)
- What: Proxy with the backdrop hidden: 472 to 355 (home), 726 to 592 (battle), 551 to 433 (whole map), i.e. -18 to -25%. Fog plane off: -7 to -9%. SwiftShader exaggerates this because the shaders are trig-heavy and CPU sin/cos is slow; on a GPU I expect a few percent. The horizon is drawn first over every pixel into the 4x MSAA half-float target, and the fog plane is a full-map alpha-blended layer with 4 trig calls per pixel. The old additive nebula planes are correctly removed when the art loads (removeBackdrop), so there is no large overdraw stack.
- Reproduce: gpuProxy.txt backdropOff / fogPlaneOff rows.
- Suggested fix: On Low: skip the deep-sky mesh, halve the pinlights, and drop the animated haze term from the fog shader. Optionally draw the horizon after the opaque pass with depth test (it already sits at z of about 1) so covered pixels are skipped. Risk: low.


**[minor] What a match loading screen has to cover: very little**

- Where: js/main.js:8-24 (startGame), js/render.js:1096-1118 (syncWorld / buildSpace on first frame), 354-410 (warmScene at boot)
- What: - startGame: 13-41 ms (newGame 5-19 ms, 8.9 ms even for colossal with 7 AI).
- First render(): 59-160 ms of JS for the first match of a session and about 12 ms afterwards (buildSpace 5-10 ms, model clones 1-27 ms, present 3-14 ms, first font use about 18 ms).
- 0 new shader programs at match start, 15 texture uploads on the first match, first 60 sim steps max 3.2 ms.
- The long wait is the boot: 5-6 s of JS and assets with the null backend, 12-18 s on SwiftShader. On Windows the synchronous renderer.compile of 42 programs inside warmScene will freeze the progress bar while it runs (reasoned, not measured).
- Reproduce: node misc.js (starts.* in misc.txt); viewB.txt 'start'.
- Suggested fix: - Match loading screen: show it, wait two animation frames so it paints, then run newGame + resetRender + 2-3 hidden render() calls (one at whole-map zoom so every visible model and the sun shader are uploaded), then fade out. About 0.3 s is enough.
- Boot splash: give it a CSS-only animation (transform/opacity, which runs on the compositor) so it keeps moving during the blocking shader compile.

Risk: none.


**[minor] separate() and acquire() are two thirds of sim time in battles (sim is still cheap)**

- Where: js/game.js:609-628 (separate), 565-575 (acquire), 229-240 (near), 17 (dist uses Math.hypot)
- What: 300-ship battle: 1.72 ms mean per step (p95 3.0, max 11.2); self-time is separate 48.0%, acquire 16.7%, updateUnit 6.4%, dist 1.5%. 150 ships: 0.85 ms. Each unit calls near() once or twice per step, building a fresh array of neighbours across up to 9 grid cells, then runs Math.hypot per pair. Math.hypot measured 37 ns versus 7.5 ns for sqrt(x*x+y*y). This is under 6% of the 33 ms step, so it is not what limits fps today; it matters for bigger fleets and weak CPUs.
- Reproduce: node simB.js (battle150 / battle300 profile in simB.txt).
- Suggested fix: - Scratch-array near() (see the garbage finding).
- In separate, compare squared distance against (u.r+o.r)² before taking any square root.
- In acquire, reject by squared distance against (range+o.r)² first.

Expected gain: about 2x on these two functions.

Replacing Math.hypot with Math.sqrt(dx*dx+dy*dy) elsewhere in the sim is another 4-5x per call, but 37% of results differ in the last bit. Seeded matches would then diverge from today's, so tests and AI-timing expectations tied to seeds may shift; behaviour is otherwise equivalent. Do it once, sim-wide, or not at all. G.rand is untouched either way. Risk: low for the squared-distance early-outs (same results), medium for the hypot swap.


**[minor] Sim spikes of 10-40 ms and a few linear scans**

- Where: js/game.js:557-563 (nearestDropoff), 220-227 (rebuildGrid), 261 (hasBuilding), 1040-1041 (per-step filter of G.fx / G.ents); js/ai.js:9 (aiThink), 350 (nearHive)
- What: Natural matches average 0.12-1.4 ms per step, but p95 reaches 6-9 ms and max 12-43 ms around minute 5 (medium, 114 units), most of it GC from near() and rebuildGrid garbage. aiThink is 0.2-0.4 ms on average with a 9.7 ms worst case, and AIs with the same think period all think on the same step. nearestDropoff scans all entities for every returning miner (4.4-7.4% of sim in the economy phase); rebuildGrid is 6-12%. A 30-40 ms spike costs one dropped sim step's worth of smoothness, not sustained fps.
- Reproduce: node simA.js medium 2; node simB.js (parts.* maxima, profile rows in simA_medium.txt / simB.txt).
- Suggested fix: - Remove the garbage first (scratch arrays, reuse grid cells); that takes out most of the spikes.
- Keep a per-player list of drop-off stations, rebuilt in the existing 0.5 s power tick, for nearestDropoff and hasBuilding.
- Filter G.fx in place.
- Stagger AI think timers at newGame by a fixed per-player offset. Do not draw from G.rand for it: that would shift the seeded stream. A different think phase still changes AI timing slightly, so re-check the first-attack timings (about 10:25 / 7:25 / 5:25).

Risk: low, except the stagger, which is why it comes last and is optional.


## Station links: analysis and redesign proposal

Read-only scout of station links. No repo files were edited (git status clean); my server on 8804 is stopped. Scripts and 30 screenshots are in /tmp/claude-0/s/321836984129/scratchpad/w4_links/ (shots.js, shots2.js; `<faction>_compact_{z1,close,far,z1_sel}.png`, `<faction>_ai8_{z1,close,far}.png`, `<faction>_ai8_{hq_z1,hq_far,link_close}.png`). `npm test` was not run, since nothing changed.

Most useful shots to show the owner:
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/marrow_ai8_link_close.png
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/marrow_ai8_hq_z1.png
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/charter_ai8_link_close.png
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/charter_compact_close.png
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/caravan_ai8_link_close.png
- /tmp/claude-0/s/321836984129/scratchpad/w4_links/caravan_ai8_z1.png

## How it works now

**Sim (js/research.js, js/game.js:1024)**
- `refreshNetwork()` runs every 0.5 s with `updatePower`. It builds a per-owner minimum spanning forest over online stations within `LINK_RANGE` 360 and stores `G.links=[{a,b,d}]` (new objects each time) and `b.linked`.
- `stationOnline(e)` = built, powered, not dead, not husk, not slinging, `switchT` not running, not dark.
- There is no "link created / link broken" event anywhere.

**View (js/conduits.js, called from render() at js/render.js:1273 as `conduits.sync()`)**
- Each frame it filters `G.links` by `stationOnline` and `isVisible` on both ends, joins the ids into a string `stamp`, and returns if unchanged. Measured idle cost: 0.002–0.008 ms.
- On any change it rebuilds everything. Measured: 0.2 ms for 3 Charter links, 3.2 ms for 21 Caravan links, 0.17 ms for 45 Marrow links.
- Three draws in total:
  - a matte `InstancedMesh` (8-sided unit cylinder, MeshStandard);
  - a lit `InstancedMesh` (MeshBasic, `toneMapped:false`, colour ×2.15, which is above `bloomThreshold` 1.41, so every lit piece blooms);
  - the Marrow artery `InstancedMesh` (custom ShaderMaterial, 1360 triangles per link: a 10×44 trunk plus two 5×24 strands).
- Charter and Caravan are static transforms with no shader time, so they cannot animate without per-frame buffer writes.
- Marrow is already shader-driven: `seconds` uniform; `instanceColor.r` = heartbeat delay from a breadth-first walk out of the Heartrock, `.g` = seed; per-instance `tint` = owner colour; `BEAT_PERIOD` 1.72, `BLOOD_SPEED` 155.
- `conduits.delay(id)` is read by render.js (lines 924 and 2012) to pulse station bodies and the hub beacon.
- Fog: an enemy link is drawn only while both ends are currently visible.
- Links appear and vanish in a single frame.

## Why they feel huge

Measured at 1600x900. Default zoom is 1.05 px per world unit, max zoom 6.04, far zoom 0.47. Station radii: turret/spine 18, bore 20, shield 22, supply 26, lab 26–30, yard 30–40, HQ 44–48. The hand-made bases had an average hull-to-hull gap of 73–95 units; the 8-minute Marrow AI base (45 links) averaged only 42.

| Faction | Current envelope (world units, after `LINK_WIDTH` .75) | Relative to stations |
|---|---|---|
| Charter | 9.5–10 wide: two rails r 1.76 at ±3, collars r 4.97 × 6 long with lit rings r 5.04 every ≤38 u, cross ties, lit core r 1.02 | 27% of a turret's diameter, 19% of a reactor's; about 60 px at max zoom |
| Caravan | about 9 wide and 9 tall: double helix radius 3.9, strand r .63, plus an 11-wide gold clamp and a lit node mid-span | Every helix segment is lit ×2.15, so the link out-glows the hulls |
| Marrow | 14–18 idle, about 22 on each beat: trunk r 3.5–4.8 (+2 flare at the ends, +2.3 on a beat), two strands wound outside, and an S-bend up to ±10.5 sideways | 40–45% of a Bore's 40-unit diameter |

- **Charter:** it reads as a heavy pipeline. In the close shot the pipe is as thick as a reactor's arm. It starts at 0.52 r, inside the hull, so it visibly stabs into the model.
- **Caravan:** 28 lit segments per link. With 21 links at 8 minutes the base reads as a neon web (609 lit instances).
- **Marrow:** arteries run centre to centre with no trimming. With Bores 64–90 apart, the visible piece is roughly 40 long and 15–20 thick, so it reads as fat sausages. This is clearly the worst of the three.
- **All three:**
  - fully opaque and depth-written, so z-order against hulls is correct; the 2D selection ring and HP bars draw on top;
  - no hull-edge treatment (links end inside models);
  - at far zoom Charter and Caravan collapse into a bright 4–5 px line, while Marrow stays a thick red rope.
- **Clutter:** the spanning forest keeps the link count at n−1, so clutter is from thickness, brightness and decorations (collars, clamps, helix), not link count.

## Data available for animation

- **Render-side diff is the right hook.** Keep the previous set of keys `min(id)-max(id)` for all of `G.links`, separately from the visible set:
  - key new in `G.links` and visible: play attach;
  - key gone from `G.links`, or an end went offline, while visible: play detach;
  - key only changed visibility (fog), or first sync after `conduits.reset()` / new game: no animation.
  This needs no sim change and keeps determinism.
- **Clock:** `G.time` (pauses with the game; float precision is fine).
- **Caravan:** weighing anchor sets `switchT>0` on the building, so the link drops at the start of the weigh and detach has the whole weigh time to play. On anchoring, `morph()` keeps the id and the link returns within 0.5 s. Anchored stations never move.
- **Marrow:** `e.progress` (growth), `e.husk`, `conduits.delay(id)`.
- **Other:** `G.players[o].color`, `e.r`, `reducedMotion`.
- A dying link must snapshot positions, radii and colour, because an endpoint may be dead.
- Caveat: a new station can re-route an existing spanning-forest edge. That will play one detach and one attach, which is acceptable.

## Proposed redesign (stay in js/conduits.js)

**Shared technique**
- Make Charter and Caravan shader-driven like the arteries: one instanced ShaderMaterial draw per faction style, 3 draws maximum, same as today.
- Instance attributes: `ends` vec4 (ax, az, bx, bz), `radii` vec2 (hull-edge offsets), `tint` vec3, `life` vec2 (born, died; died = 1e9 while alive), `seed`. One uniform `seconds` = `G.time`.
- Growth, retraction and flow are computed in the vertex shader, so animation costs no per-frame buffer writes. Buffers are rewritten only when the link set changes, and once more when a dead link's 0.7 s expires.
- **Endpoints:** start at the hull edge, `a + dir*(a.r*0.9)` (Marrow 0.78 r, rooted in the rock), with a small socket instead of running to 0.52 r or the centre. If the gap is under 16, draw sockets only with a short bridge.
- **Per-owner colour** for all three: `mix(factionHue, playerColor, .6)` on lit parts.
- **Fog:** same both-ends-visible filter. Fog reveal or hide pops with no animation.
- **Reduced motion:** grow = 1, no flow.

**Charter: engineered power conduit** (max width 3.0, was 9.9)
- One matte spine tube r 0.7 (`#8297ad`, underside `#455976`).
- Lit core strip r 0.32, tinted `#58caff`, at ×1.6, giving a thin bloom.
- Clamp rings r 1.5 × 1.2 long every 48 u (6 at most); no twin rails or cross ties.
- Sockets: collar r 2.4 × 3 long at each hull edge with a lit ring r 2.5 × 0.5.
- Idle flow: light dashes 10 u long, one per 48 u, travelling at 60 u/s from the HQ side outward, +60% core brightness.

**Caravan: light flexible tether** (max width about 2.6, was 9–11)
- Two thin cables r 0.35, 1.6 apart at the clasps, touching mid-span (`#9bc4cb`, matte).
- Sag = min(span × .04, 5); lateral sway 1.2 × sin(0.8t + seed) × sin(πu).
- No helix, no mid clamp.
- Gold clasp `#ffdfa2` r 1.2 × 2.5 long at each hull edge.
- Idle flow: lit beads r 0.6, tinted `#45efd9`, at ×1.8, one per 30 u, drifting at 35 u/s.

**Marrow: thin living vein** (about 4.6 idle, about 6 on a beat, was 14–22)
- Trunk r 1.2 mid-span, tapering to 1.9 at the roots; valves ±0.25; beat swell +0.7 (was +2.3).
- One capillary r 0.4 wound at offset 1.2, wearing the owner tint.
- S-bend amplitude min(span × .05, 6).
- Root flare to r 2.6 over the last 8 u at the rock edge.
- Keep `BEAT_PERIOD` 1.72, `BLOOD_SPEED` 155, the heartbeat walk and the tissue shader.
- Geometry 8×24 trunk plus 4×16 capillary = 512 triangles per link (was 1360).

**Attach (0.8 s; Marrow 1.0 s)**
- 0–0.65 s: the link extends from the source socket with ease-out cubic (u' = u × grow). Source is the already-linked or older station; for Marrow, the end nearer the Heartrock (smaller delay).
- The head is a bright tip: 6 u long, ×1.5 radius, ×2.5 brightness.
- 0.65–0.8 s: lock-on. Both socket rings go ×3 brightness and decay over 0.35 s. On the 2D overlay, use the existing `halo()` helper for a ring from 10 to 22 px, alpha .8 to 0, at the target socket.
- Then idle flow.
- Caravan: the cable is "thrown", with sway amplitude ×3 damping over 1.2 s.
- Marrow: the vein grows with a thin wobbling tip (radius × smoothstep behind the head), and one beat fires on contact.

**Detach (0.6–0.7 s)**
- 0–0.2 s: flicker (brightness × step(sin(40t))).
- Then split at the midpoint; both halves retract into their own sockets over 0.4 s and fade. If one end died, the whole link retracts to the survivor.
- Marrow: the vein pales to husk grey and shrivels from the middle over 0.7 s.

**Optional:** expose `conduits.socket(id)` (0..1 flash) the way `conduits.delay` is exposed, so render.js can briefly brighten a station's own lights.

## Things worth remembering

- The thin horizontal blue line in far-zoom shots is the map border (js/render.js:1106), not a bug.
- The "That asteroid is no longer free" toasts in the Marrow compact shots are a side effect of my hand-spawned stations, not a bug.
- Memory note used: "UI centred and clean, fill circles" — not relevant to these 3D links.


### Measurements

Viewport 1600x900. Pixels per world unit: 1.05 at zoom 1, 6.04 at zoom 2.15, 0.47 at zoom 0.45.

Station radii: turret/spine/gunraft 18, bore 20, shield 22, supply 26, lab 26-30, yard 30-40, HQ 44-48. LINK_RANGE 360.

Hand-made compact bases (8 links each):
- link length: Charter and Caravan 84-149 (avg 126); Marrow 72-268 (avg 142)
- average hull-to-hull gap: 73 / 74 / 95

All-AI mirror match, medium map, seed 3, normal difficulty, at 8:00 (player 0's faction; link counts include both sides where visible):
- Charter: 3 links, 10 buildings, lengths 104-352
- Caravan: 21 links, 26 buildings, average gap 90
- Marrow: 45 links, 63 buildings, average length 89, average gap 42, minimum gap -1

Instances and triangles:
- Charter, 8 links: 72 matte + 40 lit instances, 3,584 triangles
- Caravan, 8 links: 24 matte + 232 lit, 8,192 triangles
- Caravan, 21 links: 63 matte + 609 lit, 21,504 triangles
- Marrow: 1,360 triangles per link; 45 links = 61,200 triangles in one draw

CPU:
- idle conduits.sync(): 0.002-0.008 ms per frame
- full rebuild: Charter 8 links 1.66 ms; Caravan 8 links 0.42 ms; Caravan 21 links 3.2 ms; Marrow 45 links 0.17 ms

Current link envelope widths in world units (pixels at zoom 1):
- Charter 9.5-10 (about 10 px)
- Caravan about 9, clamp 11 (9-11 px)
- Marrow 14-18 idle, about 22 on a beat (15-23 px), plus S-bend up to +/-10.5

Proposed widths: Charter 3.0, Caravan 2.6, Marrow 4.6 idle / 6 on a beat.

Lit colour multiplier is 2.15 against a bloom threshold of 1.41 (strength 0.36, radius 0.23).


### Findings


**[major] Links are oversized and over-bright against stations**

- Where: js/conduits.js:5 (LINK_WIDTH .75), :53-81, :190-195
- What: Measured envelopes in world units: Charter 9.5-10 wide (27% of a turret's diameter). Caravan about 9 wide and tall, with every helix segment lit at 2.15x, above the 1.41 bloom threshold, so links out-glow hulls (609 lit instances for 21 links). Marrow 14-18 idle and about 22 on each beat, plus an S-bend up to +/-10.5 sideways, which is 40-45% of a Bore's diameter. This is the direct cause of the owner's complaint that links feel huge.
- Reproduce: Open /tmp/claude-0/s/321836984129/scratchpad/w4_links/marrow_ai8_link_close.png, /tmp/claude-0/s/321836984129/scratchpad/w4_links/caravan_ai8_z1.png and /tmp/claude-0/s/321836984129/scratchpad/w4_links/charter_ai8_link_close.png.
- Suggested fix: Apply the slimmer designs in the summary: Charter max 3.0 wide, Caravan about 2.6, Marrow about 4.6 idle and 6 on a beat, with only thin lit cores or beads above the bloom threshold.


**[minor] Charter and Caravan links ignore owner colour**

- Where: js/conduits.js:53-81 (hard-coded '#58caff', '#45efd9', '#3cbfb7', '#ffdfa2')
- What: Only Marrow arteries carry a per-owner tint (the `tint` attribute). Charter and Caravan links use fixed faction colours, so in a mirror match or a 3-4 player game two players' networks look identical. In the 8-minute all-AI mirror shots, both sides' links are the same cyan/teal.
- Reproduce: newGame({map:'medium',ai:1,faction:'caravan',aiFaction:'caravan',...}); G.revealAll=true; compare the two bases' links.
- Suggested fix: Mix G.players[a.owner].color into the lit parts (about 60%) when building instances, as the artery shader already does. Part of the proposed redesign.


**[minor] Links end inside station models**

- Where: js/conduits.js:50 (l=a.r*.52, r=d-b.r*.52) and :266-271 (artery matrix from a to b)
- What: Charter and Caravan links start at 52% of the station radius, and Marrow arteries span the full centre-to-centre distance, so the geometry visibly stabs into hulls (see charter_compact_close.png and marrow_compact_close.png). In the 8-minute Marrow AI base the average hull-to-hull gap was 42 units and the minimum was -1, so for close stations most of each artery's 1360 triangles are hidden inside models.
- Reproduce: Run /tmp/claude-0/s/321836984129/scratchpad/w4_links/shots.js and open /tmp/claude-0/s/321836984129/scratchpad/w4_links/charter_compact_close.png and /tmp/claude-0/s/321836984129/scratchpad/w4_links/marrow_compact_close.png.
- Suggested fix: Trim to the hull edge (about 0.9 r; 0.78 r for Marrow) and finish with a small socket or root flare. When the gap is under about 16 units, draw only the sockets and a short bridge.


**[minor] Links pop in and out in one frame; whole network rebuilt on any change**

- Where: js/conduits.js:24-32 (stamp compare, then full rebuild)
- What: There is no attach or detach transition. Any change to the visible set, including an enemy station's link crossing the fog edge, rebuilds every Charter and Caravan instance. Measured rebuild: 3.2 ms for 21 Caravan links, 1.7 ms for 8 Charter links. It also recomputes all Marrow heartbeat delays. That is acceptable occasionally, but during a fight at the fog edge it can happen on many consecutive frames. Charter and Caravan have no time uniform, so animating them today would mean per-frame buffer writes.
- Reproduce: In the page: time conduits.reset(); conduits.sync() in a loop (see the stats() function in /tmp/claude-0/s/321836984129/scratchpad/w4_links/shots.js).
- Suggested fix: Use shader-driven instances with a `life` (born, died) attribute and a `seconds` uniform. Diff link keys against the previous G.links set so fog changes do not animate. Keep dying links for 0.7 s with snapshotted endpoints.


**[minor] Marrow artery geometry is heavy**

- Where: js/conduits.js:156-165
- What: Each artery is 1360 triangles (10x44 trunk plus two 5x24 strands) with a vertex shader that evaluates exp and sin per vertex. The 8-minute Marrow AI base had 45 links, which is 61,200 triangles in that one draw, much of it hidden inside stations.
- Reproduce: Run /tmp/claude-0/s/321836984129/scratchpad/w4_links/shots.js; the 'marrow ai8' line prints count 45, tris 61200.
- Suggested fix: Slimmer vein geometry: 8x24 trunk plus one 4x16 capillary = 512 triangles per link, and trim to hull edges.
