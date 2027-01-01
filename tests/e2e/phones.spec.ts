import { expect, test, type Page } from '@playwright/test';
import { visit } from './helpers';

/** Whatever sticks out of the screen or is cut off inside its own panel. */
const sticksOut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('button, input, .choice, h2, .toggle')) {
      const r = e.getBoundingClientRect();
      if (!r.width) continue;
      const box = e.closest('.panel')?.getBoundingClientRect();
      if (r.left < (box?.left ?? 0) - 1 || r.right > (box?.right ?? innerWidth) + 1) out.push(e.getAttribute('aria-label') || e.textContent || e.className);
    }
    for (const e of document.querySelectorAll('.sheet-body')) if (e.scrollWidth > e.clientWidth + 1) out.push('panel scrolls sideways');
    if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
    return out;
  });

for (const [width, height, lang] of [[320, 568, 'en'], [344, 882, 'fa'], [375, 553, 'en'], [360, 640, 'fa'], [430, 932, 'en'], [568, 320, 'en'], [740, 360, 'fa']] as const)
  test(`every page fits a ${width}x${height} phone (${lang})`, async ({ browser }) => {
    const page = await visit(browser, { settings: { lang, quality: 'flat' }, context: { viewport: { width, height }, hasTouch: true, isMobile: true } });
    await expect(page.locator('#boot')).toHaveCount(0);
    const check = async (name: string) => {
      await page.waitForTimeout(350);
      expect(await sticksOut(page), name).toEqual([]);
    };
    await check('menu');
    const back = () => page.keyboard.press('Escape');
    for (const i of [0, 1, 2]) {
      await page.locator('.menu-play .btn').nth(i).click();
      await check(`start ${i}`);
      await back();
    }
    for (const i of [0, 1, 2, 3]) {
      await page.locator('.menu-list button').nth(i).click();
      await check(`page ${i}`);
      if (i === 3)
        for (const k of [1, 2, 3, 4, 0]) {
          await page.getByRole('tab').nth(k).click();
          await check(`settings ${k}`);
        }
      await back();
    }
    await page.locator('.menu-play .btn').nth(1).click();
    await page.locator('.sheet-foot .primary').click();
    await expect(page.locator('.lobby')).toBeVisible({ timeout: 25_000 });
    for (const k of [0, 1, 2]) {
      await page.getByRole('tab').nth(k).click();
      await check(`lobby ${k}`);
    }
  });

test('the loading screen covers the start and leaves when the table is drawn', async ({ browser }) => {
  const page = await visit(browser, { settings: { quality: 'auto', anim: 'full' } });
  await expect(page.locator('#boot')).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('.menu-list button')).toHaveText(['How to Play', 'Statistics', 'Customize', 'Settings']);
});

test('a game that cannot be fetched says so instead of loading for ever', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('**/assets/index-*.js', (r) => r.abort());
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Reload/ })).toBeVisible();
});
