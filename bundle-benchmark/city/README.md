# Static buildings, a second camera and a moving crowd

The largest scene contains 102,400 individual meshes. These include buildings, street tiles and props. The camera sees part of the city. The renderer reported 90,887 clusters for this view on both revisions. Each of the six paired comparisons across two Macs finished more frames per second with the patch.

The crowd scene gave a different result. With shadows, a minimap and 2,048 moving figures on the M3 Pro, both revisions completed about 8.6 frames per second. The static bundle only contains the scenery.

## Results

Each row links to the raw data. The main-thread time includes the crowd update and both cameras where applicable. The rate includes waiting for GPU completion every four frames. These are offscreen measurements without display refresh or game simulation.

| Scene | Hardware | Mean main-thread ms, base → patch | Mean frames/s, base → patch |
| --- | --- | ---: | ---: |
| [102,400 static meshes](skyline.jsonl) | M4 | 16.24 → 15.02 | 51.1 → 56.0 |
| [102,400 static meshes](local-skyline.jsonl) | M3 Pro | 14.14 → 11.01 | 65.0 → 81.5 |
| [9,216 static meshes](compact.jsonl) | M4 | 0.76 → 0.56 | 360.8 → 426.3 |
| [9,216 outside a bundle](ordinary.jsonl) | M4 | 3.88 → 3.70 | 213.1 → 220.8 |
| [25,600, two views, 4× CPU throttling](cpu.jsonl) | M4 | 33.64 → 30.55 | 5.03 → 5.01 |
| [25,600, two views and crowd](crowd.jsonl) | M4 | 43.46 → 12.08 | 3.23 → 4.09 |
| [Same scene with sun shadows](district.jsonl) | M4 | 28.43 → 31.78 | 3.93 → 3.69 |
| [Same scene with sun shadows](local-district.jsonl) | M3 Pro | 8.69 → 8.52 | 8.59 → 8.55 |

Chrome 159 on M4 and Chrome 158 on M3 Pro. Background CPU work was active during some trials. The M4 reported memory pressure warnings during the crowd tests, so the large swings there need a repeat under better conditions. Desktop CPU throttling leaves the Apple GPU in place. No physical phone was measured.

The main view is 960 × 540, or 480 × 270 in compact, ordinary and CPU tests. The minimap is 256 × 256. A directional light uses a 1,024 × 1,024 shadow map when enabled. The animated figures use six instanced body parts with CPU-updated transforms. They have no skeleton, AI or pathfinding.

The runner compares the pixels of each view before and after timing against the corresponding frame of the first base run. Some hashes differed even when repeating the base. The main view differed by at most one pixel for the skyline and 14 pixels for the crowd. The minimaps matched. The raw data records changed pixel counts and peak channel differences.

## Reproduce

Use the [setup instructions](../README.md#run-it-locally). The default runs four alternating pairs with 24 warm-up and 64 timed frames per page. Both crowd tests and the M3 Pro trials used two pairs with 12 warm-up and 24 timed frames per page.

```sh
node bundle-benchmark/city.mjs skyline > skyline.jsonl
node bundle-benchmark/city.mjs compact > compact.jsonl
node bundle-benchmark/city.mjs ordinary > ordinary.jsonl
node bundle-benchmark/city.mjs cpu --slow-cpu > cpu.jsonl
node bundle-benchmark/city.mjs crowd --brief > crowd.jsonl
node bundle-benchmark/city.mjs district --brief > district.jsonl
node bundle-benchmark/city-summary.mjs skyline.jsonl compact.jsonl ordinary.jsonl cpu.jsonl crowd.jsonl district.jsonl
```

To check a device manually, run `node bundle-benchmark/city.mjs --serve`. The server listens on loopback. With an Android phone connected for USB debugging, run `adb reverse tcp:8080 tcp:8080` and open `http://localhost:8080/base/` and `http://localhost:8080/patch/` in a WebGPU-capable browser. Start with the default compact scene and alternate which version runs first. Add `?case=skyline` for the largest static scene.
