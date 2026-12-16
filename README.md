# Asteria · One million moving stars

![Individual stars, fixed cells and merged lights](orbits.gif)

[Save the self-contained demo](https://github.com/AdamJSturrock/three.js/raw/refs/heads/codex/lighting-comparisons/galaxy.html) and open it in a WebGPU browser. Or serve [the fork](https://github.com/AdamJSturrock/three.js/tree/b67c2d9a54f2c7ce11ed9efb5665411253202b7a) locally and open [webgpu_lights_galaxy.html](https://github.com/AdamJSturrock/three.js/blob/b67c2d9a54f2c7ce11ed9efb5665411253202b7a/examples/webgpu_lights_galaxy.html).

- **Galaxy** draws the stars and their light on five translucent layers of dust.
- **Grid** shows occupied 4-unit cubes. The lattice stays still as the galaxy turns.
- **Merged** visualizes one emitter per occupied cell. Its position is weighted by brightness. This view hides the individual star markers after the transition.
- **Compare** freezes time and dims the star markers. Slide across the dust to compare individual injection on the left with merged injection on the right. Both use the diffuse volume. Disable **Smooth** to isolate grouping.
- **Fly through** blends in light from individual source positions near the camera. **H** hides the controls.

The orbit is illustrative. At time zero, 8,564 of 25,088 cells contained light. The grid dispatch covers every cell, including empty ones. After one second, 864,223 of the million stars were in a different cell. That count compares the GPU positions at the two endpoints.

| Sources | Lit cells at start | Median GPU time |
|---:|---:|---:|
| 1,000,000 | 8,564 | 14.0 ms |
| 2,000,000 | 8,928 | 27.3 ms |
| 4,000,000 | 9,232 | 53.9 ms |
| 8,000,000 | 9,582 | 107.5 ms |

Apple M4 MacBook Air, hardware WebGPU, Chrome 158, 1280 × 800. Overview with dust smoothing. Ten warmup frames followed by 35 timed frames for each count. The timer covers GPU work from orbit updates through bloom. It excludes frame presentation. Each count uses the same seed and scales intensity inversely with population. The [timing samples](stats-final.jsonl) are specific to this illustration. To repeat, run [scale.mjs](scale.mjs) from the fork root with Puppeteer installed and the standalone page saved as galaxy.html alongside it.

## Firefly filtering

[Save the updated field](https://github.com/AdamJSturrock/three.js/raw/refs/heads/codex/lighting-comparisons/firefly-smooth.html). Distant markers use a filtered footprint with additive blending. Toggle **Smooth** in merged mode to compare the receiver filter. This keeps the 6,420 bin layout, increases the probe spacing from 0.8 to 1.2, and averages four offset samples with a brightness adjustment. It softens the pattern on broad surfaces, at the expense of fine detail.

| Original | Smooth |
|---|---|
| ![Original](ff-base.jpg) | ![Smoothed](ff-smooth.jpg) |


# Lighting a swarm and a city with WebGPU

## One million fireflies

The same fireflies move in both views. The only switch is whether their combined light reaches the ground. Bright dots on their own leave a dark surface. With merging enabled the swarm casts a broad pool of light that follows its colours.

| Visible dots only | Dots and merged light |
|---|---|
| ![Dots](demo-merged-off.jpg) | ![Merged lighting](demo-merged-full.jpg) |

Pause and hide **Fireflies** to isolate what merging changes. The left view adds each source to the diffuse grid separately. On the right, LightBins sums RGB intensity in each cell and uses a brightness-weighted position. Both still draw all markers when enabled. Look for differences in the boundaries of the blue and green bands.

| One injection per source | One per cell, including empty cells |
|---|---|
| ![Unmerged](demo-volume-ground.jpg) | ![Merged](demo-merged-ground.jpg) |

## A whole city

At **Rooftops**, toggle **Firefly light**. Watch the blue tint on the sloped roofs. All 900,000 drifting markers stay visible. The city groups their light into 43,680 cells. Another 100,000 sources feed the grid individually, with up to 256 promoted to individual lights as the camera travels. Two local shadow maps serve selected lights.

| Firefly light off | Firefly light on |
|---|---|
| ![Warm windows and dark roofs](demo-city-off.jpg) | ![Cool light on the roofs](demo-city-full.jpg) |

At **Corner**, toggle **Lighting LOD**. Look along the paving below the windows and down the side street. Both views use the same merged swarm. Only the second promotes nearby lamps and enables their local shadows.

| Grid only | Nearby lights |
|---|---|
| ![Corner with grid](demo-city-grid.jpg) | ![Corner with individual lights](demo-city-corner.jpg) |
| ![Torch with grid](grid.jpg) | ![Torch and its local light](hybrid.jpg) |

For the supplemental scenes put [firefly-field.html](firefly-field.html) and [firefly-city.html](firefly-city.html) in the examples directory of [this fork revision](https://github.com/AdamJSturrock/three.js/tree/f77a80999a44cd0c951e93a11de9ebe47242b597). Serve the checkout over localhost and open the pages in a WebGPU browser. The standalone view starts at one million. Select **1,024** to try clustered lighting. In the city select **Fly through** to cross scales. The screenshots use 960 × 540, the field at 0 seconds and the city at 0.75 seconds. The city includes the repository's Soldier model from [Mixamo](https://www.mixamo.com/).

## Measurements from the upstream example

| Sources | Clustered | Diffuse grid | Merged grid |
|---:|---:|---:|---:|
| 64 | **0.99 ms** | 1.41 ms | 1.40 ms |
| 1,024 | **1.52 ms** | 2.08 ms | 2.04 ms |
| 10,000 | 12.63 ms | 8.41 ms | **4.58 ms** |
| 100,000 | Over limit | 63.6 ms | **5.2 ms** |
| 1,000,000 | Over limit | 641.8 ms | **10.6 ms** |

These measurements are from `webgpu_lights_many` with the original spiral layout. The supplemental scenes above use different layouts and effects. Time includes JavaScript, command submission and GPU completion. It excludes presentation and vertical sync. Each value is the median of nine warmed samples on an M4 MacBook Air in Chrome 158, 1280 × 720, overview camera, bulbs visible. Samples span 30 frames for up to 10,000 sources and one completed frame for larger counts. Compare within a row. The example lowers per-source power to 10% at 100,000 and 1% at one million, and changes the bulb geometry. A million sources project to 436,444 distinct pixel centres in the overview.

ClusteredLighting needs one texture column per light and the adapter allowed 16,384. The example exposes merging at 100,000 and above. The [expanded harness](expanded.mjs) also enables that option at smaller counts and reports the texture limit. Save it as `test/expanded.mjs` in the [PR checkout](https://github.com/AdamJSturrock/three.js/tree/dc3e36b731937742f0073e45cffe7ccc0b1e4736) and run `node test/expanded.mjs` with hardware WebGPU. It reads the example and addon files from the pinned commit. [All samples](expanded.jsonl) · [Previous run](results.json)

At one million, merging changes the ground image by an average absolute 2.05 levels per 8-bit RGB channel, or 5.29% of the reference signal by relative L1. At 10,000 the corresponding values are 2.59 and 6.59%. These are single overview frames with markers hidden. The reference is the unmerged diffuse grid, so the comparison measures only the extra error from merging.

| Clustered, 10,000 | Diffuse grid, 10,000 |
|---|---|
| ![Individual light pools](cluster10000.jpg) | ![Diffuse grid](volume10000.jpg) |

| Diffuse grid, 1,000,000 | Merged grid, 1,000,000 |
|---|---|
| ![Diffuse grid](volume1000000.jpg) | ![Merged grid](merged1000000.jpg) |

The close camera reveals the smoothing from interpolation. Neither grid tests visibility. Light can pass through walls. Merging can shift the apparent centre of a pool, especially as sources cross cells.

## Texture detail at 64× zoom

![Fixed and virtual textures sampling the same image](texture-50.jpg)

The 928 × 928 RGBA8 image uses 3,444,736 bytes. The 32,768 × 32,768 virtual image uses 49 bordered 130 × 130 RGBA8 slots and a 256 × 256 two-channel 8-bit page table, together 3,443,472 bytes. These are texel payloads per side. The comparison holds both. The full image would require 4 GiB before mipmaps. This procedural source generates tiles locally. A slow loader leaves the coarser fallback visible longer.
