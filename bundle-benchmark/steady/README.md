# Steady-state timings for #35948

The earlier timings in this folder measured 120 frames on a freshly loaded page, which mostly measured JIT warm-up. That is where the 8.5% slowdown in one control came from. These runs warm each page for 480 frames and then measure 600.

Apple M3 Pro, Chrome 158, 4,096 meshes, offscreen. Each trial runs four dev/PR pairs in alternating order (dev 6574ba7879, PR ba1924747b).

```sh
node run.mjs --offscreen --warmup=480 --frames=600 > steady/35948-steady-1.jsonl
node summarize.mjs steady/35948-steady-1.jsonl
```

Main-thread time per frame, the mean of each trial's four runs:

| Case | dev | PR |
| --- | ---: | ---: |
| Unchanged bundle | 0.193–0.196 ms | 0.158–0.159 ms |
| Bundle recaptured every frame | 0.810–0.819 ms | 0.812–0.818 ms |
| No bundle | 0.836–0.843 ms | 0.838–0.846 ms |

With an unchanged bundle, main-thread time is 18–19% lower, which is 0.03–0.04 ms a frame. It was lower in every pair. Offscreen throughput rose 0.8–1.2%. Both controls are within 1%.

`profile.mjs <mode> <frames>` records a CPU profile of one mode on both revisions, and `analyze.mjs` lists the heaviest functions. The two profiles here are the controls.
