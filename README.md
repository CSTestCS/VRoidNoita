# VRoid Noita

Play **Noita** (Steam) as your own **VRoid / VRM avatar**, drawn at your monitor's full resolution, not as
a 12×19 pixel sprite.

## For players

1. Download **`dist/VRoidNoita.exe`** and run it. A converter window opens (Windows will ask once, because the
   exe is not code-signed: *More info → Run anyway*).
2. Drop your **`.vrm`** file into step 1 (VRoid Studio: *Export → Export as VRM*).
3. Optional: drop **Mixamo `.fbx`** animations into step 2 (mixamo.com, tick **In Place**, *Download → FBX*).
   They are matched to slots by file name ("Walking", "Running", "Jump", "Falling Idle", "Flying", "Kick",
   "Throw", "Hit Reaction", "Crouch Idle", "Crouched Walking", ...). You can change any assignment in the
   table. Every slot without a Mixamo file gets a built-in animation, or reuses a similar one.
4. Press **Build & install**. The converter finds your Steam copy of Noita, writes `mods/vroid_avatar`
   into it and enables the mod in Noita's mod list (close Noita first).
5. Start Noita. Your avatar replaces the wizard. In *Options → Mod Settings → VRoid Avatar* you can
   change its size, brightness, hair physics strength and more.

Re-run the converter any time to change avatar, animations or quality.

## How it works

* **Converter** (`converter/`, three.js + [three-vrm](https://github.com/pixiv/three-vrm)): loads the VRM,
  retargets the Mixamo animations to it, simulates the VRM spring bones (hair, skirt) while playing each
  animation, and renders every frame from the side with the avatar's own MToon toon shading. Parts driven
  by spring bones are rendered into separate layers: **hair** (hanging from the head) and **cloth**
  (skirt, coat tails, ribbons, tails). Each physics layer is also baked in four extra "shapes" with a steady
  force on the spring bones (blown back, blown forward, lifted, hanging). The back arm is rendered once,
  stretched forward with a closed fist, as its own image. All frames are packed into one texture atlas plus `avatar_data.lua`.
* **Mod** (`mod/`): the vanilla wizard keeps running, so movement, kicks, throws and sounds behave exactly
  as in vanilla, but it is made invisible, and so are its arm and cape. The mod patches Noita's final screen shader
  (`data/shaders/post_final.frag`), which runs **once per screen pixel** and knows each pixel's world
  position. That's where the current avatar frame is drawn, so it is as sharp as your screen allows and still
  receives the game's lighting, darkness and fog. Terrain, liquids, your wand and effects are drawn in front of the avatar (configurable).
  Each frame the mod picks the avatar animation that matches the wizard's current animation, faces it
  where you aim, and drives the hair and cloth with a bouncy spring simulation from your movement (running,
  jumping, falling, turning around): it blends toward the matching baked shapes and adds a small sway on top.
  The back arm is rotated around the avatar's shoulder so its hand holds the wand; the game's own wand anchor
  is moved onto that shoulder, so the wand (and the spells) come from the avatar's hand.
* **VRoidNoita.exe** (`app/`, Go): serves the converter UI on `127.0.0.1`, opens it in an Edge/Chrome app
  window (WebGL is needed for rendering), finds Noita through the Steam registry keys and
  `libraryfolders.vdf`, installs the mod and enables it in `save00/mod_config.xml` (a backup is kept as
  `mod_config.xml.vroid-backup`).

## Turning the mod off

The changes the mod makes to the player (invisible wizard and arm, removed cape, moved wand anchor) are part of
the save. Whenever you open the pause menu the mod puts the vanilla wizard back, so **Save & Quit from the pause
menu, then disable the mod** and you get the normal wizard. Saves made with older versions of the mod are
repaired the same way: enable this version, continue, open the pause menu, Save & Quit, then disable it.

Reinstalling with VRoidNoita.exe deletes the previous `mods/vroid_avatar` folder first. `logger.txt` shows
which build is loaded (`[vroid_avatar] avatar: <name>, built <date>`).

## Limitations

* The wizard's hitbox is unchanged. The avatar is only a visual replacement (default height 18 px, the wizard is ~16).
* Physics layers are 2D: they blend between pre-rendered shapes and do not collide with terrain the way the cape did.
* If a wand looks misplaced, turn off "Move the wand to the avatar's hand" in Mod Settings (the arm then just reaches
  for the wand where the game puts it).
* Polymorphing shows the polymorph creature as usual. The avatar reappears when you change back.
* Another mod that **replaces** `post_final.frag` entirely can break the avatar (mods that append to it
  are fine). A message is written to `logger.txt` in that case.
* Use avatars whose license allows this (VRoid Hub models list their terms).

## Building

```bash
./build.sh
```

Needs Node.js and Go. Produces `dist/VRoidNoita.exe`.

## Tests

* `tests/noita_mock.lua`: runs the mod's `init.lua` against a mock of the Noita API, patches the real
  `post_final.frag` and simulates gameplay (`luajit tests/noita_mock.lua <noita data> mod out.frag [avatar_data.lua]`).
  The patched shader is checked with `glslangValidator`.
* `tests/convert_e2e.js`: drives the converter in headless Chromium with a VRM and Mixamo FBX files.
* `tests/shader_harness.js`: renders the mod's real GLSL with parameters from the mock to check placement,
  mirroring, layers and occlusion.

Third-party: three.js (MIT), three-vrm (MIT, the Mixamo retargeting is based on its example). See
`THIRD_PARTY_LICENSES.txt` inside the app.
