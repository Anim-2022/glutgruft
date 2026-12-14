// Tod der Gegner (Phase 3, Punkt 0.5): eigener Effekt je Gegnerart und eine Spur am Boden.
// Reine Darstellung: Zustand lebt nur hier (nicht im Lauf), Zufall nur über Math.random,
// die Spielart der Spur über einen Hash aus Feld und Art – sie flimmert nicht.
import { TS, sprites, masks } from './gfx';
import type { Run, DeathCause } from '../game/run';
import { corpseCanvas, corpseVariant, materialOf, poolCanvas, poolColors } from './corpses';
import { W, H, wallLike } from '../game/dungeon';
import { MOBS } from '../game/content';

interface Light { x: number; y: number; r: number; col?: string; a?: number; }
type Part = { x: number; y: number; vx: number; vy: number; col: string; t: number; life: number; g: number; s: number };
type Dying = { kind: string; x: number; y: number; t: number; dur: number; key: string; dir: number; decal: string | null; done: boolean; extra: number; cause?: DeathCause; anim: string };
// corpse: a cause-of-death corpse (to-do #6) instead of the kind's stain
type Decal = { x: number; y: number; key: string; big: boolean; age: number; fade: number; ember: boolean; corpse?: { kind: string; src: string; cause: DeathCause; v: number; vert: boolean } };

const parts: Part[] = [];
const dying: Dying[] = [];
const decals: Decal[] = [];
let decalFloor = -1;
export const MAX_DECALS = 40;
const DECAL_FADE = 0.6, EMBER_T = 3;
// Old corpses settle back: after OLD_T seconds they dim to OLD_A over OLD_FADE seconds, so fresh kills stand out
const OLD_T = 40, OLD_FADE = 6, OLD_A = 0.7;
// The pool under a corpse spreads during its first POOL_T seconds
const POOL_T = 1.2;

// „Effekte verringern“ (Phase 3, Punkt 5): Blut wird zu dunklen Flecken, keine Spritzer, kein Wackeln
import { reducedFx, onFxChange } from './fxopts';
export { reducedFx };
let reduced = reducedFx();
onFxChange(() => { reduced = reducedFx(); });

// Own death animations for hunters and treasure enemies (the rest use 'fall'); a corpse follows as usual
const OWN_DUR: Record<string, number> = { echse: 0.8, krake: 0.8, drache: 0.95, medusa: 1.0, tod: 1.0, mimik: 0.6, goblin: 0.55 };
// Grey stone copy of a sprite (Medusa turns to stone), cached per key
const stoneCache: Record<string, HTMLCanvasElement> = {};
function stoneOf(key: string): HTMLCanvasElement | undefined {
  const src = sprites[key];
  if (!src) return undefined;
  if (stoneCache[key]) return stoneCache[key];
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d')!; x.drawImage(src, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  const ramp = [[0x33, 0x3c, 0x57], [0x56, 0x6c, 0x86], [0x94, 0xb0, 0xc2], [0xc9, 0xd4, 0xdc]];
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, r = ramp[Math.min(3, Math.floor(l * 4))];
    d[i] = r[0]; d[i + 1] = r[1]; d[i + 2] = r[2];
  }
  x.putImageData(im, 0, 0);
  return (stoneCache[key] = c);
}
const KINDS = ['ratte', 'skelett', 'schuetze', 'fledermaus', 'sporling', 'golem', 'glutgeist', 'koenig', 'mutter', 'fuerst'];
const DECAL_OF: Record<string, string> = {
  ratte: 'blood', skelett: 'bones', schuetze: 'bones_red', fledermaus: 'bat', sporling: 'spores', golem: 'rocks',
  glutgeist: 'embers', koenig: 'koenig', mutter: 'mutter', fuerst: 'fuerst',
};
const DUR: Record<string, number> = { ratte: 0.45, skelett: 0.6, schuetze: 0.6, fledermaus: 0.5, sporling: 0.35, golem: 0.7, glutgeist: 0.5, koenig: 0.9, mutter: 0.5, fuerst: 0.8 };
const hsh = (x: number, y: number, s: number) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(s, 83492791)) >>> 0;

export function resetDeaths() { parts.length = 0; dying.length = 0; decals.length = 0; decalFloor = -1; }

function burst(x: number, y: number, n: number, cols: string[], v0: number, v1: number, o: { up?: number; g?: number; s?: number; life?: number } = {}) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, v = v0 + Math.random() * (v1 - v0);
    parts.push({ x: x + (Math.random() - 0.5) * 4, y: y + (Math.random() - 0.5) * 4, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.up ?? 30),
      col: cols[k % cols.length], t: 0, life: (o.life ?? 0.55) * (0.7 + Math.random() * 0.6), g: o.g ?? 220, s: o.s ?? 2 });
  }
}
// Sprite in eigene Pixel zerlegen (Rückfall und Knochen)
function shatter(key: string, tx: number, ty: number, step = 2, life = 0.55) {
  const s = sprites[key];
  if (!s) return;
  const d = s.getContext('2d')!.getImageData(0, 0, s.width, s.height).data;
  const ox = tx * TS + 8 - s.width / 2, oy = ty * TS + 14 - s.height;
  for (let y = 0; y < s.height; y += step) for (let x = 0; x < s.width; x += step) {
    const i = (y * s.width + x) * 4;
    if (d[i + 3] === 0) continue;
    const ang = Math.atan2(y - s.height / 2, x - s.width / 2) + (Math.random() - 0.5), v = 20 + Math.random() * 50;
    parts.push({ x: ox + x, y: oy + y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 30, col: `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`, t: 0, life, g: 220, s: step });
  }
}

// Wird vom fx-Ereignis 'die' aufgerufen; liefert die gewünschte Bildschirmerschütterung
export function onDeath(run: Run, kind: string, x: number, y: number, cause?: DeathCause): number {
  const boss = kind === 'koenig' || kind === 'mutter' || kind === 'fuerst';
  const key = boss && sprites[`${kind}2:f0`] ? `${kind}2:f0` : `${kind}:f0`;
  // with a known cause: the kind's own death plays, then a corpse matching the cause stays
  const corpse = !!cause && !!sprites[key];
  if (corpse) causeBurst(key, kind, cause!, x, y);
  if (!KINDS.includes(kind)) {
    if (!corpse) { shatter(`${kind}:f0`, x, y); return 0; }
    const own = OWN_DUR[kind] !== undefined && !reduced;
    dying.push({ kind, x, y, t: 0, dur: own ? OWN_DUR[kind] : 0.35, key, dir: Math.random() < 0.5 ? -1 : 1, decal: null, done: false, extra: 0, cause, anim: own ? kind : 'fall' });
    return MOBS[kind]?.hunter ? (reduced ? 0 : 4) : 0;
  }
  const cx = x * TS + 8, cy = y * TS + 8;
  const blood = reduced ? [] : ['#b13e53', '#7d2b45', '#6b1d2a'];
  dying.push({ kind, x, y, t: 0, dur: DUR[kind], key, dir: Math.random() < 0.5 ? -1 : 1, decal: DECAL_OF[kind], done: false, extra: 0, cause: corpse ? cause : undefined, anim: kind });
  switch (kind) {
    case 'ratte': if (blood.length) burst(cx, cy + 2, 10, blood, 30, 80, { up: 50 }); return 0;
    case 'skelett': shatter(key, x, y, 2, 0.5); return 0;
    case 'schuetze':
      shatter(key, x, y, 2, 0.5);
      burst(cx, cy - 4, 8, ['#b13e53', '#6b1d2a', '#7d2b45'], 10, 30, { up: 20, g: 50, s: 2, life: 0.9 }); // Kapuze sinkt langsam
      burst(cx + 4, cy, 4, ['#8a5a3a'], 30, 60, { up: 30, s: 1 });
      return 0;
    case 'fledermaus':
      burst(cx, cy - 2, 8, ['#9a4fc0', '#5d275d'], 10, 30, { up: 15, g: 40, s: 2, life: 1 });
      if (blood.length) burst(cx, cy, 6, blood, 20, 50, { up: 20 });
      return 0;
    case 'sporling':
      burst(cx, cy, 26, ['#38b764', '#a7f070', '#1e6b3a'], 10, 40, { up: 10, g: -20, s: 2, life: 1.1 });
      burst(cx, cy - 4, 6, ['#b13e53', '#f4f4f4'], 40, 80, { up: 40, s: 2 });
      return 0;
    case 'golem': return reduced ? 0 : 3;
    case 'glutgeist':
      burst(cx, cy, 12, ['#ffcd75', '#ef7d57', '#f4f4f4'], 40, 90, { up: 20, g: 60 });
      return 0;
    case 'koenig':
      shatter(key, x, y, 2, 0.7);
      burst(cx, cy, 10, ['#9a4fc0', '#5d275d'], 20, 60, { up: 30, g: 80, life: 0.9 });
      return reduced ? 0 : 6;
    case 'mutter':
      burst(cx, cy, 60, ['#38b764', '#a7f070', '#1e6b3a', '#ffcd75'], 15, 70, { up: 10, g: -15, s: 3, life: 1.4 });
      return reduced ? 0 : 5;
    case 'fuerst':
      burst(cx, cy, 40, ['#ffcd75', '#ef7d57', '#b13e53', '#f4f4f4'], 40, 140, { up: 40, g: 60, s: 3, life: 0.8 });
      return reduced ? 0 : 8;
  }
  return 0;
}

function addDecal(run: Run, kind: string, x: number, y: number, name: string, corpse?: Decal['corpse']) {
  const big = name === 'koenig' || name === 'mutter' || name === 'fuerst';
  const v = hsh(x, y, KINDS.indexOf(kind) + 1) % 2;
  decals.push({ x, y, key: `${name}_${v}`, big, age: 0, fade: 0, ember: corpse ? corpse.cause === 'fire' : name === 'embers', corpse });
  // Höchstens 40 Spuren je Ebene: die ältesten blenden aus
  const live = decals.filter(d => !d.fade);
  for (let k = 0; k < live.length - MAX_DECALS; k++) live[k].fade = 1e-6;
  void run;
}

// Spuren zeichnen (über dem Boden, unter Gegenständen und Figuren)
export function drawDecals(ctx: CanvasRenderingContext2D, run: Run, ox: number, oy: number, lights: Light[], time: number, dt: number) {
  if (decalFloor !== run.floor) { decals.length = 0; decalFloor = run.floor; }
  for (let i = decals.length - 1; i >= 0; i--) {
    const d = decals[i];
    d.age += dt;
    if (d.fade) { d.fade += dt; if (d.fade >= DECAL_FADE) { decals.splice(i, 1); continue; } }
    if (!run.seen[d.y * W + d.x]) continue;
    if (d.corpse) { drawCorpse(ctx, run, d, ox, oy, lights, time); continue; }
    let key = `${reduced ? 'dcr' : 'dc'}_${d.key}`;
    // Glutgeist: Glut glimmt etwa drei Sekunden, dann bleibt Asche
    const glowing = d.ember && d.age < EMBER_T;
    if (d.ember && !glowing) key = key.replace('embers', 'ash');
    const sz = d.big ? 24 : 16, a = d.fade ? 1 - d.fade / DECAL_FADE : Math.min(1, d.age * 6);
    ctx.globalAlpha = a * (glowing ? 0.75 + 0.25 * Math.sin(time * 9 + d.x) : 1);
    ctx.drawImage(sprites[key], d.x * TS + 8 - sz / 2 + ox, d.y * TS + 8 - sz / 2 + oy + (d.big ? 2 : 0));
    ctx.globalAlpha = 1;
    if (glowing) lights.push({ x: d.x, y: d.y, r: 1.6 * (1 - d.age / EMBER_T) + 0.4, col: '#ef7d57', a: 0.7 });
  }
}

// Sterbeanimation und Partikel (über den Spuren, unter den lebenden Figuren)
export function drawDying(ctx: CanvasRenderingContext2D, run: Run, ox: number, oy: number, lights: Light[], dt: number) {
  for (let i = dying.length - 1; i >= 0; i--) {
    const m = dying[i];
    m.t += dt;
    const f = Math.min(1, m.t / m.dur), img = sprites[m.key];
    if (m.t >= m.dur) {
      if (run.floor === decalFloor) {
        if (m.cause) addDecal(run, m.kind, m.x, m.y, 'corpse', { kind: m.kind, src: m.key, cause: m.cause, v: corpseVariant(m.kind, m.x, m.y), vert: narrowNS(run, m.x, m.y) });
        else if (m.decal) addDecal(run, m.kind, m.x, m.y, m.decal);
      }
      dying.splice(i, 1);
      continue;
    }
    if (!img) continue;
    const bx = m.x * TS + 8 + ox, by = m.y * TS + 14 + oy, cx = m.x * TS + 8, cy = m.y * TS + 8;
    const blit = (dx: number, dy: number, sc = 1, alpha = 1, src = img) => {
      ctx.globalAlpha = Math.max(0, alpha);
      const w = src.width * sc, h = src.height * sc;
      ctx.drawImage(src, Math.round(bx - w / 2 + dx), Math.round(by - h + dy), w, h);
      ctx.globalAlpha = 1;
    };
    switch (m.anim) {
      case 'fall': // generic: the body sinks and topples (a corpse follows)
        blit(0, f * 3, 1, 1 - f * 0.7);
        break;
      case 'ratte': // Hüpfer, dann fällt sie um und vergeht
        blit(0, -Math.sin(f * Math.PI) * 7, 1, f < 0.6 ? 1 : 1 - (f - 0.6) / 0.4);
        break;
      case 'skelett': case 'schuetze': { // Schädel rollt davon
        const sx = Math.round(bx + m.dir * f * 12), sy = Math.round(by - 4 - Math.abs(Math.sin(f * Math.PI * 2)) * 3);
        ctx.fillStyle = '#f4f4f4'; ctx.fillRect(sx - 2, sy - 3, 5, 4);
        ctx.fillStyle = '#1a1c2c'; ctx.fillRect(sx - 1 + (Math.floor(f * 8) % 2), sy - 2, 1, 1); ctx.fillRect(sx + 1 + (Math.floor(f * 8) % 2), sy - 2, 1, 1);
        if (m.kind === 'schuetze' && f < 0.6) { ctx.fillStyle = '#b13e53'; ctx.fillRect(Math.round(bx - 4), Math.round(by - 14 + f * 14), 8, 2); }
        break;
      }
      case 'fledermaus': // stürzt ab
        blit(0, f * f * 8 - 2, 1, 1 - f * f);
        break;
      case 'sporling': case 'mutter': // bläht sich und platzt
        blit(0, 0, 1 + f * 0.35, 1 - f);
        if (m.kind === 'mutter') lights.push({ x: m.x, y: m.y, r: 3 * (1 - f), col: '#a7f070', a: 0.6 });
        break;
      case 'golem': { // Risse, Zittern, dann zerfällt er in Steine
        if (f < 0.5) {
          blit(Math.round((Math.random() - 0.5) * 2), 0);
          ctx.fillStyle = '#1a1c2c';
          const n = Math.floor(f * 12);
          for (let k = 0; k < n; k++) ctx.fillRect(Math.round(bx - 5 + ((k * 5) % 11)), Math.round(by - 13 + ((k * 7) % 12)), 1, 2);
        } else if (!m.extra) {
          m.extra = 1;
          burst(cx, cy, 14, ['#566c86', '#94b0c2', '#333c57'], 30, 80, { up: 40, s: 3, life: 0.6 });
          burst(cx, cy + 4, 16, ['#94b0c2', '#566c86'], 5, 25, { up: 10, g: -25, s: 2, life: 1 });
        }
        break;
      }
      case 'glutgeist': { // Blitz, schrumpft, verlischt, Rauch
        const mk = masks[m.key];
        if (mk) blit(0, 0, 1 + f * 0.6, 0.9 * (1 - f), mk);
        blit(0, 0, 1 - f * 0.7, 1 - f);
        if (Math.random() < dt * 30) parts.push({ x: cx + (Math.random() - 0.5) * 8, y: cy, vx: (Math.random() - 0.5) * 8, vy: -15, col: Math.random() < 0.5 ? '#566c86' : '#333c57', t: 0, life: 1, g: -10, s: 2 });
        lights.push({ x: m.x, y: m.y, r: 4 * (1 - f) + 0.5, col: '#ffcd75' });
        break;
      }
      case 'koenig': { // Blitz, Krone fliegt hoch und fällt
        const mk = masks[m.key];
        if (mk && f < 0.3) blit(0, 0, 1, 1 - f / 0.3, mk);
        const kx = Math.round(bx + m.dir * f * 8), ky = Math.round(by - 22 - Math.sin(f * Math.PI) * 12 + f * 14);
        ctx.fillStyle = '#ffcd75'; ctx.fillRect(kx - 4, ky, 9, 3); ctx.fillRect(kx - 4, ky - 2, 1, 2); ctx.fillRect(kx, ky - 2, 1, 2); ctx.fillRect(kx + 4, ky - 2, 1, 2);
        ctx.fillStyle = '#b13e53'; ctx.fillRect(kx - 2, ky + 1, 1, 1); ctx.fillRect(kx + 2, ky + 1, 1, 1);
        lights.push({ x: m.x, y: m.y, r: 4 * (1 - f), col: '#9a4fc0', a: 0.8 });
        break;
      }
      case 'echse': { // thrashes, rolls over and goes still
        const shake = f < 0.6 ? Math.round(Math.sin(m.t * 45) * 2 * (1 - f / 0.6)) : 0;
        blit(shake, f > 0.6 ? (f - 0.6) * 8 : 0, 1, f < 0.7 ? 1 : 1 - (f - 0.7) / 0.3);
        if (!m.extra && f > 0.55) { m.extra = 1; burst(cx, cy + 4, 12, ['#b13e53', '#7d2b45', '#6b1d2a'], 20, 60, { up: 20 }); burst(cx, cy + 6, 10, ['#566c86', '#333c57'], 10, 30, { up: 5, g: -10, s: 2, life: 0.8 }); }
        break;
      }
      case 'krake': { // tentacles go limp, it sinks into the floor in a pool of ink
        const sy = 1 - f * 0.6, w = img.width, h = img.height * sy;
        ctx.globalAlpha = f < 0.75 ? 1 : 1 - (f - 0.75) / 0.25;
        ctx.drawImage(img, Math.round(bx - w / 2 + Math.sin(m.t * 20) * (1 - f)), Math.round(by - h + f * 3), w, h);
        ctx.globalAlpha = 1;
        if (Math.random() < dt * 25) parts.push({ x: cx + (Math.random() - 0.5) * 14, y: cy + 5, vx: (Math.random() - 0.5) * 20, vy: -10 - Math.random() * 15, col: Math.random() < 0.5 ? '#38b764' : '#1e6b3a', t: 0, life: 0.6, g: 60, s: 2 });
        break;
      }
      case 'drache': { // rears up, a last jet of fire into the air, then crashes down
        const up = f < 0.4 ? -Math.sin(f / 0.4 * Math.PI / 2) * 4 : -4 + (f - 0.4) / 0.6 * 7;
        blit(0, up, 1, f < 0.75 ? 1 : 1 - (f - 0.75) / 0.25);
        const mk = masks[m.key];
        if (mk && f < 0.4) { ctx.globalCompositeOperation = 'lighter'; blit(0, up, 1, 0.5 * (1 - f / 0.4), mk); ctx.globalCompositeOperation = 'source-over'; }
        if (f < 0.45 && Math.random() < dt * 60) parts.push({ x: cx + (Math.random() - 0.5) * 4, y: cy - 10, vx: (Math.random() - 0.5) * 24, vy: -60 - Math.random() * 40, col: Math.random() < 0.5 ? '#ef7d57' : '#ffcd75', t: 0, life: 0.5, g: 40, s: 2 });
        if (!m.extra && f > 0.8) { m.extra = 1; burst(cx, cy + 6, 18, ['#566c86', '#333c57', '#94b0c2'], 20, 60, { up: 10, s: 2, life: 0.7 }); }
        lights.push({ x: m.x, y: m.y, r: 5 * (1 - f) + 0.5, col: '#ef7d57', a: 0.8 });
        break;
      }
      case 'medusa': { // turns to stone from the feet up, then cracks and crumbles
        const st = stoneOf(m.key), w = img.width, h = img.height, x0 = Math.round(bx - w / 2), y0 = Math.round(by - h);
        if (f < 0.75) {
          const line = Math.round(h * (1 - Math.min(1, f / 0.5)));
          ctx.drawImage(img, 0, 0, w, line, x0, y0, w, line);
          if (st) ctx.drawImage(st, 0, line, w, h - line, x0, y0 + line, w, h - line);
          if (f > 0.5) {
            ctx.fillStyle = '#1a1c2c';
            const n = Math.floor((f - 0.5) * 40);
            for (let k = 0; k < n; k++) ctx.fillRect(x0 + 2 + ((k * 5) % (w - 4)), y0 + 2 + ((k * 7) % (h - 4)), 1, 2);
          }
        } else if (!m.extra) {
          m.extra = 1;
          burst(cx, cy, 18, ['#566c86', '#94b0c2', '#333c57', '#c9d4dc'], 30, 90, { up: 40, s: 2, life: 0.7 });
          burst(cx, cy + 5, 12, ['#94b0c2', '#566c86'], 5, 20, { up: 8, g: -20, s: 2, life: 1 });
        }
        break;
      }
      case 'tod': { // the robe falls apart into ash that drifts up; the scythe drops and clatters
        blit(0, f * 4, 1, 1 - f);
        if (Math.random() < dt * 50 * (1 - f)) parts.push({ x: cx + (Math.random() - 0.5) * 14, y: cy - Math.random() * 18, vx: (Math.random() - 0.5) * 10, vy: -20 - Math.random() * 20, col: Math.random() < 0.6 ? '#0d0e17' : '#5d275d', t: 0, life: 1.1, g: -8, s: 2 });
        const sf = Math.min(1, f / 0.6), sx = Math.round(bx + m.dir * (6 + sf * 4)), sy = Math.round(by - 20 + sf * sf * 18);
        ctx.fillStyle = '#8a5a3a'; for (let k = 0; k < 12; k++) ctx.fillRect(sx + Math.round(-m.dir * k * sf * 0.9), sy + Math.round(k * (1 - sf * 0.9)), 1, 1);
        ctx.fillStyle = '#c9d4dc'; ctx.fillRect(sx - (m.dir < 0 ? 5 : 0), sy - 1, 6, 1); ctx.fillRect(sx + m.dir * 5, sy, 1, 2);
        if (!m.extra && f > 0.6) { m.extra = 1; burst(sx, by - 2, 6, ['#c9d4dc', '#94b0c2'], 20, 50, { up: 30, s: 1, life: 0.4 }); }
        lights.push({ x: m.x, y: m.y, r: 2.5 * (1 - f) + 0.3, col: '#d08cff', a: 0.7 });
        break;
      }
      case 'mimik': { // the lid snaps shut once more, then the chest bursts and coins fly
        blit(Math.round(Math.sin(m.t * 60) * (f < 0.5 ? 1 : 0)), 0, 1 + (f < 0.5 ? 0 : (f - 0.5) * 0.3), f < 0.5 ? 1 : 1 - (f - 0.5) / 0.5);
        if (!m.extra && f > 0.5) { m.extra = 1; burst(cx, cy, 14, ['#ffcd75', '#c98a3a'], 30, 90, { up: 60, s: 2, life: 0.7 }); burst(cx, cy, 10, ['#8a5a3a', '#5a3a28'], 30, 70, { up: 30, s: 2, life: 0.6 }); }
        break;
      }
      case 'goblin': { // spins and spills its sack of gold
        blit(0, -Math.sin(f * Math.PI) * 5, 1, 1 - f);
        if (!m.extra && f > 0.3) { m.extra = 1; burst(cx, cy, 16, ['#ffcd75', '#c98a3a', '#f4f4f4'], 30, 100, { up: 70, s: 2, life: 0.8 }); }
        lights.push({ x: m.x, y: m.y, r: 2 * (1 - f), col: '#ffcd75', a: 0.6 });
        break;
      }
      case 'fuerst': { // Feuerexplosion, glühende Risse erlöschen
        blit(0, 0, 1, 1 - f);
        const mk = masks[m.key];
        if (mk) { ctx.globalCompositeOperation = 'lighter'; blit(0, 0, 1, (1 - f) * (0.5 + 0.5 * Math.sin(m.t * 30)), mk); ctx.globalCompositeOperation = 'source-over'; }
        lights.push({ x: m.x, y: m.y, r: 7 * (1 - f) + 1, col: '#ef7d57' });
        if (Math.random() < dt * 40) parts.push({ x: cx + (Math.random() - 0.5) * 20, y: cy - Math.random() * 16, vx: (Math.random() - 0.5) * 20, vy: -30, col: Math.random() < 0.5 ? '#ef7d57' : '#ffcd75', t: 0, life: 0.6, g: -20, s: 2 });
        break;
      }
    }
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.t += dt;
    if (p.t > p.life) { parts.splice(i, 1); continue; }
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.col; ctx.fillRect(Math.round(p.x) + ox, Math.round(p.y) + oy, p.s, p.s);
  }
  ctx.globalAlpha = 1;
}


// A north–south corridor one tile wide: the corpse lies along it instead of across it
const wallAt = (run: Run, x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || wallLike(run.tiles[y * W + x]);
function narrowNS(run: Run, x: number, y: number): boolean {
  return wallAt(run, x - 1, y) && wallAt(run, x + 1, y) && !wallAt(run, x, y - 1) && !wallAt(run, x, y + 1);
}

// Where a corpse may lie, in map pixels: its own tile plus each neighbouring tile that is not a wall
// (pure, tested). The picture is shifted into this box; whatever still sticks out is clipped away.
export function corpseRoom(run: Run, x: number, y: number): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: (wallAt(run, x - 1, y) ? x : x - 1) * TS, x1: (wallAt(run, x + 1, y) ? x + 1 : x + 2) * TS,
    y0: (wallAt(run, x, y - 1) ? y : y - 1) * TS, y1: (wallAt(run, x, y + 1) ? y + 1 : y + 2) * TS,
  };
}
// Shift a span [a, a + len) into [lo, hi) as far as possible (centred if it is longer)
export const fitSpan = (a: number, len: number, lo: number, hi: number) => len >= hi - lo ? Math.round((lo + hi - len) / 2) : Math.min(Math.max(a, lo), hi - len);

// Corpse decal: fades in, fire corpses glow and smoke for a few seconds (the image itself is cached).
// It stays on the floor: moved away from walls, and clipped to floor tiles where it would still overlap one.
function drawCorpse(ctx: CanvasRenderingContext2D, run: Run, d: Decal, ox: number, oy: number, lights: Light[], time: number) {
  const c = d.corpse!, glowing = d.ember && d.age < EMBER_T;
  const ci = corpseCanvas(sprites[c.src], c.kind, c.cause, c.v, reduced, glowing, c.vert);
  if (!ci) return;
  // anchor of the full grid: centred on the tile; lying across, the body's bottom 2 px below the tile
  const gx = d.x * TS + 8 - (ci.gw >> 1), gy = c.vert ? d.y * TS + 8 - (ci.gh >> 1) : d.y * TS + TS + 2 - ci.gh;
  const room = corpseRoom(run, d.x, d.y), w = ci.img.width, h = ci.img.height;
  const px = fitSpan(gx + ci.x, w, room.x0, room.x1), py = fitSpan(gy + ci.y, h, room.y0, room.y1);
  const a = (d.fade ? 1 - d.fade / DECAL_FADE : Math.min(1, d.age * 6)) * (1 - (1 - OLD_A) * Math.min(1, Math.max(0, d.age - OLD_T) / OLD_FADE));
  // pool under the body: a little wider than it, flat, centred on its lower half; spreads in POOL_T
  const grow = reduced ? 1 : Math.min(1, d.age / POOL_T), pw = Math.max(6, Math.round((w + 3) * (0.55 + 0.45 * grow))) & ~1;
  const ph = Math.max(3, Math.min(Math.round(pw * 0.45), h + 2));
  const pool = poolCanvas(c.kind, c.cause, pw, ph, c.v);
  ctx.save();
  ctx.beginPath();
  // floor tiles under the picture (walls cut it off)
  for (let ty = Math.floor(py / TS); ty <= Math.floor((py + h - 1) / TS); ty++) for (let tx = Math.floor(px / TS); tx <= Math.floor((px + w - 1) / TS); tx++) {
    if (!wallAt(run, tx, ty)) ctx.rect(tx * TS + ox, ty * TS + oy, TS, TS);
  }
  ctx.clip();
  if (pool) {
    ctx.globalAlpha = a * poolColors(c.kind, c.cause)![2];
    ctx.drawImage(pool, Math.round(px + w / 2 - pw / 2) + ox, Math.round(py + h - ph * 0.7) + oy);
  }
  ctx.globalAlpha = a;
  ctx.drawImage(ci.img, px + ox, py + oy);
  ctx.restore();
  if (glowing) {
    lights.push({ x: d.x, y: d.y, r: 1.4 * (1 - d.age / EMBER_T) + 0.4, col: '#ef7d57', a: 0.6 + 0.1 * Math.sin(time * 9 + d.x) });
    if (!reduced && Math.random() < 0.08 * (1 - d.age / EMBER_T)) parts.push({ x: d.x * TS + 4 + Math.random() * 8, y: d.y * TS + 9, vx: (Math.random() - 0.5) * 6, vy: -12, col: Math.random() < 0.5 ? '#566c86' : '#333c57', t: 0, life: 1.1, g: -6, s: 2 });
  }
  if (c.cause === 'frost' && d.age < 1.2) lights.push({ x: d.x, y: d.y, r: 1.2 * (1 - d.age / 1.2), col: '#73eff7', a: 0.4 });
}

// A short burst that tells the cause at the moment of death (particles only, Math.random is fine here)
function causeBurst(key: string, kind: string, cause: DeathCause, x: number, y: number) {
  const cx = x * TS + 8, cy = y * TS + 8, mat = materialOf(kind);
  const bleeds = mat === 'flesh' && !reduced, goo = mat === 'slime';
  const red = ['#b13e53', '#7d2b45', '#6b1d2a'], green = ['#38b764', '#1e6b3a', '#a7f070'];
  switch (cause) {
    case 'slash': if (bleeds) burst(cx, cy, 8, red, 30, 70, { up: 30 }); else if (goo) burst(cx, cy, 8, green, 30, 70, { up: 30 }); break;
    case 'arrow': if (bleeds) burst(cx, cy - 2, 4, red, 20, 50, { up: 20 }); break;
    case 'fire':
      burst(cx, cy, 10, ['#ef7d57', '#ffcd75', '#b13e53'], 10, 40, { up: 30, g: -40, s: 1, life: 0.8 });
      if (!reduced) burst(cx, cy - 2, 10, ['#566c86', '#333c57'], 5, 15, { up: 15, g: -15, s: 2, life: 1.4 });
      break;
    case 'frost': burst(cx, cy, 12, ['#73eff7', '#f4f4f4', '#41a6f6'], 30, 80, { up: 40, s: 1, life: 0.6 }); break;
    case 'magic': burst(cx, cy, 10, ['#d08cff', '#9a4fc0', '#f4f4f4'], 30, 70, { up: 20, g: 0, s: 1, life: 0.5 }); break;
    case 'blast':
      shatter(key, x, y, 3, 0.5);
      if (bleeds) burst(cx, cy, 10, red, 50, 110, { up: 40 });
      break;
    case 'poison': burst(cx, cy - 2, 12, ['#a7f070', '#38b764', '#1e6b3a'], 5, 20, { up: 8, g: -12, s: 2, life: 1.4 }); break;
    case 'crush': burst(cx, cy + 4, 10, ['#94b0c2', '#566c86'], 20, 50, { up: 5, g: 40, s: 1, life: 0.5 }); if (bleeds) burst(cx, cy + 4, 6, red, 30, 60, { up: 5 }); break;
  }
}
