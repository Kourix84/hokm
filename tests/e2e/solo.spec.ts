import { expect, test } from '@playwright/test';
import { move, playOut, scores, startSolo, untilTurn, visit } from './helpers';

test('first visit: straight to the menu, profile, then a whole Solo match to the results', async ({ browser }) => {
  const p = await visit(browser, { name: null, settings: { pace: 'instant', target: 3, confirm: false } });
  await expect(p.getByRole('button', { name: 'Play Solo' })).toBeVisible();
  await expect(p.getByRole('dialog')).toHaveCount(0);
  await p.locator('.whoami').click();
  await p.locator('input.text').fill('Parisa');
  await p.getByRole('radio', { name: 'Rooster' }).click();
  await p.getByRole('button', { name: 'Done' }).click();
  await expect(p.locator('.whoami')).toContainText('Parisa');
  await startSolo(p);
  await playOut([p]);
  const nums = (await p.locator('.verdict .nums').textContent())!.split(':').map(Number);
  expect(Math.max(...nums)).toBeGreaterThanOrEqual(3);
  await p.getByRole('button', { name: 'Return to Menu' }).click();
  await p.getByRole('button', { name: 'Statistics' }).click();
  await expect(p.locator('.figure', { hasText: 'Matches' }).locator('b')).toHaveText('1');
  await p.reload();
  await expect(p.locator('.whoami')).toContainText('Parisa');
});

test('saving, resuming, pausing and restarting', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  const hand = await p.locator('.hand button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.card));
  await p.reload();
  await p.getByRole('button', { name: /Resume Game/ }).click();
  await expect(p.locator('.hand button')).toHaveCount(13);
  expect(await p.locator('.hand button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.card))).toEqual(hand);
  await p.getByRole('button', { name: 'Pause' }).click();
  await expect(p.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await p.getByRole('button', { name: 'Restart Match' }).click();
  await p.getByRole('button', { name: 'Restart Match' }).click();
  await expect.poll(() => scores(p)).toEqual(['Your Team: Match 0, Tricks 0', 'Opponents: Match 0, Tricks 0']);
});

test('a corrupted save is dropped without breaking the menu', async ({ browser }) => {
  const p = await visit(browser);
  await p.evaluate(() => localStorage.setItem('hokm:solo', '{"v":1,"state":{"phase":"playing"}}'));
  await p.reload();
  await expect(p.locator('.menu-play .primary')).toBeVisible();
  await expect(p.getByRole('button', { name: /Resume Game/ })).toHaveCount(0);
});

test('mouse: tap lifts, second tap plays, illegal cards explain themselves', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  // Look for a turn where some card is illegal.
  for (let i = 0; i < 12 && (await p.locator('.hand button[aria-disabled=true]').count()) === 0; i++) {
    await move(p);
    await p.waitForTimeout(80);
    await move(p);
    await expect(p.locator('.hand button[aria-disabled=false]').first()).toBeAttached({ timeout: 25_000 });
    await p.waitForTimeout(300);
  }
  const n = await p.locator('.hand button').count();
  await p.locator('.hand button[aria-disabled=true]').first().dispatchEvent('click');
  await expect(p.locator('.toast')).toContainText('follow suit');
  expect(await p.locator('.hand button').count()).toBe(n);
  const card = p.locator('.hand button[aria-disabled=false]').first();
  await card.dispatchEvent('click');
  await expect(p.locator('.hand button[aria-pressed=true]')).toHaveCount(1);
  await expect(p.locator('.hand button')).toHaveCount(n);
  await p.mouse.click(683, 300);
  await expect(p.locator('.hand button[aria-pressed=true]')).toHaveCount(0);
  await card.dispatchEvent('click');
  await card.dispatchEvent('click');
  await expect(p.locator('.hand button')).toHaveCount(n - 1);
});

test('dragging a card to the table plays it, dropping it back does not', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  const box = (await p.locator('.hand button[aria-disabled=false]').first().boundingBox())!;
  const at = [box.x + box.width * 0.25, box.y + box.height * 0.3] as const;
  await p.mouse.move(...at);
  await p.mouse.down();
  await p.waitForTimeout(400);
  await p.mouse.move(at[0] + 30, at[1] - 30, { steps: 4 });
  await p.mouse.up();
  await expect(p.locator('.hand button')).toHaveCount(13);
  await p.mouse.move(...at);
  await p.mouse.down();
  await p.mouse.move(683, 300, { steps: 6 });
  await p.mouse.up();
  await expect(p.locator('.hand button')).toHaveCount(12);
});

test('keyboard: arrows, Enter and Escape', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  await p.keyboard.press('ArrowRight');
  await expect(p.locator('.hand button:focus')).toHaveCount(1);
  for (let i = 0; i < 13 && (await p.locator('.hand button:focus').getAttribute('aria-disabled')) === 'true'; i++) await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await expect(p.locator('.hand button[aria-pressed=true]')).toHaveCount(1);
  await p.keyboard.press('Escape');
  await expect(p.locator('.hand button[aria-pressed=true]')).toHaveCount(0);
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await expect(p.locator('.hand button')).toHaveCount(12);
});

test('hint and last trick', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  await p.getByRole('button', { name: 'Hint' }).click();
  await expect(p.locator('.hint b')).toContainText('Try');
  await p.locator('.hand button[aria-pressed=true]').dispatchEvent('click');
  await expect(p.locator('.hand button[aria-disabled=false]').first()).toBeAttached({ timeout: 25_000 });
  await expect(async () => {
    await p.getByRole('button', { name: 'Last Trick' }).click();
    await expect(p.locator('.replay .c')).toHaveCount(4, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(p.getByText('Winner:')).toBeVisible();
});
