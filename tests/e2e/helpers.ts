import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

export interface Start {
  settings?: Record<string, unknown>;
  name?: string | null;
  url?: string;
  context?: BrowserContextOptions;
}

/** A fresh, independent browser profile with chosen settings. */
export async function visit(browser: Browser, o: Start = {}): Promise<Page> {
  const ctx = await browser.newContext(o.context);
  await seed(ctx, o);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto(o.url ?? '/');
  return page;
}

export async function seed(target: { addInitScript: Page['addInitScript'] }, o: Start): Promise<void> {
  await target.addInitScript(
    ([settings, name]) => {
      if (!localStorage.getItem('hokm:settings')) localStorage.setItem('hokm:settings', JSON.stringify({ version: 1, state: { lang: 'en', muted: true, anim: 'reduced', quality: 'low', ...(settings as object) } }));
      if (name && !localStorage.getItem('hokm:profile')) localStorage.setItem('hokm:profile', JSON.stringify({ version: 1, state: { name, avatar: 'lion' } }));
    },
    [o.settings ?? {}, o.name === undefined ? 'Tester' : o.name] as const,
  );
}

export const startSolo = async (page: Page) => {
  await page.locator('.menu-play .primary').click();
  await page.locator('.sheet-foot .primary').click();
  await expect(page.locator('.hud')).toBeVisible();
};

/** Makes one move if this player has one to make. */
export const move = (page: Page): Promise<string> =>
  page.evaluate(() => {
    if (document.querySelector('.results')) return 'done';
    const go = document.querySelector<HTMLElement>('.suits .go button:not(:disabled)');
    if (go) return go.click(), 'trump';
    const suit = document.querySelector<HTMLElement>('.suits button:not(:disabled)');
    if (suit) return suit.click(), 'suit';
    const card = document.querySelector<HTMLElement>('.hand button[aria-disabled=false]');
    if (card) return card.click(), 'card';
    return '';
  });

export async function playOut(pages: Page[], ms = 70_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await Promise.all(pages.map(move));
    if (r.every((x) => x === 'done')) return;
    await pages[0]!.waitForTimeout(40);
  }
  throw new Error('The match did not finish in time');
}

/** Plays on until it is this player's turn with a full view of the hand. */
export async function untilTurn(page: Page, cards = 13): Promise<void> {
  await expect(async () => {
    const waiting = await page.locator('.suits button').count();
    if (waiting) await move(page);
    expect(await page.locator('.hand button').count()).toBe(cards);
    expect(await page.locator('.hand button[aria-disabled=false]').count()).toBeGreaterThan(0);
  }).toPass({ timeout: 25_000, intervals: [60] });
}

export const scores = (page: Page) => page.locator('.score').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
