// Renders public/icons from one SVG. Run with: npm run icons (needs Google Chrome).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const spade = 'M0 -1C.18 -.62 .92 -.2 .92 .3C.92 .68 .62 .86 .36 .8C.24 .77 .14 .68 .09 .58C.12 .78 .2 .92 .36 1H-.36C-.2 .92 -.12 .78 -.09 .58C-.14 .68 -.24 .77 -.36 .8C-.62 .86 -.92 .68 -.92 .3C-.92 -.2 -.18 -.62 0 -1Z';
const K = '#17303a';
/** Matchbox label: sun rays, a red spade with a paper edge and an ink drop. */
const svg = (pad, round) => {
  const k = 256 * (1 - pad);
  const s = k * 0.68;
  const rays = Array.from({ length: 12 }, (_, i) => `<path d="M0 0L-52 -400H52Z" transform="rotate(${i * 30})"/>`).join('');
  const frame = round ? `<rect x="11" y="11" width="490" height="490" rx="${round - 11}" fill="none" stroke="${K}" stroke-width="22"/>` : '';
  const mark = (dx, fill, stroke, w) => `<path transform="translate(${dx} ${dx}) scale(${s})" d="${spade}" fill="${fill}" stroke="${stroke}" stroke-width="${w / s}" stroke-linejoin="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="r"><rect width="512" height="512" rx="${round}"/></clipPath></defs><g clip-path="url(#r)"><rect width="512" height="512" fill="#e8a62b"/><g transform="translate(256 256)"><g fill="#f2bd45">${rays}</g>${mark(k * 0.07, K, K, k * 0.2)}${mark(0, '#fff9ea', '#fff9ea', k * 0.2)}${mark(0, '#c22a2a', K, k * 0.05)}</g>${frame}</g></svg>`;
};
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon.svg', svg(0.1, 96));
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [name, size, pad, round] of [['icon-192.png', 192, 0.1, 96], ['icon-512.png', 512, 0.1, 96], ['maskable-512.png', 512, 0.3, 0], ['apple-touch-icon.png', 180, 0.14, 0]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg(pad, round)}`);
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: true });
}
await browser.close();
