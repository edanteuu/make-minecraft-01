# Upfall Isles — fall up, build the bridge home

**A first-person voxel sandbox where gravity flips, and the flip is how you reach the shards.**

[![make.fun — Make Minecraft](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![Rank](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![Reward](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01)

Two inhabited isles face each other across a sky gap: a green lower isle of groves, bushes, a pale pond and a camp with a beacon, and an inverted upper isle whose flat underside is a ceiling you can walk on. Six sky-shards are scattered between them. Bring all six back to the camp beacon before the void takes your three lives.

## The twist

Press **G** and gravity turns over. You fall **up** through the gap and land on the inverted isle's ceiling, where its floor is your ceiling and the ember ore lives flush in the rock.

The flip is not a gimmick bolted onto a sandbox — it is the goal. One shard floats in the open sky gap, just past the green rim: walk off the edge and flip mid-fall and you rise straight through it. Another stands on a small blueslate rock five blocks out over the void, in sight of the camp: the only way across is to place blocks, and a bridge you build works in either gravity. Mining and placing therefore have to work upside down as well as right way up, and turnpads set into the floor (and into the ceiling) flip you too.

Best time: your fastest win is kept in the browser (`upfall-best-ms`) and shown on the title screen and the win screen, so every finished run leaves a number to beat.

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

Goal: collect **6 sky-shards** — one on the green isle, three hanging under the inverted isle, one floating in the sky gap and one on the rock over the void — and light the beacon. Falling off either isle into the void costs a life; at 0 lives the run fails. The compass always points at the nearest shard and tells you when the next one needs a flip or a bridge.

## What is in here

- `game/index.html` — the page, the HUD styling and the module entry.
- `game/src/world.js` — seeded generation: both isles, hills, trees, shrubs, glowflowers, the pond, boulders, the cave, ore veins, the camp, turnpads, the ceiling dressing and all six shard nooks.
- `game/src/blocks.js` — the original flat-colour block palette (including the darker Canopyleaf) and the hotbar.
- `game/src/player.js` — movement, gravity-flip physics and voxel collision in either direction.
- `game/src/render.js` — the Three.js scene, merged chunk meshes, sky, lights, shards, beacon and dust.
- `game/src/hud.js` — HUD, compass and the title, pause, win and lose screens, with the best time.
- `game/src/audio.js` — every sound, synthesised with WebAudio (no audio files).
- `game/src/shots.js` — staged scenes for the screenshots (`?shot=start|play|flip|end`).
- `game/vendor/three.min.js` — Three.js r128, vendored unmodified (MIT).
- `main.ts` — the hand-in: copies `game/` and `screenshots/` to the output directory and writes `dossier.json`.
- `tools/` — development only: `inspect.mjs` (what a seed generates), `playtest.mjs` (headless run of the loop) and `shoot.mjs` (the four screenshots).

All art is flat-colour procedural voxels generated in code; all sound is synthesised at runtime. Nothing is loaded from the network at play time.

## License

MIT — see `LICENSE`.
