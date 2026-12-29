/* Map file storage API — saves/loads editor maps to <project>/maps/*.json */
import { NextRequest, NextResponse } from "next/server";
import { readdir, readFile, writeFile, mkdir } from "fs/promises";
import { join } from "path";

const MAPS_DIR = join(process.cwd(), "maps");

async function ensureDir() {
  try {
    await mkdir(MAPS_DIR, { recursive: true });
  } catch {
    /* exists */
  }
}

function safeName(s: string) {
  return s.replace(/[^a-z0-9_-]/gi, "-").toLowerCase().slice(0, 40) || "map";
}

export async function GET(req: NextRequest) {
  const file = req.nextUrl.searchParams.get("file");
  try {
    await ensureDir();
    if (file) {
      const base = safeName(file.replace(/\.json$/i, ""));
      try {
        const raw = await readFile(join(MAPS_DIR, `${base}.json`), "utf8");
        return NextResponse.json({ map: JSON.parse(raw) });
      } catch {
        return NextResponse.json({ error: `map "${base}" not found` }, { status: 404 });
      }
    }
    const files = (await readdir(MAPS_DIR)).filter((f) => f.endsWith(".json"));
    return NextResponse.json({ maps: files });
  } catch {
    return NextResponse.json({ maps: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!Array.isArray(body.walk) || !Array.isArray(body.plots) || !Array.isArray(body.gates))
      return NextResponse.json({ ok: false, error: "bad map shape" }, { status: 400 });
    await ensureDir();
    const base = safeName(body.mapName || body.seed || "map");
    const file = `${base}.json`;
    let n = 1;
    let final = file;
    // don't overwrite: version up
    try {
      await readFile(join(MAPS_DIR, final), "utf8");
      do {
        n++;
        final = `${base}-${n}.json`;
      } while (n < 99 && (await readFile(join(MAPS_DIR, final), "utf8").then(() => true, () => false)));
    } catch {
      /* first version */
    }
    await writeFile(join(MAPS_DIR, final), JSON.stringify(body));
    return NextResponse.json({ ok: true, file: final });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
