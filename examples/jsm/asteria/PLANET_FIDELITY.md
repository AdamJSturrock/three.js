# Asteria / Planet fidelity

## Visual target

At 450 km above Earth, the horizon is a thin arc of blue-white light. Clouds have sunlit tops, blue-grey edges and shadows cast across slate water. A coastline seen through a gap should lead to that same bay when the ship descends. From a few metres away, wet sand, a root, a broken piece of rock and a canopy shadow give the player a sense of scale.

Use a nearby tree, a coastline and a distant range to give scale to the same view. A pilot should be able to pick a landform from orbit and find it again on foot.

[Fly over Earth](https://asteria.adam-sturrock575550.chatgpt.site/?here&system&planet=2&loworbit) · [Visit the Cape coast](https://asteria.adam-sturrock575550.chatgpt.site/?here&system&planet=2&lat=-34&lon=18.322546) · [Land by the outpost](https://asteria.adam-sturrock575550.chatgpt.site/?here&system&land=2) · [100 procedural generation and rendering ideas](ASIA_I_IDEAS.md)

## What the player should see

| View | What carries the image | Failure to catch |
| --- | --- | --- |
| Whole globe | Continents, belts, broad weather, sun direction, polar cover | The same noise in a different hue |
| Low orbit | Forward scattering at the limb, cloud gaps, glints and a faint star field on the day side | A thick luminous tube, a dark line or stars competing with bright daylight |
| Descent | Recognisable weather fronts, stable coastline and an expanding silhouette of hills | Clouds turning into ground, a square patch or a moving shore |
| Low flight | Ridge shadows, exposed faces, forest patches and bare areas | Hills growing directly under the ship, forest stopping at a circle |
| Walking | Distinct scale cues, small rocks, soil and understory suited to the location | One repeating texture, floating plants or a blocked hatch |
| Diving | Wet edge, shallows, a shelf, a deeper basin and a readable bed in the ship lights | A wall at sea level or a bottom that moves when the view turns |

## One geography from space to the surface

Use the planet seed and unit surface direction as the address of the landscape. Keep height in metres, signed around sea level. Use the same coordinates for orbital sampling, terrain, the flight chart, landing clearance and vegetation. Keep the camera’s local origin independent of that address.

- **Earth.** The bundled [imagery and relief credits](../../textures/asteria/credits.txt) list NASA Blue Marble and Black Marble, NOAA ETOPO1 and the regional Himalaya tile. The global 4096 × 2048 elevation grid resolves roughly 9.8 km per equatorial sample. The regional tile covers 86–88° E and 27–29° N at 1,200 samples per degree. Blend it inside its border. Keep measured relief as the base and identify smaller forms as generated detail.
- **Generated worlds.** Evaluate the same seeded field to paint the globe and query elevations between texels. Keep the orbital preview and detailed bake independent of landing precision. Preserve the sign of the coast when adding local detail. The term that raises coastal ridges grows gradually inland.
- **Local relief.** Weight noise by planet-fixed coordinates. Form mountains, ridges, faults, cones and dunes with distinct profiles. Preserve calm basins between rough ranges. On Earth-like terrain, reduce extra height near sea level and over polar ice, letting it increase in high ground. Use the same height function for ship clearance, footsteps and plant roots.
- **Detail transitions.** Reuse the part of a terrain grid that stays in view. Recompute the newly exposed strips and their boundary normals. Morph each retiring triangle toward its actual parent. Position, normal, texture coordinates, colour and elevation must meet on every shared edge.
- **Materials.** Select a stable projection for the landing area to avoid stretching near a tangent. Use a finer scale for grain and a larger one for mineral bands. Add side-facing strata on steep slopes. Filter tiny details at distance. Make bare rock, wet sand and ice respond differently as the light moves.
- **Guided sites.** Keep the authored approach, safe touchdown shelf and dive channel for guided landings. A coordinate landing uses geographic terrain. A guided island or outpost is a designed place and may differ from geography at the same coordinates.

## World families

The first column maps directly to the generator. The last column defines the next visual acceptance target for each family.

| Family | Orbit and natural surface in this pass | Next visual target |
| --- | --- | --- |
| earth | Oceans, land, shaded weather, folded ranges, dry basins, wet coasts and climate-driven plant cover | Trace river valleys from watershed to delta and follow the same channel on foot |
| ocean | More open sea, occasional volcanic islands, coastal plants, shelves, ridges and fault trenches | Watch breakers wrap a reef, then dive below the same crest |
| rock | Exposed highlands, scarps, nested scales of impact bowls, rims and ejecta | Distinguish a fresh impact from an eroded floor by fragments and roughness |
| desert | Stepped mesas, warped dune fields, long windward slopes and short slip faces | Spot a lee slope and wind streaks from the cockpit at low sun |
| ice | Ice domes, troughs, crevasses, sharp exposed summits and wind-carved ridges | Transmit blue light through thin edges and collect windblown snow in hollows |
| lava | Dark flows, cones and vents, broken incandescent channels and cooling crust | Carry the same fissure from regional glow to a narrow glowing crack |
| cloud | Dense atmospheric cover above a landable dry surface | Let the ship descend through multiple opaque layers into a dim, warm basin |
| gas | Bands, large vortices, sheared fine structure and optional rings. No solid landing | Resolve nested vortices and a visible cloud ceiling on approach |
| neptune | Cooler belts, bright streaks and storm features. No solid landing | Separate high white cloud from darker lower bands with moving shadows |

Sol uses named planets and bespoke orbital appearances. The Moon, Mars and other bodies do not gain surveyed global terrain from these procedural additions. On generated worlds, material and relief remain approximations of geology.

## Light and weather

Treat clear-sky colour, reflective water, emissive lava, cloud cover and height as independent inputs. Light the water and land first. Intersect both the view and sunlight with the low deck around 4.2 km. Add a wind-stretched veil around 11 km on larger displays. Composite cloud colour over the surface after specular shading. Move the cloud shadow with the star direction. Soften distant contrast and brighten the blue-white tangent on the lit hemisphere.

The surface cloud volume uses the orbital weather map to bias its density along the view ray. It retains local erosion, motion, rain and storm controls. Individual wisps can evolve across the transition. The orbital shells approximate the volume and have different height ranges. The map is synthetic weather, independent of the date of the Earth imagery.

Meter the lit arc even when the planet centre falls below the view. Restore stars smoothly when the pilot looks away or reaches night. Do not brighten terrain to compensate for a missing sky. Evaluate the contributions of both stars in a binary system when metering.

## Biomes and growth

Use latitude, altitude, slope exposure, regional moisture, orbital colour and local variation. Blend ground colours across transitions. Use the biome at the ship’s surface coordinates as the short readable name in flight. The climate model is illustrative. Biome labels are generated classifications and can differ from local land use.

| Habitat | Growth and surface response |
| --- | --- |
| Rainforest and forest | Dense groups, broader crowns in warm, wet areas, darker soil, ferns, fallen wood and gaps |
| Taiga and tundra | Slender crowns, then low shrubs and stones as the temperature drops |
| Grassland and savanna | Open ground between trees, grass clumps, seasonal colour and small flower groups |
| Beach and ocean | A dark wet fringe. Allow palms in warm coastal areas. Keep rooted land plants out of open water |
| Desert and rock | Sparse shrubs and stones on suitable living worlds. Keep airless and hot worlds barren |
| Snow and volcanic | Exposed ice, rock or cinder. Suppress ordinary woodland |

Use instanced batches for repeated plants and simpler crown silhouettes at a distance. Reserve detailed branches, moving blades, debris and casting shadows for nearby objects. Keep the route to the ship and the outpost clear. Check that a patch of trees stays in the same place through an approach, turn and climb. Exact tree-by-tree matching across separately created local landing frames remains a follow-up.

## A moving sky above a fixed site

Keep the planet’s surface coordinates fixed as its centre orbits and its axis turns. In the local frame, orient the sky with the same rotation used by the orbiting globe. Recompute sunlight in that frame for the sky, terrain, ship, cloud scattering and water. Draw stars from the orbital scene. Their apparent motion on the ground comes from planetary rotation. The galaxy’s accelerated evolution stays off at this scale.

Surface flight starts at real time. Tap **Sky** or press **K** to cycle through 1×, 60×, 360×, 1440× and pause. The rate changes the elapsed time shared by the stars, planets and moons of the local system. Walking, thrust, waves and local weather animation keep their original speed. Return to space at 1× at the instant reached on the surface.

**Check** — Leave the ship at a fixed latitude and longitude. Track a moon, the galactic band and a shadow over a quarter rotation. Pause the sky and turn the camera. Take off and compare the direction to the star with the surface view at the same instant.

## Acceptance and next steps

Prioritise terrain, climate and lighting that work on any suitable seed. Validate each change away from the guided landing site as well.

### Checks for each release

1. Capture the same low-orbit flight with the exterior and cockpit cameras. Turn away from the bright surface and check the dark sky. Track the horizon across at least 100 frames for stepping.
2. Fly to 34° S, 18.322546° E. Approach at a grazing angle, then climb through the cloud deck. Watch for gaps where sea, terrain and globe meet.
3. Compare 1° N, 25° E with 22° N, 16° E, 46.4° N, 8.2° E and 72° N, 38° W. Look for distinct canopy, sand, mountain and ice treatments. Repeat the landing at a new heading.
4. On the default seed, sample generated planets from the table below. Indices are zero-based. Use clear weather to judge the surface, then auto and storm for the transition.
5. Take the guided Earth landing. Walk to the outpost, board, dive, surface, climb into orbit and return via another star. Confirm that the controls, map, waterline and orientation survive.
6. Compare a warm, repeatable camera path on the same hardware before and after a change. Record frame-time median and 95th percentile, worst frame on crossing a grid boundary, draw calls, peak texture memory and input latency. Flag a sustained regression above 10% for investigation. A high instantaneous frame rate alone cannot establish smoothness.
7. Check a narrow touch viewport and a desktop cockpit. Keep the HUD legible, leave space around the horizon and preserve the primary controls. Test on physical phones before making device performance claims.

| Family | Reproducible example |
| --- | --- |
| Rock | [Galaxy 1, planet 0](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=1&system&planet=0) |
| Cloud | [Galaxy 1, planet 2](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=1&system&planet=2) |
| Gas giant | [Galaxy 1, planet 3](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=1&system&planet=3) |
| Neptune-like | [Galaxy 2, planet 0](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=2&system&planet=0) |
| Desert | [Galaxy 3, planet 1](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=3&system&planet=1) |
| Ocean | [Galaxy 5, planet 3](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=5&system&planet=3) |
| Lava | [Galaxy 13, planet 0](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=13&system&planet=0) |
| Ice | [Galaxy 14, planet 2](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=14&system&planet=2) |
| Earth-like | [Galaxy 18, planet 3](https://asteria.adam-sturrock575550.chatgpt.site/?galaxy=18&system&planet=3) |

### Automated coverage

Run the CPU tests with `node test/e2e/asteria-terrain.js`, `node test/e2e/asteria-photometry.js` and `node test/e2e/asteria-orbits.js`. Run `node test/e2e/asteria-flight.js` on WebGPU-capable hardware. The terrain suite compares retained samples with a fresh mesh and checks edge attributes, coast signs, pole continuity, rotated landings, depth and distinct height profiles. The photometry suite includes a lit limb with its centre out of view. The flight test holds back the Earth day image until the overview exists and checks for desert at 22° N, 16° E.

### Highest-value follow-ups

1. **Earth detail.** Stream higher-resolution land colour and elevation together. Use overlap borders and parent-height blending. Prioritise a coastline, one forest basin and an alpine valley. Verify all three against the same versioned source at ground and orbital scale.
2. **Weather continuity.** Share a single advected 3D density field and sun-transmittance map across orbit and ground. Follow one cast shadow through a complete descent. Budget the volume samples by projected footprint.
3. **Ecological continuity.** Key individual vegetation sites to planet-fixed cells, including at tangent-frame changes. Blend crown shape and shadow into the distant canopy texture. Track one identifiable grove during a return flight.
4. **Surface lighting.** Add horizon occlusion from surrounding terrain and longer-range mountain shadows. Evaluate the benefit at dawn and sunset before increasing shadow-map cost everywhere.
5. **Material fidelity.** Add close-range scanned or original rock, soil, ice and bark materials with known scale, normal and roughness response. Check that neighbouring patches blend cleanly at walking height.
