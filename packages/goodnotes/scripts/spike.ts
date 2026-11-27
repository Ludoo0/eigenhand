/**
 * Phase-0-Spike (REQ-RMP-002): erzeugt Test-Dateien für den iPad-Import.
 *   bun run spike:goodnotes [--lab <pencil-lab.json>] [--out <ordner>]
 * Ohne --lab: synthetische Formen (Spirale, Welle, Kreise, Gitter-Kreuze).
 * Mit --lab: echte Striche aus einer Pencil-Lab-Messung (bleibt lokal, out/ ist ignoriert).
 */
import { PAGE_SIZES, type PaperSpec } from "@gng/ink-core";
import { paperGeometry, renderPaperPdf } from "@gng/paper";
import { validateGoodnotes } from "../src/validate.ts";
import { type WriteStroke, writeGoodnotes } from "../src/writer.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = opt("--out") ?? "out";
const labFile = opt("--lab");
const A4 = PAGE_SIZES.A4;

function syntheticStrokes(): WriteStroke[] {
  const strokes: WriteStroke[] = [];
  // Spirale
  strokes.push({
    points: Array.from({ length: 400 }, (_, i) => {
      const t = i / 20;
      return { x: 60 + Math.cos(t) * t * 1.6, y: 70 + Math.sin(t) * t * 1.6 };
    }),
  });
  // Welle
  strokes.push({
    points: Array.from({ length: 300 }, (_, i) => ({
      x: 110 + i * 0.25,
      y: 70 + Math.sin(i / 12) * 8,
    })),
  });
  // Kreise in drei Farben
  ["#1E3A8A", "#DC2626", "#16A34A"].forEach((color, k) => {
    strokes.push({
      color,
      points: Array.from({ length: 121 }, (_, i) => ({
        x: 40 + k * 30 + Math.cos((i / 120) * 2 * Math.PI) * 10,
        y: 130 + Math.sin((i / 120) * 2 * Math.PI) * 10,
      })),
    });
  });
  // Kreuze in einem 5-mm-Raster (zum Prüfen der Lage gegenüber dem Karo)
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 7; c++) {
      const x = 40 + c * 20;
      const y = 170 + r * 15;
      strokes.push({
        points: [
          { x: x - 2, y: y - 2 },
          { x: x + 2, y: y + 2 },
        ],
      });
      strokes.push({
        points: [
          { x: x + 2, y: y - 2 },
          { x: x - 2, y: y + 2 },
        ],
      });
    }
  }
  // ein Punkt
  strokes.push({ points: [{ x: 105, y: 270 }] });
  return strokes;
}

async function labStrokes(file: string): Promise<WriteStroke[]> {
  const json = (await Bun.file(file).json()) as {
    session: { strokes: { points: { x: number; y: number }[] }[] };
  };
  // Lab-Koordinaten sind mm relativ zur Zeichenfläche → auf die Seite verschieben
  return json.session.strokes.map((s) => ({
    // Lab-Linien liegen bei y = 8, 16, …; die erste Seitenlinie (Erwachsene) bei 24 → +16 mm
    points: s.points.map((p) => ({ x: p.x + 15, y: p.y + 16 })),
  }));
}

async function build(name: string, paper: PaperSpec, strokes: WriteStroke[]) {
  const pdf = await renderPaperPdf(paper, A4);
  const file = writeGoodnotes({
    title: name,
    backgrounds: { paper: { pdf, pageCount: 1 } },
    pages: [{ ...A4, background: "paper", pdfPage: 1, strokes }],
    pen: { color: "#1E3A8A", widthMm: 0.35 },
  });
  const result = validateGoodnotes(file, { pages: 1, strokesPerPage: [strokes.length] });
  const path = `${outDir}/${name}.goodnotes`;
  await Bun.write(path, file);
  console.log(
    `${result.ok ? "✓" : "✗"} ${path}  (${(file.length / 1024).toFixed(1)} KiB, ${result.strokes} Striche)`,
  );
  for (const issue of result.issues) console.log(`   - ${issue}`);
  if (!result.ok) process.exitCode = 1;
}

await build("spike-leer", { kind: "blank" }, []);
await build(
  "spike-kariert-formen",
  { kind: "squared", cellMm: 5, marginMm: 0 },
  syntheticStrokes(),
);
if (labFile) {
  await build(
    "spike-liniert-handschrift",
    { kind: "ruled", lineatur: "adult", marginMm: 0 },
    await labStrokes(labFile),
  );
}

// Selbstprüfung: Kreuzmitten und Punkt müssen auf Karo-Schnittpunkten liegen
const grid = paperGeometry({ kind: "squared", cellMm: 5, marginMm: 0 }, A4);
if (grid.kind === "squared") {
  const onGrid = (v: number, lines: number[]) => lines.some((l) => Math.abs(l - v) < 1e-6);
  const centers = [{ x: 105, y: 270 }];
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 7; c++) centers.push({ x: 40 + c * 20, y: 170 + r * 15 });
  const off = centers.filter((p) => !onGrid(p.x, grid.xs) || !onGrid(p.y, grid.ys));
  console.log(
    off.length === 0
      ? "✓ alle Kreuzmitten liegen auf Karo-Schnittpunkten"
      : `✗ ${off.length} Kreuze neben dem Raster`,
  );
}
