# Upfall Isles

**A first-person voxel sandbox where gravity flips.**

[![make.fun — Make Minecraft](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![Rank](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![Reward](https://make.fun/badge/make-minecraft-01/edanteuu/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01)

Two floating islands face each other across a sky gap: a green lower isle, and an inverted upper isle whose flat underside is a ceiling you can walk on. Six sky-shards are scattered between them. Bring all six back to the camp beacon before the void takes your three lives.

## The twist

Press **G** and gravity turns over. You fall **up** through the gap and land on the inverted isle's ceiling, where its floor is your ceiling and the ember ore lives flush in the rock. Every block you mine and place has to work on both sides: a bridge you build upside down is a bridge you can walk on upside down. Turnpads set into the ground (and into the ceiling) flip you too — step on one and the isles change places.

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

Goal: collect **6 sky-shards** (3 on the lower isle, 3 hanging under the inverted isle) and light the beacon. Falling off either isle into the void costs a life; at 0 lives the run fails.

## What is in here

- `game/index.html` — the page, the HUD styling and the module entry.
- `game/src/world.js` — seeded generation of both isles, the cave, ore veins, the camp, turnpads and the shard nooks.
- `game/src/blocks.js` — the original flat-colour block palette and the hotbar.
- `game/src/player.js` — movement, gravity-flip physics and voxel collision in either direction.
- `game/src/render.js` — the Three.js scene, merged chunk meshes, sky, shards, beacon and dust.
- `game/src/hud.js` — HUD, compass and the title, pause, win and lose screens.
- `game/src/audio.js` — every sound, synthesised with WebAudio (no audio files).
- `game/src/shots.js` — staged scenes for the screenshots (`?shot=start|play|flip|end`).
- `game/vendor/three.min.js` — Three.js r128, vendored unmodified (MIT).
- `main.ts` — the hand-in: copies `game/` and `screenshots/` to the output directory and writes `dossier.json`.

All art is flat-colour procedural voxels generated in code; all sound is synthesised at runtime. Nothing is loaded from the network at play time.

## License

MIT — see `LICENSE`.
