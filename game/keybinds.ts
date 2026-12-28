/* NEON GRID — rebindable keybinds (persisted to localStorage) */

export type Action =
  | "pause"
  | "cancel"
  | "ranges"
  | "upgrade"
  | "sell"
  | "move"
  | "slot1"
  | "slot2"
  | "slot3"
  | "slot4"
  | "slot5"
  | "slot6"
  | "slot7"
  | "slot8";

export const ACTION_LABELS: Record<Action, string> = {
  pause: "Pause / Resume",
  cancel: "Cancel / Deselect",
  ranges: "Toggle Range Circles",
  upgrade: "Upgrade Tower",
  sell: "Sell Tower",
  move: "Move Tower",
  slot1: "Tower Slot 1",
  slot2: "Tower Slot 2",
  slot3: "Tower Slot 3",
  slot4: "Tower Slot 4",
  slot5: "Tower Slot 5",
  slot6: "Tower Slot 6",
  slot7: "Tower Slot 7",
  slot8: "Tower Slot 8",
};

export const ACTION_ORDER: Action[] = [
  "pause",
  "cancel",
  "ranges",
  "upgrade",
  "sell",
  "move",
  "slot1",
  "slot2",
  "slot3",
  "slot4",
  "slot5",
  "slot6",
  "slot7",
  "slot8",
];

export type BindMap = Record<Action, string>;

export const DEFAULT_BINDS: BindMap = {
  pause: "Space",
  cancel: "Escape",
  ranges: "KeyT",
  upgrade: "KeyQ",
  sell: "KeyS",
  move: "KeyW",
  slot1: "Digit1",
  slot2: "Digit2",
  slot3: "Digit3",
  slot4: "Digit4",
  slot5: "Digit5",
  slot6: "Digit6",
  slot7: "Digit7",
  slot8: "Digit8",
};

const STORE_KEY = "neongrid.binds.v1";

export function loadBinds(): BindMap {
  if (typeof window === "undefined") return { ...DEFAULT_BINDS };
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULT_BINDS };
    const parsed = JSON.parse(raw) as Partial<BindMap>;
    const out = { ...DEFAULT_BINDS };
    for (const a of ACTION_ORDER) {
      const v = parsed[a];
      if (typeof v === "string" && v) out[a] = v;
    }
    return out;
  } catch {
    return { ...DEFAULT_BINDS };
  }
}

export function saveBinds(b: BindMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(b));
  } catch {
    /* storage unavailable — ignore */
  }
}

/** "KeyT" -> "T", "Digit1" -> "1", "Space" -> "SPACE" ... */
export function codeLabel(code: string): string {
  if (!code) return "—";
  const arrows: Record<string, string> = {
    ArrowLeft: "←",
    ArrowRight: "→",
    ArrowUp: "↑",
    ArrowDown: "↓",
  };
  if (arrows[code]) return arrows[code];
  if (code === "Space") return "SPACE";
  if (code === "Escape") return "ESC";
  if (code === "ShiftLeft" || code === "ShiftRight") return "SHIFT";
  if (code === "ControlLeft" || code === "ControlRight") return "CTRL";
  if (code === "AltLeft" || code === "AltRight") return "ALT";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "NUM" + code.slice(6);
  return code.toUpperCase();
}
