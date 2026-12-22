import type { BuildingKind, Res, ZombieKind } from '../config';
import { C, looks } from '../render/palette';
import { buildingSprite, zombieSprite } from '../render/sprites';
import type { Cost } from '../state';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 1234 -> 1,234 and 12345 -> 12.3k */
export function num(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return Math.floor(n).toLocaleString('en');
}
export const rate = (n: number) => Math.abs(n) < 0.005 ? '0/s' : `${n < 0 ? '−' : '+'}${Math.abs(n) >= 100 ? num(Math.abs(n)) : Math.abs(n).toFixed(Math.abs(n) < 10 ? (Math.abs(n) < 1 ? 2 : 1) : 0)}/s`;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export function span(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return plural(m, 'minute');
  const h = Math.floor(m / 60);
  return `${plural(h, 'hour')}${m % 60 ? ` ${plural(m % 60, 'minute')}` : ''}`;
}

const svg = (body: string, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const ICON = {
  scrap: svg(`<path d="M7 3h10l5 9-5 9H7l-5-9z" fill="${C.lamp}"/><circle cx="12" cy="12" r="4" fill="#102b33"/>`),
  food: svg('<path d="M13 9c5 1 5 5 2 8-3 3-9 5-10 4s1-7 4-10c1-1 2-2 4-2z" fill="#f2a14a"/><path d="M14 9c0-4 1-6 3-7 0 2 0 3-1 4 2-1 4-1 6 0-1 2-4 3-8 3z" fill="#9be08a"/>'),
  parts: svg(`<path d="M10 2h4l.6 2.8 2.4 1 2.4-1.6 2.6 2.8-1.5 2.4 1 2.4L22 12v2l-2.8.8-1 2.4 1.5 2.4-2.6 2.4-2.4-1.5-2.4 1L12 22h-2l-.8-2.8-2.4-1L4.4 19.700 2 17l1.500-2.400-1-2.400L2 12v-2l2.800-.6 1-2.400L4.200 4.600 7 2l2.400 1.500z" fill="${C.part}"/><circle cx="12" cy="12" r="3.600" fill="#102b33"/>`),
  legacy: svg(`<path d="M12 2l3 6.500 7 .8-5.200 4.800 1.400 7L12 17.600 5.800 21l1.400-7L2 9.300l7-.8z" fill="${C.lamp}"/>`),
  people: svg('<circle cx="9" cy="8" r="4"/><path d="M2 20c0-4 3-7 7-7s7 3 7 7zM16 5a3.500 3.500 0 0 1 0 7M18 14c2.500.7 4 3 4 6h-3"/>'),
  camp: svg('<path d="M12 4 2 20h7l3-6 3 6h7z"/>'),
  star: svg('<path d="M12 2l3 6.500 7 .8-5.200 4.800 1.400 7L12 17.600 5.800 21l1.400-7L2 9.300l7-.8z"/>'),
  menu: svg('<path d="M3 5h18v3H3zM3 10.500h18v3H3zM3 16h18v3H3z"/>'),
  pause: svg('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>'),
  play: svg('<path d="M6 3l15 9-15 9z"/>'),
  close: svg('<path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'),
  strike: svg('<path d="M12 1v6M12 17v6M1 12h6M17 12h6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" stroke-width="2.500"/>'),
  fix: svg('<path d="M21 6.500a5.500 5.500 0 0 1-7.500 5.100L6 19.200a2.300 2.300 0 0 1-3.200-3.200l7.600-7.500A5.500 5.500 0 0 1 17.300 1.500L14 4.800l1 3.200 3.200 1z"/>'),
};
export const resIcon = (r: Res) => ICON[r];

export function cost(c: Cost, have: { scrap: number; parts: number }): string {
  const one = (r: 'scrap' | 'parts') => (c[r] ? `<span class="cost${have[r] < c[r] ? ' short' : ''}">${ICON[r]}${num(c[r])}</span>` : '');
  return one('scrap') + one('parts');
}

const urls = new Map<string, string>();
const url = (key: string, cv: () => HTMLCanvasElement) => {
  let u = urls.get(key);
  if (!u) urls.set(key, (u = cv().toDataURL()));
  return u;
};
export const buildingImg = (kind: BuildingKind, level = 1) =>
  `<img class="b-img" alt="" src="${url(`b${kind}${level}`, () => composite(kind, level))}">`;
export const zombieImg = (kind: ZombieKind, boss = 0) =>
  `<img class="z-img${kind === 'boss' ? ' boss' : ''}" alt="" src="${url(`z${kind}${boss}`, () => zombieSprite(kind, 1, Math.max(0, boss)))}">`;

/** Building picture with its barrel on, for the build bar. */
function composite(kind: BuildingKind, level: number) {
  const base = buildingSprite(kind, level);
  const cv = document.createElement('canvas');
  cv.width = base.width;
  cv.height = base.height;
  const c = cv.getContext('2d')!;
  c.drawImage(base, 0, 0);
  if (kind === 'gun' || kind === 'flame' || kind === 'sniper') {
    c.translate(48, 48 + (kind === 'sniper' ? 10 : 42));
    c.rotate(-0.5);
    c.drawImage(barrels(kind), -67, -67);
  }
  return cv;
}
import { barrelSprite as barrels } from '../render/sprites';

export function portrait(look: number, hurt = false): string {
  const l = looks(look);
  const hair = [
    '<path d="M11 21c-1-11 5-14 13-14s14 4 13 14c-3-6-7-8-13-8s-10 2-13 8z"/>',
    '<path d="M10 28C8 12 15 6 24 6s16 6 14 22c-2-3-2-9-5-13-6 1-12 1-18 0-3 4-3 10-5 13z"/>',
    '<path d="M11 20c0-9 6-13 13-13s13 4 13 13l-4-5H15z"/><circle cx="24" cy="6" r="5"/>',
    '<path d="M10 18h28c0-7-6-12-14-12s-14 5-14 12zM10 17h33v3H10z"/>',
    '<path d="M12 19c-2-6 1-8 3-8 0-4 5-6 8-3 3-3 8-1 8 2 4 0 6 4 5 9-3-4-7-5-12-5s-9 1-12 5z"/>',
  ][l.style];
  const brow = ['M17 21h5M26 21h5', 'M17 22l5-2M26 20l5 2', 'M17 20l5 2M26 22l5-2'][l.brow];
  const extra = ['', `<path d="M15 31c2 6 16 6 18 0 0 9-4 10-9 10s-9-1-9-10z" fill="${l.hair}"/>`,
    '<g fill="none" stroke="#102b33" stroke-width="1.500"><circle cx="19" cy="25" r="4"/><circle cx="29" cy="25" r="4"/><path d="M23 25h2"/></g>', '',
    '<path d="M30 28l4 4" stroke="rgba(90,30,20,.5)" stroke-width="1.500"/>'][l.extra];
  return `<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="9" fill="#2b5b58"/>
    <path d="M7 48c0-9 7-12 17-12s17 3 17 12z" fill="${l.style === 3 ? '#4d6a70' : l.shirt}"/><rect x="20" y="31" width="8" height="9" fill="${l.skin}"/>
    <ellipse cx="24" cy="24" rx="11" ry="13" fill="${l.skin}"/>${extra}<g fill="${l.style === 3 ? l.shirt : l.hair}">${hair}</g>
    <path d="${brow}" stroke="${l.hair}" stroke-width="1.500" stroke-linecap="round"/><circle cx="19.500" cy="25" r="1.600" fill="#102b33"/><circle cx="28.500" cy="25" r="1.600" fill="#102b33"/>
    <path d="${hurt ? 'M20 33c2-2 6-2 8 0' : 'M20 31c2 2 6 2 8 0'}" stroke="#5a2a20" stroke-width="1.500" fill="none" stroke-linecap="round"/>
    ${hurt ? '<path d="M11 18l26-5v5l-26 5z" fill="#f3ecd8"/>' : ''}</svg>`;
}
