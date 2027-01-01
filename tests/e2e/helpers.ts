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
    // Two players: throw cards away, then keep or pass what the stock offers.
    const away = document.querySelector<HTMLButtonElement>('.chooser button');
    if (away && !away.disabled) return away.click(), 'discard';
    if (away) return document.querySelector<HTMLElement>('.hand button[aria-pressed=false]')?.click(), 'pick';
    const offer = document.querySelectorAll<HTMLElement>('.draft-go button:not(:disabled)');
    if (offer.length) return offer[Math.random() < 0.5 ? 0 : 1]!.click(), 'draft';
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

/** Uses the real public PeerServer and real WebRTC between separate browser profiles. */
export const quick = { quality: 'flat', confirm: false, target: 3 };

export async function host(browser: Browser, humans: 2 | 3 | 4, more: Record<string, unknown> = {}, game?: string): Promise<{ page: Page; link: string }> {
  const page = await visit(browser, { name: 'Hossein', settings: { ...quick, ...more } });
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.locator('.choice', { hasText: `${humans} players` }).first().click();
  if (game) await page.locator('.choice', { hasText: game }).last().click();
  await page.locator('.choice', { hasText: 'Fast' }).click();
  await page.locator('.sheet-foot .primary').click();
  await expect(page.getByTestId('code')).toBeVisible({ timeout: 25_000 });
  return { page, link: (await page.getByTestId('link').textContent())! };
}
export async function join(browser: Browser, link: string, name: string, more: Record<string, unknown> = {}): Promise<Page> {
  const page = await visit(browser, { url: link, name: null, settings: { ...quick, ...more } });
  await expect(page.locator('.invited')).toBeVisible({ timeout: 25_000 });
  await page.locator('input.text').fill(name);
  await page.locator('.sheet-foot .primary').click();
  await expect(page.locator('.lobby')).toBeVisible({ timeout: 15_000 });
  return page;
}
export const ready = (p: Page) => p.locator('.lobby .sheet-foot .btn').last().click();
export const start = async (h: Page) => {
  await expect(h.getByRole('button', { name: 'Start Game' })).toBeEnabled();
  await h.getByRole('button', { name: 'Start Game' }).click();
};
