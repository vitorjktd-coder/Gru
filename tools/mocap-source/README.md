# Mocap source clips

These GLBs are stripped animation-only extracts from **Quaternius' Universal
Animation Library 1 & 2**, released under **CC0 1.0 Universal (Public Domain
Dedication)**.

- Author: Quaternius — <https://quaternius.com/packs/universalanimationlibrary.html>
- Library 2: <https://quaternius.com/packs/universalanimationlibrary2.html>
- License: <https://creativecommons.org/publicdomain/zero/1.0/>

`ual1.glb` keeps `Punch_Jab` and `Punch_Cross`; `ual2.glb` keeps the unarmed
hook/scratch/bash/throw clips and the sword set. Meshes, skins, materials and
textures were removed with `tools/strip_glb.py` so only the node hierarchy and
the animation curves used by the offline retargeter remain.

Regenerate the runtime clips with:

```sh
npm install
npm run build:mocap
```
