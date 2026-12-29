# NEON GRID — Cyberpunk Tower Defense

A browser-based tower defense game built with **Next.js** and **React**. Hostiles breach the grid's outer edge — west, north or south — and stream toward your HQ — build towers, manage power and credits, and survive 20 waves plus endless overtime.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for the full history of changes.

### Latest

- **The purple enemy path is now randomized every new game.** A fresh route is generated from a random border — west (left), north (top) or south (bottom) — to the final HQ approach; the random portion never enters the right-side HQ zone (the rightmost 7 columns), where only the fixed final approach along the HQ's row is used. The route is a jittery self-avoiding walk that turns at least every few cells, avoids hugging its own road, drifts into open space and keeps going until it has covered a large part of the map (roughly 110–300 cells) before joining the fixed HQ approach — so it zigzags, staircases and doubles back instead of running in straight lines.
- **The map is now 40 × 24 cells (1600 × 960 px)** — more room to build, with the HQ zone shifted to the new right edge.
- **Flame vents now aim at the nearest point on the purple enemy path** instead of pointing to the right by default.

## Features

- Cyberpunk neon aesthetic rendered on HTML5 Canvas
- Randomized enemy path each new game, entering from the west, top or bottom border (random portion stays outside the HQ red zone)
- 8 tower types: Sentry, Laser, Railgun, Missile, EMP, Flame Vent, Reactor, Command Uplink
- Power grid management: reactors generate power, armed towers drain it
- 20 hand-crafted waves, two bosses, and an endless overtime mode
- General powers (Airstrike, EMP, Overcharge, Supply Drop) bought with Command Points
- Rebindable keyboard controls and a master / SFX / music volume mixer
- Admin panel with an optional infinite-credits toggle
- Sound effects and ambient music generated via the Web Audio API

## Tech Stack

- Next.js 16
- React 19
- TypeScript
- HTML5 Canvas 2D

## Getting Started

### Prerequisites

- Node.js 20.9 or newer
- npm

### Install

```bash
npm install
```

### Run locally

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

### Build for production

```bash
npm run build
npm start
```

## Gameplay

1. Choose a doctrine at the start.
2. Build towers on free grid cells using the arsenal sidebar or hotkeys `1`–`8`.
3. Click a deployed tower to upgrade (up to MK3), sell, or change targeting mode.
4. Reactors supply power; armed towers consume it.
5. Command Points (CP) are earned over time and spent on general powers.
6. Use the **Settings** panel to rebind keys and adjust volume.
7. Survive all 20 waves to win, then continue in **Overtime**.

## Project Structure

| Path | Description |
| ---- | ----------- |
| `app/` | Next.js app router entry (`layout.tsx`, `page.tsx`, `globals.css`) |
| `components/Game.tsx` | Main React shell and UI overlays |
| `game/engine.ts` | Core game simulation (towers, enemies, waves, economy) |
| `game/render.ts` | Canvas rendering |
| `game/data.ts` | Tower, enemy, wave and doctrine definitions |
| `game/sound.ts` | Web Audio sound and music engine |
| `game/keybinds.ts` | Keybind persistence and defaults |
| `game/types.ts` | Shared TypeScript types |
| `public/` | Static assets |
