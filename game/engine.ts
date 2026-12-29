/* NEON GRID — game engine (pure logic, no DOM) */

import {
  BASE_HP,
  CELL,
  CP_INTERVAL,
  CP_MAX,
  DOCTRINES,
  EARLY_BONUS_RATE,
  ENEMIES,
  INTERMISSION,
  PATH,
  REACTOR_POWER,
  REACTOR_POWER_UP,
  SELL_REFUND,
  START_CREDITS,
  START_POWER,
  TOWERS,
  UPG_DMG,
  UPG_RANGE,
  UPG_RATE,
  MAX_LEVEL,
  WAVES,
  cellCenter,
  cellKey,
  BUILD_PADS,
  genEndlessWave,
  genHordeWave,
  upgradeCost,
  MOVE_FEE,
  REACTOR_LINK_BONUS,
  WALK_CELLS,
} from "./data";

import type {
  Cell,
  DoctrineId,
  Effect,
  Enemy,
  FloatText,
  FloodState,
  LogEntry,
  Particle,
  PowerId,
  Projectile,
  Snapshot,
  TargetMode,
  Tower,
  TowerKind,
  WaveGroup,
} from "./types";
import { sfx } from "./sound";

export const PATH_PX = PATH.map(([c, r]) => cellCenter(c, r));
export const BASE_POS = cellCenter(23, 8);
export const FLY_PATH = [
  { x: -30, y: BASE_POS.y },
  { x: BASE_POS.x, y: BASE_POS.y },
];

/** recompute derived path geometry after GRIDFORGE swaps the map */
export function rebuildPathGeometry() {
  PATH_PX.length = 0;
  PATH_PX.push(...PATH.map(([c, r]) => cellCenter(c, r)));
  FLY_PATH[0] = { x: -30, y: BASE_POS.y };
  FLY_PATH[1] = { x: BASE_POS.x, y: BASE_POS.y };
  rebuildFlowField();
}

/* ---- SWOP FLOOD movement (mapTier >= 2) ----
 * Enemies ignore waypoints and steer freely across open ground
 * toward the HQ, as a converging mass — "Sir, We Have an Orc Problem".
 */

/** active spawn gates for the current map tier (tier 3 = multiple) */
export let GATES: { x: number; y: number }[] = [
  { x: -30, y: BASE_POS.y },
];

/** movement mode: "road" (waypoints) or "flood" (free steering) */
export let MOVE_MODE: "road" | "flood" = "road";

export function setForgeMovement(
  mode: "road" | "flood",
  gates: { x: number; y: number }[]
) {
  MOVE_MODE = mode;
  GATES = gates;
}

/** per-enemy flood state: personal goal offset + wobble phase (types.ts) */
export function makeFloodState(r = Math.random): FloodState {
  const ang = r() * Math.PI * 2;
  const rad = r() * 26; // land within ~half a cell of the HQ center
  return {
    goalOff: { x: Math.cos(ang) * rad, y: Math.sin(ang) * rad },
    wobAmp: 14 + r() * 30,
    wobFreq: 0.6 + r() * 1.4,
    wobPhase: r() * Math.PI * 2,
  };
}

/* ---------- walk-land flow field ----------
 * BFS from the HQ across WALK_CELLS (4-directional). For any dark cell,
 * flowDir[c] stores the normalized direction toward the HQ along walk land.
 * Mobs steer along this field, so they can NEVER leave the dark land —
 * raised plots and unpainted ground act like walls.
 */
let flowField = new Map<string, { x: number; y: number }>();

export function rebuildFlowField() {
  flowField = new Map();
  if (WALK_CELLS.size === 0) return;
  /* seed BFS from walk land closest to the HQ: the HQ cell itself if painted,
     otherwise every walk cell within 2 cells of it (painted maps rarely paint
     under the HQ), otherwise the easternmost walk cells as a last resort */
  const dist = new Map<string, number>();
  const queue: [number, number][] = [];
  if (WALK_CELLS.has("23,8")) {
    dist.set("23,8", 0);
    queue.push([23, 8]);
  } else {
    let bestX = -1;
    for (const k of WALK_CELLS) {
      const [x, y] = k.split(",").map(Number);
      if (Math.abs(x - 23) <= 2 && Math.abs(y - 8) <= 2) {
        dist.set(k, 0);
        queue.push([x, y]);
      }
      if (x > bestX) bestX = x;
    }
    if (queue.length === 0 && bestX >= 0) {
      for (const k of WALK_CELLS) {
        const [x, y] = k.split(",").map(Number);
        if (x === bestX) {
          dist.set(k, 0);
          queue.push([x, y]);
        }
      }
    }
  }
  while (queue.length) {
    const [x, y] = queue.shift()!;
    const d = dist.get(`${x},${y}`)!;
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      const k = `${nx},${ny}`;
      if (!WALK_CELLS.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push([nx, ny]);
    }
  }
  /* direction at each cell = toward the neighbour with the smallest dist */
  for (const [k, d] of dist) {
    const [x, y] = k.split(",").map(Number);
    let bx = 0;
    let by = 0;
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      const nd = dist.get(`${nx},${ny}`);
      if (nd !== undefined && nd < d) {
        bx += nx - x;
        by += ny - y;
      }
    }
    const l = Math.hypot(bx, by) || 1;
    flowField.set(k, { x: bx / l, y: by / l });
  }
}

/** look up the walk-land flow direction at a pixel position (null = off walk land) */
export function flowAt(x: number, y: number): { x: number; y: number } | null {
  const k = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  return flowField.get(k) ?? null;
}

/* nearest point on the ground path, used to aim flame vents */
function closestPathPoint(x: number, y: number) {
  let bestD2 = Infinity;
  let bx = x;
  let by = y;
  for (let i = 0; i < PATH_PX.length - 1; i++) {
    const a = PATH_PX[i];
    const b = PATH_PX[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    const d2 = (x - px) * (x - px) + (y - py) * (y - py);
    if (d2 < bestD2) {
      bestD2 = d2;
      bx = px;
      by = py;
    }
  }
  return { x: bx, y: by };
}

interface DoctrineMods {
  dmgMult: number;
  rangeMult: number;
  costMult: number;
  incomeMult: number;
  enemyHpMult: number;
  refund: number;
  hpMax: number;
  reactorCostMult: number;
  reactorPower: number;
}

const MODS: Record<DoctrineId, DoctrineMods> = {
  search: {
    dmgMult: 1.15,
    rangeMult: 1.25,
    costMult: 1,
    incomeMult: 1,
    enemyHpMult: 1,
    refund: SELL_REFUND,
    hpMax: BASE_HP,
    reactorCostMult: 1,
    reactorPower: REACTOR_POWER,
  },
  hold: {
    dmgMult: 1,
    rangeMult: 1,
    costMult: 1,
    incomeMult: 1,
    enemyHpMult: 1,
    refund: 0.3,
    hpMax: 30,
    reactorCostMult: 0.75,
    reactorPower: 8,
  },
  guerrilla: {
    dmgMult: 1,
    rangeMult: 1,
    costMult: 0.8,
    incomeMult: 1.3,
    enemyHpMult: 1.1,
    refund: 0.35,
    hpMax: BASE_HP,
    reactorCostMult: 1,
    reactorPower: REACTOR_POWER,
  },
};

interface QueueEntry {
  kind: keyof typeof ENEMIES;
  at: number;
  spawned: boolean;
}

export class GameEngine {
  doctrine: DoctrineId;
  mods: DoctrineMods;
  speed = 1;
  paused = false;
  status: Snapshot["status"] = "playing";
  phase: Snapshot["phase"] = "prep";
  endless = false;

  credits = START_CREDITS;
  powerCap = START_POWER;
  powerUsed = 0;
  reactorLinkCount = 0;
  hp: number;
  hpMax: number;

  waveNum = 0;
  intermissionT = 0;
  cp = 0;
  cpT = 0;
  kills = 0;
  ocT = 0;
  time = 0;
  shake = 0;

  enemies: Enemy[] = [];
  towers: Tower[] = [];
  projectiles: Projectile[] = [];
  particles: Particle[] = [];
  effects: Effect[] = [];
  texts: FloatText[] = [];
  log: LogEntry[] = [];
  spawnQueue: QueueEntry[] = [];
  spawnT = 0;

  selectedTowerId: number | null = null;
  moveArmed = false;
  /** ADMIN: when true, builds/upgrades are free */
  adminCredits = false;
  browned = false;

  private eid = 1;
  private tid = 1;
  private logId = 1;
  private occupied = new Map<string, number>(); // cellKey -> tid

  constructor(doctrine: DoctrineId) {
    this.doctrine = doctrine;
    this.mods = MODS[doctrine];
    this.hpMax = this.mods.hpMax;
    this.hp = this.hpMax;
    this.logEvent(
      `${DOCTRINES[doctrine].name} doctrine engaged. Build your grid.`, "mg"
    );
  }

  /* ============ logging ============ */

  logEvent(msg: string, cls = "info") {
    this.log.push({ msg, cls, id: this.logId++ });
    if (this.log.length > 40) this.log.splice(0, this.log.length - 40);
  }

  /* ============ helpers ============ */

  towerAt(cx: number, cy: number): Tower | null {
    const tid = this.occupied.get(cellKey(cx, cy));
    return tid ? this.towers.find((t) => t.tid === tid) || null : null;
  }

  occupiedHas(cx: number, cy: number) {
    return this.occupied.has(cellKey(cx, cy));
  }

  costOf(kind: TowerKind) {
    const def = TOWERS[kind];
    if (kind === "reactor")
      return Math.round(def.cost * this.mods.reactorCostMult * this.mods.costMult);
    return Math.round(def.cost * this.mods.costMult);
  }

  private reactorOutput(level: number) {
    return this.mods.reactorPower + REACTOR_POWER_UP * (level - 1);
  }

  /** pairs of edge-adjacent reactors (exact: |Δcol|+|Δrow| === 1) = active links */
  reactorLinks(): [Tower, Tower][] {
    const rs = this.towers.filter((t) => t.def.id === "reactor");
    const links: [Tower, Tower][] = [];
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const dx = Math.abs(rs[i].cell.cx - rs[j].cell.cx);
        const dy = Math.abs(rs[i].cell.cy - rs[j].cell.cy);
        if (dx + dy === 1) links.push([rs[i], rs[j]]);
      }
    return links;
  }

  private recomputePower() {
    this.powerCap = START_POWER;
    this.powerUsed = 0;
    const rs: Tower[] = [];
    for (const t of this.towers) {
      if (t.def.id === "reactor") {
        rs.push(t);
        this.powerCap += this.reactorOutput(t.level);
      } else this.powerUsed += t.def.powerDraw;
    }
    // grid-link bonus: each active link adds a fraction of the lower-output reactor's own output
    this.reactorLinkCount = this.reactorLinks().length;
    this.powerCap += this.reactorLinkCount *
      Math.round(this.mods.reactorPower * REACTOR_LINK_BONUS);
    const low = this.powerUsed > this.powerCap;
    if (low && !this.browned)
      this.logEvent("POWER SHORTAGE — all towers at half fire rate", "warn");
    if (!low && this.browned)
      this.logEvent("Grid stabilized — full fire rate restored", "good");
    this.browned = low;
  }

  private recalcBuffs() {
    for (const t of this.towers) (t as any).buffFrac = 0;
    for (const u of this.towers) {
      if (u.def.aura !== "buff") continue;
      const frac = 0.3 + 0.12 * (u.level - 1);
      for (const t of this.towers) {
        if (t === u || t.def.aura === "buff") continue;
        const dx = t.pos.x - u.pos.x;
        const dy = t.pos.y - u.pos.y;
        if (Math.hypot(dx, dy) <= u.range) (t as any).buffFrac += frac;
      }
    }
  }

  /* ============ building ============ */

  build(kind: TowerKind, cell: Cell): { ok: boolean; msg: string } {
    if (this.status !== "playing") return { ok: false, msg: "Game over" };
    const def = TOWERS[kind];
    const cost = this.adminCredits ? 0 : this.costOf(kind);
    if (this.occupied.has(cellKey(cell.cx, cell.cy)))
      return { ok: false, msg: "Cell occupied" };
    /* forge maps: towers only on raised plots, never on the walk land */
    if (
      BUILD_PADS.size > 0 &&
      !BUILD_PADS.has(cellKey(cell.cx, cell.cy))
    ) {
      return { ok: false, msg: "Build on raised ground (green plots) only" };
    }
    if (this.credits < cost) return { ok: false, msg: "Not enough credits" };
    if (def.powerDraw > 0 && this.powerCap - this.powerUsed < def.powerDraw)
      return { ok: false, msg: "Not enough power — build a reactor" };

    const t: Tower = {
      tid: this.tid++,
      def,
      cell,
      pos: cellCenter(cell.cx, cell.cy),
      level: 1,
      dmg: def.dmg * this.mods.dmgMult,
      rate: def.rate,
      range: def.range * this.mods.rangeMult,
      cd: 0,
      angle: -Math.PI / 2,
      flashT: 0,
      spent: cost,
      kills: 0,
      dealt: 0,
      targetMode: "first",
      targetId: 0,
      auraTick: 0,
    };
    this.towers.push(t);
    this.occupied.set(cellKey(cell.cx, cell.cy), t.tid);
    this.credits -= cost;
    this.recomputePower();
    this.recalcBuffs();
    sfx.play("build");
    this.logEvent(`${def.name} deployed [-$${cost}]`, "info");
    return { ok: true, msg: "ok" };
  }

  upgradeSelected(): { ok: boolean; msg: string } {
    const t = this.towers.find((x) => x.tid === this.selectedTowerId);
    if (!t) return { ok: false, msg: "No tower selected" };
    if (t.level >= MAX_LEVEL) return { ok: false, msg: "Max level" };
    const cost = this.adminCredits ? 0 : upgradeCost(t.def);
    if (this.credits < cost) return { ok: false, msg: "Not enough credits" };
    this.credits -= cost;
    t.spent += cost;
    t.level++;
    if (t.def.id === "reactor") {
      this.recomputePower();
    } else {
      t.dmg *= UPG_DMG;
      t.range *= UPG_RANGE;
      t.rate *= UPG_RATE;
    }
    this.recalcBuffs();
    sfx.play("upgrade");
    this.logEvent(`${t.def.name} upgraded to MK${t.level}`, "good");
    return { ok: true, msg: "ok" };
  }

  sellSelected(): { ok: boolean; msg: string } {
    const t = this.towers.find((x) => x.tid === this.selectedTowerId);
    if (!t) return { ok: false, msg: "No tower selected" };
    const refund = Math.floor(t.spent * this.mods.refund);
    this.credits += refund;
    this.occupied.delete(cellKey(t.cell.cx, t.cell.cy));
    this.towers = this.towers.filter((x) => x.tid !== t.tid);
    if (this.selectedTowerId === t.tid) this.selectedTowerId = null;
    this.recomputePower();
    this.recalcBuffs();
    sfx.play("sell");
    this.logEvent(`${t.def.name} scrapped [+$${refund}]`, "info");
    return { ok: true, msg: "ok" };
  }

  setTargetMode(mode: TargetMode) {
    const t = this.towers.find((x) => x.tid === this.selectedTowerId);
    if (t) t.targetMode = mode;
  }

  /** ADMIN: toggle free builds/upgrades */
  setAdminCredits(on: boolean) {
    this.adminCredits = on;
    this.logEvent(
      on ? "ADMIN: infinite credits ON" : "ADMIN: infinite credits OFF",
      "warn"
    );
  }

  /** arm move mode: next valid grid click relocates the selected tower */
  beginMove(): { ok: boolean; msg: string } {
    const t = this.towers.find((x) => x.tid === this.selectedTowerId);
    if (!t) return { ok: false, msg: "No tower selected" };
    this.moveArmed = true;
    return { ok: true, msg: "ok" };
  }

  moveSelected(cell: Cell): { ok: boolean; msg: string } {
    const t = this.towers.find((x) => x.tid === this.selectedTowerId);
    if (!t) return { ok: false, msg: "No tower selected" };
    if (this.occupied.has(cellKey(cell.cx, cell.cy)))
      return { ok: false, msg: "Cell occupied" };
    const fee = Math.floor(t.spent * MOVE_FEE);
    if (this.credits < fee)
      return { ok: false, msg: `Relocation fee $${fee} — not enough credits` };
    this.occupied.delete(cellKey(t.cell.cx, t.cell.cy));
    t.cell = cell;
    t.pos = cellCenter(cell.cx, cell.cy);
    this.occupied.set(cellKey(cell.cx, cell.cy), t.tid);
    this.credits -= fee;
    this.moveArmed = false;
    this.recalcBuffs();
    sfx.play("move");
    this.logEvent(`${t.def.name} relocated [-$${fee}]`, "info");
    return { ok: true, msg: "ok" };
  }

  selectAt(cell: Cell) {
    const t = this.towerAt(cell.cx, cell.cy);
    this.selectedTowerId = t ? t.tid : null;
    return t;
  }

  /* ============ waves ============ */

  /** HORDE PROTOCOL flag — set by UI before construction */
  static hordeMode = false;

  waveDef(w: number): WaveGroup[] {
    if (GameEngine.hordeMode) return genHordeWave(w);
    if (w <= WAVES.length) return WAVES[w - 1];
    return genEndlessWave(w);
  }

  /** horde runs endless; classic stops at 20 with victory */
  get isEndlessRun(): boolean {
    return GameEngine.hordeMode || this.endless;
  }

  hpMultFor(w: number) {
    let m = (1 + 0.055 * (w - 1)) * this.mods.enemyHpMult;
    if (w > WAVES.length) m *= Math.pow(1.13, w - WAVES.length);
    return m;
  }

  callWave() {
    if (this.status !== "playing") return;
    if (this.phase === "combat") return;
    if (this.phase === "intermission" && this.intermissionT > 0) {
      const bonus = Math.ceil(this.intermissionT * EARLY_BONUS_RATE + 8);
      this.credits += bonus;
      this.logEvent(`Early wave call [+$${bonus}]`, "good");
    }
    this.startWave();
  }

  startWave() {
    this.waveNum++;
    const def = this.waveDef(this.waveNum);
    this.spawnQueue = [];
    let t = 0;
    for (const g of def) {
      for (let i = 0; i < g.count; i++) {
        this.spawnQueue.push({ kind: g.kind, at: t, spawned: false });
        t += g.gap;
      }
      t += (g.delay ?? 0) + 1.5;
    }
    this.spawnT = 0;
    this.phase = "combat";
    const hasBoss = def.some((g) => ENEMIES[g.kind].boss);
    this.logEvent(
      hasBoss
        ? `WAVE ${this.waveNum} — ${ENEMIES[def.find((g) => ENEMIES[g.kind].boss)!.kind].name} INBOUND`
        : `Wave ${this.waveNum} incoming`,
      hasBoss ? "warn" : "mg"
    );
    sfx.play("wave");
    if (hasBoss) sfx.play("alarm");
  }

  spawnEnemy(kind: keyof typeof ENEMIES) {
    const def = ENEMIES[kind];
    const hp = Math.round(def.hp * this.hpMultFor(this.waveNum));
    const e: Enemy = {
      eid: this.eid++,
      def,
      hp,
      maxHp: hp,
      shield: def.shield ? Math.round(def.shield * this.hpMultFor(this.waveNum)) : 0,
      maxShield: def.shield ? Math.round(def.shield * this.hpMultFor(this.waveNum)) : 0,
      shieldTimer: 0,
      pos: (() => {
        const g = GATES[Math.floor(Math.random() * GATES.length)];
        /* jitter small enough to stay inside the gate's walk cell (CELL=40) */
        return {
          x: g.x + (Math.random() * 10 - 5),
          y: g.y + (Math.random() * 10 - 5),
        };
      })(),
      wpIdx: 0,
      flying: def.flying,
      flood: MOVE_MODE === "flood" && !def.flying ? makeFloodState() : undefined,
      dist: 0,
      slowT: 0,
      stunT: 0,
      burnT: 0,
      burnDps: 0,
      flashT: 0,
      bob: Math.random() * Math.PI * 2,
      dead: false,
      reward: def.reward,
    };
    this.enemies.push(e);
    this.effects.push({
      type: "spawnportal",
      x: e.pos.x,
      y: e.pos.y,
      ttl: 0.5,
      maxTtl: 0.5,
      color: def.color,
    });
  }

  /* ============ powers ============ */

  usePower(id: PowerId, x = 0, y = 0): { ok: boolean; msg: string } {
    if (this.status !== "playing") return { ok: false, msg: "" };
    const P = { airstrike: 3, emp: 4, overcharge: 5, supply: 2 } as const;
    if (this.cp < P[id]) return { ok: false, msg: "Not enough CP" };
    this.cp -= P[id];
    if (id === "airstrike") {
      this.effects.push({
        type: "airstrike",
        x,
        y,
        r: 95,
        ttl: 0.9,
        maxTtl: 0.9,
        color: "#ff9a3d",
      });
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.pos.x - x, e.pos.y - y) <= 95) {
          this.damageEnemy(e, 320, 0.6, null);
          e.burnT = 3;
          e.burnDps = 25;
        }
      }
      this.spawnBoom(x, y, 40, "#ff9a3d", 26);
      this.shake = 0.6;
      sfx.play("boom");
      this.logEvent("AIRSTRIKE delivered", "warn");
    } else if (id === "emp") {
      for (const e of this.enemies) e.stunT = Math.max(e.stunT, 4);
      this.effects.push({
        type: "empwave",
        x: 500,
        y: 320,
        r: 700,
        ttl: 1.0,
        maxTtl: 1.0,
        color: "#00f0ff",
      });
      sfx.play("emp");
      this.logEvent("EMP PULSE — all hostiles frozen 4s", "info");
    } else if (id === "overcharge") {
      this.ocT = 12;
      sfx.play("power");
      this.logEvent("OVERCHARGE — double fire rate 12s", "good");
    } else if (id === "supply") {
      this.credits += 40;
      this.texts.push({
        x: 480,
        y: 300,
        text: "+$40",
        color: "#3aff8e",
        ttl: 1.4,
      });
      sfx.play("power");
      this.logEvent("Supply drop received [+$40]", "good");
    }
    return { ok: true, msg: "ok" };
  }

  continueEndless() {
    this.endless = true;
    this.status = "playing";
    this.phase = "intermission";
    this.intermissionT = 15;
    this.logEvent("OVERTIME PROTOCOL — endless waves engaged", "warn");
  }

  /* ============ damage ============ */

  damageEnemy(e: Enemy, raw: number, ap: number, tower: Tower | null) {
    if (e.dead || raw <= 0) return;
    const armorEff = e.def.armor * (1 - ap);
    let net = Math.max(raw * 0.15, raw - armorEff);
    if (e.shield > 0) {
      e.shieldTimer = 3;
      if (e.shield >= net) {
        e.shield -= net;
        net = 0;
      } else {
        net -= e.shield;
        e.shield = 0;
      }
    }
    if (net > 0) e.hp -= net;
    if (raw > 2) e.flashT = 0.07;
    if (tower) tower.dealt += net;
    if (e.hp <= 0) this.killEnemy(e, tower);
  }

  killEnemy(e: Enemy, tower: Tower | null) {
    if (e.dead) return;
    e.dead = true;
    const gain = Math.round(e.reward * this.mods.incomeMult);
    this.credits += gain;
    this.kills++;
    if (tower) tower.kills++;
    this.texts.push({
      x: e.pos.x,
      y: e.pos.y - e.def.size - 6,
      text: `+$${gain}`,
      color: "#3aff8e",
      ttl: 0.9,
    });
    this.spawnBoom(e.pos.x, e.pos.y, e.def.boss ? 46 : 14, e.def.color, e.def.boss ? 34 : 10);
    if (e.def.boss) {
      this.shake = 0.7;
      this.logEvent(`${e.def.name} DESTROYED`, "good");
      sfx.play("bigboom");
    } else {
      sfx.play("kill");
    }
  }

  leakEnemy(e: Enemy) {
    if (e.dead) return;
    e.dead = true;
    this.hp -= e.def.leak;
    this.shake = Math.max(this.shake, 0.45);
    this.logEvent(`HQ BREACH — ${e.def.name} dealt ${e.def.leak} damage`, "warn");
    sfx.play("leak");
    if (this.hp <= 0) {
      this.hp = 0;
      this.status = "over";
      this.logEvent("HQ DESTROYED. Grid lost.", "warn");
      sfx.play("lose");
    }
  }

  spawnBoom(x: number, y: number, r: number, color: string, n: number) {
    this.effects.push({
      type: "boom",
      x,
      y,
      r,
      ttl: 0.4,
      maxTtl: 0.4,
      color,
    });
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 160;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.3 + Math.random() * 0.4,
        maxLife: 0.7,
        size: 1 + Math.random() * 2.5,
        color,
        grav: 60,
      });
    }
  }

  /* ============ main update ============ */

  update(dtRaw: number) {
    const dt = Math.min(dtRaw, 0.06);
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);

    if (this.status === "playing") {
      this.updateWaveFlow(dt);
      this.updateEnemies(dt);
      this.updateTowers(dt);
      this.updateProjectiles(dt);
      if (this.ocT > 0) this.ocT -= dt;
      this.cpT += dt;
      if (this.cpT >= CP_INTERVAL) {
        this.cpT = 0;
        if (this.cp < CP_MAX) this.cp++;
      }
    }

    this.updateVisuals(dt);
  }

  private updateWaveFlow(dt: number) {
    if (this.phase === "intermission") {
      this.intermissionT -= dt;
      if (this.intermissionT <= 0) this.startWave();
    } else if (this.phase === "combat") {
      this.spawnT += dt;
      for (const q of this.spawnQueue) {
        if (!q.spawned && q.at <= this.spawnT) {
          q.spawned = true;
          this.spawnEnemy(q.kind);
        }
      }
      const allSpawned = this.spawnQueue.every((q) => q.spawned);
      if (allSpawned && this.enemies.length === 0) {
        const bonus = 55 + this.waveNum * 12;
        this.credits += bonus;
        if (this.cp < CP_MAX) this.cp++;
        this.logEvent(`Wave ${this.waveNum} cleared [+$${bonus}]`, "good");
        sfx.play("clear");
        if (this.waveNum >= WAVES.length && !this.endless && !GameEngine.hordeMode) {
          this.status = "victory";
          sfx.play("win");
        } else {
          this.phase = "intermission";
          this.intermissionT = INTERMISSION;
        }
      }
    }
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.stunT > 0) e.stunT -= dt;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.flashT > 0) e.flashT -= dt;
      if (e.burnT > 0) {
        e.burnT -= dt;
        this.damageEnemy(e, e.burnDps * dt, 0.75, null);
        if (Math.random() < dt * 8) {
          this.particles.push({
            x: e.pos.x + (Math.random() * 10 - 5),
            y: e.pos.y + (Math.random() * 10 - 5),
            vx: (Math.random() * 30 - 15),
            vy: -40 - Math.random() * 30,
            life: 0.4,
            maxLife: 0.4,
            size: 1.5 + Math.random() * 2,
            color: "#ff6a2d",
            grav: -30,
          });
        }
      }
      if (e.shieldTimer > 0) e.shieldTimer -= dt;
      else if (e.maxShield > 0 && e.shield < e.maxShield) {
        e.shield = Math.min(e.maxShield, e.shield + 45 * dt);
      }

      if (e.stunT <= 0) {
        const speed = e.def.speed * (e.slowT > 0 ? 0.55 : 1);
        if (!e.flying && MOVE_MODE === "flood" && e.flood) {
          /* SWOP flood: steer along the walk-land flow field — mobs are
             physically confined to the dark painted land; plots/ground = walls */
          let vx: number;
          let vy: number;
          const flow = flowAt(e.pos.x, e.pos.y);
          if (flow) {
            vx = flow.x;
            vy = flow.y;
          } else {
            /* off the walk land (edge jitter): push back toward walk ground */
            const gx = BASE_POS.x;
            const gy = BASE_POS.y;
            const dx = gx - e.pos.x;
            const dy = gy - e.pos.y;
            const d = Math.hypot(dx, dy) || 1;
            vx = dx / d;
            vy = dy / d;
          }
          // lateral wobble so the mass flows instead of single-file
          const wob =
            Math.sin(this.time * e.flood.wobFreq + e.flood.wobPhase) *
            e.flood.wobAmp;
          const wx = -vy * wob;
          const wy = vx * wob;
          let mvx = vx + (wx / 40) * 0.6;
          let mvy = vy + (wy / 40) * 0.6;
          const ml = Math.hypot(mvx, mvy) || 1;
          mvx /= ml;
          mvy /= ml;
          /* proposed step — cancel the component that would leave walk land */
          const nx = e.pos.x + mvx * speed * dt;
          const ny = e.pos.y + mvy * speed * dt;
          const onWalkX = flowAt(nx, e.pos.y) !== null;
          const onWalkY = flowAt(e.pos.x, ny) !== null;
          if (onWalkX) e.pos.x = nx;
          if (onWalkY) e.pos.y = ny;
          e.dist += speed * dt;
          e.angle = Math.atan2(mvy, mvx);
          const dHQ = Math.hypot(BASE_POS.x - e.pos.x, BASE_POS.y - e.pos.y);
          /* leak when reaching the HQ — or when the walk land ends shy of it
             (painted maps don't paint under the HQ footprint) */
          if (dHQ < 95) this.leakEnemy(e);
        } else {
          const wps = e.flying ? FLY_PATH : PATH_PX;
          let remaining = speed * dt;
          while (remaining > 0 && e.wpIdx < wps.length) {
            const wp = wps[e.wpIdx];
            const dx = wp.x - e.pos.x;
            const dy = wp.y - e.pos.y;
            const d = Math.hypot(dx, dy);
            if (d <= remaining) {
              e.pos.x = wp.x;
              e.pos.y = wp.y;
              remaining -= d;
              e.wpIdx++;
            } else {
              e.pos.x += (dx / d) * remaining;
              e.pos.y += (dy / d) * remaining;
              remaining = 0;
            }
          }
          e.dist += speed * dt;
          if (e.wpIdx >= wps.length) this.leakEnemy(e);
        }
      }
    }
    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  private canHit(t: Tower, e: Enemy) {
    if (t.def.hit === "both") return true;
    if (t.def.hit === "ground") return !e.flying;
    if (t.def.hit === "air") return e.flying;
    return false;
  }

  private acquire(t: Tower): Enemy | null {
    let best: Enemy | null = null;
    let score = -Infinity;
    for (const e of this.enemies) {
      if (e.dead || !this.canHit(t, e)) continue;
      const d = Math.hypot(e.pos.x - t.pos.x, e.pos.y - t.pos.y);
      if (d > t.range + e.def.size) continue;
      const s =
        t.targetMode === "first"
          ? e.dist
          : t.targetMode === "strong"
            ? e.hp + e.shield
            : -e.dist;
      if (s > score) {
        score = s;
        best = e;
      }
    }
    return best;
  }

  private effRate(t: Tower) {
    let r = t.rate / (1 + ((t as any).buffFrac || 0));
    if (this.ocT > 0) r *= 0.5;
    if (this.powerUsed > this.powerCap) r *= 2;
    return r;
  }

  private updateTowers(dt: number) {
    for (const t of this.towers) {
      if (t.flashT > 0) t.flashT -= dt;
      if (t.def.hit === "none") continue; // reactor / uplink: passive

      // flame: continuous aura
      if (t.def.aura === "burnfield") {
        const near = closestPathPoint(t.pos.x, t.pos.y);
        t.angle = Math.atan2(near.y - t.pos.y, near.x - t.pos.x);
        let any = false;
        for (const e of this.enemies) {
          if (e.dead || e.flying) continue;
          const d = Math.hypot(e.pos.x - t.pos.x, e.pos.y - t.pos.y);
          if (d > t.range + e.def.size) continue;
          any = true;
          this.damageEnemy(e, t.dmg * dt, 0.8, t);
          if (!e.dead) {
            e.burnT = 2.5;
            e.burnDps = 16;
          }
        }
        if (any) {
          t.flashT = 0.08;
          const a = t.angle;
          if (Math.random() < dt * 30) {
            this.particles.push({
              x: t.pos.x + Math.cos(a) * 26,
              y: t.pos.y + Math.sin(a) * 26,
              vx: Math.cos(a) * (60 + Math.random() * 90) + (Math.random() * 40 - 20),
              vy: Math.sin(a) * (60 + Math.random() * 90) + (Math.random() * 40 - 20),
              life: 0.45,
              maxLife: 0.45,
              size: 2 + Math.random() * 3,
              color: Math.random() < 0.5 ? "#ff6a2d" : "#ff9a3d",
              grav: -50,
            });
          }
          sfx.play("flame");
        }
        continue;
      }

      t.cd -= dt;
      const target = this.acquire(t);
      t.targetId = target ? target.eid : 0;
      if (!target) continue;

      // aim
      const want = Math.atan2(target.pos.y - t.pos.y, target.pos.x - t.pos.x);
      t.angle = want;

      if (t.def.aura === "slow") {
        // EMP node: pulsing field
        if (t.cd <= 0) {
          t.cd = this.effRate(t);
          t.flashT = 0.15;
          for (const e of this.enemies) {
            if (e.dead) continue;
            const d = Math.hypot(e.pos.x - t.pos.x, e.pos.y - t.pos.y);
            if (d > t.range + e.def.size) continue;
            e.slowT = Math.max(e.slowT, 0.7);
            this.damageEnemy(e, t.dmg, 0.6, t);
          }
          this.effects.push({
            type: "ring",
            x: t.pos.x,
            y: t.pos.y,
            r: t.range,
            ttl: 0.35,
            maxTtl: 0.35,
            color: "#00f0ff",
          });
          sfx.play("emp_tick");
        }
        continue;
      }

      if (t.cd > 0) continue;
      t.cd = this.effRate(t);
      t.flashT = 0.09;

      switch (t.def.id) {
        case "sentry": {
          this.projectiles.push({
            kind: "bullet",
            pos: { x: t.pos.x + Math.cos(t.angle) * 14, y: t.pos.y + Math.sin(t.angle) * 14 },
            vel: {
              x: Math.cos(t.angle) * 520,
              y: Math.sin(t.angle) * 520,
            },
            target,
            dmg: t.dmg,
            splash: 0,
            ap: 0,
            color: "#00f0ff",
            life: 2,
            tower: t,
          });
          sfx.play("shoot");
          break;
        }
        case "laser": {
          this.damageEnemy(target, t.dmg, 1, t);
          this.effects.push({
            type: "beam",
            x: t.pos.x,
            y: t.pos.y,
            x2: target.pos.x,
            y2: target.pos.y,
            ttl: 0.13,
            maxTtl: 0.13,
            color: "#9d4dff",
          });
          sfx.play("laser");
          break;
        }
        case "railgun": {
          const ex = t.pos.x + Math.cos(t.angle) * t.range;
          const ey = t.pos.y + Math.sin(t.angle) * t.range;
          this.effects.push({
            type: "railtrace",
            x: t.pos.x,
            y: t.pos.y,
            x2: ex,
            y2: ey,
            ttl: 0.2,
            maxTtl: 0.2,
            color: "#ff2bd6",
          });
          t.flashT = 0.2;
          for (const e of this.enemies) {
            if (e.dead || e.flying) continue;
            if (this.segDist(t.pos.x, t.pos.y, ex, ey, e.pos.x, e.pos.y) <= e.def.size + 9) {
              this.damageEnemy(e, t.dmg, 0.5, t);
              this.texts.push({
                x: e.pos.x,
                y: e.pos.y - 14,
                text: `${Math.round(t.dmg)}`,
                color: "#ff2bd6",
                ttl: 0.6,
              });
            }
          }
          this.shake = Math.max(this.shake, 0.12);
          sfx.play("rail");
          break;
        }
        case "missile": {
          this.projectiles.push({
            kind: "missile",
            pos: { x: t.pos.x, y: t.pos.y - 10 },
            vel: { x: 0, y: -80 },
            target,
            dmg: t.dmg,
            splash: t.def.splash || 55,
            ap: 0.25,
            color: "#ff9a3d",
            life: 5,
            tower: t,
          });
          sfx.play("missile");
          break;
        }
      }
    }
  }

  private segDist(x1: number, y1: number, x2: number, y2: number, px: number, py: number) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (p.target && p.target.dead) p.target = null;
      if (p.target) {
        // homing: steer toward target
        const dx = p.target.pos.x - p.pos.x;
        const dy = p.target.pos.y - p.pos.y;
        const d = Math.hypot(dx, dy) || 1;
        let sp = Math.hypot(p.vel.x, p.vel.y);
        if (p.kind === "missile") {
          sp = Math.min(300, sp + 700 * dt);
          if (Math.random() < dt * 40) {
            this.particles.push({
              x: p.pos.x,
              y: p.pos.y,
              vx: (Math.random() * 20 - 10),
              vy: (Math.random() * 20 - 10) + 20,
              life: 0.5,
              maxLife: 0.5,
              size: 1.5 + Math.random() * 2,
              color: "#7d86a8",
              grav: 0,
            });
          }
        } else {
          sp = Math.max(sp, 520);
        }
        p.vel.x = (dx / d) * sp;
        p.vel.y = (dy / d) * sp;
      }
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.life -= dt;

      const hitR = 8 + (p.target ? p.target.def.size : 6);
      if (p.target && Math.hypot(p.target.pos.x - p.pos.x, p.target.pos.y - p.pos.y) <= hitR) {
        // impact
        if (p.splash > 0) {
          this.spawnBoom(p.pos.x, p.pos.y, p.splash, "#ff9a3d", 12);
          this.shake = Math.max(this.shake, 0.15);
          for (const e of this.enemies) {
            if (e.dead || !e.flying) continue;
            if (Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y) <= p.splash)
              this.damageEnemy(e, p.dmg, p.ap, p.tower);
          }
        } else {
          this.damageEnemy(p.target, p.dmg, p.ap, p.tower);
          this.spawnBoom(p.pos.x, p.pos.y, 6, p.color, 3);
        }
        p.life = -1;
      }
      if (p.life <= 0 && !p.target) p.life = Math.min(p.life, -1);
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  private updateVisuals(dt: number) {
    for (const e of this.effects) e.ttl -= dt;
    this.effects = this.effects.filter((e) => e.ttl > 0);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.grav * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700);
    for (const t of this.texts) {
      t.ttl -= dt;
      t.y -= 26 * dt;
    }
    this.texts = this.texts.filter((t) => t.ttl > 0);
  }

  /* ============ snapshot for HUD ============ */

  snapshot(): Snapshot {
    const sel = this.towers.find((t) => t.tid === this.selectedTowerId) || null;
    const nw = this.waveDef(this.waveNum + 1);
    const nextWave = nw.map((g) => ({
      name: ENEMIES[g.kind].name,
      count: g.count,
      color: ENEMIES[g.kind].color,
      flying: ENEMIES[g.kind].flying,
      boss: !!ENEMIES[g.kind].boss,
    }));
    const boss = this.enemies.find((e) => e.def.boss) || null;
    return {
      status: this.status,
      phase: this.phase,
      credits: Math.floor(this.credits),
      power: {
        used: this.powerUsed,
        cap: this.powerCap,
        low: this.powerUsed > this.powerCap,
        links: this.reactorLinkCount,
      },
      hp: this.hp,
      hpMax: this.hpMax,
      waveNum: this.waveNum,
      waveTotal: WAVES.length,
      endless: this.endless,
      intermissionT: Math.max(0, this.intermissionT),
      cp: this.cp,
      cpMax: CP_MAX,
      reactors: this.towers.filter((t) => t.def.id === "reactor").length,
      kills: this.kills,
      enemiesAlive: this.enemies.length,
      speed: this.speed,
      paused: this.paused,
      ocT: this.ocT,
      boss: boss
        ? { name: boss.def.name, hp: boss.hp + boss.shield, maxHp: boss.maxHp + boss.maxShield }
        : null,
      log: this.log.slice(-6),
      selected: sel
        ? {
            kind: sel.def.id,
            name: sel.def.name,
            level: sel.level,
            dmg: sel.def.aura === "burnfield" ? sel.dmg : Math.round(sel.dmg * 10) / 10,
            rate: sel.def.aura === "burnfield" ? 0 : Math.round(this.effRate(sel) * 100) / 100,
            range: Math.round(sel.range),
            kills: sel.kills,
            dealt: Math.round(sel.dealt),
            killsNote: sel.def.dpsNote || "",
            targetMode: sel.targetMode,
            upgradeCost: sel.level < MAX_LEVEL ? upgradeCost(sel.def) : null,
            sellValue: Math.floor(sel.spent * this.mods.refund),
            powerDraw: sel.def.powerDraw,
          }
        : null,
      nextWave,
    };
  }
}
