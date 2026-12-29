/* headless engine smoke test */
import { GameEngine } from "../game/engine";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${extra}`); }
}

const eng = new GameEngine("search");
eng.setAdminCredits(true);

const out = (n: string, r: { ok: boolean; msg: string }) =>
  `${n}: ${r.ok}${r.ok ? "" : " [" + r.msg + "]"}`;

console.log("== build matrix ==");
const r1 = eng.build("sentry", { cx: 2, cy: 13 });
console.log(out("sentry far (0PW)", r1));
check("sentry builds anywhere", r1.ok);

const r2 = eng.build("laser", { cx: 20, cy: 8 });
console.log(out("laser near HQ", r2));
check("laser builds near HQ (no wiring rule)", r2.ok);

const r3 = eng.build("laser", { cx: 8, cy: 1 });
console.log(out("laser far from everything", r3));
check("laser builds anywhere (no wiring rule)", r3.ok);

const r4 = eng.build("reactor", { cx: 12, cy: 7 });
console.log(out("reactor mid", r4));
check("reactor builds", r4.ok);

const r5 = eng.build("laser", { cx: 13, cy: 8 });
console.log(out("laser adjacent to reactor", r5));
check("laser builds near reactor", r5.ok);

console.log("== power economy ==");
check("reactor adds +6 power", eng.powerCap === 12, `cap=${eng.powerCap}`);
check("power used = 3 lasers x 2PW", eng.powerUsed === 6, `used=${eng.powerUsed}`);

console.log("== fire rate ==");
const laser = eng.towers.find((t) => t.def.id === "laser" && t.cell.cx === 20)!;
const rate = (t: any) => (eng as any).effRate(t);
check("laser at base rate (no unwired penalty)", Math.abs(rate(laser) - laser.rate) < 1e-9, `${rate(laser)} vs ${laser.rate}`);

console.log("== sell/move still recompute power ==");
eng.selectedTowerId = eng.towers.find((t) => t.def.id === "reactor")!.tid;
eng.sellSelected();
check("selling reactor drops cap back to 6", eng.powerCap === 6, `cap=${eng.powerCap}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
