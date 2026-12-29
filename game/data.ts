/* NEON GRID — game data / balance tables */

import type {
  DoctrineDef,
  EnemyDef,
  EnemyKind,
  PowerDef,
  TowerDef,
  TowerKind,
  WaveGroup,
} from "./types";

/* ---- map ---- */

export const CELL = 40;
export const COLS = 40;
export const ROWS = 24;
export const W = COLS * CELL; // 1600
export const H = ROWS * CELL; // 960

/** row of the HQ and of the fixed final approach */
export const HQ_ROW = Math.floor(ROWS / 2); // 12
/** rightmost 7 columns are the HQ-side red zone: random routing never enters it.
 *  The only road inside that zone is the fixed final approach along HQ_ROW. */
export const HQ_ZONE_MIN_COL = COLS - 7; // 33
export const RANDOM_MAX_COL = HQ_ZONE_MIN_COL - 1; // 32

export const BASE_CELL: [number, number] = [COLS - 2, HQ_ROW]; // HQ center
export const BASE_CELLS: Set<string> = new Set(
  [] as string[]
);

export function cellKey(cx: number, cy: number) {
  return cx + "," + cy;
}

/** HQ footprint (unbuildable) */
(() => {
  for (let c = COLS - 3; c <= COLS - 1; c++)
    for (let r = HQ_ROW - 1; r <= HQ_ROW + 1; r++) BASE_CELLS.add(cellKey(c, r));
})();

export function cellCenter(cx: number, cy: number) {
  return { x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2 };
}

/** cells covered by a road path (unbuildable) */
export function pathCells(path: [number, number][]) {
  const s = new Set<string>();
  for (let i = 0; i < path.length - 1; i++) {
    const [x1, y1] = path[i];
    const [x2, y2] = path[i + 1];
    const dx = Math.sign(x2 - x1);
    const dy = Math.sign(y2 - y1);
    let x = x1;
    let y = y1;
    s.add(cellKey(x, y));
    while (x !== x2 || y !== y2) {
      x += dx;
      y += dy;
      s.add(cellKey(x, y));
    }
  }
  return s;
}

/** generate a randomized ground path for a new game.
 *  The route enters from a random border (west, north or south) and then does
 *  a jittery self-avoiding walk through the random zone (columns 0..RANDOM_MAX_COL):
 *  it turns often (never running straight for long), refuses to hug its own road,
 *  drifts into open space and keeps going until it covers a good chunk of the map.
 *  Once long enough it steers to [RANDOM_MAX_COL, HQ_ROW] and joins the fixed
 *  final approach to the HQ. */
export function generatePath(): [number, number][] {
  const randInt = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
  const minRow = 1;
  const maxRow = ROWS - 2;
  const targetX = RANDOM_MAX_COL;
  const targetY = HQ_ROW;

  for (let attempt = 0; attempt < 1200; attempt++) {
    // choose which border the route enters from: west, north or south
    const roll = Math.random();
    const side: "left" | "top" | "bottom" = roll < 0.3 ? "left" : roll < 0.65 ? "top" : "bottom";

    const pts: [number, number][] = [];
    const visited = new Set<string>();
    const mark = (x: number, y: number) => visited.add(cellKey(x, y));
    const blocked = (x: number, y: number) =>
      x < 0 || x > RANDOM_MAX_COL || y < minRow || y > maxRow || visited.has(cellKey(x, y));

    // enter the map a few cells, then start weaving (no long straight border run)
    let curX: number;
    let curY: number;
    let entryPt: [number, number];
    if (side === "left") {
      curY = randInt(minRow, maxRow);
      curX = randInt(2, 6);
      entryPt = [-1, curY];
      for (let x = 0; x <= curX; x++) mark(x, curY);
    } else {
      curX = randInt(1, RANDOM_MAX_COL - 1);
      const entryY = side === "top" ? -1 : ROWS;
      curY = side === "top" ? randInt(2, 6) : randInt(ROWS - 7, ROWS - 3);
      entryPt = [curX, entryY];
      const from = side === "top" ? 0 : curY;
      const to = side === "top" ? curY : ROWS - 1;
      for (let y = from; y <= to; y++) mark(curX, y);
    }

    const walk: [number, number][] = [[curX, curY]];
    // how much ground this route should cover before heading for the HQ approach
    const wantLen = randInt(150, 280);
    const maxStraight = randInt(2, 5); // never run straight longer than this
    let straightRun = 1;
    let lastDir: string = side === "left" ? "E" : side === "top" ? "S" : "N";

    const dirs: { name: string; dx: number; dy: number }[] = [
      { name: "E", dx: 1, dy: 0 },
      { name: "W", dx: -1, dy: 0 },
      { name: "S", dx: 0, dy: 1 },
      { name: "N", dx: 0, dy: -1 },
    ];

    // try to finish: route to [targetX, targetY] with at most one corner,
    // through free cells only; returns true and extends the walk on success.
    // Only allowed when close, so the tail never becomes one long straight line.
    const tryFinish = (): boolean => {
      const manDist = Math.abs(curX - targetX) + Math.abs(curY - targetY);
      if (manDist > 14) return false;
      const routes: [number, number][][] = [
        [[targetX, curY], [targetX, targetY]],
        [[curX, targetY], [targetX, targetY]],
      ];
      for (const route of routes) {
        const cellsOnRoute: [number, number][] = [];
        let px = curX;
        let py = curY;
        let ok = true;
        for (const [wx, wy] of route) {
          const dx = Math.sign(wx - px);
          const dy = Math.sign(wy - py);
          while (px !== wx || py !== wy) {
            px += dx;
            py += dy;
            if (blocked(px, py)) { ok = false; break; }
            cellsOnRoute.push([px, py]);
          }
          if (!ok) break;
        }
        if (!ok) continue;
        for (const [cx, cy] of cellsOnRoute) mark(cx, cy);
        walk.push(...cellsOnRoute);
        return true;
      }
      return false;
    };

    let done = false;
    for (let step = 0; step < 900 && !done; step++) {
      // once enough ground is covered, try to join the start of the fixed approach
      if (visited.size >= wantLen - 10 && (curX === targetX || curY === targetY)) {
        if (tryFinish()) { done = true; break; }
      }
      if (visited.size >= wantLen && tryFinish()) { done = true; break; }

      const seeking = visited.size >= wantLen - 10;
      const curDist = Math.abs(curX - targetX) + Math.abs(curY - targetY);
      type Cand = { nx: number; ny: number; dir: string; hug: number; w: number };
      const cands: Cand[] = [];
      for (const d of dirs) {
        if (d.name === lastDir && straightRun >= maxStraight) continue; // force a turn
        const nx = curX + d.dx;
        const ny = curY + d.dy;
        if (blocked(nx, ny)) continue;
        // how much earlier road this cell touches (current cell counts as one)
        let hug = 0;
        for (const n of dirs) if (visited.has(cellKey(nx + n.dx, ny + n.dy))) hug++;
        hug = Math.max(0, hug - 1);
        // look-ahead: how much open space lies ahead in this direction
        let open = 0;
        for (let k = 2; k <= 7; k++) {
          if (blocked(curX + d.dx * k, curY + d.dy * k)) break;
          open++;
        }
        const ndist = Math.abs(nx - targetX) + Math.abs(ny - targetY);
        let w = 1 + open * 0.45;                       // drift toward open space
        if (d.name !== lastDir) w *= 1.35;             // prefer turning: wiggly lines
        if (hug > 0) w *= 0.12;                        // avoid hugging its own road
        if (seeking) w *= ndist < curDist ? 4 : ndist === curDist ? 0.6 : 0.15;
        w *= 0.6 + Math.random() * 0.8;                // keep it unpredictable
        cands.push({ nx, ny, dir: d.name, hug, w });
      }
      if (cands.length === 0) {
        // dead end: keep the route if it is long enough and can still join the approach
        if (tryFinish()) done = true;
        break;
      }
      // strongly prefer cells that touch no earlier road (keeps lanes apart, spreads coverage)
      const clean = cands.filter((c) => c.hug === 0);
      const pool = clean.length ? clean : cands;
      let total = 0;
      for (const c of pool) total += c.w;
      let pick = Math.random() * total;
      let chosen = pool[pool.length - 1];
      for (const c of pool) {
        pick -= c.w;
        if (pick <= 0) { chosen = c; break; }
      }
      curX = chosen.nx;
      curY = chosen.ny;
      straightRun = chosen.dir === lastDir ? straightRun + 1 : 1;
      lastDir = chosen.dir;
      mark(curX, curY);
      walk.push([curX, curY]);
    }
    if (!done) continue;

    // compress the cell-by-cell walk into corner waypoints
    const corners: [number, number][] = [walk[0]];
    for (let i = 1; i < walk.length - 1; i++) {
      const [px, py] = walk[i - 1];
      const [cx, cy] = walk[i];
      const [nx, ny] = walk[i + 1];
      const sameDir =
        Math.sign(cx - px) === Math.sign(nx - cx) &&
        Math.sign(cy - py) === Math.sign(ny - cy);
      if (!sameDir) corners.push([cx, cy]);
    }
    corners.push(walk[walk.length - 1]);

    pts.push(entryPt, ...corners);
    // fixed final approach through the red zone to HQ
    pts.push([HQ_ZONE_MIN_COL, HQ_ROW]);
    pts.push([BASE_CELL[0], HQ_ROW]);

    // clean duplicate consecutive waypoints
    const cleaned: [number, number][] = [];
    for (const p of pts) {
      const prev = cleaned[cleaned.length - 1];
      if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) cleaned.push(p);
    }

    // validate: axis-aligned, inside playfield, no self-overlap, sensible length
    let bad = false;
    for (let i = 0; i < cleaned.length - 1; i++) {
      const [x1, y1] = cleaned[i];
      const [x2, y2] = cleaned[i + 1];
      if (x1 !== x2 && y1 !== y2) { bad = true; break; }
      if (x2 < 0 || x2 >= COLS || y2 < 0 || y2 >= ROWS) { bad = true; break; }
    }
    if (bad) continue;

    // detect any revisited cell (self-overlap)
    const seen = new Set<string>();
    let overlap = false;
    for (let i = 0; i < cleaned.length - 1; i++) {
      const [x1, y1] = cleaned[i];
      const [x2, y2] = cleaned[i + 1];
      const dx = Math.sign(x2 - x1);
      const dy = Math.sign(y2 - y1);
      let px = x1, py = y1;
      const steps = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      for (let s = 0; s <= steps; s++) {
        const k = cellKey(px, py);
        // joints are shared between consecutive segments by design
        if (!(s === 0 && i > 0) && seen.has(k)) overlap = true;
        seen.add(k);
        if (s < steps) { px += dx; py += dy; }
      }
    }
    if (overlap) continue;

    const cellSet = pathCells(cleaned);
    for (const k of cellSet) {
      const [cx, cy] = k.split(",").map(Number);
      // random portion must stay out of the red zone: the only allowed cells there
      // are the fixed final approach along HQ_ROW up to the HQ
      if (cx >= HQ_ZONE_MIN_COL && !(cy === HQ_ROW && cx <= BASE_CELL[0])) {
        bad = true;
        break;
      }
      // base footprint: only the fixed approach cells along HQ_ROW are allowed
      if (BASE_CELLS.has(k) && !(cy === HQ_ROW && cx <= BASE_CELL[0])) {
        bad = true;
        break;
      }
    }
    if (bad) continue;
    if (cleaned.length < 8) continue;
    if (cellSet.size < 110 || cellSet.size > 360) continue;
    return cleaned;
  }

  // Fallback: safe route with the same fixed approach
  return [
    [-1, HQ_ROW],
    [5, HQ_ROW],
    [5, 4],
    [12, 4],
    [12, ROWS - 4],
    [RANDOM_MAX_COL, ROWS - 4],
    [RANDOM_MAX_COL, HQ_ROW],
    [HQ_ZONE_MIN_COL, HQ_ROW],
    [BASE_CELL[0], HQ_ROW],
  ];
}

/** default path (used for menu preview / fallback) */
export const DEFAULT_PATH: [number, number][] = [
  [-1, HQ_ROW],
  [5, HQ_ROW],
  [5, 4],
  [12, 4],
  [12, ROWS - 4],
  [RANDOM_MAX_COL, ROWS - 4],
  [RANDOM_MAX_COL, HQ_ROW],
  [HQ_ZONE_MIN_COL, HQ_ROW],
  [BASE_CELL[0], HQ_ROW],
];

export const DEFAULT_PATH_CELLS: Set<string> = pathCells(DEFAULT_PATH);

export function isBuildable(cx: number, cy: number, blocked: Set<string> = DEFAULT_PATH_CELLS) {
  if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return false;
  const k = cellKey(cx, cy);
  if (blocked.has(k) || BASE_CELLS.has(k)) return false;
  return true;
}

/* ---- towers ---- */

export const TOWERS: Record<TowerKind, TowerDef> = {
  sentry: {
    id: "sentry",
    name: "Sentry Gun",
    tag: "AUTOCANNON",
    desc: "Cheap rapid-fire kinetic turret. Hits ground and air. No power required.",
    cost: 60,
    powerDraw: 0,
    color: "#00f0ff",
    dmg: 9,
    rate: 0.34,
    range: 115,
    hit: "both",
    ap: 0,
    projectile: "bullet",
    dpsNote: "26 dps",
  },
  laser: {
    id: "laser",
    name: "Pulse Laser",
    tag: "BEAM / AP",
    desc: "Focused beam, ticks fast. IGNORES enemy armor. Hits ground and air.",
    cost: 140,
    powerDraw: 2,
    color: "#9d4dff",
    dmg: 3.4,
    rate: 0.12,
    range: 145,
    hit: "both",
    ap: 1,
    dpsNote: "28 dps",
  },
  railgun: {
    id: "railgun",
    name: "Railgun",
    tag: "PIERCING",
    desc: "Slow heavy slug that punches THROUGH every enemy in a line. Ground only, 50% armor pierce.",
    cost: 280,
    powerDraw: 4,
    color: "#ff2bd6",
    dmg: 130,
    rate: 2.4,
    range: 195,
    hit: "ground",
    ap: 0.5,
    dpsNote: "54 dps / line",
  },
  missile: {
    id: "missile",
    name: "Missile Battery",
    tag: "ANTI-AIR",
    desc: "Homing warheads with splash damage. AIR targets only.",
    cost: 240,
    powerDraw: 3,
    color: "#ff9a3d",
    dmg: 60,
    rate: 1.5,
    range: 185,
    hit: "air",
    ap: 0.25,
    splash: 55,
    projectile: "missile",
    dpsNote: "40 dps + splash",
  },
  emp: {
    id: "emp",
    name: "EMP Node",
    tag: "CONTROL",
    desc: "Field that SLOWS all enemies in radius by 45% and fries their circuitry over time.",
    cost: 160,
    powerDraw: 2,
    color: "#00f0ff",
    dmg: 5,
    rate: 0.4,
    range: 135,
    hit: "both",
    ap: 0.6,
    aura: "slow",
    dpsNote: "12 dps aura",
  },
  flame: {
    id: "flame",
    name: "Flame Vent",
    tag: "AREA BURN",
    desc: "Incinerator aura: sustained damage + burning DOT that mostly ignores armor. Ground only.",
    cost: 180,
    powerDraw: 2,
    color: "#ff6a2d",
    dmg: 26,
    rate: 0,
    range: 92,
    hit: "ground",
    ap: 0.8,
    aura: "burnfield",
    dpsNote: "26 dps + burn",
  },
  reactor: {
    id: "reactor",
    name: "Fusion Reactor",
    tag: "POWER +6",
    desc: "Generates energy for your grid. Towers need power — build these or brown out.",
    cost: 120,
    powerDraw: 0,
    color: "#ffe94a",
    dmg: 0,
    rate: 0,
    range: 0,
    hit: "none",
    ap: 0,
    aura: "power",
    dpsNote: "+6 power",
  },
  uplink: {
    id: "uplink",
    name: "Command Uplink",
    tag: "BUFF AURA",
    desc: "Tactical uplink: towers in radius gain +30% FIRE RATE. Stacks with multiple uplinks.",
    cost: 200,
    powerDraw: 2,
    color: "#3aff8e",
    dmg: 0,
    rate: 0,
    range: 145,
    hit: "none",
    ap: 0,
    aura: "buff",
    dpsNote: "+30% rate",
  },
};

export const TOWER_ORDER: TowerKind[] = [
  "sentry",
  "laser",
  "railgun",
  "missile",
  "emp",
  "flame",
  "reactor",
  "uplink",
];

/** upgrade: per level damage +45%, range +12%, rate x0.88 (faster) */
export function upgradeCost(def: TowerDef) {
  return Math.round(def.cost * 0.9);
}
export const MAX_LEVEL = 3;
export const UPG_DMG = 1.45;
export const UPG_RANGE = 1.12;
export const UPG_RATE = 0.88;
export const REACTOR_POWER = 6; // +4 per level
export const REACTOR_POWER_UP = 4;
/** bonus output per active reactor link (fraction of a reactor's own output) */
export const REACTOR_LINK_BONUS = 0.15; // +15% of one reactor's output per link
/** reactors link only when edge-adjacent (one cell apart, no diagonals) */
export const REACTOR_LINK_RANGE = CELL + 1;

/* ---- enemies ---- */

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  runner: {
    id: "runner",
    name: "Scav Runner",
    hp: 42,
    armor: 0,
    speed: 100,
    reward: 8,
    leak: 1,
    flying: false,
    size: 9,
    color: "#3aff8e",
    note: "Fast, fragile street scum.",
  },
  grunt: {
    id: "grunt",
    name: "Chrome Gang",
    hp: 95,
    armor: 2,
    speed: 62,
    reward: 12,
    leak: 1,
    flying: false,
    size: 11,
    color: "#00f0ff",
    note: "Chrome-plated gangers with light armor.",
  },
  drone: {
    id: "drone",
    name: "Recon Drone",
    hp: 72,
    armor: 0,
    speed: 78,
    reward: 15,
    leak: 1,
    flying: true,
    size: 10,
    color: "#ff2bd6",
    note: "FLYING — railguns and flame vents cannot touch it.",
  },
  mech: {
    id: "mech",
    name: "Brute Mech",
    hp: 480,
    armor: 8,
    speed: 36,
    reward: 42,
    leak: 3,
    flying: false,
    size: 17,
    color: "#ff9a3d",
    note: "Heavy armor plate. Bring AP weapons.",
  },
  phantom: {
    id: "phantom",
    name: "Phase Runner",
    hp: 230,
    shield: 160,
    armor: 2,
    speed: 72,
    reward: 30,
    leak: 2,
    flying: false,
    size: 12,
    color: "#9d4dff",
    note: "Regenerating shield. Burst it down fast.",
  },
  titan: {
    id: "titan",
    name: "CORP TITAN",
    hp: 4600,
    armor: 16,
    speed: 26,
    reward: 450,
    leak: 8,
    flying: false,
    size: 30,
    color: "#ff4a5e",
    boss: true,
    note: "Assault walker. Hits HQ like a truck.",
  },
  overlord: {
    id: "overlord",
    name: "OVERLORD CORE",
    hp: 12500,
    armor: 20,
    speed: 24,
    reward: 1000,
    leak: 10,
    flying: false,
    size: 34,
    color: "#ff4a5e",
    boss: true,
    note: "Final boss. This is it, choom.",
  },
};

/* ---- waves (20 scripted, then endless) ---- */

export const WAVES: WaveGroup[][] = [
  [{ kind: "runner", count: 8, gap: 1.2 }],
  [
    { kind: "runner", count: 10, gap: 1.0 },
    { kind: "grunt", count: 5, gap: 1.4 },
  ],
  [
    { kind: "grunt", count: 12, gap: 0.9 },
    { kind: "runner", count: 6, gap: 0.8 },
  ],
  [
    { kind: "grunt", count: 8, gap: 1.0 },
    { kind: "drone", count: 6, gap: 1.1 },
  ],
  [
    { kind: "runner", count: 14, gap: 0.5 },
    { kind: "grunt", count: 8, gap: 1.0 },
    { kind: "phantom", count: 3, gap: 2.0 },
  ],
  [
    { kind: "drone", count: 10, gap: 0.8 },
    { kind: "grunt", count: 8, gap: 1.0 },
  ],
  [
    { kind: "mech", count: 2, gap: 4.0 },
    { kind: "grunt", count: 10, gap: 0.9 },
    { kind: "runner", count: 8, gap: 0.6 },
  ],
  [
    { kind: "phantom", count: 8, gap: 1.5 },
    { kind: "drone", count: 8, gap: 0.9 },
    { kind: "grunt", count: 6, gap: 1.0 },
  ],
  [
    { kind: "mech", count: 4, gap: 3.0 },
    { kind: "runner", count: 12, gap: 0.5 },
    { kind: "drone", count: 6, gap: 1.0 },
  ],
  [
    { kind: "grunt", count: 12, gap: 0.7 },
    { kind: "titan", count: 1, gap: 1 },
  ],
  [
    { kind: "mech", count: 5, gap: 2.5 },
    { kind: "phantom", count: 6, gap: 1.2 },
  ],
  [
    { kind: "drone", count: 16, gap: 0.5 },
    { kind: "runner", count: 10, gap: 0.4 },
  ],
  [
    { kind: "mech", count: 6, gap: 2.0 },
    { kind: "grunt", count: 14, gap: 0.6 },
    { kind: "drone", count: 8, gap: 0.8 },
  ],
  [
    { kind: "phantom", count: 12, gap: 1.0 },
    { kind: "mech", count: 4, gap: 2.5 },
  ],
  [
    { kind: "runner", count: 20, gap: 0.3 },
    { kind: "drone", count: 10, gap: 0.6 },
    { kind: "mech", count: 4, gap: 2.0 },
  ],
  [
    { kind: "mech", count: 8, gap: 1.6 },
    { kind: "phantom", count: 8, gap: 1.0 },
  ],
  [
    { kind: "drone", count: 20, gap: 0.4 },
    { kind: "mech", count: 6, gap: 1.5 },
    { kind: "grunt", count: 10, gap: 0.5 },
  ],
  [
    { kind: "phantom", count: 14, gap: 0.8 },
    { kind: "mech", count: 6, gap: 1.5 },
    { kind: "drone", count: 8, gap: 0.6 },
  ],
  [
    { kind: "mech", count: 10, gap: 1.2 },
    { kind: "runner", count: 16, gap: 0.3 },
    { kind: "drone", count: 10, gap: 0.5 },
    { kind: "phantom", count: 6, gap: 1.0 },
  ],
  [
    { kind: "grunt", count: 16, gap: 0.5 },
    { kind: "drone", count: 12, gap: 0.6 },
    { kind: "overlord", count: 1, gap: 1 },
  ],
];

/** endless waves beyond 20 */
export function genEndlessWave(w: number): WaveGroup[] {
  const n = w - WAVES.length;
  const groups: WaveGroup[] = [
    { kind: "grunt", count: 14 + n * 2, gap: 0.4 },
    { kind: "mech", count: 8 + n, gap: 1.4 },
    { kind: "phantom", count: 10 + n, gap: 0.8 },
    { kind: "drone", count: 12 + n * 2, gap: 0.4 },
  ];
  if (n % 5 === 0 || n === 1)
    groups.push({ kind: n % 10 === 0 ? "overlord" : "titan", count: 1 + Math.floor(n / 6), gap: 6 });
  return groups;
}

/* ---- doctrines (pick one at start) ---- */

export const DOCTRINES: Record<string, DoctrineDef> = {
  search: {
    id: "search",
    name: "Search & Destroy",
    tag: "Aggressive targeting",
    color: "#ff2bd6",
    perks: [
      "+25% tower range",
      "+15% tower damage",
      "Kill the threat before it breathes",
    ],
  },
  hold: {
    id: "hold",
    name: "Hold the Line",
    tag: "Fortified doctrine",
    color: "#00f0ff",
    perks: [
      "HQ integrity 20 -> 30",
      "Reactors 25% cheaper",
      "Sell refund 50%",
    ],
  },
  guerrilla: {
    id: "guerrilla",
    name: "Guerrilla Web",
    tag: "Black-market economy",
    color: "#3aff8e",
    perks: [
      "All towers 20% cheaper",
      "+30% kill income",
      "Enemy HP +10%",
    ],
  },
};

/* ---- generals powers (spend CP) ---- */

export const POWERS: PowerDef[] = [
  {
    id: "airstrike",
    name: "Airstrike",
    cp: 3,
    targeted: true,
    desc: "Orbital bombing run: 320 dmg in a large radius + burn.",
  },
  {
    id: "emp",
    name: "EMP Pulse",
    cp: 4,
    targeted: false,
    desc: "Freeze ALL enemies on the field for 4 seconds.",
  },
  {
    id: "overcharge",
    name: "Overcharge",
    cp: 5,
    targeted: false,
    desc: "All towers fire TWICE as fast for 12 seconds.",
  },
  {
    id: "supply",
    name: "Supply Drop",
    cp: 2,
    targeted: false,
    desc: "Air-dropped credits: +$260 instantly.",
  },
];

/* ---- misc balance ---- */

export const START_CREDITS = 300;
export const START_POWER = 6;
export const BASE_HP = 20;
export const INTERMISSION = 15;
export const CP_MAX = 10;
export const CP_INTERVAL = 12;
export const EARLY_BONUS_RATE = 2.5;
export const SELL_REFUND = 0.2;
/** relocating a tower costs this fraction of everything invested in it */
export const MOVE_FEE = 0.3;
