import { expect, test, type Page } from '@playwright/test';
import { host, join, move, ready, start } from './helpers';

const hand = (p: Page) => p.locator('.hand button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.card).join());
const playUntil = async (pages: Page[], done: () => Promise<unknown>, timeout = 60_000) =>
  expect(async () => {
    await Promise.all(pages.map(move));
    await done();
  }).toPass({ timeout, intervals: [70] });
const tricks = (p: Page) => expect(p.locator('.hud')).toContainText(/Tricks[1-9]/, { timeout: 50 });

test('two-player Hokm: the host reloads, then leaves, and the friend plays on', async ({ browser }) => {
  test.setTimeout(150_000);
  const h = await host(browser, 2, {}, 'Just the two of you');
  const g = await join(browser, h.link, 'Mina');
  await expect(h.page.locator('.seatrow')).toHaveCount(2);
  await ready(g);
  await start(h.page);
  await playUntil([h.page, g], () => expect(g.locator('.hand button')).toHaveCount(13, { timeout: 50 }));
  await playUntil([h.page, g], () => tricks(g));

  await g.getByRole('button', { name: 'React' }).click();
  await g.getByRole('button', { name: 'Tomato' }).click();
  await expect(h.page.locator('.thrown')).toHaveCount(1);

  await expect(h.page.locator('.thrown')).toHaveCount(0);
  const before = await hand(h.page);
  await h.page.reload();
  await expect(h.page.locator('.hud')).toBeVisible({ timeout: 30_000 });
  expect(await hand(h.page)).toBe(before);
  await expect(g.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const left = await g.locator('.hand button').count();
  await playUntil([h.page, g], async () => expect(await g.locator('.hand button').count()).not.toBe(left));

  await h.page.getByRole('button', { name: 'Leave Room' }).click();
  await h.page.getByRole('button', { name: 'Leave, they play on' }).click();
  await expect(h.page.locator('.menu-play')).toBeVisible();
  await expect(g.getByText('You run the room now')).toBeVisible({ timeout: 30_000 });
  await playUntil([g], () => tricks(g), 40_000);
});

test('the host vanishes, a friend carries on and the host comes back as a guest', async ({ browser }) => {
  test.setTimeout(150_000);
  const h = await host(browser, 2);
  const code = (await h.page.getByTestId('code').textContent())!;
  const g = await join(browser, h.link, 'Mina');
  await ready(g);
  await start(h.page);
  await playUntil([h.page, g], () => tricks(g));
  const ctx = h.page.context();
  await h.page.close();
  await g.getByRole('button', { name: 'Carry on without them' }).click({ timeout: 45_000 });
  await expect(g.getByText('You run the room now')).toBeVisible({ timeout: 40_000 });
  await playUntil([g], () => tricks(g), 40_000);

  const back = await ctx.newPage();
  await back.goto('/');
  await back.getByRole('button', { name: `Back to Your Room ${code}` }).click();
  await expect(back.locator('.hud')).toBeVisible({ timeout: 40_000 });
  await expect(back).toHaveURL(new RegExp(`room=${code}`));
  const left = await back.locator('.hand button').count();
  await playUntil([g, back], async () => expect(await back.locator('.hand button').count()).not.toBe(left));
});

test('three friends play alone, and a host in the lobby can change the game', async ({ browser }) => {
  const h = await host(browser, 3, {}, 'Just the three of you');
  const guests = await Promise.all(['Ali', 'Bita'].map((n) => join(browser, h.link, n)));
  await expect(h.page.locator('.seatrow')).toHaveCount(3);
  await h.page.getByRole('tab', { name: 'Settings' }).click();
  await h.page.locator('.house summary').click();
  await h.page.locator('.choice', { hasText: '2 points' }).click();
  await guests[0]!.getByRole('tab', { name: 'Settings' }).click();
  await expect(guests[0]!.locator('dl.rules')).toContainText('2 points');
  await h.page.locator('.choice', { hasText: 'Four seats' }).click();
  await h.page.getByRole('tab', { name: /Players/ }).click();
  await expect(h.page.locator('.seatrow')).toHaveCount(4);
  await h.page.getByRole('tab', { name: 'Settings' }).click();
  await h.page.locator('.choice', { hasText: 'Just the three of you' }).click();
  await Promise.all(guests.map(ready));
  await start(h.page);
  await playUntil([h.page, ...guests], () => tricks(guests[1]!));
  await expect(h.page.locator('.score')).toHaveCount(3);
});
