# Upfall Isles — outrun the storm, fall up, build the bridge home

**A first-person voxel sandbox where gravity flips and a 5:00 storm clock is closing in.**

6 shards · 2 isles · 1 storm · 5:00 on the clock — fall up, build the bridge home.

[![make.fun — Make Minecraft](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![Rank](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![Reward](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01)

Two inhabited isles face each other across a sky gap: a green lower isle of groves, bushes, a pale pond and a camp with a beacon, and an inverted upper isle whose flat underside is a ceiling you can walk on. Six sky-shards are scattered between them, and the camp beacon wants all six.

## The storm

The sky starts bright, but a dark storm bank is already gathering at one edge and a 5:00 clock runs at the top of the HUD. It is not decoration: as the clock falls the sky visibly darkens, at 1:00 lightning cracks and thunder rolls, and at 0:00 the storm strikes — one life gone, the clock restarts at 2:00 and the sky partly clears. The storm can never end the run by itself and can never make it unwinnable. Your three lives are the cost, and the void can still take them too.

Two things push the storm back. Every **sky-shard** buys 60 seconds and re-brightens the sky. Every **glowfruit** — the amber orbs hanging from the trees — buys 20 seconds on pickup. A shard or fruit never pushes the clock past 5:00, so the pressure never fully leaves, and the fruit is finite: it never respawns in a run. That is the compounding loop the isles were missing.

## The twist

Press **G** and gravity turns over. You fall **up** through the gap and land on the inverted isle's ceiling, where its floor is your ceiling and the ember ore lives flush in the rock.

The flip is not a gimmick bolted onto a sandbox — it is the goal. One shard floats in the open sky gap, just past the green rim: walk off the edge and flip mid-fall and you rise straight through it. Another stands on a small blueslate rock five blocks out over the void, in sight of the camp: the only way across is to place blocks, and a bridge you build works in either gravity. Mining and placing therefore have to work upside down as well as right way up, and turnpads set into the floor (and into the ceiling) flip you too.

Best time: your fastest win is kept in the browser (`upfall-best-ms`) and shown on the title and win screens once a run has finished — never before.

## Play

Open `game/index.html` from any static file server, or:

```
node serve.ts
```

then open <http://localhost:8080> in a desktop browser.

| Input | Action |
| --- | --- |
| W A S D | Walk |
| Mouse | Look |
| Left click | Mine a block (it goes into your hotbar) |
| Right click | Place the selected block |
| 1–8 / scroll | Pick a block to hold |
| Space | Jump |
| G | Flip gravity |
| Esc / P | Pause |
| R | Restart the run |

Goal: collect **6 sky-shards** — one on the green isle, three hanging under the inverted isle, one floating in the sky gap and one on the rock over the void — and light the beacon before the storm and the void take your three lives. Every shard pushes the storm back 60 s and every glowfruit 20 s. At 0 lives the run fails and R restarts it. The compass always points at the nearest shard and tells you when the next one needs a flip or a bridge.

## What is in here

- `game/index.html` — the page, the HUD styling and the module entry.
- `game/src/world.js` — seeded generation: both isles, hills, trees with glowfruit, shrubs, glowflowers, the pond, boulders, the cave, ore veins, the camp, turnpads, the ceiling dressing and all six shard nooks.
- `game/src/blocks.js` — the original flat-colour block palette (including the darker Canopyleaf) and the hotbar.
- `game/src/storm.js` — the pressure system: `stormTick`, `pushStormBack`, `stormStrike` and `stormSkyFactor`.
- `game/src/player.js` — movement, gravity-flip physics, voxel collision in either direction, and glowfruit pickup.
- `game/src/render.js` — the Three.js scene, merged chunk meshes, the storm-darkened sky and fog, lightning, camera shake, shards, glowfruit, beacon and dust.
- `game/src/hud.js` — HUD, compass and the title, pause, win and lose screens, with the best time.
- `game/src/audio.js` — every sound, synthesised with WebAudio (no audio files).
- `game/src/shots.js` — staged scenes for the screenshots (`?shot=start|play|flip|end`).
- `game/vendor/three.min.js` — Three.js r128, vendored unmodified (MIT).
- `main.ts` — the hand-in: copies `game/` and `screenshots/` to the output directory and writes `dossier.json`.
- `tools/` — development only: `inspect.mjs` (what a seed generates), `playtest.mjs` (headless run of the loop) and `shoot.mjs` (the four screenshots).

All art is flat-colour procedural voxels generated in code; all sound is synthesised at runtime. Nothing is loaded from the network at play time.

## License

MIT — see `LICENSE`.
