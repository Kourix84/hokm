import { expect, test, type Browser, type Page } from '@playwright/test';
import { move, playOut, scores, visit } from './helpers';

/** Uses the real public PeerServer and real WebRTC between separate browser profiles. */
const quick = { quality: 'flat', confirm: false, target: 3 };

async function host(browser: Browser, humans: 2 | 3 | 4, more: Record<string, unknown> = {}): Promise<{ page: Page; link: string }> {
  const page = await visit(browser, { name: 'Hossein', settings: { ...quick, ...more } });
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.locator('.choice', { hasText: `${humans} players` }).first().click();
  await page.locator('.choice', { hasText: 'Fast' }).click();
  await page.locator('.sheet-foot .primary').click();
  await expect(page.getByTestId('code')).toBeVisible({ timeout: 25_000 });
  return { page, link: (await page.getByTestId('link').textContent())! };
}
async function join(browser: Browser, link: string, name: string, more: Record<string, unknown> = {}): Promise<Page> {
  const page = await visit(browser, { url: link, name: null, settings: { ...quick, ...more } });
  await expect(page.locator('.invited')).toBeVisible({ timeout: 25_000 });
  await page.locator('input.text').fill(name);
  await page.locator('.sheet-foot .primary').click();
  await expect(page.locator('.lobby')).toBeVisible({ timeout: 15_000 });
  return page;
}
const ready = (p: Page) => p.locator('.lobby .sheet-foot .btn').last().click();
const start = async (h: Page) => {
  await expect(h.getByRole('button', { name: 'Start Game' })).toBeEnabled();
  await h.getByRole('button', { name: 'Start Game' }).click();
};

test('two people and two computers play a whole match and a rematch', async ({ browser }) => {
  // Rooms have no instant pace, so up to five full hands take a few minutes.
  test.setTimeout(270_000);
  const h = await host(browser, 2);
  expect(h.link).toMatch(/^http:\/\/localhost:4173\/\?room=[A-Z2-9]{6}$/);
  const g = await join(browser, h.link, 'Mina');
  await ready(g);
  await start(h.page);
  await playOut([h.page, g], 220_000);
  const a = await h.page.locator('.verdict .nums').textContent();
  expect(await g.locator('.verdict .nums').textContent()).toBe(a);
  await g.getByRole('button', { name: 'Rematch' }).click();
  await expect(h.page.locator('.results')).toContainText('Mina');
  await h.page.getByRole('button', { name: 'Rematch' }).click();
  await expect(g.locator('.results')).toHaveCount(0);
  await expect.poll(() => scores(g)).toEqual(['Your Team: Match 0, Tricks 0', 'Opponents: Match 0, Tricks 0']);
});

test('three people: reactions, swap request, refresh and reconnect', async ({ browser }) => {
  const h = await host(browser, 3);
  const [a, b] = await Promise.all([join(browser, h.link, 'Ali'), join(browser, h.link, 'Bita')]);
  await expect(h.page.getByRole('tab', { name: 'Players 3/3' })).toHaveAttribute('aria-selected', 'true');
  await a.getByRole('button', { name: 'Change seats' }).click();
  await a.locator('.seatrow', { hasText: 'Bita' }).getByRole('button', { name: 'Ask to swap' }).click();
  await b.getByRole('button', { name: 'Accept' }).click();
  await expect(a.getByText('wants to swap')).toHaveCount(0);
  await Promise.all([ready(a), ready(b)]);
  await start(h.page);
  await expect(b.locator('.hud')).toBeVisible();
  await a.getByRole('button', { name: 'React' }).click();
  await a.locator('.phrases button').first().click();
  await expect(b.locator('.bubble')).toBeVisible();
  await b.reload();
  await expect(b.locator('.hud')).toBeVisible({ timeout: 25_000 });
  for (let i = 0; i < 60; i++) {
    await Promise.all([h.page, a, b].map(move));
    await b.waitForTimeout(80);
  }
  await expect.poll(async () => new Set((await Promise.all([h.page, a, b].map((p) => p.locator('.hud .score').evaluateAll((e) => e.map((x) => x.textContent!.replace(/\D+/g, ' ')).sort().join('|'))))).map(String)).size, { timeout: 10_000 }).toBe(1);
});

test('four people, a fifth is told the room is full, a removed guest is told why', async ({ browser }) => {
  const h = await host(browser, 4);
  const guests = await Promise.all(['Ali', 'Bita', 'Cina'].map((n) => join(browser, h.link, n)));
  const late = await visit(browser, { url: h.link, settings: quick });
  await expect(late.getByRole('heading', { name: 'This room is full' })).toBeVisible({ timeout: 25_000 });
  await h.page.getByRole('button', { name: /Remove .*Cina/ }).click();
  await expect(guests[2]!.getByRole('heading', { name: 'You were removed from the room' })).toBeVisible();
  await h.page.getByRole('button', { name: 'Close Room' }).click();
  await h.page.getByRole('button', { name: 'Close Room' }).last().click();
  await expect(guests[0]!.getByRole('heading', { name: 'The host closed the room' })).toBeVisible({ timeout: 20_000 });
});

test('a leaving guest is replaced by the computer and the match goes on', async ({ browser }) => {
  const h = await host(browser, 2);
  const g = await join(browser, h.link, 'Mohammad-Hossein');
  await ready(g);
  await start(h.page);
  await expect(g.locator('.hud')).toBeVisible();
  // On landscape phones a long name stays clear of the buttons and the connection status.
  for (const width of [568, 667, 740, 844, 932]) {
    await h.page.setViewportSize({ width, height: 375 });
    await expect
      .poll(() =>
        h.page.evaluate(() => {
          const plate = document.querySelector('.plate[data-seat="2"]')!.getBoundingClientRect();
          return [...document.querySelectorAll('.hud .icon, .hud .score, .hud .trumpbox, .hud .net')].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.left < plate.right - 1 && r.right > plate.left + 1 && r.top < plate.bottom - 1 && r.bottom > plate.top + 1;
          }).length;
        }),
      )
      .toBe(0);
  }
  await g.getByRole('button', { name: 'Leave Room' }).click();
  await g.getByRole('button', { name: 'Leave Room' }).last().click();
  await expect(h.page.locator('.plate', { hasText: 'Computer is playing' })).toBeVisible({ timeout: 15_000 });
  // The computer finishes this hand in the empty seat and the next one is dealt.
  await expect(async () => {
    await move(h.page);
    await expect(h.page.locator('.trumpbox')).toContainText('Hand 2', { timeout: 50 });
  }).toPass({ timeout: 60_000, intervals: [60] });
});

test('an unknown code is explained and never opens a room', async ({ browser }) => {
  const p = await visit(browser, { settings: quick });
  await p.getByRole('button', { name: 'Join Room' }).click();
  await p.locator('.code-input').fill('ab');
  await p.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(p.getByText('Codes have six characters')).toBeVisible();
  await p.locator('.code-input').fill('https://example.com/?room=zzzzzz');
  await expect(p.locator('.code-input')).toHaveValue('ZZZZZZ');
  await p.getByRole('button', { name: 'Join', exact: true }).click();
  // The host may just be away sending the link, so the guest keeps looking and says so.
  await expect(p.getByRole('heading', { name: 'Nobody has opened yet' })).toBeVisible({ timeout: 25_000 });
  await expect(p.getByText(/Looking for room .?ZZZZZZ/)).toBeVisible();
  await expect(p.locator('.lobby')).toHaveCount(0);
  await p.getByRole('button', { name: 'Return to Home' }).click();
  await expect(p.locator('.menu-play')).toBeVisible();
});

test('a guest whose network blocks direct connections plays through the relay', async ({ browser }) => {
  const h = await host(browser, 2);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => void delete (window as { RTCPeerConnection?: unknown }).RTCPeerConnection);
  const g = await ctx.newPage();
  await g.goto(h.link);
  await expect(g.locator('.invited')).toBeVisible({ timeout: 25_000 });
  await g.locator('input.text').fill('Nader');
  await g.locator('.sheet-foot .primary').click();
  await expect(h.page.locator('.seatrow', { hasText: 'Nader' })).toBeVisible({ timeout: 10_000 });
  await ready(g);
  await start(h.page);
  await expect(g.locator('.hud')).toBeVisible();
  await expect(async () => {
    await Promise.all([h.page, g].map(move));
    await expect(g.locator('.hud')).toContainText(/Tricks[1-9]/, { timeout: 50 });
  }).toPass({ timeout: 60_000, intervals: [80] });
});

test('the room has tabs and a way out', async ({ browser }) => {
  const { page } = await host(browser, 2);
  await expect(page.getByRole('tab', { name: 'Invite' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.locator('.choice', { hasText: '4 players' }).click();
  await page.getByRole('tab', { name: /Players 1\/4/ }).click();
  await expect(page.locator('.seatrow')).toHaveCount(4);
  await page.getByRole('button', { name: 'Close Room' }).click();
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.lobby')).toBeVisible();
  await page.getByRole('button', { name: 'Close Room' }).click();
  await page.getByRole('button', { name: 'Close Room' }).last().click();
  await expect(page.locator('.menu-play')).toBeVisible();
});
