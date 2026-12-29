/* headless wiring test */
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
check("laser in HQ wire range builds", r2.ok);

const r3 = eng.build("laser", { cx: 8, cy: 1 });
console.log(out("laser far (no source)", r3));
check("laser out of range rejected", !r3.ok);

const r4 = eng.build("reactor", { cx: 12, cy: 7 });
console.log(out("reactor mid", r4));
check("reactor builds", r4.ok);

const r5 = eng.build("laser", { cx: 13, cy: 8 });
console.log(out("laser adjacent to reactor", r5));
check("laser near reactor builds", r5.ok);

const r6 = eng.build("laser", { cx: 18, cy: 8 });
console.log(out("laser 6 cells from reactor", r6));
check("laser far from reactor rejected", !r6.ok);

console.log("== wire map ==");
check("wireMap has 2 wired towers", eng.wireMap.size === 2, `size=${eng.wireMap.size}`);
check("reactor adds +6 power", eng.powerCap === 12, `cap=${eng.powerCap}`);
const wired = eng.towers.find((t) => t.def.id === "laser" && t.cell.cx === 20)!;
const hqTid = eng.wireMap.get(wired.tid);
check("near-HQ laser wired to HQ", hqTid === GameEngine.HQ_TID, `src=${hqTid}`);
const laser2 = eng.towers.find((t) => t.cell.cx === 13)!;
check("near-reactor laser wired to reactor", eng.wireMap.get(laser2.tid) === eng.towers.find((t) => t.def.id === "reactor")!.tid);

console.log("== unwired penalty ==");
const rate = (t: any) => (eng as any).effRate(t);
const base = wired.rate;
const slowRate = rate(wired);
check("wired laser at base rate", Math.abs(slowRate - base) < 1e-9, `${slowRate} vs ${base}`);

// relocate the near-HQ laser far away via moveSelected (wire should drop)
eng.credits = 9999;
eng.selectedTowerId = wired.tid;
const mv = eng.moveSelected({ cx: 8, cy: 1 });
check("move far ok", mv.ok, mv.msg);
check("moved laser now unwired", !eng.isWired(wired));
check("unwired laser at 4x cd", Math.abs(rate(wired) - base * 4) < 1e-9, `${rate(wired)} vs ${base * 4}`);

console.log("== snapshot ==");
eng.selectedTowerId = laser2.tid;
const snap = eng.snapshot();
check("snapshot.unwiredCount === 1", snap.unwiredCount === 1, `${snap.unwiredCount}`);
check("snapshot.selected.wired true for connected", snap.selected?.wired === true);
eng.selectedTowerId = wired.tid;
const snap2 = eng.snapshot();
check("snapshot.selected.wired false for unwired", snap2.selected?.wired === false);

console.log("== re-wire ==");
eng.selectedTowerId = wired.tid;
eng.moveSelected({ cx: 21, cy: 8 });
check("moved back into HQ range -> wired", eng.isWired(wired));
check("unwiredCount back to 0", eng.snapshot().unwiredCount === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
