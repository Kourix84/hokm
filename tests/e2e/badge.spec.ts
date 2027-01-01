import { expect, test, type Page } from '@playwright/test';
import { startSolo, visit } from './helpers';

/** Free Netlify sites get a badge that swallows every tap in the bottom right corner. */
const BOX = { w: 197, h: 64 };
const addBadge = (page: Page) =>
  page.evaluate(({ w, h }) => {
    const f = document.createElement('iframe');
    f.id = 'nl-badge-frame';
    f.style.cssText = `position:fixed;right:0;bottom:0;width:${w}px;height:${h}px;border:0;z-index:2147483645;background:#0a3`;
    document.body.append(f);
  }, BOX);

/** Names of controls that reach under the badge. Parts scrolled out of a panel do not count. */
const covered = (page: Page) =>
  page.evaluate(({ w, h }) => {
    const x = innerWidth - w;
    const y = innerHeight - h;
    return [...document.querySelectorAll<HTMLElement>('button, input, .choice, .toggle')].filter((e) => {
      const r = e.getBoundingClientRect();
      if (!r.width || r.right <= x + 1 || r.bottom <= y + 1 || r.left >= innerWidth || r.top >= innerHeight) return false;
      const box = e.closest('.sheet-body')?.getBoundingClientRect();
      return !box || Math.min(r.bottom, box.bottom) > y + 1;
    }).map((e) => e.getAttribute('aria-label') ?? e.textContent);
  }, BOX);

for (const lang of ['en', 'fa'] as const)
  for (const [width, height] of [[320, 568], [360, 740], [375, 553], [568, 320], [844, 390], [1366, 768]] as const)
    test(`nothing hides under the badge: ${lang} ${width}x${height}`, async ({ browser }) => {
      const page = await visit(browser, { settings: { lang, quality: 'flat', pace: 'instant' }, context: { viewport: { width, height } } });
      await addBadge(page);
      await expect.poll(() => covered(page), { message: 'menu' }).toEqual([]);
      await page.locator('.menu-play .btn').nth(1).click();
      await page.waitForTimeout(400);
      expect(await covered(page), 'create room').toEqual([]);
      await page.locator('.sheet-foot .primary').click();
      await expect(page.locator('.lobby')).toBeVisible({ timeout: 25_000 });
      for (const i of [0, 1, 2]) {
        await page.getByRole('tab').nth(i).click();
        expect(await covered(page), `lobby tab ${i}`).toEqual([]);
      }
      // Without the mark of its tab the room is offered in the menu instead of opening by itself.
      await page.evaluate(() => sessionStorage.clear());
      await page.goto('/');
      await addBadge(page);
      await expect(page.locator('.menu-play .resume')).toHaveCount(1);
      await expect.poll(() => covered(page), { message: 'menu with a room' }).toEqual([]);
      await startSolo(page);
      await expect
        .poll(async () => {
          await page.evaluate(() => (document.querySelector<HTMLElement>('.suits .go button:not(:disabled)') ?? document.querySelector<HTMLElement>('.suits button:not(:disabled)'))?.click());
          return page.locator('.hand button').count();
        }, { timeout: 15_000 })
        .toBeGreaterThan(11);
      expect(await covered(page), 'game').toEqual([]);
      // Making room for the badge must not push the other end of the hand off the screen.
      const cut = await page.locator('.hand button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().left < 0).map((e) => e.getAttribute('aria-label')));
      expect(cut, 'cards cut off on the left').toEqual([]);
      // The fullest menu: a room and a match to go back to.
      await page.goto('/');
      await addBadge(page);
      await expect(page.locator('.menu-play .resume')).toHaveCount(2);
      await expect.poll(() => covered(page), { message: 'menu with both' }).toEqual([]);
      const over = await page.locator('.menu-play .btn').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().top < 0).map((e) => e.textContent));
      expect(over, 'buttons whose text does not fit').toEqual([]);
    });
