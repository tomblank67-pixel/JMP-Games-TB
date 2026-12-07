#!/usr/bin/env node
/**
 * Erzeugt die App-Bilder (PNG) aus public/icons/icon.svg.
 * Nur nötig, wenn sich icon.svg ändert – die PNGs sind eingecheckt.
 *
 *   node scripts/make-icons.mjs
 *
 * Braucht Playwright mit Chromium (z. B. `npx playwright install chromium`).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const dir = fileURLToPath(new URL("../public/icons/", import.meta.url));
const svg = await readFile(dir + "icon.svg", "utf8");

// rounded = Ecken abgerundet (für "any"), sonst volle Fläche (iPhone/Android runden selbst)
const targets = [
  { file: "icon-192.png", size: 192, rounded: true },
  { file: "icon-512.png", size: 512, rounded: true },
  { file: "icon-maskable-512.png", size: 512, rounded: false },
  { file: "apple-touch-icon.png", size: 180, rounded: false },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  const radius = t.rounded ? t.size * 0.22 : 0;
  await page.setContent(
    `<html><body style="margin:0;background:transparent">
       <div style="width:${t.size}px;height:${t.size}px;border-radius:${radius}px;overflow:hidden">${svg.replace(
         "<svg ",
         `<svg width="${t.size}" height="${t.size}" `,
       )}</div></body></html>`,
  );
  await page.screenshot({ path: dir + t.file, omitBackground: true });
  console.log("✔", t.file);
}
await browser.close();
