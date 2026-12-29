/* GRIDFORGE — seeded map generator (SWOP-style horde geometry)
 *
 * Generates paths as waypoint lists matching the classic map's format
 * (see PATH in data.ts), plus BUILD_PADS: buildable cells adjacent to
 * the road, highlighted in-render as "obvious build zones".
 *
 * Archetypes are derived from "Sir, We Have an Orc Problem" map DNA:
 *   - long corridors for sustained crossfire
 *   - parallel lanes separated by 1-cell islands (tower real estate)
 *   - tight zigzag chokes near the HQ ("the funnel")
 *   - everything reads at a glance: orthogonal, chunky, no diagonals
 */

export interface ForgeMap {
  name: string;
  path: [number, number][];
  pathCells: Set<string>;
  /** walk ground: wide flood corridor (dilation of the spine) */
  walkCells: Set<string>;
  buildPads: Set<string>;
  /** spawn gates in px (tier 3 = multiple) */
  gates: { x: number; y: number }[];
  moveMode: "road" | "flood";
  /** rough stats for the log line */
  length: number;
  chokes: number;
}

/** map tiers: 1 = classic single road, 2 = wide flood land, 3 = multi-gate siege */
export type MapTier = 1 | 2 | 3;

/* ---- seeded RNG (xmur3 + mulberry32) ---- */

function xmur3(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngForSeed(seed: string) {
  const h = xmur3(seed);
  return mulberry32(h());
}

/* ---- geometry helpers ---- */

const cellKey = (cx: number, cy: number) => cx + "," + cy;

/** inclusive orthogonal segment between two waypoints */
function seg(x1: number, y1: number, x2: number, y2: number): [number, number][] {
  const out: [number, number][] = [];
  const dx = Math.sign(x2 - x1);
  const dy = Math.sign(y2 - y1);
  let x = x1;
  let y = y1;
  out.push([x, y]);
  while (x !== x2 || y !== y2) {
    x += dx;
    y += dy;
    out.push([x, y]);
  }
  return out;
}

function buildCells(path: [number, number][]): Set<string> {
  const s = new Set<string>();
  for (const [cx, cy] of path) s.add(cellKey(cx, cy));
  return s;
}

/** dilate a cell set by N cells (Chebyshev radius) — carves the wide walk land */
function dilate(cells: Set<string>, n: number): Set<string> {
  const out = new Set<string>();
  for (const k of cells) {
    const [cx, cy] = k.split(",").map(Number);
    for (let dx = -n; dx <= n; dx++)
      for (let dy = -n; dy <= n; dy++) {
        const k2 = cellKey(cx + dx, cy + dy);
        if (!out.has(k2)) out.add(k2);
      }
  }
  return out;
}

/** buildable cells (8-neighbourhood) adjacent to the road */
function buildPads(pathCells: Set<string>): Set<string> {
  const pads = new Set<string>();
  for (const k of pathCells) {
    const [cx, cy] = k.split(",").map(Number);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const k2 = cellKey(cx + dx, cy + dy);
        if (!pathCells.has(k2)) pads.add(k2);
      }
  }
  return pads;
}

/** count interior corners = choke candidates (SWOP: corners are kill zones) */
function countChokes(path: [number, number][]): number {
  let n = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const [px, py] = path[i - 1];
    const [cx, cy] = path[i];
    const [nx, ny] = path[i + 1];
    if ((px !== nx && py !== ny) || (px === nx && py === ny && false))
      n++;
  }
  return n;
}

/* ---- archetype skeletons (HQ fixed at cols 22-24, row 8) ---- */

type Wp = [number, number];

/** SERPENTINE — 3 horizontal lanes, alternating turns (classic horde snake) */
function serpentine(r: () => number): Wp[] {
  const rows = [0, 0, 0];
  rows[0] = 1 + Math.floor(r() * 4); // 1..4
  rows[1] = rows[0] + 3 + Math.floor(r() * 5); // gap >= 3
  rows[2] = Math.min(14, rows[1] + 3 + Math.floor(r() * 4));
  if (rows[2] - rows[1] < 2) return [];
  const t1 = 15 + Math.floor(r() * 4); // 15..18
  const t2 = 5 + Math.floor(r() * 4); // 5..8
  const t3 = 17 + Math.floor(r() * 3); // 17..19
  const wp: Wp[] = [
    [-1, rows[0]],
    [t1, rows[0]],
    [t1, rows[1]],
    [t2, rows[1]],
    [t2, rows[2]],
    [t3, rows[2]],
  ];
  if (rows[2] !== 8) wp.push([t3, 8]);
  wp.push([23, 8]);
  return wp;
}

/** COMB — tight vertical zigzag lanes: maximum crossfire islands */
function comb(r: () => number): Wp[] {
  const top = 2 + Math.floor(r() * 2); // 2..3
  const bot = 12 + Math.floor(r() * 2); // 12..13
  const wp: Wp[] = [[-1, top]];
  let y = top;
  let x = 3;
  let dirDown = true;
  const cols: number[] = [];
  while (x <= 18) {
    cols.push(x);
    x += 3;
  }
  for (let i = 0; i < cols.length; i++) {
    const ny = dirDown ? bot : top;
    wp.push([cols[i], y]);
    wp.push([cols[i], ny]);
    y = ny;
    dirDown = !dirDown;
  }
  if (y !== 8) wp.push([18, 8]);
  wp.push([23, 8]);
  return wp;
}

/** S-DUEL — two long lanes with a wide island between them */
function sduel(r: () => number): Wp[] {
  const r1 = 2 + Math.floor(r() * 3); // 2..4
  const r2 = r1 + 4 + Math.floor(r() * 3); // 6..9
  const r3 = Math.min(14, r2 + 4 + Math.floor(r() * 2));
  if (r3 - r2 < 3) return [];
  const wp: Wp[] = [
    [-1, r1],
    [16, r1],
    [16, r2],
    [4, r2],
    [4, r3],
    [18, r3],
  ];
  if (r3 !== 8) wp.push([18, 8]);
  wp.push([23, 8]);
  return wp;
}

/** FUNNEL — long open corridor, then tight zigzag chokes at the HQ */
function funnel(r: () => number): Wp[] {
  const r1 = 3 + Math.floor(r() * 3); // 3..5
  const a = Math.max(2, r1);
  const b = a + 2; // tight 2-row gap
  const wp: Wp[] = [
    [-1, r1],
    [11, r1],
    [11, a],
  ];
  // tight zigzag: cols 11..19 alternating rows a/b
  let y = a;
  for (let x = 13; x <= 19; x += 2) {
    wp.push([x, y]);
    wp.push([x, y === a ? b : a]);
    y = y === a ? b : a;
  }
  wp.push([19, 8]);
  wp.push([23, 8]);
  return wp;
}

const ARCHETYPES: { name: string; gen: (r: () => number) => Wp[] }[] = [
  { name: "SERPENTINE", gen: serpentine },
  { name: "COMB", gen: comb },
  { name: "S-DUEL", gen: sduel },
  { name: "FUNNEL", gen: funnel },
];

/* ---- validation ---- */

const COLS = 25;
const ROWS = 16;
const HQ_CELL = { cx: 23, cy: 8 };

function validate(path: Wp[]): boolean {
  if (path.length < 30 || path.length > 80) return false;
  const seen = new Set<string>();
  for (const [cx, cy] of path) {
    if (cx < -1 || cy < 0 || cx >= COLS || cy >= ROWS) return false;
    const k = cellKey(cx, cy);
    if (seen.has(k)) return false; // self-crossing
    seen.add(k);
  }
  // must terminate at the HQ cell
  const last = path[path.length - 1];
  if (last[0] !== HQ_CELL.cx || last[1] !== HQ_CELL.cy) return false;
  // HQ approach needs a straight final leg (readable fallback zone)
  if (path.length < 2) return false;
  return true;
}

/* ---- public API ---- */

const HQ = { cx: 23, cy: 8 };

/** expand waypoints into a tiered ForgeMap; returns null if invalid */
function mapFromWaypoints(name: string, wp: Wp[], tier: MapTier): ForgeMap | null {
  // expand waypoints into a full cell path first
  const path: [number, number][] = [];
  for (let i = 0; i < wp.length - 1; i++) {
    const s = seg(wp[i][0], wp[i][1], wp[i + 1][0], wp[i + 1][1]);
    s.shift(); // avoid duplicating the joint
    path.push(...(i === 0 ? [wp[0] as [number, number]] : []), ...s);
  }
  if (!validate(path)) return null;
  const pathCells = buildCells(path);

  // gates: tier 3 adds extra spawn points on other edges
  const hqPx = { x: HQ.cx * 40 + 20, y: HQ.cy * 40 + 20 };
  const first = path[0];
  const gates = [{ x: first[0] * 40 + 20, y: first[1] * 40 + 20 }];
  if (tier >= 3) {
    gates.push({ x: first[0] * 40 + 20, y: -30 }); // north edge
    gates.push({ x: first[0] * 40 + 20, y: 16 * 40 + 30 }); // south edge
  }

  if (tier === 1) {
    // classic: narrow road, waypoint movement
    return {
      name,
      path,
      pathCells,
      walkCells: pathCells,
      buildPads: buildPads(pathCells),
      gates,
      moveMode: "road",
      length: path.length,
      chokes: countChokes(path),
    };
  }

  // tier 2+: wide walk land — dilate the spine into a flood corridor
  const walkRadius = tier >= 3 ? 2 : 2;
  const walkCells = dilate(pathCells, walkRadius);

  // raised build ground: everything walkable-adjacent, minus walk land
  const pads = buildPads(walkCells);
  for (const k of walkCells) pads.delete(k);

  return {
    name: name + (tier >= 3 ? " SIEGE" : " FIELD"),
    path,
    pathCells,
    walkCells,
    buildPads: pads,
    gates,
    moveMode: "flood",
    length: path.length,
    chokes: countChokes(path),
  };
}

/** generate a validated map from a seed string; deterministic */
export function forgeMap(seed: string, tier: MapTier = 1): ForgeMap {
  const r = rngForSeed(seed);
  for (let attempt = 0; attempt < 40; attempt++) {
    const arch = ARCHETYPES[Math.floor(r() * ARCHETYPES.length)];
    const map = mapFromWaypoints(arch.name, arch.gen(r), tier);
    if (map) return map;
  }
  // deterministic fallback (should never hit): serpentine with fixed rows
  const fallback = mapFromWaypoints(
    "SERPENTINE",
    serpentine(rngForSeed(seed + "|fallback")),
    tier
  )!;
  return fallback;
}

/** ASCII-render a forge map (for tests) */
export function asciiMap(map: ForgeMap): string {
  const g: string[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => ".")
  );
  for (const k of map.pathCells) {
    const [cx, cy] = k.split(",").map(Number);
    if (cx >= 0 && cx < COLS) g[cy][cx] = "#";
  }
  for (const k of map.buildPads) {
    const [cx, cy] = k.split(",").map(Number);
    if (cx >= 0 && cx < COLS && g[cy][cx] === ".") g[cy][cx] = "+";
  }
  g[8][23] = "H";
  return g.map((row) => row.join("")).join("\n");
}
