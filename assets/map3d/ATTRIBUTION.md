# Open-Source 3D Assets Attribution

All 3D models and loaders in this directory are real, unmodified open-source files bundled locally for offline/fast playback:

- **`track-draco.glb`** — *Desert Race Game Prototype Map V2* by **Batuhan13** (Sketchfab), licensed under **CC-BY-4.0**, sourced via **`pmndrs/racing-game`** (MIT).
  - URL: `https://cdn.jsdelivr.net/gh/pmndrs/racing-game@main/public/models/track-draco.glb`
  - Includes the map's original `track`, `strip`, `terrain`, `mountains`, `water`, `tube`, `train`, `bird*`, `blade*`, and `cloud*` meshes verbatim. No geometry, textures, HDRI panoramas, or props were added.
- **`Xbot.glb`** — Official humanoid sample model from **Three.js r128** (`examples/models/gltf/Xbot.glb`), licensed under **MIT**.
  - URL: `https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/models/gltf/Xbot.glb`
  - Includes skeletal animations: `idle`, `walk`, `run`, `agree`, `headShake`, `sad_pose`, `sneak_pose`.
- **`vendor/GLTFLoader.js`**, **`vendor/DRACOLoader.js`**, **`vendor/draco/*`** — Official loaders and Draco decoder from **Three.js r128** (**MIT**) / Google Draco (**Apache-2.0**).
- **`track-path.json`** — Ordered road centerline waypoints extracted directly from the upward-facing road triangles of `track-draco.glb` (`ny > 0.98`, `y ≈ 0.04`), with no invented or supplemented points.
