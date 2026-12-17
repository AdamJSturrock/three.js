# 100 ideas for Asteria’s procedural universe

In [Asia I](https://asia-i-bunker-city.bensouth.chatgpt.site/), a nearby tree passes quickly across the view, sun breaks up on the water and a distant shoreline curves up into haze. Those three cues tell you how big the place is. On an uninhabited planet, a fern, a lake and a mountain range can do the same job.

**First flight to improve** — Pick a distinctive bay from orbit. Fly down through a gap in the clouds, cross the beach, walk into a grove and look back at the headland. Fly away and return at sunset. Keep the geography, change the light.

These are design ideas for the generator and renderer. Each section identifies the visual cue that inspired it and a test on an uninhabited world. The [planet specification](PLANET_FIDELITY.md) describes current coverage.

## 1. Scale you can judge while moving

The near and far edges of the waterfront pass at different speeds. Give the pilot equivalent reference points at every scale.

1. Seed isolated sea stacks beside a headland so their motion against the cliffs reveals distance on approach.
2. Keep a recognisable notch in a mountain pass when simplifying its outline for distant views.
3. Generate rockfall below a cliff using a distribution of sizes in metres. A fallen block should look enormous beside a pebble.
4. Size tree crowns from the species and growing conditions so a tall forest gives a consistent indication of altitude.
5. Let wind prune exposed ridgelines to low scrub, revealing the valley floor below the canopy.
6. Vary the spacing of dunes with sediment supply, leaving long stretches of bare rock between fields.
7. Give giant escarpments smaller ledges and talus slopes that resolve as the ship descends.
8. Keep the apparent speed of nearby ground tied to camera height by anchoring small surface details to the terrain.
9. Let a nearby ridge hide a more distant one and reveal it gradually as the ship climbs.
10. Derive the horizon distance from the actual radius and observer height so the curve appears sooner on a small moon.

**Check** — Fly at the same speed over one outcrop at 20 m, 200 m and 2 km. The outcrop should keep its size in the world while its apparent speed changes.

## 2. Landforms that belong together

The distant outline in Asia I stays recognisable behind layers of detail. Give each planet a large structure that explains its smaller ones.

11. Generate connected uplifts along long boundaries so mountain chains have a direction and a beginning and end.
12. Fold neighbouring ridges along the same axis, with lower hills where the range peters out.
13. Carve tributaries into the flanks of a range and join them into a trunk valley downhill.
14. Let water collect in closed depressions until a low saddle provides an outlet.
15. Spread sediment at a river mouth into a fan whose shape follows the coastal slope.
16. Expose resistant horizontal beds as shelves in a canyon wall and recess the softer beds between them.
17. Drop one side of a fault relative to the other, offsetting older ridges and streams across it.
18. Vary crater depth, rim sharpness and ejecta coverage together with impact age.
19. Overlay younger craters on older rims, preserving the surviving arcs of the earlier impacts.
20. Carve wide glacial troughs through high valleys, leaving narrow divides and hanging side valleys.

**Check** — Follow a valley from a pass to a basin. At each bend, compare the visible slope with the sampled height used by the ship.

## 3. Materials that respond to their surroundings

A moving highlight reveals the texture of a surface. Use that effect to distinguish materials with similar colours.

21. Make the wet edge of a beach darker and smoother than the loose sand above it.
22. Concentrate polished patches on exposed stone where water or wind has stripped loose material.
23. Use the same bedding direction for rock colour, small cracks and the shape of the cliff.
24. Add fine sand ripples perpendicular to local wind and soften them on the sheltered side of a dune.
25. Keep gravel in pockets between larger rocks and remove it from sheer faces.
26. Give hard blue ice a sharper reflection than the powder that collects in its hollows.
27. Darken deep crevasses according to their opening to the sky, including in diffuse daylight.
28. Let recent lava fractures glow most strongly at the centre, with a progressively rougher crust at the margins.
29. Blend texture projections using the slope so vertical faces keep their grain size.
30. Filter small normal variations into a wider, duller highlight when individual grains become smaller than a pixel.

**Check** — Pass the same low sun across sand, basalt and ice. Their highlights should still distinguish them in a greyscale capture.

## 4. Biomes shaped by climate

The planted areas read as groups with different heights, colours and densities. Generate the conditions that make such groups grow.

31. Use the angle and duration of sunlight over a rotation to distinguish a cool pole from a hot equator.
32. Lower local temperature with elevation, creating a snowline that varies with latitude.
33. Carry moisture inland from open water along the prevailing wind.
34. Deposit rain on the rising side of a range and leave a drier region behind it.
35. Collect moisture in the bottoms of valleys so a narrow green corridor can cross a dry plain.
36. Drain gravel slopes faster than fine silt, allowing two plant communities at the same elevation.
37. Use seasonal snow cover to shorten the growing season near the treeline.
38. Keep salt-tolerant cover on frequently flooded coasts and freshwater plants upstream.
39. Blend neighbouring communities through irregular transition bands driven by soil and exposure.
40. Gate plant generation on the world’s ability to support life. Leave sterile worlds bare even at comfortable temperatures.

**Check** — Cross a range from the ocean to the interior. Compare vegetation at equal elevations on opposite sides of the divide.

## 5. Vegetation with depth

The trees, dark leaves and scattered blooms in the reference occupy different layers. A generated forest needs the same separation from above and below.

41. Give each fertile region a small related set of species with shared leaf shapes and pigments.
42. Seed groves around favourable patches of soil and thin them toward dry margins.
43. Reserve growing space around mature trunks according to their crown width.
44. Fill bright canopy gaps with saplings while shade-tolerant ferns occupy darker ground.
45. Add fallen limbs and leaf litter below the species that shed them.
46. Cluster flowering plants in small drifts around open, sunlit ground.
47. Vary trunk lean with sustained wind and crown growth with the location of nearby openings.
48. Let low sun shine through thin leaf edges while keeping the interior of a dense crown dark.
49. Move neighbouring branches with the same gust, allowing a flexible tip to lag behind its trunk.
50. Generate the distant canopy cover from the same grove positions used for individual trees on foot.

**Check** — Identify a clearing from 1 km up. Land beside its largest tree, walk around it, then leave and return from another direction.

## 6. Water that reveals depth

Ripples break up a long reflection on the lake. The water gives away the shape and movement of the world around it.

51. Generate broad ocean shelves that drop into deeper basins, with local cuts where submerged valleys cross the shelf.
52. Place long, narrow trenches beside volcanic arcs on ocean worlds.
53. Derive shallow-water colour from the distance light travels to the bed and back.
54. Tint sediment plumes near river mouths and let them spread with the coastal current.
55. Limit wave growth in a sheltered bay using the distance to land upwind.
56. Refract swell toward the beach as it enters shallow water so the crests bend around headlands.
57. Concentrate breaking foam over shoals and around rocks that interrupt the incoming swell.
58. Break the sun’s reflection into moving fragments using the same short waves that perturb the surface.
59. Let cloud shadows darken the water and obscure the reflected Sun along the appropriate light paths.
60. Preserve the bed, shoreline and wave phase through a dive. Let underwater visibility fall with depth and suspended particles.

**Check** — Fly across a reef, dive beside a gap and look back toward the sky. The same gap should admit light onto the bed.

## 7. Air, clouds and distance

In the window image the bright edge of Earth is narrow. The long views in Asia I separate distant layers with haze.

61. Scale the visible band of atmosphere with its density profile and the radius of the planet.
62. Keep airless bodies sharp right to the horizon, including when the star is low.
63. Integrate more haze along a grazing view than a vertical one through the same layer of air.
64. Accumulate dust over dry valley floors, allowing peaks to stand clear above a dusty basin.
65. Place cloud bases where rising moist air cools enough for condensation.
66. Stretch high cloud into thin streaks that move with a different wind from the lower deck.
67. Use a shared weather field for the bright patches seen from orbit and the cloud banks encountered below.
68. Offset cloud shadows from their clouds using the direction of the star and the height of each layer.
69. Let storms drop visible rain beneath the thickest part of a cloud, fading out before the ground in dry air.
70. Fade individual stars with the brightness of the surrounding sky, keeping them visible on the dark side.

**Check** — Descend through a cloud opening at sunset. A peak sticking through the layer should remain visible in the same gap.

## 8. Motion at different distances

The reference uses movement at several heights to convey depth. On a planet, different physical processes supply that motion.

71. Carry the observer along the planet’s orbit while the player is stationary on the ground.
72. Rotate the sky relative to the surface using the planet’s signed spin period and tilted axis.
73. Make the path of the Sun depend on both rotation and orbital motion, including on a synchronously rotating world.
74. Move each moon with its own orbital phase, including while the observer is underwater or on foot.
75. Let a moon crossing the star cast a moving shadow across the terrain below its path.
76. Project the gaps of a ring system onto the cloud deck from the direction of the star.
77. In a binary system, resolve the two stars as separate light directions when they are far enough apart to cast distinct shadows.
78. Carry the shadow of a ridge across the valley floor as the Sun sets behind it.
79. Move fine airborne particles with local gusts while broad weather systems drift more slowly overhead.
80. Use the same stellar positions for a mountaintop view and the orbit directly above it at the same instant.

**Check** — Watch a moon rise from a fixed coordinate, accelerate the day, pause, then return to orbit. The moon, planet and star should continue from the same instant.

## 9. Worlds identifiable by shape

Asia I’s curved skyline makes the setting recognisable at a glance. Give each family of worlds recognisable forms even without colour.

81. Break an Earth-like continent into headlands, drowned valleys and islands that follow its coastal geology.
82. Let only the tallest seamounts emerge on deep ocean worlds, forming chains with broad underwater bases.
83. Build overlapping impact basins and fractured highlands on old rocky bodies.
84. Cut isolated flat-topped mesas out of a once continuous plateau on desert worlds.
85. Crack floating ice sheets into plates and pile pressure ridges along the compressed edges.
86. Grow volcanic shields from successive flows that pool in depressions and divert around older cones.
87. On a world with thick cloud, let the tops of the highest storms catch light above the surrounding deck.
88. Wind the belts of gas giants at different speeds and roll the boundaries into vortices.
89. Give ice giants thin, bright high clouds that trail behind deeper storms.
90. Give rings a distribution of particle sizes and gaps that changes their apparent density with viewing angle.

**Check** — Compare nine unlabelled worlds in greyscale, using a low pass for solid worlds and an oblique orbital view for giants.

## 10. Keep the same place at every distance

The illusion of scale survives a change of viewpoint only if landmarks stay put. Use one address for every feature.

91. Index large landforms by planet seed and surface direction so they can cross a map seam.
92. Preserve signed elevation around sea level through every resolution change, keeping the same side of the coastline wet.
93. Make adjacent terrain tiles agree on shared edge heights and normals even when they use different resolutions.
94. Blend new fine relief from its parent surface as detail streams in, keeping the ground under the ship stable.
95. Select finer terrain using projected error, with different thresholds for entering and leaving a level of detail.
96. Draw low-resolution terrain until all the child tiles needed to replace it are available.
97. Keep individual plant addresses stable when the local coordinate origin moves or a landing is recreated.
98. Preserve average reflected light when unresolved leaves become crowns and crowns become forest cover.
99. Fade groups of distant lights into their individual sources while preserving combined brightness and the centre of light.
100. Keep the same dominant landmarks on a phone by reducing the smallest detail first, from grass blades to distant wavelets.

**Check** — Repeat the bay flight on desktop and a narrow touch display. Reverse direction halfway through a detail transition and look for a moving shore, a square edge or a sudden brightness change.
