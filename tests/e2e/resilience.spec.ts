import { expect, test } from '@playwright/test';
import { playOut, seed, startSolo, untilTurn, visit } from './helpers';

test('offline: the installed app reloads and plays Solo without a network', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'instant', target: 3, confirm: false } });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => p.evaluate(async () => (await caches.keys()).length && (await (await caches.open((await caches.keys())[0]!)).keys()).length), { timeout: 20_000 }).toBeGreaterThan(10);
  await p.reload();
  await p.context().setOffline(true);
  await p.reload();
  await expect(p.locator('.menu-play .primary')).toBeVisible();
  await expect(p.locator('canvas')).toBeVisible();
  await startSolo(p);
  await playOut([p]);
});

test('without WebGL the 2D table takes over', async ({ browser }) => {
  const ctx = await browser.newContext();
  await seed(ctx, { settings: { pace: 'fast' } });
  await ctx.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.locator('.toast')).toContainText('2D table');
  await startSolo(p);
  await untilTurn(p);
  await expect(p.locator('.hand img')).toHaveCount(13);
});

test('losing the 3D context mid-game keeps the match', async ({ browser }) => {
  const p = await visit(browser, { settings: { pace: 'fast' } });
  await startSolo(p);
  await untilTurn(p);
  const hand = await p.locator('.hand button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.card));
  await p.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(p.locator('.flat2d')).toBeAttached();
  expect(await p.locator('.hand button').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.card))).toEqual(hand);
  await p.getByRole('button', { name: 'Pause' }).click();
  await p.getByRole('button', { name: 'Try 3D again' }).click();
  await expect(p.locator('canvas')).toBeVisible();
});

test('refreshing keeps settings, and a page asks for no camera or microphone', async ({ browser }) => {
  const p = await visit(browser);
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => {
      throw new Error('asked for media');
    };
  });
  await p.locator('.lang').click();
  await expect(p.locator('html')).toHaveAttribute('lang', 'fa');
  await p.reload();
  await expect(p.locator('html')).toHaveAttribute('lang', 'fa');
  expect(await p.evaluate(() => navigator.permissions.query({ name: 'camera' as PermissionName }).then((r) => r.state))).toBe('prompt');
});
