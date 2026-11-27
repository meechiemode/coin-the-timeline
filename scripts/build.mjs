import { execFileSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";
import * as esbuild from "esbuild";

const root = process.cwd();
const dist = path.join(root, "dist");

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, "assets"), { recursive: true });
await mkdir(path.join(dist, "icons"), { recursive: true });
await mkdir(path.join(root, "icons"), { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = pngFromPixels(size, drawIcon(size));
  await writeFile(path.join(dist, "icons", `icon${size}.png`), png);
  await writeFile(path.join(root, "icons", `icon${size}.png`), png);
}

await esbuild.build({
  entryPoints: {
    background: "src/background/index.ts",
    "content-x": "src/content/x/index.ts",
    "content-pump": "src/content/pump/index.ts",
    popup: "src/popup/main.ts",
    options: "src/options/main.ts",
  },
  bundle: true,
  outdir: path.join(dist, "assets"),
  format: "iife",
  target: "chrome120",
  legalComments: "none",
  minify: true,
});

execFileSync(path.join(root, "node_modules", ".bin", "tailwindcss"), ["-c", "tailwind.config.js", "-i", "src/ui/tailwind.css", "-o", path.join(dist, "assets", "ui.css"), "--minify"], {
  stdio: "inherit",
});

await cp("src/popup/index.html", path.join(dist, "popup.html"));
await cp("src/options/index.html", path.join(dist, "options.html"));
await cp("src/content/x/styles.css", path.join(dist, "assets", "content-x.css"));
await cp("src/content/pump/styles.css", path.join(dist, "assets", "content-pump.css"));
await cp("manifest.json", path.join(dist, "manifest.json"));

function drawIcon(size) {
  const pixels = new Uint8Array(size * size * 4);
  const radius = Math.max(2, size * 0.22);
  const cx = size / 2;
  const cy = size / 2 + size * 0.02;
  const outer = size * 0.3;
  const inner = outer * 0.48;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      if (!insideRounded(x, y, size, radius)) continue;
      let red = 16;
      let green = 20;
      let blue = 24;
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (distance <= outer) {
        red = 214;
        green = 245;
        blue = 106;
      }
      if (distance <= inner) {
        red = 16;
        green = 20;
        blue = 24;
      }
      pixels[index] = red;
      pixels[index + 1] = green;
      pixels[index + 2] = blue;
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}

function insideRounded(x, y, size, radius) {
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  const left = x < radius;
  const right = x >= size - radius;
  const top = y < radius;
  const bottom = y >= size - radius;
  if (!(left || right) || !(top || bottom)) return true;
  const cx = left ? radius : size - radius - 1;
  const cy = top ? radius : size - radius - 1;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function pngFromPixels(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    raw.set(pixels.subarray(y * size * 4, (y + 1) * size * 4), row + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
