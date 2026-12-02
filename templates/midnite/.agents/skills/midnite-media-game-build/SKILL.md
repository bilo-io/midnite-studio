---
name: midnite-media-game-build
description: Orient an agent in a Midnite Studio game repo — manifest, kit, the window.__midnite debug hook, the play-test loop through the game_* tools on the midnite MCP server, and the rules for editing. Use when working in a folder that holds a midnite-game.json, or when asked to build, extend or fix a game made in Media ▸ Games.
---

# Media ▸ Games — build

A game repo is the game: plain ES modules, no bundler, no build step. Midnite Studio serves it in a sandbox and reads two things back: what the game prints with `console.log`, and what `window.__midnite.getState()` returns. What a game must have for every Games feature to work is written down in the Midnite game standard (`docs/GAME_STANDARD.md` in the Midnite Studio repo); the game doctor checks a game against it.

## Standard

The Midnite game standard (`docs/GAME_STANDARD.md` in the Midnite Studio repo) is what a game must have for every Games feature to work: a valid manifest, a runnable entry, the kit, declared levels, listed assets. In an unfamiliar game, run `game_doctor` first: it answers every gap with its rule, level and message, and a `fixId` where a safe fix exists. `game_doctor_fix` applies that one fix as a commit on `midnite-game.json` (`upgrade-kit` makes a branch instead) and answers the fresh diagnosis; it refuses while the manifest has uncommitted changes. Fix what the doctor names before building on top of it.

## Layout

```
midnite-game.json    the manifest (read it first; add keys, never remove them)
index.html           import map + <canvas id="game"> + src/main.js
src/                 YOURS: scenes, genre module, data, game.config.js
kit/core/            engine-free systems (rng, input-map, cameras, jump, raycast, ...)
kit/core/genre/<g>/  the genre's engine-free systems (only the genre this game uses)
kit/phaser/ | kit/three/   the one engine's kit (2D games get phaser, 3D get three)
vendor/              the engine, vendored at creation. Never edit it.
playtests/*.json     play-tests: a replay plus assertions (replays/, baselines/; results/ is git-ignored)
assets/              imported assets; assets/index.json is the lookup
```

`src/game.config.js` holds `{ perspective, genre, cameras }`. `src/genre/index.js` exports `installGenre(scene, ctx)` and returns `{ update, state, intent? }`; the base calls it once the level exists, calls `update` each step and merges `state()` into the hook's state. A game with no genre has a stub that does nothing.

## Manifest

`game_get_manifest` returns it with validation issues; `game_set_manifest` patches it. Keys: `version`, `name`, `engine` (`phaser` for 2D, `three` for 3D), `dimension`, `perspective`, `genre`, `starter`, `cameraPresets`, `entry`, `kitVersion`, `vendored`, `assets`, `network` (`off` or `on`), `deterministic`, `keepSaveData`.

## The debug hook

The kit's `boot()` (phaser) and `startLoop()` (three) install `window.__midnite` through `installHook` in `kit/core/hook.js`, and print `midnite-ready` once. The shape is `version`, `kitVersion`, `ready`, `deterministic`, `getState()`, `pause()`, `resume()`, `step(n)`, `setSeed(seed)`, `setOverlay(on)`, `input.gamepad(button, pressed)` and `replay` (`record()`, `stop()`, `load(replay)`, `seek(frame)`, `play(replay, { speed })`, `status()`), which the play-test tools drive.

`getState()` must return plain JSON with at least `{ version: 1, scene, frame, time }`. Add `player: { position, health? }` and `score` when the game has them, and put genre numbers under one key (`rts`, `fps`, `souls`, `action`, `crime`, `openWorld` and so on). Keep it truthful: report what the game really holds, never a constant that happens to pass an assertion.

## The play-test loop

Run → look → read → act → read state → fix. Use the tools on the midnite MCP server:

1. `game_run` starts it; `game_reload` after an edit; `game_stop` when done.
2. `game_screenshot` to look (`count` and `intervalMs` give a short sequence).
3. `game_logs` for `console.log` output and uncaught errors; pass `since` with the last `next` to read only new lines.
4. `game_input` sends timed events: `keyDown`/`keyUp` with kit key names (`W`, `SPACE`, `SHIFT`, `ESC`, `UP`), `mouseMove`/`mouseDown`/`mouseUp`, or `gamepad` buttons.
5. `game_state` returns `getState()`. Prove a change with numbers (position moved, ammo fell, wanted level rose), not only a picture.

Fix, reload, repeat. When a bug is fixed, add a `playtests/<name>.json` that would have caught it.

## Play-tests, replays and determinism

A play-test runs in **deterministic mode**: the kit replaces `Math.random` with a seeded generator and `performance.now`/`Date.now` with a virtual clock, and the loop takes exactly one 1/60 s step per frame. The same seed and the same input give the same `getState()` every run, on the same machine (physics engines are not bit-identical across machines). Set `deterministic: true` in the manifest to play that way all the time; a play-test forces it for its own run.

Input is replayed through the kit, frame by frame, never as OS key events. A replay is `{ version: 1, seed, frames, events: [{ f, action, down }] }`: `action` is a kit action name (`left`, `forward`, `jump`, `attack`, ...), and `f` counts steps since the game booted. A play-test starts paused after the first step, so an event at `f: 0` takes effect on step 2.

A play-test is `playtests/<name>.json` (the file name is its `name`):

```json
{
  "version": 1,
  "name": "smoke",
  "description": "Walk right for three seconds.",
  "replay": { "version": 1, "seed": 1, "frames": 180, "events": [{ "f": 0, "action": "right", "down": true }] },
  "asserts": [
    { "frame": 180, "kind": "state", "path": "$.scene", "op": "eq", "value": "level" },
    { "frame": 180, "kind": "state", "path": "$.player.position[0]", "op": "gt", "value": 300 },
    { "frame": 180, "kind": "frame", "tolerance": 0.01 }
  ]
}
```

- `replay` is inline, or a path such as `playtests/replays/walk.replay.json`.
- A `state` assertion reads a JSON path of `getState()` at `frame`: `$`, `.key`, `["key"]` and `[n]` only (no filters). `op` is `eq`, `ne`, `lt`, `gt`, `exists` or `approx` (with `epsilon`).
- A `frame` assertion compares the picture at `frame` with `playtests/baselines/<baseline or name>@<frame>.png`; a pixel differs when a channel moves by more than 16, and it passes while at most `tolerance` (default 0.01) of pixels differ. A missing baseline is written and reported as `baseline-created`; commit it.
- Every starter ships `playtests/smoke.json` in this format; copy it.

The tools:

1. `game_playtest` runs `playtests/*.json` (`name` for one, `playtest` inline, or neither for all) and answers pass/fail per assertion, with screenshots of failures; results go to `playtests/results/<name>.json`. The Games tab's **Playtests** menu runs the same thing.
2. `game_replay_record` with `action: "start"` restarts the game deterministically and records the user's play; `action: "stop", name` writes `playtests/replays/<name>.replay.json`.
3. `game_replay_play` restarts and plays a replay (`speed: "max"` or `1` to watch), answering the final state.
4. `game_assert_state` and `game_assert_frame` step the running game forward to a frame and check it there; a frame already passed is an error, so replay first.

## Levels

A level is a Tiled JSON map, one file per scene: `levels/<scene>.tmj` (scene names are `a-z0-9_-`, up to 64 characters). The manifest's `levels: { dir: 'levels', start: '<scene>' }` says "my scenes read these files"; a game without that key still has hard-coded scenes and is edited in code. Read levels with the kit, never by hand-copying numbers into `src/`: `kit/phaser/level.js` (`preloadLevel`, `buildLevel`, `KitLevelScene`) for 2D, `kit/three/level.js` (`buildLevel3d`) for 3D, and `kit/core/level.js` (`currentLevel(start)`, `fetchLevel`, `levelGrid`, `levelEntities`, `toWorld3d`) under both. A level can sit anywhere in a big world: the map properties `midnite.originX` / `midnite.originY` (metres, default 0, kit 0.15+) are the world position of the map's top-left corner, and an object's pixels stay relative to that corner, so `world = origin + px / tilewidth × metresPerTile`; the kit's `toWorld3d` and the `level_*` tools' metre positions include the origin.

- **2D** (platformer, top-down, isometric, raycaster): tile layers for the ground plus an object layer named `objects`. Entity `type` is one of `spawn`, `exit`, `enemy`, `pickup`, `hazard`, `checkpoint`, `trigger`, `npc`; custom properties carry the rest.
- **3D** (first-person, third-person, the 3D genres): a plan-view map of object layers. +X is right and +Z is down; `midnite.metresPerTile` turns pixels into metres; a point is a position, a rectangle a footprint, a polyline a path; height lives in custom properties (`elevation`, `sizeY`, `pitch`, `roll`, `scale`, `model`, `collider`); yaw is Tiled's own `rotation`. Entity `type` is one of `spawn`, `exit`, `prop`, `enemy`, `pickup`, `light`, `checkpoint`, `trigger`, `npc`, `path`. The terrain stays separate: the map only names it (`midnite.terrain`, `midnite.groundY`).

Tools: `game_level_list` (`{ game }`) answers `{ scenes, start, readsLevels }`; `game_level_get` (`{ game, scene }`) answers the level JSON and its `issues`, no images; `game_level_set` (`{ game, scene, level, create? }`) validates the whole map, refuses a bad one with its reason, and writes the file as one commit naming only that file (`create: true` for a scene with no file yet); `game_goto` (`{ game, scene }`) jumps the running game to a scene and answers `via` (`hook`, `reload` or `next-run`). `game_level_set` and `game_goto` are writes, so they need the "Let agents run and edit games" switch. Save, then the hot reload shows it: after `game_level_set`, call `game_goto` (or `game_reload`) and check with `game_screenshot` and `game_state`. A level opened in the Games tab's editor is the same file, so a human can keep editing it.

### Editing a level with the user

When the Games tab's level editor is open on the scene, these tools edit the live level as one undoable change the user sees in a banner; with it closed they edit the file. Prefer them to `game_level_set`, which replaces the whole file and is for creating a scene or a migration. All the tools below take `{ game, scene }`.

1. **Look first**: `game_level_query` (filters `type`, `layer`, `ids`, `name`, `region`; pass `unit: 'm'` in 3D) answers the objects, `source` (`editor` or `file`) and `dirty`.
2. **Change in batches**: `game_entity_batch` takes `ops` (`add`, `update`, `delete`, `place-prefab`) and is all-or-nothing, so one batch per intent with a `label` the user will read in the banner (`game_entity_add`, `game_entity_update` and `game_entity_delete` are the short forms). Give an `add` a `ref` and the answer's `refs` maps it to the new id (ops in one batch cannot use it, so chain updates in the next batch). It answers the new ids and the `issues` found afterwards.
3. **Show it**: `game_level_select` (`ids`) highlights objects and frames them; `game_level_frame` (`ids` or `region`) moves the camera alone.
4. **Look at it**: `game_level_view` (`view`, `preset`: `top`, `iso`, `selection`) answers a PNG of the editor, so check a change by eye.
5. **Validate**: `game_level_validate` answers `counts` and `issues` with stable `rule` ids; fix every error, then validate again.
6. **Save only when asked**: leave saving to the user (their Save button) unless they ask; then pass `save: true` on the batch. Undo is theirs too.

The write tools need the "Let agents run and edit games" switch; `game_level_query`, `game_level_validate` and `game_level_view` do not change anything. After a save, `game_goto` and `game_screenshot` show it running.

Testing a level: play from the part you changed instead of from the start. `game_play_from` (`{ game, scene, at?, objectId?, unit?, useEditor? }`) runs the scene starting at `objectId`'s position or at `at` (`x`, `y` the plan position, `z` the height in 3D), playing the open editor's unsaved level unless `useEditor: false`; it answers `source` (`editor` or `file`) and needs the edit switch. Then `game_input` to move, `game_entities` (`types?`, `limit?`) to read where every object is and its `state` (it works with the switch off), `game_screenshot` to look, and `game_debug_overlay` (`colliders`, `triggers`, `nav`) to draw the hidden shapes before a screenshot. Adjust with `game_entity_batch` and play again.

Assets, prefabs and scatter: before you place anything, `game_assets_list` (`{ game, kinds? }`) answers each imported asset's `name`, `kind`, `path` and `placeable` (models, sprites, images, tilesets and backgrounds can be placed; audio and animation cannot), so a `prop` gets a real `model` name. For a group you place more than once (a hut, a crate stack, a lamp and its light), prefer a prefab: `game_prefab_save` (`{ game, name, dimension, objects }`, positions in level pixels, the pivot is the centre of the bounds) writes `levels/prefabs/<name>.prefab.json`, `game_prefab_list` answers the saved ones, and `{ op: 'place-prefab', prefab, x, y, rotation? }` in `game_entity_batch` stamps one as tagged objects (an unknown prefab fails the whole batch by name). For vegetation, rocks and debris use `game_level_scatter` (`{ game, scene, area, options }`): `area` is a circle `{ cx, cy, radius }` or a rectangle `{ x, y, width, height }` in level pixels, `options` has `sources` (`{ kind: 'model' | 'prefab' | 'type', ... , weight? }`), `radius`, `density` (objects per 100 x 100 px), `spacing`, `scale` and `rotation` ranges, and a `seed`. Always pass a fixed `seed`, so a re-run on the same level gives the same points; a second run over the same area adds only what is missing. It lands as one undoable change of at most 500 objects, and `game_prefab_save` and `game_level_scatter` need the edit switch while the two list tools do not.

Review loop: `game_level_history` (`{ game, scene, limit?, before? }`) lists the commits that changed a level, newest first; `game_level_diff` (`{ game, scene, from?, to? }`, each side a commit sha, `saved` or `current`; defaults `saved` to `current`) answers what changed, and with the editor open `from: 'saved'` compares the committed file against the unsaved edits, so run it before you finish to check you changed only what you meant to. `game_level_pins` (`{ game, scene }`) lists the comment pins a reviewer left (`x`, `y`, `text`, `resolved`), and works with the edit switch off; to answer one, pass `resolve: [id]`, `add: [{ x, y, text }]` or `remove: [id]`, which writes one commit of `levels/<scene>.notes.json` and needs the edit switch. Resolve a pin only after you fixed what it says.

Tiles (2D levels): paint terrain with `game_tiles_autotile` (`{ game, scene, layer, wangset, color, cells? | rect?, tileset? }`) when the tileset has a terrain set (wangset): it does what the terrain brush does and also re-resolves the neighbours of the cells you name. Otherwise use `game_tiles_paint` (`{ game, scene, layer, cells: [{ x, y, tile, flipX?, flipY?, rotate? }] }`, up to 10,000 cells) with tileset-local ids from `game_level_get`; `tile: null` erases. `game_tiles_fill` (`{ game, scene, layer, at, tile, mode? }`) fills a region, `contiguous` or `global`. `layer` is an id or a name. A cell outside the level fails the whole call and writes nothing; the answer's `tilesChanged` counts the cells that really changed, and a repeat changes none. These write only while the MCP games switch is on.

Environment, floors and sections (3D levels): `game_level_environment` (`{ game, scene, set? }`) answers the level's weather, clock, sky, sun, fog and post look as the kit reads them, plus `issues` for any value out of range, and works with the edit switch off; with `set` (`weather`, `timeOfDay` 0-24, `timeScale` 0 or more, `sky` day|dawn|dusk|night|overcast, `sunAzimuth` 0-360, `sunElevation` -10 to 90, `fog`, `fogNear` below `fogFar`, `post` none|soft|vivid|cinematic; `null` clears one so the game's own applies) it changes them as one undoable change, and an out-of-range value fails the call and writes nothing. The same edit is a `map` op in `game_entity_batch` (`{ op: 'map', set?: { 'midnite.timeOfDay': 18 }, unset?: ['midnite.fog'] }`), which also sets `midnite.floorHeight`, `midnite.streamRadius` and `midnite.streamHysteresis` (metres; the radius above 0) beside objects and tiles in one batch, and refuses any `midnite.*` name it does not own, such as the dimension or the terrain. Floors and sections live on layers, not the map: a layer or group layer tagged `midnite.floor` (an integer) stands that many `midnite.floorHeight` metres (default 3) up, and a Tiled group layer tagged `midnite.section` is a named section the kit builds only while the player is within `midnite.streamRadius` of it; the level editor (Outliner, Move to section) sets those tags, not an op.

Typed fields and links: `game_entity_types` (`{ game, dimension? }`) answers every entity type the game's levels know, each with its `fields` (`number` min/max/integer, `bool`, `enum` options, `string`, `color`, `asset` kind, `link` targetTypes; `required` ones are checked) and `source` `default` for the built-ins or `manifest` for the game's own, and works with the edit switch off; read it before giving an object properties, then set them as `properties` on `add` / `update` ops, where the problems it reports (`level/required-field`, `level/field-type`) come back in `issues`. `game_entity_types_set` (`{ game, types?, remove? }`) adds or replaces types in the manifest by `type` (a default is overridden by name) and `remove` drops the game's own so the default applies again, in one atomic manifest write that keeps every other manifest field, and is refused unless the edit switch is on; a field name is a letter then letters, digits or `_` (never `midnite*`), and a type or field named like a built-in object member such as `constructor` is refused. A link is an object-valued property: in `game_entity_batch` use `{ op: 'link', from: 10, field: 'opens', to: 11 }` and `{ op: 'unlink', from: 10, field: 'opens' }`, addressed by object id, so add both objects first and link in a second call with the ids it returned (`refs` names them within a call, not inside a `link`); an unknown id, a link to itself and a missing link to remove fail the batch, and a field the type does not declare as a `link`, or a target type it does not accept, is reported in `issues` (`level/field-type`, `level/link-target-type`) rather than refused.

Terrain (3D levels with `midnite.terrain`): `game_terrain_height` (`{ game, scene, points: [{ x, z }], normals? }`, up to 1,000 points in world metres, the level's origin included) answers the ground's height there exactly as the kit samples it, `outside` listing points off the terrain (clamped to its edge); a level without terrain fails with "This level has no terrain.". To put objects on the ground, give `add` / `update` / `place-prefab` ops (and `game_entity_add`, `game_entity_update`, `game_level_scatter`) `snap: 'terrain'`: it removes `elevation`, so the object stands on the terrain and follows it if the terrain is re-exported. `snap: 'terrain-bake'` instead writes the ground's height under the object's centre into `elevation`, for an object that must stay put. Either fails the whole batch on a level without terrain, and `terrain-bake` fails for an object off it.

Migrating a game from before the level files (kit older than 0.12.0):

1. Upgrade the kit from the Games tab (Upgrade kit), which adds `level.js`, the builders and `goto`. Nothing rewrites your `src/`.
2. Move the hard-coded layout (tile grid, spawn, exits, enemies, pickups, or for 3D the props, volumes and paths) into `levels/level.tmj`, following the convention above. Write it with `game_level_set` and `create: true`, not by hand.
3. Build the scene from it with the kit builders (`buildLevel` or `buildLevel3d`) in place of the literals, keeping the visuals the same.
4. Add `levels: { dir: 'levels', start: 'level' }` to the manifest with `game_set_manifest`.
5. Check: `game_run`, `game_goto` to the scene, then `game_state` (its `level` names the scene) and `game_screenshot`; the game should look as it did.

## Assets

`assets/index.json` (`{ version: 1, assets: [{ name, kind, path, entry? }] }`) is the one lookup for assets; `kit/core/asset-index.js` reads it. `loadAssetIndex()` fetches it and `createAssetIndex(json)` wraps it: `assetUrl(name, file?)` is the URL to load by name alone (the asset's `entry` file, such as `terrain.manifest.json` or `atlas.json`, unless you name a `file`; `null` when the name is unknown), `url(kind, name, file?)`, `get(kind, name)`, `byName(name)` and `list(kind)` are the longer forms. Names are unique across kinds. Never hard-code a path under `assets/`: web export rewrites assets through the index.

Bring media in with `game_import_asset` (`{ game, source, name? }`), where `source` is `{ tab: 'terrain' | 'sprite' | 'model' | 'image' | 'audio' | 'sfx', repoPath, path }` for an item in a repo's media (an `sfx` take from Media ▸ SFX imports as an `audio` asset) or `{ packPath }` for a pack folder. It copies the files to `assets/<kind>/<name>/` (or `assets/<kind>/<name>.<ext>` for one file), records the source and a sha256 in the manifest's `assets`, registers it in the index and commits it as `assets: import <name>`. Never copy files into `assets/` by hand: a hand copy has no provenance and no index entry. If a source changes later, the Games tab offers a re-import as its own commit (`assets: re-import <names>`); an agent does not need to do that itself. Each starter's `ASSETS.md` lists the placeholder art it ships and where it came from; keep it current when you add art.

## Fidelity and juice kit

Procedural only: no image or audio files and no licences. Surfaces, normal and bump maps are generated in code from a seed, sound effects are synthesized with WebAudio, and every effect runs on the loop's `dt` and the kit rng (a dedicated stream, so it never disturbs gameplay randomness), so a play-test replays it exactly. Juice is **on by default**; `?juice=off` in the URL or `__midnite.juice.off()` silences all of it for pristine, deterministic screenshots.

**Settings** (`kit/core/juice-settings.js`): `createJuiceSettings({ gameName })` returns `{ get, set(patch), resolved(), off(), on(), reset(), subscribe(fn) }`, persisted in the save slot `juice-settings` and mirrored on `window.__midnite.juice`. Keys: `enabled`, `intensity` (0..2, the master), `shake`, `flash`, `particles`, `postfx` (booleans), `volume` (0..1), `reducedMotion` (`auto` | `on` | `off`; `auto` follows `prefers-reduced-motion`, which scales shake to 0.25 and flashes to 0.3 and turns post-processing off). Pass the store as `settings` to the modules below; they read `settings.resolved()` on every use.

**Textures** (`kit/core/procedural-textures.js`): `generateTextureData(kind, { seed, size, base, accent, normalStrength })` is pure and returns `{ height, albedo, normal, roughness, bump }` as RGBA bytes (normal maps are OpenGL: +Y up, what three and Phaser Light2D read); `generateCanvases(kind, opts)` wraps them in canvases. Kinds: `stone`, `brick`, `wood`, `metal`, `grass`, `dirt`, `tiles`; all tile seamlessly. Also `hash2`, `valueNoise`, `fbm`, `heightToNormal`.

**three.js**
- `kit/three/materials.js`: `createMaterials({ renderer? })` then `.get(kind, { seed, size, repeat: [u, v], tint, normalScale, bumpScale, roughness, metalness })` returns a cached `MeshStandardMaterial` with `map`, `normalMap`, `roughnessMap` and `bumpMap` (three uses the normal map where both exist; the bump map is the fallback). `repeatFor(width, height, tileMetres)` sizes `repeat`.
- `kit/three/juice.js`: `createJuice({ scene, camera, renderer, settings, sfx, postfx })`. In the loop's `update(realDt)` call `const dt = juice.update(realDt)` first (it returns dt scaled by hit-stop, 0 while frozen; simulate with it), and call `juice.applyCamera()` from the loop's `render` option, after the rig has moved the camera. Methods: `shake(trauma)`, `hitStop(ms)`, `slowMo(scale, seconds)`, `flash(object, { color, duration })`, `squash(object, [sx, sy])`, `tween(opts)`, `burst(kind, position, { dir, scale, count })` (`spark`, `dust`, `debris`, `muzzle`, `impact`), `text(position, amount, kind)` (reuses `damage-numbers.js`), `screenFlash(color, alpha)`, and `trigger(name, { object, position, strength, text })`, which does everything a named moment lists in `TRIGGERS` (`jump`, `land`, `footstep`, `hit`, `hurt`, `pickup`, `shoot`, `explosion`, `death`, `win`).
- `kit/three/postfx.js`: `createPostFx({ renderer, scene, camera, settings })` gives bloom, vignette, chromatic aberration on `hit(amount)`, ACES tone mapping and sRGB output; with `postfx` off it is a plain render. Wire it with `startLoop({ renderFrame: (dt) => fx.render(dt), onResize: (w, h) => fx.setSize(w, h) })`.
- `kit/three/environment.js` (v0.11.0): `createEnvironment({ scene, renderer?, preset | timeOfDay, fog, shadowSize, environmentMap })` gives a procedural sky dome (gradient, sun glow, stars at night), hemisphere and sun lights with soft shadows, matched fog and, with a renderer, a baked reflection map for the PBR materials. Presets (`kit/core/sky.js`): `day`, `dawn`, `dusk`, `night`, `overcast`. Methods: `setPreset(name)`, `setTimeOfDay(hours)`, `setSun(azimuth, elevation)`, `follow(position)` (call each frame; keeps the dome and shadow box on the player), `state()`, `dispose()`. It owns `scene.background`, `scene.fog` and `scene.environment`; both 3D bases use it.
- `kit/three/audio.js`: `createAudio(camera).sfx` is the synth below, panned by camera pose for `play(name, { position })`.

**Phaser**
- `kit/phaser/juice.js`: `createJuice(scene, { settings, sfx, floorY })` with the same method names (`update(delta)` returns the sim scale, 0 in a hit-stop, and pauses Arcade physics while frozen; `shake`, `hitStop`, `screenFlash`, `flash(sprite)`, `squash(sprite, [sx, sy])`, `burst(kind, x, y)`, `text(x, y, text)`, `trigger(name, { target, x, y, strength })`). Particles are pooled images on the kit rng, not Phaser emitters, which a replay cannot reproduce.
- Lighting: `createLighting(scene, { ambient })` returns `{ add(x, y, { radius, color, intensity }), lit(object) }`; `litTexture(scene, key, kind, opts)` registers a procedural albedo plus its normal map, so a `lit()` sprite is shaded by Light2D. `applyPostFx(scene, settings)` adds a vignette and a soft bloom (WebGL only).
- `kit/phaser/audio.js`: `createAudio(scene).sfx` is the synth below.

**Sound** (`kit/core/sfx.js`): `createSfx({ context?, seed, maxVoices, volume })` returns `{ play(name, { volume, pitch, power, pan, position, variation }), unlock(), setVolume(v), setMuted(on) }`; the context unlocks on the first click or key, and a play before that is a no-op. Presets (`SFX_NAMES`): `jump`, `land`, `footstep`, `shoot`, `laser`, `hit`, `hurt`, `explosion`, `pickup`, `coin`, `powerup`, `ui-click`, `ui-hover`, `door`, `swing`, `block`, `parry`, `death`, `win`; v0.11.0 adds `reload`, `empty-click`, `dash`, `roll`, `combo-hit`, `critical`, `heal`, `level-up`, `quest-complete`, `gunshot-pistol`, `gunshot-rifle`, `gunshot-shotgun`, `sword-clash`, `magic-cast` and the looping beds `engine-loop`, `ambience-crowd`, `ambience-wind`, `ambience-room` (`LOOPING_SFX`; start one with `const h = sfx.loop('engine-loop', { volume, pitch })`, change it with `h.set({ pitch })`, end it with `h.stop()`). Each has a matching `TRIGGERS` row of the same name, so `juice.trigger('critical', ...)` does the shake, hit-stop, flash and sound together. Three.js bases add a `reload` input binding (R). `buildRecipe(name, { seed, pitch, power, variation })` is the pure, seeded recipe; `panFromPosition` is the spatial maths.

**Recorded effects** (optional, outside the kit): when the user wants a sound the synth cannot make, generate it locally in Media ▸ SFX (Stable Audio Open Small; see `/midnite-media-sfx-generate`). Call `sfx_status` first: if it returns a `hint`, ask the user to install the model in Media ▸ SFX and keep the synth preset meanwhile — an agent never accepts its licence or starts the download. Then `sfx_generate({ repoPath, project, prompt, options: { seconds, variations } })`, poll `sfx_status({ generationId })` until it lists `files`, and import the take you pick with `game_import_asset` and `source: { tab: 'sfx', repoPath, path: '<project>/<file>.wav' }` (a `files` entry without its `.midnite/media/sfx/` prefix; `repoPath` is the main checkout, where the takes land even when you passed a worktree). Play it with WebAudio (`fetch(index.assetUrl(name))`, `context.decodeAudioData`, an `AudioBufferSourceNode`); it draws nothing from the kit rng, so replays stay exact. Add the take to `ASSETS.md` with "Powered by Stability AI".

**Core helpers**: `kit/core/tween.js` (`EASE`, `createTweens()`), `kit/core/juice-core.js` (`createTrauma`, `createTimeScale`, `PARTICLE_PRESETS`, `spawnParticles`, `TRIGGERS`), and `extendHook(key, value)` in `kit/core/hook.js` to hang your own debug object on `window.__midnite` (the bases publish `__midnite.fx.trigger(name)` so a play-test can fire an effect).

Worked examples: `src/scenes/level.js` in the third-person and first-person (three; the latter adds a procedural viewmodel with bob, recoil and muzzle flash) and platformer (Phaser) bases.

## Rules

- Extend the kit, do not rewrite it. If a system you need exists under `kit/core/genre/`, import it; if it is nearly right, wrap it in `src/`.
- Never edit `vendor/`. A kit upgrade replaces `kit/` wholesale on its own branch, so a change to a kit file is lost unless it is made in `src/`.
- Keep `getState()` truthful and keep the game runnable after every change; commit logical steps.
- No network calls in `src/` unless `network` is `on` in the manifest. The sandbox blocks them otherwise.
- No bundler, no `package.json` build step, no npm imports. Imports resolve through the import map in `index.html` (`phaser`, `three`, `three/addons/`, `@dimforge/rapier3d-compat`, `recast-navigation`, `kit/`).
- Randomness goes through `kit/core/rng.js` (`rng`, `createRng(seed)`), never `Math.random`, so a seed replays. Deterministic mode seeds `Math.random` too, but on its own stream, and only while the mode is on.
- Read input through the kit's input map (`createInput` in `kit/phaser/input.js` or `kit/three/input.js`), so replays can press your actions; a raw `keydown` listener is invisible to them.
- For a genre, load its recipe skill: `midnite-media-game-<genre>` (`fps`, `rts`, `arpg`, `crime`, `shooter`, `fighter`, `soulslike`, `rpg`, `character-action`, `open-world`).
