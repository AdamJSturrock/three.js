# How much work can WebGPU finish between refreshes?

The [original test](README.md) waited for an animation frame before each draw. Here Chrome renders into textures as fast as it can, with a limit of eight frames in flight. A two-view frame includes both cameras.

With the bundle unchanged, the patch spent less time inside the draw call in all 28 pairs of runs. The mean reduction ranged from 19% to 29% across seven trials. Completed frames per second varied. For example, the two-camera trial gained 11.5% in throughput and the repeat was essentially flat.

## Unchanged scenery

Each row links to the raw runs in order. Values go from base to patch. The last column counts pairs where the patch completed more frames per second.

| Scene | Main thread (ms/frame) | Change | Offscreen frames/s | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| [4,096 spheres](offscreen.jsonl) | 0.545 → 0.405 | -25.7% | 628.5 → 765.7 | +21.8% | 4/4 |
| [4,096 spheres, repeat](spheres-4k.jsonl) | 0.498 → 0.403 | -19.2% | 787.9 → 782.0 | -0.7% | 1/4 |
| [16,384 spheres](offscreen-large.jsonl) | 1.785 → 1.422 | -20.3% | 416.5 → 449.1 | +7.8% | 3/4 |
| [16,384 spheres, repeat](spheres-16k.jsonl) | 1.537 → 1.217 | -20.8% | 469.1 → 461.1 | -1.7% | 0/4 |
| [4,096 boxes](blocks-one.jsonl) | 0.397 → 0.291 | -26.7% | 1263.3 → 1422.4 | +12.6% | 2/4 |
| [4,096 boxes, two views](blocks-two.jsonl) | 0.958 → 0.709 | -26.0% | 747.9 → 834.3 | +11.5% | 4/4 |
| [Two views, repeat](blocks-two-repeat.jsonl) | 0.784 → 0.556 | -29.1% | 870.3 → 870.8 | +0.0% | 1/4 |

The boxes share one material and cycle through 32 geometries. A second view draws the same group from a camera offset one unit to the right. This tests repeated projections of fixed objects, as in a scene with a main view and a second camera. It leaves real city assets, shadow passes, mobile GPUs and character animation untested.

## Controls

The first control marks the bundle for recapture on every frame. The second removes the bundle and renders the individual meshes. Both columns show completed offscreen frames per second.

| Scene | Recapture every frame | Outside a bundle |
| --- | ---: | ---: |
| 4,096 spheres | 459.2 → 423.5 (-7.8%) | 418.5 → 399.7 (-4.5%) |
| 4,096 spheres, repeat | 440.4 → 427.6 (-2.9%) | 403.9 → 369.6 (-8.5%) |
| 16,384 spheres | 84.5 → 79.5 (-5.9%) | 87.3 → 91.1 (+4.3%) |
| 16,384 spheres, repeat | 102.2 → 104.0 (+1.8%) | 110.6 → 109.4 (-1.1%) |
| 4,096 boxes | 590.3 → 572.5 (-3.0%) | 531.0 → 547.6 (+3.1%) |
| 4,096 boxes, two views | 242.0 → 238.0 (-1.6%) | 234.4 → 232.3 (-0.9%) |
| Two views, repeat | 306.7 → 314.4 (+2.5%) | 283.2 → 290.7 (+2.6%) |

The unbundled 4,096-sphere repeat lost throughput in all four pairs. This deserves investigation. The larger sphere trials and box scenes gave mixed results. Other CPU jobs were active on the Mac during testing, so these runs cannot isolate the cause of the differences.

## How to reproduce

Follow the [setup steps](README.md#run-it-locally), then run any of these from the repository root.

```sh
node bundle-benchmark/run.mjs --offscreen > small.jsonl
node bundle-benchmark/run.mjs --offscreen --large > big.jsonl
node bundle-benchmark/run.mjs --offscreen --blocks > boxes.jsonl
node bundle-benchmark/run.mjs --offscreen --blocks --two-views > two.jsonl
node bundle-benchmark/summarize.mjs two.jsonl
```

Chrome 159 on Apple M4, WebGPU, 800 × 800 pixels per view. Each trial used four pairs of fresh pages, reversing the order of the revisions each pair. Each page ran 48 warm-up frames and 120 measured frames per case. The tables use arithmetic means of the four run means per revision. Percentages use unrounded values.

The main-thread timer wraps `draw()`, including selecting targets and calling `renderer.render()`. It measures elapsed time until the calls return. The throughput timer includes waiting for `device.queue.onSubmittedWorkDone()` every eight frames and at the end. It excludes display presentation, game logic and screen capture. Offscreen rendering changes both the target and the pacing, so compare revisions within a trial.

A separate check reads each camera's pixels and compares SHA-256 hashes across revisions before and after moving 256 objects. Every view changed after the move, matched the other revision and stayed unchanged on the following frame. The first line of each file contains the hashes and work counters.
