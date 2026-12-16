# WebGPU lighting comparisons

For a handful of nearby lamps, start with ordinary point lights. When many distinct highlights matter, try clustered shading and check the peak number of lights per cluster. For dense fields where diffuse colour matters more than individual highlights, a volume trades spatial accuracy for predictable shading cost. Merging buys more speed when several sources share a cell.

## Moving lights

The same close camera sees the same terrain at time zero. The bulb meshes are hidden so the surface response is visible. Look at the edges of the coloured patches. Grid interpolation softens the boundaries. The volume has no visibility test, so light can leak through walls.

| Clustered, 10,000 | Diffuse volume, 10,000 |
|---|---|
| ![Clustered shading](cluster10000.jpg) | ![Volume sampling](volume10000.jpg) |

| Unmerged volume, 1,000,000 | Merged volume, 1,000,000 |
|---|---|
| ![All sources injected separately](volume1000000.jpg) | ![Sources grouped by cell](merged1000000.jpg) |

### Measured frame time

| Sources | Clustered | Volume | Merged volume |
|---:|---:|---:|---:|
| 64 | 0.89 ms | 1.28 ms | — |
| 1,024 | 1.25 ms | 1.81 ms | — |
| 10,000 | 7.49 ms | 6.11 ms | — |
| 100,000 | — | 49.9 ms | 4.8 ms |
| 1,000,000 | — | 483.7 ms | 9.9 ms |

Run `node test/e2e/many-lights.js` in [this checkout](https://github.com/AdamJSturrock/three.js/tree/1569716ec49dfd57cece9acd7e1653d1c114ec66) with hardware WebGPU. Apple M4 MacBook Air, Chrome 158, 1280 × 720, overview camera with bulbs visible. Median of nine warmed samples including JavaScript and GPU queue completion, excluding presentation. Each sample covers 30 frames through 10,000 sources and one frame above that. Compare within a row. Dashes indicate untested configurations. The clustered path uses a texture column per light and requires an adapter that supports the requested width.

At 100,000 and 1,000,000 sources the example scales per-source power by 0.1 and 0.01 respectively. Motion is vertical. The merged path reduces the input to 6,420 grid cells including empty cells. At one million, the average absolute difference across the full overview image was 2.05 levels per 8-bit RGB channel with bulbs hidden at time zero. Total absolute difference was 5.29% of the unmerged lighting signal. This measures the extra error from merging. Both paths already approximate diffuse lighting. [Raw results](results.json)

## Lighting LOD

| Grid only | Grid plus nearby individual lights |
|---|---|
| ![Grid lighting](grid.jpg) | ![Nearby detail and local shadows](hybrid.jpg) |

In [Lantern City](https://github.com/AdamJSturrock/three.js/blob/65357d1a75f69241232acbb2830848359f6db14e/examples/webgpu_lantern_city.html), look at the front torch carrier and the pavement. Same torch camera, one million sources and 0.75 seconds of animation. Both views keep the scene’s moonlight and contact effects. The second promotes 256 lights and uses two local shadow maps. A promoted light fades out of the grid as its individual contribution grows. This separate scene is useful when the camera travels from the skyline down to street level. Its cost depends on the materials, shadows and scene geometry. The timings above apply only to the moving-light test.

## Texture detail at 64× zoom

![Fixed and virtual textures sampling the same image](texture-50.jpg)

The 928 × 928 RGBA8 image uses 3,444,736 bytes. The 32,768 × 32,768 virtual image uses 49 bordered 130 × 130 RGBA8 slots and a 256 × 256 two-channel 8-bit page table, together 3,443,472 bytes. These are texel payloads per side. The comparison holds both. The full image would require 4 GiB before mipmaps. This procedural source generates tiles locally. A slow loader leaves the coarser fallback visible longer.
