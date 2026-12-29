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

// 7. tier 2: wide walk land + flood mode
const t2 = forgeMap("TIER2-TEST", 2);
check("tier2 has wide walk land", t2.walkCells.size > t2.pathCells.size * 2, `walk=${t2.walkCells.size} path=${t2.pathCells.size}`);
check("tier2 uses flood movement", t2.moveMode === "flood");
check("tier2 walk excludes build pads", [...t2.walkCells].every((k) => !t2.buildPads.has(k)));
check("tier2 build pads generous", t2.buildPads.size >= 40, `pads=${t2.buildPads.size}`);

// 8. tier 3: three gates
const t3 = forgeMap("TIER3-TEST", 3);
check("tier3 has 3 gates", t3.gates.length === 3, `gates=${t3.gates.length}`);
check("tier3 flood mode", t3.moveMode === "flood");

// 9. tier 1 stays classic road movement
const t1 = forgeMap("TIER1-TEST", 1);
check("tier1 is road mode", t1.moveMode === "road");
check("tier1 walk == path (narrow)", t1.walkCells.size === t1.pathCells.size);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
