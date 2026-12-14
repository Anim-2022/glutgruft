// Own death animations of hunters and treasure enemies: a strip of frames per kind.
//
//   npx vite-node scripts/death-shots.ts [out]   (default: docs/deaths)
//
// Kills echse, krake, drache, medusa, tod, mimik and goblin next to the hero and saves the canvas
// every 0.15 s as deaths-<n>.png, then one sheet (deaths.png) of the hero's surroundings, 3× scaled.
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2] ?? 'docs/deaths';
mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5197, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e: Error) => console.log('PAGEERROR', e.message));
await page.addInitScript(() => localStorage.setItem('glutgruft.v1', JSON.stringify({ tutOff: true, best: 1 })));
await page.goto(server.resolvedUrls!.local[0]);
await page.waitForFunction(() => (window as any).__g);
await page.evaluate(() => {
  const g = (window as any).__g;
  const r = g.start(5, 'krieger');
  r.mobs = []; r.puzzle = null;
  const p = r.p;
  for (let y = p.y - 4; y <= p.y + 4; y++) for (let x = p.x - 8; x <= p.x + 8; x++) { r.tiles[y * 64 + x] = 1; r.seen[y * 64 + x] = 1; }
  const kinds: [string, string][] = [['echse', 'slash'], ['krake', 'arrow'], ['drache', 'slash'], ['medusa', 'magic'], ['tod', 'slash'], ['mimik', 'blast'], ['goblin', 'arrow']];
  kinds.forEach(([kind, cause], i) => r.fx.push({ k: 'die', x: p.x - 6 + i * 2, y: p.y - 2, kind, cause }));
});
const frames: Buffer[] = [];
for (let i = 0; i < 8; i++) {
  frames.push(await page.locator('canvas').screenshot({ clip: { x: 240, y: 200, width: 800, height: 220 } }));
  await page.waitForTimeout(150);
}
await page.waitForTimeout(2500);
frames.push(await page.locator('canvas').screenshot({ clip: { x: 240, y: 200, width: 800, height: 220 } }));
frames.forEach((b, i) => { const f = `${out}/deaths-${i}.png`; writeFileSync(f, b); console.log(f); });
await browser.close();
await server.close();
