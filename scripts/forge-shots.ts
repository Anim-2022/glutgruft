// Ember Forge events, each with its own telegraph: lava rift, forge eruption, spark rain, anvil rhythm, ember vein.
//
//   npx vite-node scripts/forge-shots.ts [out]   (default: docs/events)
//
// Starts each event on floor 12 and saves <id>.png (the warning before the strike) and <id>-hit.png
// (right after one turn, when the strike lands).
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = process.argv[2] ?? 'docs/events'; mkdirSync(OUT, { recursive: true });
const server = await createServer({ server: { port: 5196, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e: Error) => console.log('PAGEERROR', e.message));
await page.addInitScript(() => localStorage.setItem('glutgruft.v1', JSON.stringify({ tutOff: true, best: 1 })));
await page.goto(server.resolvedUrls!.local[0]);
await page.waitForFunction(() => (window as any).__g);
const shot = (name: string) => page.locator('canvas').screenshot({ path: `${OUT}/${name}.png` });

for (const id of ['lavariss', 'esse', 'funken', 'amboss', 'glutader']) {
  const res = await page.evaluate((id) => {
    const g = (window as any).__g; g.start(21, 'krieger'); g.goto(12);
    const r = g.run, W = 64, rooms = r.evRooms;
    r.p.hp = r.p.maxHp = 999;
    const room = id !== 'funken' && id !== 'glutader';
    if (room) {
      let k = 1;
      for (let i = 1; i < rooms.length - 1; i++) if (rooms[i].w * rooms[i].h > rooms[k].w * rooms[k].h) k = i;
      const q = rooms[k];
      r.mobs = [];
      r.p.x = q.x + (q.w >> 1); r.p.y = q.y + (q.h >> 1); r.tiles[r.p.y * W + r.p.x] = 1;
      for (let y = q.y - 1; y <= q.y + q.h; y++) for (let x = q.x - 1; x <= q.x + q.w; x++) r.seen[y * W + x] = 1;
      r.evQ = [{ id, room: k }];
    } else { r.mobs = []; r.evQ = [{ id }]; r.evCalm = 60; }
    g.act({ t: 'wait' });
    return r.ev?.id;
  }, id);
  await page.waitForTimeout(3500);
  await shot(id);
  await page.evaluate(() => (window as any).__g.act({ t: 'wait' }));
  await page.waitForTimeout(120);
  await shot(`${id}-hit`);
  console.log(id, res);
}
await browser.close();
await server.close();
