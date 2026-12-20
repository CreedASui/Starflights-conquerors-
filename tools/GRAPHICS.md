# Fleet material and lighting pipeline

The game loads the committed KTX2 tiles directly. Players do not need Blender, npm packages or additional drivers. Open through the desktop app or the project's HTTP server for full asset loading.

## Quality controls

High is the default. Presets update the render scale and effects without changing audio, camera, motion preferences or the resolution ceiling. The effective pixel count shown in Settings also depends on the window size and display pixel ratio. Choosing 4K only raises the cap. It does not upscale a smaller display.

| Preset | Render scale | Surface detail | Post processing on HDR WebGL2 |
|---|---:|---|---|
| Low | 70% | Existing procedural shaders | Film curve |
| Medium | 85% | Compressed material tiles | Bloom, heat |
| High | 100% | Tiles and close-up details | Bloom, heat, contact shadows, stellar scattering |
| Ultra | 100% | Full meshes retained to smaller screen sizes | High plus temporal AA |

The temporal filter reprojects the previous camera and clamps to current neighborhood colors. Fast-moving ships can still show trails because the filter has no per-object motion vectors. Disable temporal AA to compare. Reduced motion suppresses temporal jitter and heat distortion. The highest resolution modes disable multisampling above four megapixels to limit render-target memory. The non-HDR fallback keeps the ordinary presentation path. GPU and frame costs should be measured on the target hardware.

## Surface assets

Run the following from the project root to rebuild the nine 256 × 256 repeating tiles using Blender 4.3 and Node. The temporary raw images are removed after encoding.

```sh
blender -b -t 2 --python-exit-code 1 --python tools/bake.py
npm install --no-save --package-lock=false ktx-parse@1.0.0 dxt-js@0.0.3
node tools/pack.cjs
node --test tests/*.test.cjs
```

Each faction shares three linear BC3 textures with nine mip levels. Relief stores tangent X in alpha and Y in green. Finish stores roughness in red and metallic weight in alpha. Pigment stores albedo multiplied by baked horizon occlusion and an emission mask in alpha. The runtime projects UV charts from the local dominant plane, preserving smooth normals across chart seams. These are shared detail maps. The source hull colors, silhouette, engine attachments and procedural patterns remain model-specific.

The renderer prefilters a procedural HDR probe once. Local stars and clouds tint nearby scenes. The screen-space pass processes the nearest star and up to ten visible heat sources, with explosions prioritized. The HUD is composited separately. Distant mesh variants reuse vertex buffers and collapse small triangles. Damage uses six cached shared states with no new simulation fields.

For repeatable comparisons, use a fixed map seed, camera and fleet. Allow the shader warmup to finish, measure p50 and p95 frame time during both camera movement and sustained combat, then toggle individual effects at a fixed render scale. Check a second match and repeated switches between High and Ultra for stale history.
