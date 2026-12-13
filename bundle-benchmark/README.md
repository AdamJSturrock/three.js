# Static meshlet bundles in WebGPU

[Three.js #35948](https://github.com/mrdoob/three.js/pull/35948) lets a static bundle reuse the geometry slots assigned on its last capture. The renderer skips a walk over the objects in an unchanged bundle. With 4,096 meshes the work counts fell consistently. The timing differences varied between trials.

[Offscreen WebGPU results](offscreen.md) cover the same grids plus 32 box shapes and a second camera. They separate time spent in the draw call from completed frames per second. The tests below used `requestAnimationFrame`.

[City stress tests](city/README.md) measure up to 102,400 static objects, with separate cases for CPU throttling, a minimap, moving crowds and shadows.

## What changed on screen?

The two revisions produced identical screenshots at each position. Moving 256 spheres changed the image. Both versions picked up the move after setting `group.needsUpdate = true` and kept the new image on the next frame.

| 4,096 meshes, per projection | Base lookups | PR lookups | Base slot checks | PR slot checks |
| --- | ---: | ---: | ---: | ---: |
| Unchanged | 8,192 | 0 | 4,096 | 0 |
| First render after the move | 8,192 | 8,192 | 4,096 | 4,096 |
| Next render | 8,192 | 0 | 4,096 | 0 |

The check counts calls to `getGeometry` and objects passed to `writeGeometries` on a separate page. Each object has one slot in this scene. The first line of [quiet.jsonl](quiet.jsonl) includes the counters and SHA-256 hashes of the PNG screenshots. Compare the two revisions within one run, since screenshots can vary between systems.

## How much time did it save?

Apple M4, Chrome 159, WebGPU, 800 × 800. The grid uses one sphere geometry and one material, with occlusion culling disabled. Each time is the mean elapsed time inside `renderer.render()` on the main thread. This measures how long the call takes to return. GPU execution can continue afterwards.

| 4,096 meshes | Base (ms) | PR (ms) | Base FPS | PR FPS |
| --- | ---: | ---: | ---: | ---: |
| Unchanged bundle | 2.110 | 2.020 | 60.00 | 59.98 |
| Force recapture every frame | 4.588 | 4.382 | 59.89 | 59.92 |
| Meshes outside the bundle | 4.417 | 4.121 | 60.00 | 60.01 |

The unchanged case varied from 1.666 to 2.473 ms on the base and 1.920 to 2.151 ms on the PR. The average difference was 0.09 ms. Both controls also got faster, so the timing alone gives little evidence of a benefit from the cache. All three cases ran near the 60 Hz display limit. [Raw samples](quiet.jsonl)

### Larger grid

The larger grid uses the same material and geometry, with the camera twice as far away to keep all 16,384 meshes in view. The unchanged bundle went from 32,768 lookups and 16,384 slot checks to zero. The screenshots matched between revisions before and after the move.

| 16,384 meshes | Base (ms) | PR (ms) | Base FPS | PR FPS |
| --- | ---: | ---: | ---: | ---: |
| Unchanged bundle | 4.102 | 4.294 | 59.89 | 59.97 |
| Force recapture every frame | 6.174 | 5.051 | 59.80 | 59.72 |
| Meshes outside the bundle | 5.279 | 5.961 | 59.87 | 59.76 |

The unchanged case was 0.19 ms slower on average. The base run means ranged from 3.439 to 4.539 ms, and the PR means from 4.036 to 4.412 ms. The controls also varied considerably. The first base recapture run averaged 9.301 ms, while the other three averaged between 4.932 and 5.477 ms. All runs are included. [Raw samples](large.jsonl)

The renderer reported 8,192 clusters in the smaller scene and 16,384 in the larger scene for both revisions. Compare revisions at the same grid size, since the projected size of each sphere changes with distance.

### Timing method

For each grid size, each revision ran four times, in pairs alternating which revision went first. Each fresh page tested the three cases in the order above. Each case used 45 warm-up frames and 120 timed frames. The timed pages loaded both versions without counters or timing wrappers. FPS includes waiting for animation frames and the final GPU queue drain.

### Earlier trials with 4,096 meshes

The [first trial](original.jsonl) used two runs per revision in opposite orders, 30 warm-up frames and 90 timed frames per case. It also wrapped `_drawBatches` to time that part of the call. On unchanged bundles the mean fell from 1.974 to 1.638 ms (17%). Forced recapture went from 4.680 to 4.768 ms, and unbundled meshes went from 4.829 to 4.654 ms. Neither follow-up reproduced the 17% improvement.

In the [first repeat](repeat.jsonl), the unchanged case averaged 1.440 ms on the base and 1.454 ms on the PR. A separate browser benchmark was active on the same Mac. The table above uses a [fresh run](quiet.jsonl) after that job finished. [Runner for the first repeat](https://github.com/AdamJSturrock/three.js/tree/1ff99403a7bc86abc9b8f411b6990e347301a062/bundle-benchmark)

In the [original work counts](original-counts.jsonl), `data`, `changed` and `next` give the geometry lookups, slot checks, cluster count and GPU vendor before the move, on recapture and on the next frame. In the timing file, `dynamic` means unbundled. The meshes stay still in all three timing cases.

## Run it locally

Use Chrome with hardware WebGPU, Git, Node and npm. Tested with Node 24.22.3 and puppeteer-core 24.42.0.

```sh
git clone --filter=blob:none --sparse --branch codex/static-bundle-evidence --single-branch https://github.com/AdamJSturrock/three.js.git
cd three.js
git sparse-checkout set bundle-benchmark
npm install --prefix bundle-benchmark --ignore-scripts --no-package-lock
node bundle-benchmark/run.mjs > my-run.jsonl
node bundle-benchmark/summarize.mjs my-run.jsonl
```

The runner reads [the base](https://github.com/mrdoob/three.js/commit/6574ba78797f754e9527e05b3dbe8e20a6e63edd) and [the patch](https://github.com/AdamJSturrock/three.js/commit/ba1924747bcbd4dd16c5f3790dbcc215acf46ef0) directly from Git. It checks that the shared files match, serves the scene on loopback and launches a fresh headless Chrome session. A partial clone needs network access for the first run.

For a 128 × 128 grid, use `node bundle-benchmark/run.mjs --large > large-run.jsonl` and pass that file to the same summary script.
