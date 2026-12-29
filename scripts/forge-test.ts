/* GRIDFORGE smoke test: generate + validate maps across many seeds */
import { forgeMap, asciiMap, rngForSeed } from "../game/mapforge";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${extra}`); }
}

// 1. determinism
const a = forgeMap("NEON-8842");
const b = forgeMap("NEON-8842");
check("deterministic same seed", JSON.stringify(a.path) === JSON.stringify(b.path));

// 2. different seeds give different maps
const seeds = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO", "FOXTROT", "GOLF", "HOTEL"];
const names = new Set(seeds.map((s) => forgeMap(s).name));
check("archetypes vary across seeds", names.size > 1, `${names.size} distinct: ${[...names].join(",")}`);

// 3. bulk validation: 200 seeds all valid
let allValid = true;
let bad = "";
for (let i = 0; i < 200; i++) {
  const m = forgeMap("seed-" + i);
  const ok =
    m.path.length >= 30 &&
    m.pathCells.size === m.path.length &&
    m.buildPads.size >= 20 &&
    m.buildPads.size <= 250 &&
    m.path.every(([x, y]) => x >= -1 && y >= 0 && x < 25 && y < 16);
  if (!ok) { allValid = false; bad = "seed-" + i; break; }
}
check("200 seeds valid (path len, pad count, bounds)", allValid, bad);

// 4. stats sanity
let minPads = Infinity, minLen = Infinity, minChokes = Infinity;
for (let i = 0; i < 50; i++) {
  const m = forgeMap("stat-" + i);
  minPads = Math.min(minPads, m.buildPads.size);
  minLen = Math.min(minLen, m.length);
  minChokes = Math.min(minChokes, m.chokes);
}
console.log(`  stats: minLen=${minLen} minPads=${minPads} minChokes=${minChokes}`);
check("maps have real chokes", minChokes >= 4, `minChokes=${minChokes}`);
check("maps have generous pads", minPads >= 30, `minPads=${minPads}`);

// 5. every path cell's neighbors pad coverage — first 10 cells of each lane need pads nearby
let laneCovered = true;
for (let i = 0; i < 50; i++) {
  const m = forgeMap("lane-" + i);
  for (let j = 0; j < Math.min(10, m.path.length); j++) {
    const [cx, cy] = m.path[j];
    const adj = [
      [cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1],
    ].some(([ax, ay]) => m.buildPads.has(ax + "," + ay));
    if (!adj && cx > 0) { laneCovered = false; }
  }
}
check("every lane entrance has adjacent build pads", laneCovered);

// 6. show one map
const sample = forgeMap("NEON-8842");
console.log(`\n== sample: ${sample.name} (len=${sample.length}, chokes=${sample.chokes}, pads=${sample.buildPads.size}) ==`);
console.log(asciiMap(sample));
console.log("#=road  +=buildPad  H=HQ");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
