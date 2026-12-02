#!/usr/bin/env node
/**
 * Offline retargeting build.
 *
 * Loads the stripped Universal Animation Library sources plus the two rigged
 * fighters in a real browser (GLTFLoader needs a DOM for image decoding), runs
 * the shared retargeting pipeline, and writes the compact runtime JSON.
 *
 * Usage:
 *   npm install
 *   npm run build:mocap
 */
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.css': 'text/css; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const rel = decodeURIComponent(url.pathname);
    const file = path.resolve(root, '.' + rel);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--no-sandbox'],
});

try {
  const page = await browser.newPage();
  page.on('console', (msg) => console.log(`[page] ${msg.text()}`));
  page.on('pageerror', (err) => console.error('[pageerror]', err.message));
  await page.goto(`http://127.0.0.1:${port}/tools/mocap.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.mocapReady === true, null, { timeout: 60000 });
  const result = await page.evaluate(() => window.buildMocap());

  for (const key of ['kage', 'empress']) {
    const out = path.join(root, 'public/models', `mocap_${key}.json`);
    const text = JSON.stringify(result[key]);
    await fsp.writeFile(out, text);
    const clips = Object.keys(result[key].clips);
    const tracks = clips.reduce(
      (n, name) => n + Object.keys(result[key].clips[name].tracks).length,
      0
    );
    console.log(
      `${path.relative(root, out)}: ${clips.length} clips, ${tracks} bone tracks, ${(
        Buffer.byteLength(text) / 1024
      ).toFixed(1)} KiB`
    );
  }
} finally {
  await browser.close();
  server.close();
}
