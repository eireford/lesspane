#!/usr/bin/env node
// Renders the link-preview image (static/og.png, 1200×630) that every page names in og:image and twitter:image,
// with headless Chromium, like scripts/icons.mjs.
//   node scripts/og-image.mjs
// It says plainly that LessPane is a demo, so a shared link can't pass for a real window-cleaning business.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const icon = readFileSync(path.join(root, 'static/icon.svg'), 'utf8');

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Patrick+Hand&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { box-sizing: border-box; padding: 64px 80px; display: flex; flex-direction: column; justify-content: space-between;
         background: linear-gradient(180deg, #cfeaf7 0%, #ffffff 55%); color: #2b2a26;
         font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
  .brand { display: flex; align-items: center; gap: 24px; font-weight: 750; font-size: 56px; }
  .brand svg { width: 96px; height: 96px; }
  h1 { font-family: 'Patrick Hand', cursive; font-weight: 400; font-size: 76px; line-height: 1.1; margin: 0; }
  h1 mark { background: linear-gradient(transparent 55%, #fff1a8 55%); color: inherit; }
  p { margin: 22px 0 0; font-size: 34px; color: #6b675d; }
  .foot { display: flex; justify-content: space-between; align-items: center; font-size: 28px; color: #6b675d; }
  .demo { padding: 8px 18px; border: 2px solid #2b2a26; border-radius: 12px; background: #fff1a8; color: #2b2a26; }
</style></head><body>
  <div class="brand">${icon}<span>LessPane</span></div>
  <div><h1>Window cleaning, <mark>priced in a minute</mark></h1>
  <p>Instant quotes and online booking · ordering by AI assistant</p></div>
  <div class="foot"><span class="demo">A working demo</span><span>Built by Eire Ford · We Do Compute</span></div>
</body></html>`;

// Under the project, not /tmp: the snap-packaged Chromium can't read /tmp.
const work = path.join(root, '.shots/og');
mkdirSync(work, { recursive: true });
const page = path.join(work, 'og.html');
writeFileSync(page, html);

const chrome = process.env.CHROME || 'chromium-browser';
const out = path.join(root, 'static/og.png');
execFileSync(
	chrome,
	['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--virtual-time-budget=5000', '--window-size=1200,630', `--screenshot=${out}`, `file://${page}`],
	{ stdio: 'ignore' }
);
console.log(`wrote ${path.relative(root, out)}`);
