"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GameEngine } from "@/game/engine";
import { rebuildPathGeometry, setForgeMovement, BASE_POS } from "@/game/engine";
import { drawScene } from "@/game/render";
import { forgeMap } from "@/game/mapforge";
import type { ForgeMap } from "@/game/mapforge";
import {
  setForgeMap,
  resetForgeMap,
} from "@/game/data";
import {
  CELL,
  DOCTRINES,
  H,
  POWERS,
  TOWERS,
  TOWER_ORDER,
  W,
  WAVES,
} from "@/game/data";
import { sfx } from "@/game/sound";
import {
  ACTION_LABELS,
  ACTION_ORDER,
  DEFAULT_BINDS,
  codeLabel,
  loadBinds,
  saveBinds,
  type Action,
  type BindMap,
} from "@/game/keybinds";
import type { DoctrineId, HoverUi, PowerId, Snapshot, TowerKind } from "@/game/types";

/* ---------- tiny svg icons ---------- */

function TowerIcon({ kind, color }: { kind: TowerKind; color: string }) {
  const s = { stroke: color, strokeWidth: 2, fill: "none" } as const;
  switch (kind) {
    case "sentry":
      return (
        <svg viewBox="0 0 24 24">
          <circle cx="10" cy="14" r="5" {...s} />
          <line x1="13" y1="11" x2="21" y2="3" {...s} />
        </svg>
      );
    case "laser":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M4 20 L20 4 M12 12 L14 10" {...s} />
          <circle cx="19" cy="5" r="2" {...s} />
        </svg>
      );
    case "railgun":
      return (
        <svg viewBox="0 0 24 24">
          <rect x="3" y="12" width="8" height="8" {...s} />
          <line x1="11" y1="16" x2="22" y2="16" {...s} />
          <line x1="3" y1="9" x2="9" y2="9" {...s} />
        </svg>
      );
    case "missile":
      return (
        <svg viewBox="0 0 24 24">
          <rect x="5" y="10" width="14" height="9" {...s} />
          <path d="M12 10 L12 3 M8 6 L12 3 L16 6" {...s} />
        </svg>
      );
    case "emp":
      return (
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="3" {...s} />
          <path d="M12 2 A10 10 0 0 1 22 12" {...s} />
          <path d="M12 22 A10 10 0 0 1 2 12" {...s} />
        </svg>
      );
    case "flame":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M12 3 C16 8 18 10 18 14 A6 6 0 0 1 6 14 C6 10 8 8 12 3 Z" {...s} />
        </svg>
      );
    case "reactor":
      return (
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8" {...s} />
          <circle cx="12" cy="12" r="3" {...s} />
          <path d="M12 4 L12 8 M12 16 L12 20 M4 12 L8 12 M16 12 L20 12" {...s} />
        </svg>
      );
    case "uplink":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M8 21 L8 9 M16 21 L16 9 M8 9 A4 4 0 0 1 16 9" {...s} />
          <path d="M5 6 A8 8 0 0 1 19 6 M3 3 A11 11 0 0 1 21 3" {...s} />
        </svg>
      );
  }
}

function PowerIcon({ id }: { id: PowerId }) {
  const s = { stroke: "#ffe94a", strokeWidth: 2, fill: "none" } as const;
  switch (id) {
    case "airstrike":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M12 2 L12 22 M2 12 L22 12" {...s} />
          <circle cx="12" cy="12" r="7" strokeDasharray="3 3" {...s} />
        </svg>
      );
    case "emp":
      return (
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="2" {...s} />
          <path d="M12 4 A8 8 0 0 1 20 12 M12 20 A8 8 0 0 1 4 12" {...s} />
        </svg>
      );
    case "overcharge":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M13 2 L5 14 L11 14 L9 22 L19 9 L13 9 Z" {...s} />
        </svg>
      );
    case "supply":
      return (
        <svg viewBox="0 0 24 24">
          <path d="M12 3 L20 8 L12 13 L4 8 Z" {...s} />
          <path d="M4 12 L12 17 L20 12 M4 16 L12 21 L20 16" {...s} />
        </svg>
      );
  }
}

/* ---------- main component ---------- */

export default function Game() {
  const [screen, setScreen] = useState<"menu" | "game">("menu");
  const [doctrine, setDoctrine] = useState<DoctrineId | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [buildSel, setBuildSel] = useState<TowerKind | null>(null);
  const [powerSel, setPowerSel] = useState<PowerId | null>(null);
  const [muted, setMuted] = useState(false);
  const [showRanges, setShowRanges] = useState(false);
  const [hoverTower, setHoverTower] = useState<TowerKind | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"sound" | "keys">("sound");
  const [binds, setBinds] = useState<BindMap>(DEFAULT_BINDS);
  const [listening, setListening] = useState<Action | null>(null);
  const [master, setMaster] = useState(0.8);
  const [sfxVol, setSfxVol] = useState(0.8);
  const [musicVol, setMusicVol] = useState(0.5);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [horde, setHorde] = useState(false);
  const [hordeTier, setHordeTier] = useState<1 | 2 | 3>(2);
  const [seedInput, setSeedInput] = useState("");
  const [projectMaps, setProjectMaps] = useState<string[]>([]);
  const [mapsOpen, setMapsOpen] = useState(false);

  /* fetch the project maps/ folder for the menu map picker (horde on only) */
  useEffect(() => {
    if (!horde || !mapsOpen || projectMaps.length) return;
    fetch("/api/maps")
      .then((r) => r.json())
      .then((j) => setProjectMaps(j.maps ?? []))
      .catch(() => setProjectMaps([]));
  }, [horde, mapsOpen, projectMaps.length]);

  const pickProjectMap = (file: string) => {
    setSeedInput(`map:${file}`);
    flashToast(`Map loaded: ${file.replace(/\.json$/, "")}`);
    sfx.play("click");
  };

  const engineRef = useRef<GameEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uiRef = useRef<HoverUi>({
    cell: null,
    buildSel: null,
    powerSel: null,
    mouse: null,
    showRanges: false,
  });
  const toastId = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bindsRef = useRef(binds);
  bindsRef.current = binds;

  /* load persisted binds once */
  useEffect(() => {
    setBinds(loadBinds());
  }, []);

  const flashToast = useCallback((text: string) => {
    toastId.current++;
    setToast({ id: toastId.current, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1800);
  }, []);

  const refresh = useCallback(() => {
    if (engineRef.current) setSnap(engineRef.current.snapshot());
  }, []);

  /* keep ui ref in sync */
  useEffect(() => {
    uiRef.current.buildSel = buildSel;
    uiRef.current.powerSel = powerSel;
    uiRef.current.showRanges = showRanges;
  }, [buildSel, powerSel, showRanges]);

  /* ---------- game loop ---------- */
  useEffect(() => {
    if (screen !== "game") return;
    let raf = 0;
    let last = performance.now();
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }

    const loop = (now: number) => {
      const eng = engineRef.current;
      const cv = canvasRef.current;
      if (eng && cv) {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        if (!eng.paused) eng.update(dt * eng.speed);
        const ctx = cv.getContext("2d");
        if (ctx) drawScene(ctx, eng, uiRef.current, dpr);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const poll = setInterval(() => {
      if (engineRef.current) setSnap(engineRef.current.snapshot());
    }, 150);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(poll);
    };
  }, [screen]);

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      /* --- rebind capture mode --- */
      if (listening) {
        ev.preventDefault();
        if (ev.code === "Escape" || ev.key === "Escape") {
          setListening(null);
          return;
        }
        /* derive a stable code; some layouts/synthetic events send empty code */
        const code =
          ev.code ||
          (ev.key && ev.key.length === 1
            ? /^([a-zA-Z])$/.test(ev.key)
              ? "Key" + ev.key.toUpperCase()
              : /^([0-9])$/.test(ev.key)
                ? "Digit" + ev.key
                : ""
            : "");
        if (!code) return; /* ignore empty/unknown codes — keep listening */
        setBinds((prev) => {
          const next = { ...prev };
          for (const a of ACTION_ORDER) if (next[a] === code && a !== listening) next[a] = "";
          next[listening] = code;
          saveBinds(next);
          return next;
        });
        sfx.play("click");
        setListening(null);
        return;
      }
      if (settingsOpen) {
        if (ev.code === "Escape") setSettingsOpen(false);
        return;
      }
      if (screen !== "game") return;
      const eng = engineRef.current;
      if (!eng) return;

      const hit = (Object.keys(bindsRef.current) as Action[]).find(
        (a) => bindsRef.current[a] === ev.code
      );
      if (!hit) return;
      ev.preventDefault();

      switch (hit) {
        case "pause":
          eng.paused = !eng.paused;
          refresh();
          break;
        case "cancel":
          setBuildSel(null);
          setPowerSel(null);
          eng.selectedTowerId = null;
          eng.moveArmed = false;
          refresh();
          break;
        case "ranges":
          setShowRanges((r) => !r);
          sfx.play("click");
          break;
        case "upgrade": {
          const res = eng.upgradeSelected();
          if (!res.ok) flashToast(res.msg);
          refresh();
          break;
        }
        case "sell": {
          const res = eng.sellSelected();
          if (!res.ok) flashToast(res.msg);
          refresh();
          break;
        }
        case "move": {
          const res = eng.beginMove();
          if (!res.ok) flashToast(res.msg);
          refresh();
          break;
        }
        default: {
          /* tower slots 1-8 */
          const m = /^slot([1-8])$/.exec(hit);
          if (m) {
            const idx = parseInt(m[1], 10) - 1;
            if (idx < TOWER_ORDER.length) {
              setPowerSel(null);
              setBuildSel(TOWER_ORDER[idx]);
            }
          }
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, refresh, listening, settingsOpen, flashToast]);

  /* ---------- canvas input ---------- */
  const toCanvas = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = ev.currentTarget;
    const rect = cv.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * W,
      y: ((ev.clientY - rect.top) / rect.height) * H,
    };
  };

  const onMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toCanvas(ev);
    uiRef.current.mouse = { x, y };
    uiRef.current.cell = {
      cx: Math.floor(x / CELL),
      cy: Math.floor(y / CELL),
    };
  };

  const onLeave = () => {
    uiRef.current.cell = null;
    uiRef.current.mouse = null;
  };

  const onClick = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const eng = engineRef.current;
    if (!eng) return;
    const { x, y } = toCanvas(ev);
    const cell = { cx: Math.floor(x / CELL), cy: Math.floor(y / CELL) };

    /* power targeting */
    if (powerSel) {
      const res = eng.usePower(powerSel, x, y);
      if (!res.ok) flashToast(res.msg);
      setPowerSel(null);
      refresh();
      return;
    }

    /* move tower — but left-clicking any tower always targets it instead */
    if (eng.moveArmed) {
      const clicked = eng.towerAt(cell.cx, cell.cy);
      if (clicked && clicked.tid === eng.selectedTowerId) {
        /* clicked itself: cancel move quietly */
        eng.moveArmed = false;
        refresh();
        return;
      }
      if (clicked) {
        /* swap selection to the clicked tower */
        eng.moveArmed = false;
        eng.selectAt(cell);
        refresh();
        return;
      }
      const res = eng.moveSelected(cell);
      if (!res.ok) flashToast(res.msg);
      refresh();
      return;
    }

    /* build — but left-clicking an existing tower always targets it */
    if (buildSel) {
      const clicked = eng.towerAt(cell.cx, cell.cy);
      if (clicked) {
        eng.selectAt(cell);
        setBuildSel(null);
        refresh();
        return;
      }
      const res = eng.build(buildSel, cell);
      if (!res.ok) flashToast(res.msg);
      refresh();
      return;
    }

    /* select — any tower takes priority: left-clicking a tower while another
       is selected simply swaps the selection to the clicked tower */
    eng.selectAt(cell);
    refresh();
  };

  const onContext = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    ev.preventDefault();
    setBuildSel(null);
    setPowerSel(null);
    const eng = engineRef.current;
    if (eng) eng.selectedTowerId = null;
    refresh();
  };

  /* ---------- control actions ---------- */
  const startGame = (d: DoctrineId) => {
    sfx.init();
    // apply GRIDFORGE map if horde mode with a seed
    if (horde && seedInput.trim()) {
      const tier = hordeTier;
      const raw = seedInput.trim();
      const applyPayload = (payload: {
        mapName?: string;
        walk: string[];
        plots: string[];
        gates: { cx: number; cy: number }[];
        tier?: number;
      }) => {
        const fm: ForgeMap = {
          name: payload.mapName || "CUSTOM",
          path: [
            [-1, 8],
            [23, 8],
          ],
          pathCells: new Set<string>(payload.walk),
          walkCells: new Set<string>(payload.walk),
          buildPads: new Set<string>(payload.plots),
          gates: payload.gates.map((g) => ({
            x: g.cx * CELL + 20,
            y: g.cy * CELL + 20,
          })),
          moveMode: "flood",
          length: payload.walk.length,
          chokes: 0,
        };
        setForgeMap(fm.path, fm.pathCells, fm.walkCells, fm.buildPads, fm.name);
        setForgeMovement(fm.moveMode, fm.gates);
        GameEngine.hordeMode = true;
      };
      if (raw.startsWith("!json:")) {
        /* custom painted map from the /editor export */
        try {
          applyPayload(JSON.parse(raw.slice(6)));
        } catch {
          flashToast("Bad custom map JSON");
          resetForgeMap();
          setForgeMovement("road", [{ x: -30, y: BASE_POS.y }]);
          GameEngine.hordeMode = false;
        }
      } else if (raw.startsWith("map:")) {
        /* map saved in the project maps/ folder via SAVE TO PROJECT */
        fetch(`/api/maps?file=${encodeURIComponent(raw.slice(4))}`)
          .then((r) => r.json())
          .then((j) => {
            if (j.map) {
              applyPayload(j.map);
              rebuildPathGeometry();
              engineRef.current = new GameEngine(d);
              setDoctrine(d);
              setScreen("game");
              setTimeout(refresh, 0);
            } else {
              flashToast(`Map "${raw.slice(4)}" not found`);
            }
          })
          .catch(() => flashToast("Map load failed"));
        return; // async continuation above
      } else {
        const fm = forgeMap(raw, tier);
        setForgeMap(fm.path, fm.pathCells, fm.walkCells, fm.buildPads, fm.name);
        setForgeMovement(fm.moveMode, fm.gates);
        GameEngine.hordeMode = tier >= 2;
      }
    } else {
      resetForgeMap();
      setForgeMovement("road", [{ x: -30, y: BASE_POS.y }]);
      GameEngine.hordeMode = false;
    }
    rebuildPathGeometry();
    engineRef.current = new GameEngine(d);
    setDoctrine(d);
    setBuildSel(null);
    setPowerSel(null);
    setScreen("game");
    sfx.play("click");
    setTimeout(refresh, 0);
  };

  const retry = () => {
    if (doctrine) startGame(doctrine);
  };

  const backToMenu = () => {
    engineRef.current = null;
    setSnap(null);
    setScreen("menu");
  };

  const usePowerBtn = (id: PowerId) => {
    const eng = engineRef.current;
    if (!eng) return;
    const def = POWERS.find((p) => p.id === id)!;
    if (eng.cp < def.cp) {
      flashToast(`Need ${def.cp} CP`);
      return;
    }
    if (def.targeted) {
      setPowerSel((p) => (p === id ? null : id));
      setBuildSel(null);
    } else {
      const res = eng.usePower(id);
      if (!res.ok) flashToast(res.msg);
    }
    refresh();
  };

  const doBuildSelect = (kind: TowerKind) => {
    setPowerSel(null);
    setBuildSel((b) => (b === kind ? null : kind));
    sfx.play("click");
  };

  const setSpeed = (s: number) => {
    const eng = engineRef.current;
    if (eng) eng.speed = s;
    refresh();
  };

  const togglePause = () => {
    const eng = engineRef.current;
    if (eng) eng.paused = !eng.paused;
    refresh();
  };

  const toggleMute = () => {
    if (!muted) {
      /* button flips NOW; buses fade + whoosh plays, then silence */
      setMuted(true);
      sfx.powerDown(1.2);
    } else {
      setMuted(false);
      sfx.powerUp();
    }
  };

  const setVolume = (v: number) => {
    setMaster(v);
    sfx.setMaster(v);
  };

  const setSfxVolume = (v: number) => {
    setSfxVol(v);
    sfx.setSfx(v);
  };

  const setMusicVolume = (v: number) => {
    setMusicVol(v);
    sfx.setMusic(v);
  };

  const toggleRanges = () => {
    setShowRanges((r) => !r);
    sfx.play("click");
  };

  const [adminOpen, setAdminOpen] = useState(false);
  const [adminCredits, setAdminCredits] = useState(false);

  const toggleAdminCredits = () => {
    const on = !adminCredits;
    setAdminCredits(on);
    engineRef.current?.setAdminCredits(on);
    refresh();
    sfx.play("power");
  };

  /* ---------- derived ---------- */
  const eng = engineRef.current;
  const effectiveCost = (kind: TowerKind) =>
    eng ? eng.costOf(kind) : TOWERS[kind].cost;

  /* ================================================================ */

  const menuOverlay = (
    <div className="overlay">
      <div className="inner">
        <div className="ovTitle">NEON GRID</div>
        <div className="ovSub">cyberpunk tower defense // choose your doctrine</div>
        <div className="doctGrid">
          {Object.values(DOCTRINES).map((d) => (
            <div
              key={d.id}
              className={`doct ${doctrine === d.id ? "on" : ""}`}
              style={{ ["--dcol" as string]: d.color }}
              onClick={() => {
                setDoctrine(d.id as DoctrineId);
                sfx.init();
                sfx.play("click");
              }}
            >
              <div className="dname">{d.name}</div>
              <div className="dtag">{d.tag}</div>
              <ul>
                {d.perks.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="howto">
          {horde ? (
            <>
              <b>HORDE PROTOCOL // GRIDFORGE</b> — a seeded horde map: massive
              waves, wide lanes, kill-zones at every choke. Seed decides the
              map — same seed, same map, every time. Enter a seed or leave
              blank for the classic grid.
            </>
          ) : (
            <>
              Hostiles stream from the <b>west gate</b> to your <b>HQ</b>. Build
              towers on the grid to shred them. <i>Credits</i> come from kills
              and wave bonuses.{" "}
              <span className="g">Power</span> is generated by reactors — every
              armed tower drains it. Earn <i>CP</i> over time and spend it on{" "}
              <span className="g">general powers</span> (airstrike, EMP,
              overcharge). Click a tower to <b>upgrade</b> (3 levels) or{" "}
              <b>sell</b>. Railguns pierce in a line; flame vents and EMP nodes
              control zones; the <b>Command Uplink</b> buffs the fire rate of
              every tower in its radius. Watch for <i>flying drones</i> — only
              anti-air weapons touch them. 20 waves, two bosses, then overtime.
              Hotkeys: <b>1-8</b> towers, <b>SPACE</b> pause, <b>ESC</b> cancel.
            </>
          )}
        </div>
        <div className="forgeRow">
          <button
            className={`btn forgeToggle ${horde ? "on" : ""}`}
            onClick={() => setHorde((h) => !h)}
          >
            {horde ? "◉ HORDE PROTOCOL: ON" : "○ HORDE PROTOCOL: OFF"}
          </button>
          <input
            className="seedInput"
            placeholder="map seed (any text)"
            value={seedInput}
            onChange={(e) => setSeedInput(e.target.value)}
            disabled={!horde}
            maxLength={24}
          />
          <button
            className="btn"
            disabled={!horde}
            onClick={() => {
              const s = Math.random().toString(36).slice(2, 8).toUpperCase();
              setSeedInput(s);
              sfx.play("click");
            }}
          >
            [ RANDOM ]
          </button>
          <button
            className="btn"
            disabled={!horde}
            onClick={() => {
              setMapsOpen((o) => !o);
              sfx.play("click");
            }}
          >
            [ MAPS ]
          </button>
        </div>
        {horde && mapsOpen && (
          <div className="forgeRow" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
            <div className="tierLabel" style={{ marginBottom: 2 }}>
              SAVED MAPS{projectMaps.length ? ` (${projectMaps.length})` : " — none yet"}:
            </div>
            {projectMaps.length === 0 ? (
              <div className="tierLabel" style={{ color: "#3aff8e" }}>
                No saved maps yet — open the MAP CREATOR below, paint one, then SAVE TO PROJECT.
              </div>
            ) : (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {projectMaps.map((f) => (
                  <button
                    key={f}
                    className={`btn tierBtn ${seedInput === `map:${f}` ? "on" : ""}`}
                    onClick={() => pickProjectMap(f)}
                  >
                    {f.replace(/\.json$/, "")}
                  </button>
                ))}
              </div>
            )}
            <div style={{ fontSize: 10, color: "#6d78a8" }}>
              Selected: <b style={{ color: "#00f0ff" }}>{seedInput || "— (seeded map)"}</b>
            </div>
          </div>
        )}
        {horde && (
          <div className="forgeRow">
            <span className="tierLabel">MAP TIER:</span>
            {([1, 2, 3] as const).map((t) => (
              <button
                key={t}
                className={`btn tierBtn ${hordeTier === t ? "on" : ""}`}
                onClick={() => {
                  setHordeTier(t);
                  sfx.play("click");
                }}
              >
                {t === 1
                  ? "1 // ROAD"
                  : t === 2
                    ? "2 // OPEN FIELD"
                    : "3 // 3-GATE SIEGE"}
              </button>
            ))}
          </div>
        )}
        <div className="centerRow">
          <button
            className="btn"
            onClick={() => {
              sfx.play("click");
              window.location.href = "/editor";
            }}
          >
            [ MAP CREATOR ]
          </button>
          <button
            className="btn solid"
            disabled={!doctrine}
            onClick={() => doctrine && startGame(doctrine)}
          >
            [ JACK IN ]
          </button>
        </div>
      </div>
    </div>
  );

  const gameOverOverlay = snap && (
    <div className="overlay">
      <div className="inner">
        <div className="ovTitle end">FLATLINE</div>
        <div className="ovSub">HQ destroyed // grid offline</div>
        <div className="statRow">
          <div className="st">
            <div className="v">{snap.waveNum}</div>
            <div className="k">waves survived</div>
          </div>
          <div className="st">
            <div className="v">{snap.kills}</div>
            <div className="k">hostiles down</div>
          </div>
          <div className="st">
            <div className="v">${snap.credits}</div>
            <div className="k">credits left</div>
          </div>
        </div>
        <div className="centerRow">
          <button className="btn solid" onClick={retry}>
            [ REBOOT RUN ]
          </button>
          <button className="btn" onClick={backToMenu}>
            [ NEW DOCTRINE ]
          </button>
        </div>
      </div>
    </div>
  );

  const victoryOverlay = snap && (
    <div className="overlay">
      <div className="inner">
        <div className="ovTitle win">GRID SECURED</div>
        <div className="ovSub">all 20 waves purged // sector clean</div>
        <div className="statRow">
          <div className="st">
            <div className="v">{snap.waveNum}</div>
            <div className="k">waves cleared</div>
          </div>
          <div className="st">
            <div className="v">{snap.kills}</div>
            <div className="k">hostiles down</div>
          </div>
          <div className="st">
            <div className="v">{snap.hp}/{snap.hpMax}</div>
            <div className="k">HQ integrity</div>
          </div>
        </div>
        <div className="centerRow">
          <button
            className="btn solid"
            onClick={() => {
              eng?.continueEndless();
              refresh();
            }}
          >
            [ OVERTIME: ENDLESS ]
          </button>
          <button className="btn" onClick={retry}>
            [ REBOOT RUN ]
          </button>
          <button className="btn" onClick={backToMenu}>
            [ NEW DOCTRINE ]
          </button>
        </div>
      </div>
    </div>
  );

  const pausedOverlay = snap?.paused && snap.status === "playing" && (
    <div className="overlay">
      <div className="inner">
        <div className="ovTitle">PAUSED</div>
        <div className="ovSub">systems idle</div>
        <div className="centerRow">
          <button className="btn solid" onClick={togglePause}>
            [ RESUME ]
          </button>
        </div>
      </div>
    </div>
  );

  const adminPanel = (
    <div
      style={{
        position: "absolute",
        top: 46,
        right: 12,
        zIndex: 30,
        width: 230,
        background: "rgba(8,10,22,0.96)",
        border: "1px solid var(--yellow)",
        boxShadow: "0 0 18px rgba(255,233,74,0.25)",
        padding: "12px 14px",
        fontSize: 11,
        letterSpacing: 1,
      }}
    >
      <div
        style={{
          fontFamily: "Orbitron, monospace",
          fontWeight: 700,
          fontSize: 12,
          color: "var(--yellow)",
          letterSpacing: 2,
          marginBottom: 10,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        ADMIN PANEL
        <button
          style={{
            background: "none",
            border: "none",
            color: "var(--dim)",
            cursor: "pointer",
            fontSize: 14,
            lineHeight: 1,
          }}
          onClick={() => setAdminOpen(false)}
          title="Close admin panel"
        >
          ×
        </button>
      </div>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          cursor: "pointer",
          padding: "6px 0",
          color: adminCredits ? "var(--green)" : "var(--dim)",
        }}
      >
        <input
          type="checkbox"
          checked={adminCredits}
          onChange={toggleAdminCredits}
          style={{ accentColor: "#ffe94a" }}
        />
        INFINITE CREDITS {adminCredits ? "ON" : "OFF"}
      </label>
      <div style={{ marginTop: 6, fontSize: 9, color: "var(--dim)", letterSpacing: 1 }}>
        BUILDS &amp; UPGRADES FREE WHILE ON
      </div>
    </div>
  );

  const settingsOverlay = (
    <div className="overlay" onClick={() => setSettingsOpen(false)}>
      <div className="settingsPanel" onClick={(e) => e.stopPropagation()}>
        <div className="ovTitle" style={{ fontSize: 26, marginBottom: 14 }}>
          SYSTEM CONFIG
        </div>
        <div className="settingsTabs">
          <button
            className={settingsTab === "sound" ? "on" : ""}
            onClick={() => setSettingsTab("sound")}
          >
            SOUND
          </button>
          <button
            className={settingsTab === "keys" ? "on" : ""}
            onClick={() => setSettingsTab("keys")}
          >
            KEYBINDS
          </button>
        </div>

        {settingsTab === "sound" && (
          <div>
            <div className="volRow">
              <span>MASTER VOLUME</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(master * 100)}
                onChange={(e) => setVolume(Number(e.target.value) / 100)}
              />
              <span className="val">{Math.round(master * 100)}%</span>
            </div>
            <div className="volRow">
              <span>SFX VOLUME</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(sfxVol * 100)}
                onChange={(e) => setSfxVolume(Number(e.target.value) / 100)}
              />
              <span className="val">{Math.round(sfxVol * 100)}%</span>
            </div>
            <div className="volRow">
              <span>MUSIC VOLUME</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(musicVol * 100)}
                onChange={(e) => setMusicVolume(Number(e.target.value) / 100)}
              />
              <span className="val">{Math.round(musicVol * 100)}%</span>
            </div>
            <div className="settingsHint">
              MASTER CONTROLS EVERYTHING — SFX IS TURRETS / BUILDS / KILLS — MUSIC IS THE
              NEON AMBIENT LOOP
            </div>
          </div>
        )}

        {settingsTab === "keys" && (
          <div>
            {ACTION_ORDER.map((a) => {
              const conflicts =
                binds[a] !== "" &&
                ACTION_ORDER.some((b) => b !== a && binds[b] === binds[a]);
              return (
                <div className="bindRow" key={a}>
                  <div className="act">
                    {ACTION_LABELS[a]}
                    {conflicts && <small>CONFLICT</small>}
                  </div>
                  <button
                    className={`bindKey ${listening === a ? "listening" : ""} ${conflicts ? "conflict" : ""}`}
                    onClick={() => setListening(a)}
                  >
                    {listening === a ? "PRESS A KEY..." : codeLabel(binds[a])}
                  </button>
                </div>
              );
            })}
            <div className="settingsHint">
              CLICK A KEY TO REBIND — PRESS THE NEW KEY — ESC CANCELS
              <br />
              STORED IN YOUR BROWSER. CONFLICTS ARE HIGHLIGHTED RED.
            </div>
            <div className="centerRow" style={{ marginTop: 12 }}>
              <button
                className="btn warn"
                onClick={() => {
                  setBinds({ ...DEFAULT_BINDS });
                  saveBinds({ ...DEFAULT_BINDS });
                  sfx.play("click");
                }}
              >
                [ RESET TO DEFAULTS ]
              </button>
            </div>
          </div>
        )}

        <div className="centerRow" style={{ marginTop: 18 }}>
          <button className="btn solid" onClick={() => setSettingsOpen(false)}>
            [ CLOSE ]
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="shell">
      {/* ============ top bar ============ */}
      <div className="topbar">
        <div className="logo">
          NEON<em>GRID</em>
          <span className="sub">CYBERPUNK TOWER DEFENSE</span>
        </div>
        <div className="sys">
          <div className="chip credits">
            <span className="k">Credits</span>
            <span className="v">${snap ? snap.credits : "—"}</span>
          </div>
          <div className="chip power">
            <span className="k">Power</span>
            <span className={`v ${snap?.power.low ? "low" : ""}`}>
              {snap ? `${snap.power.used}/${snap.power.cap}` : "—"}
            </span>
            {!!snap?.power.links && (
              <span className="v gridlink" title="Reactor grid links">
                ⌁{snap.power.links}
              </span>
            )}
          </div>
          <div className="chip reactors" title="Fusion reactors on the grid">
            <span className="k">Reactors</span>
            <span className="v">{snap ? `☢ ${snap.reactors}` : "—"}</span>
          </div>
          <div className="chip hp">
            <span className="k">HQ Integrity</span>
            <span className="v">
              {snap ? `${snap.hp}/${snap.hpMax}` : "—"}
            </span>
          </div>
          <div className="chip wave">
            <span className="k">Wave</span>
            <span className="v">
              {snap ? snap.waveNum : 0}
              <small>/{snap && !snap.endless ? snap.waveTotal : "∞"}</small>
            </span>
          </div>
          <div className="chip cp">
            <span className="k">Command Pts</span>
            <span className="v">
              {snap ? `${snap.cp}/${snap.cpMax}` : "—"}
            </span>
          </div>
          <div className="speedbox">
            {[1, 2, 3].map((s) => (
              <button
                key={s}
                className="btn"
                style={
                  snap && snap.speed === s
                    ? { background: "rgba(0,240,255,0.18)" }
                    : undefined
                }
                onClick={() => setSpeed(s)}
              >
                {s}x
              </button>
            ))}
            <button className="btn" onClick={togglePause}>
              {snap?.paused ? "RESUME" : "PAUSE"}
            </button>
            <button className="btn mg" onClick={toggleMute}>
              {muted ? "SOUND OFF" : "SOUND ON"}
            </button>
            <button
              className="btn"
              style={
                showRanges ? { background: "rgba(0,240,255,0.18)" } : undefined
              }
              onClick={toggleRanges}
              title="Show range circles for all towers"
            >
              {showRanges ? "RANGES ON" : "RANGES OFF"}
            </button>
            <button
              className="gearBtn"
              onClick={() => {
                sfx.init();
                setAdminOpen((o) => !o);
              }}
              title="Admin panel"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M13 2 L5 14 L11 14 L9 22 L19 9 L13 9 Z" />
              </svg>
            </button>
            <button
              className="gearBtn"
              onClick={() => {
                sfx.init();
                setSettingsOpen(true);
              }}
              title="Settings"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* ============ main ============ */}
      <div className="main">
        <div className="arena">
          <div className="canvasWrap crt">
            <canvas
              ref={canvasRef}
              onPointerMove={onMove}
              onPointerLeave={onLeave}
              onPointerDown={onClick}
              onContextMenu={onContext}
            />
            {/* boss bar */}
            {snap?.boss && (
              <div
                style={{
                  position: "absolute",
                  top: 10,
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: "60%",
                  textAlign: "center",
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    letterSpacing: 3,
                    color: "#ff4a5e",
                    textShadow: "0 0 8px rgba(255,74,94,0.8)",
                  }}
                >
                  {snap.boss.name}
                </div>
                <div
                  style={{
                    height: 8,
                    border: "1px solid rgba(255,74,94,0.6)",
                    background: "rgba(5,6,14,0.7)",
                    marginTop: 3,
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${(snap.boss.hp / snap.boss.maxHp) * 100}%`,
                      background: "linear-gradient(90deg,#ff4a5e,#ff9a3d)",
                      transition: "width 0.15s",
                    }}
                  />
                </div>
              </div>
            )}
            {/* toast */}
            {toast && (
              <div
                key={toast.id}
                style={{
                  position: "absolute",
                  bottom: 14,
                  left: "50%",
                  transform: "translateX(-50%)",
                  padding: "6px 14px",
                  background: "rgba(255,74,94,0.15)",
                  border: "1px solid rgba(255,74,94,0.6)",
                  color: "#ff4a5e",
                  fontSize: 12,
                  letterSpacing: 1,
                  pointerEvents: "none",
                }}
              >
                {toast.text}
              </div>
            )}
            {/* low power warning */}
            {snap?.power.low && (
              <div
                style={{
                  position: "absolute",
                  top: 10,
                  left: 12,
                  color: "#ff4a5e",
                  fontSize: 11,
                  letterSpacing: 2,
                  pointerEvents: "none",
                  animation: "blink 0.8s steps(2) infinite",
                }}
              >
                !! POWER SHORTAGE — FIRE RATE HALVED !!
              </div>
            )}
            {/* overcharge timer */}
            {snap && snap.ocT > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: 10,
                  right: 12,
                  color: "#ffe94a",
                  fontSize: 11,
                  letterSpacing: 2,
                  pointerEvents: "none",
                }}
              >
                OVERCHARGE {snap.ocT.toFixed(1)}s
              </div>
            )}
            {screen === "menu" && menuOverlay}
            {screen === "game" && snap?.status === "over" && gameOverOverlay}
            {screen === "game" && snap?.status === "victory" && victoryOverlay}
            {screen === "game" && pausedOverlay}
            {settingsOpen && settingsOverlay}
            {adminOpen && screen === "game" && adminPanel}
          </div>

          {/* ============ underbar ============ */}
          <div className="underbar">
            <div className="powerbar">
              {POWERS.map((p) => {
                const disabled = !snap || snap.cp < p.cp;
                return (
                  <button
                    key={p.id}
                    className={`pbtn ${powerSel === p.id ? "armed" : ""}`}
                    disabled={disabled}
                    onClick={() => usePowerBtn(p.id)}
                    title={p.desc}
                  >
                    <PowerIcon id={p.id} />
                    <span className="pname">{p.name}</span>
                    <span className="pcost">{p.cp} CP</span>
                  </button>
                );
              })}
            </div>
            <div className="wavebox">
              <div className="nextwave">
                <b>NEXT&gt;</b>{" "}
                {snap?.nextWave.map((g, i) => (
                  <span key={i}>
                    <span className="cnt">{g.count}×</span>{" "}
                    <span style={{ color: g.color }}>
                      {g.name}
                      {g.flying ? " (air)" : ""}
                      {g.boss ? " !!" : ""}
                    </span>
                    {i < (snap?.nextWave.length || 1) - 1 ? ", " : ""}
                  </span>
                ))}
              </div>
              {snap && snap.phase !== "combat" && (
                <button className="btn mg" onClick={() => {
                  engineRef.current?.callWave();
                  refresh();
                }}>
                  {snap.phase === "prep"
                    ? `[ LAUNCH WAVE 1 ]`
                    : `[ CALL WAVE ${snap.waveNum + 1} — ${Math.ceil(snap.intermissionT)}s ]`}
                </button>
              )}
              {snap && snap.phase === "combat" && (
                <span
                  style={{
                    fontSize: 11,
                    color: "#ff2bd6",
                    letterSpacing: 2,
                    alignSelf: "center",
                  }}
                >
                  WAVE {snap.waveNum} ACTIVE — {snap.enemiesAlive} HOSTILES
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ============ sidebar ============ */}
        <div className="sidebar">
          <div className="panel arsenalWrap">
            <h3>Arsenal</h3>
            <div className="arsenal">
              {TOWER_ORDER.map((kind, i) => {
                const def = TOWERS[kind];
                const cost = effectiveCost(kind);
                const affordable = !snap || snap.credits >= cost;
                return (
                  <div
                    key={kind}
                    className={`tcard ${buildSel === kind ? "sel" : ""} ${affordable ? "" : "off"}`}
                    style={{ ["--tcol" as string]: def.color }}
                    onClick={() => doBuildSelect(kind)}
                    onMouseEnter={() => setHoverTower(kind)}
                    onMouseLeave={() => setHoverTower((h) => (h === kind ? null : h))}
                  >
                    <div className="ticon" style={{ color: def.color }}>
                      <TowerIcon kind={kind} color={def.color} />
                    </div>
                    <div className="tinfo">
                      <div className="tname">{def.name}</div>
                      <div className="tmeta">
                        <span className="cost">${cost}</span>
                        {def.powerDraw > 0 && (
                          <span className="pw"> / {def.powerDraw}PW</span>
                        )}
                      </div>
                    </div>
                    <span className="hotkey">{i + 1}</span>
                  </div>
                );
              })}
            </div>
            <div className="tdetail">
              {(() => {
                const k = hoverTower || buildSel;
                if (!k) return <i>hover a tower for details…</i>;
                const d = TOWERS[k];
                return (
                  <>
                    <b>{d.name}</b> — {d.desc}
                  </>
                );
              })()}
            </div>
          </div>

          <div className="panel">
            <h3>Unit Control</h3>
            {snap?.selected ? (
              <>
                <div className="selhead">
                  <span className="nm">{snap.selected.name}</span>
                  <span className="lvl">MK{snap.selected.level}</span>
                </div>
                <div className="selstats">
                  <span>
                    DMG <b>{snap.selected.dmg}</b>
                  </span>
                  <span>
                    RATE <b>{snap.selected.rate || "—"}s</b>
                  </span>
                  <span>
                    RANGE <b>{snap.selected.range}</b>
                  </span>
                  <span>
                    PWR <b>{snap.selected.powerDraw}</b>
                  </span>
                  <span>
                    KILLS <b>{snap.selected.kills}</b>
                  </span>
                  <span>
                    DEALT <b>{snap.selected.dealt}</b>
                  </span>
                </div>
                <div className="selbtns">
                  {snap.selected.upgradeCost != null ? (
                    <button
                      className="btn"
                      disabled={snap.credits < snap.selected.upgradeCost}
                      onClick={() => {
                        engineRef.current?.upgradeSelected();
                        refresh();
                      }}
                    >
                      UPGRADE ${snap.selected.upgradeCost}
                    </button>
                  ) : (
                    <button className="btn" disabled>
                      MAX LEVEL
                    </button>
                  )}
                  <button
                    className="btn warn"
                    onClick={() => {
                      engineRef.current?.sellSelected();
                      refresh();
                    }}
                  >
                    SELL ${snap.selected.sellValue}
                  </button>
                </div>
                <div className="tmode">
                  {(["first", "strong", "last"] as const).map((m) => (
                    <button
                      key={m}
                      className={snap.selected?.targetMode === m ? "on" : ""}
                      onClick={() => {
                        engineRef.current?.setTargetMode(m);
                        refresh();
                      }}
                    >
                      {m === "first" ? "FIRST" : m === "strong" ? "STRONG" : "LAST"}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 11, color: "#6d78a8" }}>
                {buildSel
                  ? "Click a free grid cell to deploy. Click an existing tower to inspect it."
                  : "Select a tower from the arsenal, then click the grid. Or click any deployed tower to upgrade / retarget it."}
              </div>
            )}
          </div>

          <div className="panel">
            <h3>Net Feed</h3>
            <div className="log">
              {snap?.log.map((l) => (
                <div key={l.id} className={l.cls}>
                  &gt; {l.msg}
                </div>
              ))}
              {!snap?.log.length && <div>&gt; listening...</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
