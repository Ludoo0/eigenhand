/**
 * Analyse-Werkzeug: zerlegt eine .goodnotes-Datei in lesbares JSON.
 * Aufruf: bun packages/goodnotes/scripts/dump.ts <datei.goodnotes> [ausgabe-ordner]
 */
import { unzipSync } from "fflate";
import { decodeAppleLz4 } from "../src/lz4.ts";
import { decodeFields, hex, type Node, splitRecords, toTree } from "../src/protobuf.ts";

const [file, outDir] = process.argv.slice(2);
if (!file) {
  console.error("usage: dump.ts <file.goodnotes> [outDir]");
  process.exit(1);
}

const zip = unzipSync(new Uint8Array(await Bun.file(file).arrayBuffer()));

/** Sucht bv41-Blobs im Baum und hängt die dekomprimierten Bytes an. */
function expandBlobs(nodes: Node[], raw: Uint8Array[]): Node[] {
  return nodes.map((n) => {
    if ("msg" in n) return { ...n, msg: expandBlobs(n.msg, raw) };
    return n;
  });
}

function describeEntry(name: string, data: Uint8Array): unknown {
  if (name.endsWith(".jpg")) return { jpg: data.length };
  const magic = String.fromCharCode(...data.subarray(0, 4));
  if (magic === "%PDF")
    return { pdf: data.length, head: new TextDecoder().decode(data.subarray(0, 12)) };
  if (data.length === 0) return { empty: true };
  try {
    const records = splitRecords(data);
    return records.map((r) => {
      try {
        return expandBlobs(toTree(decodeFields(r)), []);
      } catch (e) {
        return { undecodable: hex(r, 48), len: r.length, error: String(e) };
      }
    });
  } catch {
    try {
      return { singleMessage: toTree(decodeFields(data)) };
    } catch (e) {
      return { raw: hex(data, 64), len: data.length, error: String(e) };
    }
  }
}

/** Findet alle bv41-Ströme in einer Datei (Analyse der Strichgeometrie). */
function findLz4Blobs(data: Uint8Array): { offset: number; decoded: Uint8Array }[] {
  const out: { offset: number; decoded: Uint8Array }[] = [];
  for (let i = 0; i + 4 <= data.length; i++) {
    if (data[i] === 0x62 && data[i + 1] === 0x76 && data[i + 2] === 0x34 && data[i + 3] === 0x31) {
      // Ende suchen
      for (let j = i + 4; j + 4 <= data.length; j++) {
        if (
          data[j] === 0x62 &&
          data[j + 1] === 0x76 &&
          data[j + 2] === 0x34 &&
          data[j + 3] === 0x24
        ) {
          try {
            out.push({ offset: i, decoded: decodeAppleLz4(data.subarray(i, j + 4)).data });
          } catch (e) {
            console.error(`lz4 @${i}: ${e}`);
          }
          i = j + 3;
          break;
        }
      }
    }
  }
  return out;
}

const result: Record<string, unknown> = {};
const blobs: Record<string, { offset: number; len: number; hex: string; ascii: string }[]> = {};
for (const [name, data] of Object.entries(zip)) {
  if (name.endsWith("/")) continue;
  result[name] = describeEntry(name, data);
  const found = findLz4Blobs(data);
  if (found.length) {
    blobs[name] = found.map((b) => ({
      offset: b.offset,
      len: b.decoded.length,
      hex: hex(b.decoded, 400),
      ascii: String.fromCharCode(...b.decoded.subarray(0, 80)).replace(/[^\x20-\x7e]/g, "."),
    }));
  }
}

const json = JSON.stringify({ file, entries: result, lz4: blobs }, null, 1);
if (outDir) {
  const base =
    file
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.goodnotes$/, "")
      .trim() ?? "dump";
  await Bun.write(`${outDir}/${base}.json`, json);
  console.log(`→ ${outDir}/${base}.json`);
} else {
  console.log(json);
}
