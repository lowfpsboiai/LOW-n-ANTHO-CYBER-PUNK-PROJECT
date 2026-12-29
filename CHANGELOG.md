# Changelog

All notable changes to this project are documented in this file.

## [1.0.0] — 2026-12-29

### Added

- Complete cyberpunk tower defense game with HTML5 Canvas rendering
- Eight tower types: Sentry, Laser, Railgun, Missile, EMP, Flame Vent, Reactor, Command Uplink
- Power management system with reactors and grid links
- 20 hand-crafted waves, two bosses and an endless overtime mode
- General powers: Airstrike, EMP, Overcharge, Supply Drop
- Command Point (CP) economy and wave intermission timer
- Settings panel: rebindable keys, master / SFX / music volume controls
- Admin panel with an infinite-credits toggle
- Sound effects and ambient music via the Web Audio API
- HUD chips, range toggle, hover tooltips and wave preview UI
- Randomized enemy path for each new game: a fresh route to the HQ is generated every run, entering from the west, top or bottom border, with the random portion kept outside the right-side HQ zone and a fixed final approach along the HQ's row into the base
- Larger map: initially 32 × 20 cells (1280 × 800 px) and then 40 × 24 cells (1600 × 960 px canvas, up from the original 25 × 16 / 1000 × 640), with the HQ footprint, final approach and red zone derived from the map size
- Dev-only dashed red outline marking the HQ red zone (toggle `DEV_SHOW_RED_ZONE` in `game/render.ts`)
- Freer path randomization: the random zone is now a self-avoiding walk with alternating horizontal/vertical runs of random length and direction, including westward double-backs, staircase jogs and a randomly chosen corner order when joining the final HQ approach
- Rebuilt path generator for more wiggly, map-wide routes: a jittery self-avoiding walk that never runs straight for more than a few cells, avoids touching its own road, drifts toward open space and keeps going until it has covered roughly 110–300 cells before steering to the HQ approach (average route is now ~170 cells, about 2.6× longer than before)

### Changed

- Improved click-to-target behavior: left-clicking a tower selects it; build and move actions respect existing towers
- Economy tuning and UI polish across the board
- Reactor grid links now display animated effects and HUD indicators

### Fixed

- **Flame vents now aim at the nearest point on the purple enemy path** instead of pointing to the right by default
- Sound system fixes and cleanup

## Commit History

For a full commit-by-commit history, run:

```bash
git log --oneline
```
