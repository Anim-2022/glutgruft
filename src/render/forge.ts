// Ember Forge events (biome 2): each event gets its own look on top of the shared red warning tiles,
// so a lava rift, a forge eruption, a spark rain and the anvil rhythm no longer look the same.
// Rendering only: the events' rules (which tiles, damage, timing) live in game/events.ts.
import { TS } from './gfx';
import type { Light } from './light';
import { W } from '../game/dungeon';
import { reducedFx } from './fxopts';
// Minimum effects: telegraphs stay (they are game information), particles and extra glow go

export type Bit = { x: number; y: number; vx: number; vy: number; col: string; t: number; g?: number; fy?: number };
const EMBER = ['#ef7d57', '#ffcd75', '#b13e53'];
// stable per tile, so cracks and jets don't jump around between frames
const hash = (i: number, s: number) => ((Math.imul(i, 73856093) ^ Math.imul(s, 19349663)) >>> 0);

// Telegraph for the tiles that are hit next turn (drawn over the red warning boxes)
export function drawForgeWarn(ctx: CanvasRenderingContext2D, id: string, tiles: number[], seen: Uint8Array | number[], ox: number, oy: number,
  time: number, dt: number, lights: Light[], bits: Bit[]) {
  for (const i of tiles) {
    if (!seen[i]) continue;
    const tx = i % W, ty = (i / W) | 0, x = tx * TS + ox, y = ty * TS + oy, h = hash(i, 7);
    switch (id) {
      case 'lavariss': { // a glowing crack opens across the tile, embers seep out
        const glow = 0.8 + 0.2 * Math.sin(time * 7 + (h & 7));
        ctx.globalAlpha = glow;
        let cy = 5 + (h % 6);
        for (let k = 0; k < TS; k += 2) {
          ctx.fillStyle = '#1a1c2c'; ctx.fillRect(x + k, y + cy - 1, 2, 3);
          ctx.fillStyle = k % 4 ? '#ef7d57' : '#ffcd75'; ctx.fillRect(x + k, y + cy, 2, 1);
          cy = Math.max(3, Math.min(12, cy + (((h >>> k) & 3) - 1.5 > 0 ? 1 : -1)));
        }
        ctx.globalAlpha = 1;
        if (!reducedFx() && Math.random() < dt * 3) bits.push({ x: tx * TS + 2 + Math.random() * 12, y: ty * TS + 9, vx: (Math.random() - 0.5) * 6, vy: -14 - Math.random() * 10, col: EMBER[(Math.random() * 3) | 0], t: 0, g: -8 });
        lights.push({ x: tx, y: ty, r: 0.9, col: '#ef7d57', a: 0.5 });
        break;
      }
      case 'esse': { // heat haze: flame tongues lick along the row
        const ph = (time * 10 + tx * 0.9 + ty * 0.9) % (Math.PI * 2);
        for (let k = 0; k < 3; k++) {
          const fx = x + 2 + k * 5, fh = 3 + Math.round(2.5 * (1 + Math.sin(ph + k * 2)));
          ctx.fillStyle = '#b13e53'; ctx.fillRect(fx, y + TS - 2 - fh, 3, fh);
          ctx.fillStyle = '#ef7d57'; ctx.fillRect(fx + 1, y + TS - 1 - fh, 1, fh - 1);
          ctx.fillStyle = '#ffcd75'; ctx.fillRect(fx + 1, y + TS - 3, 1, 1);
        }
        break;
      }
      case 'funken': { // a spark falls towards its target ring
        const p = ((time * 1.2 + (h % 100) / 100) % 1), sy = y - 26 + p * 30, r = 6 - Math.round(p * 3);
        ctx.fillStyle = '#ffcd75';
        ctx.fillRect(x + 8 - r, y + 8, 1, 1); ctx.fillRect(x + 7 + r, y + 8, 1, 1); ctx.fillRect(x + 8, y + 8 - r, 1, 1); ctx.fillRect(x + 8, y + 7 + r, 1, 1);
        if (p < 0.95) {
          ctx.fillStyle = '#f4f4f4'; ctx.fillRect(x + 7, Math.round(sy), 2, 2);
          ctx.fillStyle = '#ef7d57'; ctx.fillRect(x + 7, Math.round(sy) - 3, 2, 3);
        }
        break;
      }
      case 'amboss': { // the shadow of a hammer head grows on the tile, the hammer hovers above
        const beat = (time * 2) % 1, sw = 6 + Math.round(beat * 4);
        ctx.fillStyle = 'rgba(13,14,23,0.55)'; ctx.fillRect(x + 8 - sw / 2, y + 10, sw, 3);
        const hy = y - 10 + Math.round(beat * 6);
        ctx.fillStyle = '#4a4d58'; ctx.fillRect(x + 4, hy, 8, 5);
        ctx.fillStyle = '#8b8f9c'; ctx.fillRect(x + 4, hy, 8, 1);
        ctx.fillStyle = '#8a5a3a'; ctx.fillRect(x + 7, hy - 6, 2, 6);
        break;
      }
    }
  }
}

// The strike itself, per tile
export function forgeHit(id: string, tx: number, ty: number, bits: Bit[]) {
  if (reducedFx()) return;
  const cx = tx * TS + 8, cy = ty * TS + 8;
  const burst = (n: number, cols: string[], v0: number, v1: number, up: number, g?: number) => {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, v = v0 + Math.random() * (v1 - v0);
      bits.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, col: cols[k % cols.length], t: 0, g, fy: g === undefined || g > 100 ? cy + 3 + Math.random() * 6 : undefined });
    }
  };
  switch (id) {
    case 'lavariss': burst(8, ['#ef7d57', '#ffcd75', '#b13e53'], 20, 50, 50); break;
    case 'esse': for (let k = 0; k < 6; k++) bits.push({ x: cx + (Math.random() - 0.5) * 12, y: cy + 4, vx: (Math.random() - 0.5) * 10, vy: -50 - Math.random() * 40, col: EMBER[k % 3], t: 0, g: 30 }); break;
    case 'funken': burst(10, ['#ffcd75', '#f4f4f4', '#ef7d57'], 30, 80, 30); break;
    case 'amboss': burst(6, ['#ffcd75', '#f4f4f4'], 40, 90, 20); break;
  }
}

// Ember vein: the floor around the hero glows and gives off heat (embers rise from random floor tiles)
export function forgeAmbient(id: string, px: number, py: number, walk: (i: number) => boolean, dt: number, time: number, lights: Light[], bits: Bit[]) {
  if (id !== 'glutader' || reducedFx()) return;
  for (let n = 0; n < 3; n++) if (Math.random() < dt * 6) {
    const x = px + Math.round((Math.random() - 0.5) * 10), y = py + Math.round((Math.random() - 0.5) * 8);
    if (!walk(y * W + x)) continue;
    bits.push({ x: x * TS + 2 + Math.random() * 12, y: y * TS + 12, vx: (Math.random() - 0.5) * 4, vy: -10 - Math.random() * 10, col: EMBER[(Math.random() * 3) | 0], t: 0, g: -6 });
  }
  lights.push({ x: px, y: py, r: 4 + 0.4 * Math.sin(time * 3), col: '#b13e53', a: 0.35 });
}
