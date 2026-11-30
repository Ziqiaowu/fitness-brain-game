# MuscleMap SVG provenance

This game bundles male front and back muscle diagrams from [Jsplice/MuscleMap](https://github.com/Jsplice/MuscleMap), fixed at commit `170cfacda79376dd59ac0cf2f7dfab8ff9f4443a`. The upstream female diagrams, photos, React component, and color/scoring engine are not bundled.

## License

The source code and SVG geometry are MIT licensed. The complete upstream LICENSE, including its scope statement, is preserved byte-for-byte in [musclemap-MIT.txt](musclemap-MIT.txt). Preserve that copyright and permission notice when redistributing these data.

## Source files

- [packages/assets/src/male-front.ts](https://raw.githubusercontent.com/Jsplice/MuscleMap/170cfacda79376dd59ac0cf2f7dfab8ff9f4443a/packages/assets/src/male-front.ts)
  - SHA-256: `58cc6b7cc7493ddf6e6f60f94e83323abd4166d594521e33e75bb44173106a01`
- [packages/assets/src/male-back.ts](https://raw.githubusercontent.com/Jsplice/MuscleMap/170cfacda79376dd59ac0cf2f7dfab8ff9f4443a/packages/assets/src/male-back.ts)
  - SHA-256: `767c0adb90d6cb4dfa36e11ea5b98414ef54a1fd6dc922dd3e19502f4d1da0bc`
- [LICENSE](https://raw.githubusercontent.com/Jsplice/MuscleMap/170cfacda79376dd59ac0cf2f7dfab8ff9f4443a/LICENSE)
  - SHA-256: `f7347b3759d6cb8c4a27d229a446aaed2af50e23012755615b98eb874af38a3d`

## Local representation

`data/muscle-map.js` assigns the plain data object `window.FitnessMuscleMap`. Each `front`/`back` diagram has `viewBox`, `centerX`, `regionBox`, `groups`, and `paths`. Each path has:

- `id`: upstream semantic ID when unique; a stable local ID is assigned to unnamed fragments. Duplicate semantic IDs get a `__FRAGMENT_02` suffix so no geometry is dropped. Use a view/instance prefix if turning these into DOM IDs.
- `group`: the original muscle group, or local `BODY` for the neutral outline.
- `d`: the original SVG path string, unchanged.
- `kind`: `outline` or `muscle`. Render outlines first in the neutral body color; color all muscle paths matching a group.
- `sourceSide`, `sourceId`: original fields (`sourceId` is null for unnamed fragments).
- `transform`: an SVG transform if needed, otherwise an empty string.
- `mirrored`: whether a right-hand path was expanded from an upstream LEFT-only definition.

### Mirroring and fragments

The upstream type supports LEFT-only paths that require mirroring across `centerX`. However, **the two male diagrams at this fixed commit already contain the full left and right geometry, with every source record marked CENTER**. CENTER is the upstream rendering flag; it does not mean that a left/right-named muscle is anatomically in the center. No extra mirroring is applied to this bundle. All transforms are empty and `mirrored` is false. Do not mirror these completed diagrams again.

The male back has two fragments for each TRAPEZIUS_LEFT / TRAPEZIUS_RIGHT semantic surface. Both fragments are retained, with unique local IDs and the same original `sourceId`. Highlight by `group` to include every fragment; do not discard paths with repeated sourceId values. Two unnamed front QUADS fragments are retained too.

No path coordinates were simplified, re-drawn, or generated. The importer removed TypeScript declarations, merged outline and muscle arrays, preserved drawing order, assigned local fragment IDs, and added attribution/alias fields. Neutral outline group `BODY` is local metadata, not an upstream muscle group.

## Coverage

- Front: 29 paths, 13 muscle groups.
- Back: 31 paths, 14 muscle groups.
- Combined: 19 muscle groups: ABDUCTORS, ADDUCTORS, BACK_LOWER, BICEPS, CALVES, CHEST, CORE, FOREARMS, GLUTES, HAMSTRINGS, LATS, OBLIQUES, QUADS, RHOMBOIDS, SHOULDERS_FRONT, SHOULDERS_REAR, SHOULDERS_SIDE, TRAPEZIUS, TRICEPS.
- `groupAliases` maps `DELTOID_FRONT`, `DELTOID_SIDE`, and `DELTOID_REAR` to the original `SHOULDERS_FRONT`, `SHOULDERS_SIDE`, and `SHOULDERS_REAR` keys. Path groups retain the original names.
- Upstream `HIP_FLEXORS` and legacy `BACK_UPPER` have no traced surface in this dataset and are not advertised as available groups.

This is display geometry, not an exercise prescription or an exercise-to-muscle database. The game supplies each exercise's primary/secondary targets and its completion state separately.
