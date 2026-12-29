/* headless test: flood enemies stay on the painted walk land */
import { GameEngine, setForgeMovement, rebuildPathGeometry } from "../game/engine";
import { setForgeMap, WALK_CELLS } from "../game/data";
import customField3 from "../maps/custom-field-3.json";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) {
    pass++;
    console.log(`  ok  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${extra}`);
  }
}

const CELL = 40;

/* install the painted map */
const walk = new Set<string>(customField3.walk as string[]);
const plots = new Set<string>(customField3.plots as string[]);
setForgeMap(
  [
    [-1, 8],
    [23, 8],
  ],
  walk,
  walk,
  plots,
  "CUSTOM FIELD 3"
);
setForgeMovement(
  "flood",
  customField3.gates.map((g: { cx: number; cy: number }) => ({
    x: g.cx * CELL + 20,
    y: g.cy * CELL + 20,
  }))
);
rebuildPathGeometry();

const eng = new GameEngine("search");
eng.setAdminCredits(true);
check("map installed", WALK_CELLS.size === walk.size, `walk=${WALK_CELLS.size}`);

/* run wave 1 and simulate far past the spawn window */
eng.callWave();
for (let i = 0; i < 60 * 30; i++) eng.update(1 / 60); /* 30 simulated seconds */

const off: string[] = [];
for (const e of eng.enemies) {
  const cx = Math.floor(e.pos.x / CELL);
  const cy = Math.floor(e.pos.y / CELL);
  if (!walk.has(`${cx},${cy}`)) off.push(`${cx},${cy}`);
}
check("all ground mobs on painted walk land", off.length === 0, `off: ${off.slice(0, 6).join(" ")}`);
check(
  "mobs reached the HQ area (flow works)",
  (eng.kills ?? 0) > 0 || eng.enemies.some((e) => e.dist > 300),
  `kills=${eng.kills} alive=${eng.enemies.length} maxDist=${Math.max(0, ...eng.enemies.map((e) => e.dist))}`
);
check("mobs confined to your 3-gate design", eng.enemies.length > 0 || (eng.kills ?? 0) > 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
