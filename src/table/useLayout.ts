import { create } from 'zustand';
import { useSettings } from '@/stores/settingsStore';
import { badge, watchBadge } from './badge';
import { computeLayout, type Insets, type Layout } from './layout';

/** Reads env(safe-area-inset-*) through a probe element, since canvas maths needs numbers. */
function safeInsets(): Insets {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const s = getComputedStyle(probe);
  const n = (v: string) => parseFloat(v) || 0;
  const out = { top: n(s.paddingTop), right: n(s.paddingRight), bottom: n(s.paddingBottom), left: n(s.paddingLeft) };
  probe.remove();
  return out;
}

const measure = (): Layout =>
  computeLayout(Math.max(280, window.innerWidth), Math.max(280, window.innerHeight), safeInsets(), useSettings.getState().bigSymbols, badge());

export const useLayout = create<{ l: Layout }>(() => ({ l: measure() }));

export function installLayout(): void {
  let frame = 0;
  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => useLayout.setState({ l: measure() }));
  };
  addEventListener('resize', update);
  addEventListener('orientationchange', () => setTimeout(update, 150));
  visualViewport?.addEventListener('resize', update);
  watchBadge(update);
  useSettings.subscribe((s, p) => s.bigSymbols !== p.bigSymbols && update());
}
