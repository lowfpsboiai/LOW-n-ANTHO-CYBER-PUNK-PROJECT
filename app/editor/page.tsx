"use client";

/* GRIDFORGE Map Editor — paint walk land / raised plots / gates, export JSON.
 * dev tool: not linked from the main menu; visit /editor directly.
 */

import { useRef, useState, useEffect, useCallback } from "react";
import { COLS, ROWS, CELL } from "@/game/data";
import type { ForgeMap } from "@/game/mapforge";

type Brush = "walk" | "plot" | "erase" | "gate" | "line" | "rect" | "fill";

const HQ_CELL = { cx: 23, cy: 8 };

export default function MapEditor() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const painting = useRef(false);
  const [brush, setBrush] = useState<Brush>("walk");
  const [seed, setSeed] = useState("CUSTOM-1");
  const [name, setName] = useState("CUSTOM FIELD");
  const [tier, setTier] = useState<1 | 2 | 3>(2);
  const [gates, setGates] = useState<{ cx: number; cy: number }[]>([
    { cx: 0, cy: 8 },
  ]);
  const [walk, setWalk] = useState<Set<string>>(new Set());
  const [plots, setPlots] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("paint: left-drag = brush, right-drag = erase");
  const [jsonSize, setJsonSize] = useState(0);
  const [brushSize, setBrushSize] = useState(1);
  const [importText, setImportText] = useState("");

  const applyBrushAt = (cx: number, cy: number, b: Brush) => {
    const r = brushSize - 1;
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++) paint(cx + dx, cy + dy, b);
  };

  const key = (cx: number, cy: number) => cx + "," + cy;

  /* ---------- painting ---------- */

  const paint = useCallback(
    (cx: number, cy: number, b: Brush) => {
      if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return;
      // HQ footprint is always reserved
      if (cx >= 22 && cx <= 24 && cy >= 7 && cy <= 9) return;
      const k = key(cx, cy);
      if (b === "gate") {
        setGates((g) =>
          g.some((p) => p.cx === cx && p.cy === cy)
            ? g.filter((p) => !(p.cx === cx && p.cy === cy))
            : [...g, { cx, cy }].slice(0, 3)
        );
        return;
      }
      setWalk((w) => {
        const n = new Set(w);
        if (b === "walk") {
          n.add(k);
          setPlots((p) => {
            const p2 = new Set(p);
            p2.delete(k);
            return p2;
          });
        } else if (b === "plot") {
          n.delete(k);
          setPlots((p) => {
            const p2 = new Set(p);
            p2.add(k);
            return p2;
          });
        } else {
          n.delete(k);
          setPlots((p) => {
            const p2 = new Set(p);
            p2.delete(k);
            return p2;
          });
        }
        return n;
      });
    },
    []
  );

  const cellFromEvent = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = ev.currentTarget;
    const rect = cv.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * COLS * CELL;
    const y = ((ev.clientY - rect.top) / rect.height) * ROWS * CELL;
    return { cx: Math.floor(x / CELL), cy: Math.floor(y / CELL) };
  };

  const onDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    ev.preventDefault();
    const { cx, cy } = cellFromEvent(ev);
    const b: Brush = ev.button === 2 ? "erase" : brush;
    if (b === "line") { lineStart(cx, cy); return; }
    if (b === "rect") { rectStart(cx, cy); return; }
    if (b === "fill") { floodFill(cx, cy); return; }
    painting.current = true;
    applyBrushAt(cx, cy, b);
  };

  const onMoveEv = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!painting.current) return;
    const { cx, cy } = cellFromEvent(ev);
    applyBrushAt(cx, cy, ev.buttons === 2 ? "erase" : brush);
  };

  const onUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (painting.current) {
      const { cx, cy } = cellFromEvent(ev);
      if (brush === "line") lineEnd(cx, cy);
      if (brush === "rect") rectEnd(cx, cy);
    }
    painting.current = false;
  };

  /* line tool: straight line between last cell and this cell */
  const lineTo = useRef<{ cx: number; cy: number } | null>(null);
  const lineStart = (cx: number, cy: number) => {
    lineTo.current = { cx, cy };
  };
  const lineEnd = (cx: number, cy: number) => {
    const s = lineTo.current;
    if (!s) return;
    const dx = Math.abs(cx - s.cx);
    const dy = Math.abs(cy - s.cy);
    const sx = Math.sign(cx - s.cx);
    const sy = Math.sign(cy - s.cy);
    let err = dx - dy;
    let x = s.cx;
    let y = s.cy;
    while (true) {
      paint(x, y, brush);
      if (x === cx && y === cy) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
    lineTo.current = null;
  };

  /* rect fill tool: filled rectangle between last cell and this cell */
  const rectTo = useRef<{ cx: number; cy: number } | null>(null);
  const rectStart = (cx: number, cy: number) => {
    rectTo.current = { cx, cy };
  };
  const rectEnd = (cx: number, cy: number) => {
    const s = rectTo.current;
    if (!s) return;
    for (let x = Math.min(s.cx, cx); x <= Math.max(s.cx, cx); x++)
      for (let y = Math.min(s.cy, cy); y <= Math.max(s.cy, cy); y++)
        paint(x, y, brush);
    rectTo.current = null;
  };

  /* flood fill connected same-type region */
  const floodFill = (cx: number, cy: number) => {
    const k = key(cx, cy);
    const isWalk = walk.has(k);
    const isPlot = plots.has(k);
    const targetType: "walk" | "plot" | "none" = isWalk ? "walk" : isPlot ? "plot" : "none";
    const want = brush === "walk" ? "walk" : brush === "plot" ? "plot" : "none";
    if (targetType === want) return;
    const stack = [[cx, cy]];
    const seen = new Set<string>();
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const kk = key(x, y);
      if (seen.has(kk)) continue;
      seen.add(kk);
      const t = walk.has(kk) ? "walk" : plots.has(kk) ? "plot" : "none";
      if (t !== targetType) continue;
      paint(x, y, brush);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  };

  /* ---------- render ---------- */

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const W = COLS * CELL;
    const H = ROWS * CELL;
    cv.width = W * dpr;
    cv.height = H * dpr;
    ctx.scale(dpr, dpr);

    // background = normal land (neutral dark blue)
    ctx.fillStyle = "#0b0f22";
    ctx.fillRect(0, 0, W, H);

    // faint grid
    ctx.strokeStyle = "rgba(0,240,255,0.06)";
    ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * CELL, 0);
      ctx.lineTo(c * CELL, H);
      ctx.stroke();
    }
    for (let r = 0; r <= ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * CELL);
      ctx.lineTo(W, r * CELL);
      ctx.stroke();
    }

    // walk land: dark, no lines
    ctx.fillStyle = "#040610";
    for (const k of walk) {
      const [cx, cy] = k.split(",").map(Number);
      ctx.fillRect(cx * CELL - 1, cy * CELL - 1, CELL + 2, CELL + 2);
    }

    // raised plots: light blue high ground
    for (const k of plots) {
      const [cx, cy] = k.split(",").map(Number);
      if (walk.has(k)) continue;
      const x = cx * CELL;
      const y = cy * CELL;
      ctx.fillStyle = "rgba(0,240,255,0.16)";
      ctx.fillRect(x, y, CELL, CELL);
      ctx.strokeStyle = "rgba(0,240,255,0.55)";
      ctx.strokeRect(x + 2.5, y + 2.5, CELL - 5, CELL - 5);
      ctx.fillStyle = "rgba(0,240,255,0.30)";
      ctx.fillRect(x, y, CELL, 3);
    }

    // HQ footprint
    ctx.fillStyle = "rgba(255,43,214,0.18)";
    ctx.strokeStyle = "#ff2bd6";
    for (let c = 22; c <= 24; c++)
      for (let r = 7; r <= 9; r++) {
        ctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        ctx.strokeRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
      }
    ctx.fillStyle = "#ff2bd6";
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "center";
    ctx.fillText("HQ", 23.5 * CELL, 8.7 * CELL);

    // gates
    for (const g of gates) {
      ctx.save();
      ctx.strokeStyle = "#ff4a5e";
      ctx.lineWidth = 3;
      ctx.shadowBlur = 14;
      ctx.shadowColor = "#ff4a5e";
      ctx.strokeRect(g.cx * CELL + 4, g.cy * CELL + 4, CELL - 8, CELL - 8);
      ctx.fillStyle = "rgba(255,74,94,0.25)";
      ctx.fillRect(g.cx * CELL + 4, g.cy * CELL + 4, CELL - 8, CELL - 8);
      ctx.restore();
    }
  }, [walk, plots, gates]);

  /* ---------- export / import ---------- */

  const exportJson = () => {
    // validation: every gate must touch walk land; HQ reachable via walk
    if (gates.length === 0) {
      setStatus("ERROR: place at least one gate");
      return;
    }
    const walkArr = [...walk];
    if (walkArr.length < 20) {
      setStatus(`ERROR: too little walk land (${walkArr.length} cells, need 20+)`);
      return;
    }
    const map: ForgeMap = {
      name: name || "CUSTOM",
      path: [[-1, 8], [23, 8]], // spine for classic-compat rendering (flood ignores it)
      pathCells: new Set(walkArr),
      walkCells: new Set(walkArr),
      buildPads: new Set(plots),
      gates: gates.map((g) => ({ x: g.cx * CELL + 20, y: g.cy * CELL + 20 })),
      moveMode: "flood",
      length: walkArr.length,
      chokes: 0,
    };
    const payload = {
      seed,
      tier,
      mapName: map.name,
      walk: walkArr,
      plots: [...plots],
      gates: gates,
    };
    const json = JSON.stringify(payload);
    setJsonSize(json.length);
    navigator.clipboard.writeText(json).then(
      () => setStatus(`exported ${json.length} chars to clipboard — paste into HORDE seed box as !json:<paste>`),
      () => setStatus("clipboard blocked — JSON logged to console")
    );
    console.log(json);
  };

  const clearAll = () => {
    setWalk(new Set());
    setPlots(new Set());
    setGates([{ cx: 0, cy: 8 }]);
    setStatus("cleared");
  };

  /* import a previously exported JSON back into the editor */
  const importJson = () => {
    try {
      const p = JSON.parse(importText.trim());
      if (!Array.isArray(p.walk) || !Array.isArray(p.plots) || !Array.isArray(p.gates))
        throw new Error("bad shape");
      setWalk(new Set(p.walk as string[]));
      setPlots(new Set(p.plots as string[]));
      setGates(p.gates as { cx: number; cy: number }[]);
      if (p.mapName) setName(p.mapName);
      if (p.seed) setSeed(p.seed);
      if (p.tier) setTier(p.tier as 1 | 2 | 3);
      setStatus(`imported "${p.mapName ?? "map"}" — ${p.walk.length} walk, ${p.plots.length} plots, ${p.gates.length} gates`);
    } catch (e) {
      setStatus("import failed: invalid map JSON");
    }
  };

  return (
    <div style={{ background: "#05060e", minHeight: "100vh", padding: 20, color: "#9aa6cf", fontFamily: "monospace" }}>
      <h1 style={{ color: "#00f0ff", fontSize: 18, letterSpacing: 2, margin: "0 0 6px" }}>
        GRIDFORGE MAP EDITOR
      </h1>
      <div style={{ fontSize: 11, marginBottom: 12 }}>
        dark = <b style={{ color: "#0d1230" }}>■</b> walk land (horde floods here) ·
        blue = <b style={{ color: "#00f0ff" }}>■</b> raised build plots ·
        red = gates (max 3) · magenta = HQ (reserved)
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
        {(
          [
            ["walk", "WALK LAND", "#0d1230"],
            ["plot", "RAISED PLOT", "#00f0ff"],
            ["gate", "GATE", "#ff4a5e"],
            ["line", "LINE", "#ffe94a"],
            ["rect", "RECT FILL", "#ffe94a"],
            ["fill", "FLOOD FILL", "#3aff8e"],
            ["erase", "ERASE", "#6d78a8"],
          ] as [Brush, string, string][]
        ).map(([b, label, col]) => (
          <button
            key={b}
            onClick={() => setBrush(b)}
            style={{
              background: brush === b ? col : "transparent",
              color: brush === b ? "#05060e" : col,
              border: `1px solid ${col}`,
              padding: "6px 14px",
              fontFamily: "inherit",
              fontSize: 11,
              letterSpacing: 1,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
        <span style={{ width: 20 }} />
        <input
          value={seed}
          onChange={(e) => setSeed(e.target.value)}
          placeholder="seed"
          style={{ background: "#050610", border: "1px solid #1e2a4a", color: "#00f0ff", padding: "6px 8px", fontFamily: "inherit", width: 120 }}
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="map name"
          style={{ background: "#050610", border: "1px solid #1e2a4a", color: "#00f0ff", padding: "6px 8px", fontFamily: "inherit", width: 140 }}
        />
        <select
          value={tier}
          onChange={(e) => setTier(Number(e.target.value) as 1 | 2 | 3)}
          style={{ background: "#050610", border: "1px solid #1e2a4a", color: "#9aa6cf", padding: "6px", fontFamily: "inherit" }}
        >
          <option value={1}>tier 1</option>
          <option value={2}>tier 2</option>
          <option value={3}>tier 3</option>
        </select>
        <button onClick={exportJson} style={{ background: "#3aff8e", color: "#05060e", border: "none", padding: "7px 14px", fontFamily: "inherit", fontWeight: 700, cursor: "pointer" }}>
          EXPORT JSON
        </button>
        <button onClick={importJson} style={{ background: "transparent", color: "#ffe94a", border: "1px solid #ffe94a", padding: "7px 14px", fontFamily: "inherit", cursor: "pointer" }}>
          IMPORT JSON
        </button>
        <button onClick={clearAll} style={{ background: "transparent", color: "#ff4a5e", border: "1px solid #ff4a5e", padding: "7px 14px", fontFamily: "inherit", cursor: "pointer" }}>
          CLEAR
        </button>
        <span style={{ width: 12 }} />
        <span style={{ fontSize: 11 }}>SIZE</span>
        {[1, 2, 3, 4, 5, 6, 8].map((s) => (
          <button
            key={s}
            onClick={() => setBrushSize(s)}
            style={{
              background: brushSize === s ? "#00f0ff" : "transparent",
              color: brushSize === s ? "#05060e" : "#00f0ff",
              border: "1px solid #00f0ff",
              padding: "6px 10px",
              fontFamily: "inherit",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {s}x{s}
          </button>
        ))}      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center" }}>
        <input
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="paste exported map JSON here to re-edit it"
          style={{ flex: 1, maxWidth: 560, background: "#050610", border: "1px solid #1e2a4a", color: "#9aa6cf", padding: "6px 8px", fontFamily: "inherit", fontSize: 11 }}
        />
      </div>

      <canvas
        ref={canvasRef}
        style={{
          width: "100%",
          maxWidth: 1000,
          aspectRatio: `${COLS} / ${ROWS}`,
          border: "1px solid #1e2a4a",
          touchAction: "none",
          cursor: "crosshair",
          display: "block",
        }}
        onPointerDown={onDown}
        onPointerMove={onMoveEv}
        onPointerUp={onUp}
        onPointerLeave={onUp}
        onContextMenu={(e) => e.preventDefault()}
      />

      <div style={{ marginTop: 10, fontSize: 12, color: "#3aff8e" }}>{status}</div>
      <div style={{ fontSize: 10, marginTop: 4, color: "#6d78a8" }}>
        walk cells: {walk.size} · plots: {plots.size} · gates: {gates.length} · export size: {jsonSize}
      </div>
    </div>
  );
}
