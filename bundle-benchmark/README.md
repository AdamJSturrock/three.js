# Static meshlet bundles in WebGPU

[Three.js #35948](https://github.com/mrdoob/three.js/pull/35948) lets a static bundle reuse the geometry slots assigned on its last capture. The renderer skips a walk over the objects in an unchanged bundle. With 4,096 meshes, the first timing test looked promising, but the repeat showed no clear speedup.

## What changed on screen?

The two revisions produced identical screenshots at each position. Moving 256 spheres changed the image. Both versions picked up the move after setting `group.needsUpdate = true` and kept the new image on the next frame.

| 4,096 meshes, per projection | Base lookups | PR lookups | Base slot checks | PR slot checks |
| --- | ---: | ---: | ---: | ---: |
| Unchanged | 8,192 | 0 | 4,096 | 0 |
| First render after the move | 8,192 | 8,192 | 4,096 | 4,096 |
| Next render | 8,192 | 0 | 4,096 | 0 |

The check counts calls to `getGeometry` and objects passed to `writeGeometries` on a separate page. Each object has one slot in this scene. The first line of [repeat.jsonl](repeat.jsonl) includes the counters and SHA-256 hashes of the PNG screenshots. Compare the two revisions within one run, since screenshots can vary between systems.

## How much time did it save?

Apple M4, Chrome 159, WebGPU, 800 × 800. The grid uses one sphere geometry and one material, with occlusion culling disabled. Each time is the mean elapsed time inside `renderer.render()` on the main thread. This measures how long the call takes to return. GPU execution can continue afterwards.

| 4,096 meshes | Base (ms) | PR (ms) | Base FPS | PR FPS |
| --- | ---: | ---: | ---: | ---: |
| Unchanged bundle | 1.440 | 1.454 | 59.97 | 60.02 |
| Force recapture every frame | 4.452 | 4.420 | 60.01 | 59.96 |
| Meshes outside the bundle | 4.179 | 4.134 | 59.82 | 59.99 |

The unchanged case varied from 1.327 to 1.556 ms on the base and 1.255 to 1.746 ms on the PR. The differences between the means were small compared with the variation between runs. All three cases ran near the 60 Hz display limit. A separate browser benchmark was running on the same Mac during this repeat, which could affect timings.

Each revision ran four times, in pairs alternating which revision went first. Each fresh page tested the three cases in the order above. Each case used 45 warm-up frames and 120 timed frames. The timed pages loaded both versions without counters or timing wrappers. FPS includes waiting for animation frames and the final GPU queue drain. [Raw samples](repeat.jsonl) · [Exact runner for this trial](https://github.com/AdamJSturrock/three.js/tree/1ff99403a7bc86abc9b8f411b6990e347301a062/bundle-benchmark)

### Earlier trial

The [first trial](original.jsonl) used two runs per revision in opposite orders, 30 warm-up frames and 90 timed frames per case. It also wrapped `_drawBatches` to time that part of the call. On unchanged bundles the mean fell from 1.974 to 1.638 ms (17%). Forced recapture went from 4.680 to 4.768 ms, and unbundled meshes went from 4.829 to 4.654 ms. The repeat above did not reproduce the 17% improvement.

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
