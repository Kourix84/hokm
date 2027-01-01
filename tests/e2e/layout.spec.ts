import { expect, test, type Page } from '@playwright/test';
import { startSolo, untilTurn, visit } from './helpers';

const SIZES = [[320, 568], [344, 882], [360, 800], [375, 553], [390, 844], [393, 852], [430, 932], [768, 1024], [1366, 768], [1920, 1080], [2560, 1440], [568, 320], [667, 331], [844, 390], [932, 430]] as const;

const noOverflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight);

for (const [width, height] of SIZES) {
  test(`${width}x${height}: all 13 cards readable, controls on screen`, async ({ browser }) => {
    const lang = width % 4 === 0 ? 'en' : 'fa';
    const p = await visit(browser, { settings: { pace: 'fast', lang, quality: width > 1400 ? 'low' : 'auto' }, context: { viewport: { width, height }, hasTouch: width < 1000 } });
    const menu = await p.locator('.menu button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1; }).map((e) => e.textContent));
    expect(menu).toEqual([]);
    await startSolo(p);
    await untilTurn(p);
    await p.mouse.move(width / 2, height * 0.35);
    await p.waitForTimeout(400);
    expect(await noOverflow(p)).toBe(true);
    // For each card, the corner with rank and suit must be on screen and on top.
    const hidden = await p.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>('.hand button')];
      return cards.filter((c) => {
        const m = new DOMMatrix(getComputedStyle(c).transform);
        const w = c.offsetWidth;
        const h = c.offsetHeight;
        // Points in card coordinates, rotated around its centre like the CSS does.
        return ![[0.09, 0.07], [0.09, 0.2], [0.17, 0.12]].every(([u, v]) => {
          const q = new DOMPoint((u! - 0.5) * w, (v! - 0.5) * h).matrixTransform(new DOMMatrix([m.a, m.b, m.c, m.d, m.e + w / 2, m.f + h / 2]));
          return q.x > 0 && q.x < innerWidth && q.y > 0 && q.y < innerHeight && document.elementFromPoint(q.x, q.y)?.closest('button') === c;
        });
      }).map((c) => c.dataset.card);
    });
    expect(hidden).toEqual([]);
    // Every player gets the longest name a room allows, so the result does not depend on who was dealt in.
    await p.locator('.plate bdi').evaluateAll((els) => els.forEach((e) => (e.textContent = 'Mohammad-Hossein')));
    // Score, buttons and name plates stay on screen and the HUD boxes do not collide.
    const bad = await p.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect();
      const out: string[] = [];
      const all = [...document.querySelectorAll('.score, .trumpbox, .hud .icon, .actions .icon, .plate')];
      for (const e of all) if (r(e).left < -1 || r(e).right > innerWidth + 1 || r(e).top < -1 || r(e).bottom > innerHeight + 1) out.push(`off: ${e.className} ${e.textContent}`);
      // Long names are shortened inside their plate, never drawn past it.
      for (const e of document.querySelectorAll('.plate .name > *')) {
        const box = r(e.closest('.plate')!);
        if (r(e).left < box.left - 1 || r(e).right > box.right + 1) out.push(`spills: ${e.textContent || e.getAttribute('class')}`);
      }
      const boxes = [...document.querySelectorAll('.score, .trumpbox, .hud .icon, .plate')];
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        const x = Math.min(r(a).right, r(b).right) - Math.max(r(a).left, r(b).left);
        const y = Math.min(r(a).bottom, r(b).bottom) - Math.max(r(a).top, r(b).top);
        if (x > 1 && y > 1) out.push(`overlap: ${a.textContent} / ${b.textContent}`);
      }));
      return out;
    });
    expect(bad).toEqual([]);
    await p.screenshot({ path: `test-results/sizes/${width}x${height}-${lang}.png` });
  });
}

test('Persian mirrors the interface but never the table', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  const order = () => p.locator('.hand button').evaluateAll((b) => b.map((x) => ({ c: (x as HTMLElement).dataset.card, x: Math.round(new DOMMatrix(getComputedStyle(x).transform).e) })));
  const seats = () => p.locator('.plate').evaluateAll((b) => b.map((x) => [x.getAttribute('data-seat'), Math.round((x.getBoundingClientRect().left + x.getBoundingClientRect().right) / 2 / 200)]));
  await p.mouse.move(683, 300);
  await p.waitForTimeout(500);
  const before = [await order(), await seats()];
  await p.getByRole('button', { name: 'Settings' }).click();
  await p.locator('.choice', { hasText: 'فارسی' }).click();
  await expect(p.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(p.getByRole('heading', { name: 'تنظیمات' })).toBeVisible();
  await p.keyboard.press('Escape');
  await p.mouse.move(683, 300);
  await p.waitForTimeout(500);
  expect([await order(), await seats()]).toEqual(before);
  // No English left behind on the game screen, apart from the nickname.
  const latin = await p.evaluate(() => (document.querySelector('.game') as HTMLElement).innerText.replace(/Tester/g, '').match(/[A-Za-z]{2,}/g));
  expect(latin).toBeNull();
});
