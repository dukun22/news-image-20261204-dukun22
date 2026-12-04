// The World Today — Friday 4 December 2026.
// The poster is drawn once and shipped as entry.png; this program only
// copies it to the output directory, checking the PNG signature and the
// 1 MiB size limit first. It resolves entry.png relative to this file,
// never relative to the working directory.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "entry.png");
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LIMIT = 1048576;

const bytes = readFileSync(src);
if (!bytes.subarray(0, 8).equals(PNG_MAGIC)) {
  throw new Error("entry.png is not a PNG file");
}
if (bytes.length > LIMIT) {
  throw new Error("entry.png is larger than 1 MiB");
}

mkdirSync(outDir, { recursive: true });
copyFileSync(src, join(outDir, "entry.png"));
