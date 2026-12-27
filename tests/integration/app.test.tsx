// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { leave } from '@/session/controller';
import { useProfile } from '@/stores/profileStore';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settingsStore';
import { useUi } from '@/stores/uiStore';

vi.mock('virtual:pwa-register', () => ({ registerSW: () => async () => undefined }));

/** The real app with the 2D table: jsdom has no WebGL. */
const user = userEvent.setup();

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  useSettings.setState({ ...DEFAULT_SETTINGS, lang: 'en', quality: 'flat', anim: 'instant', muted: true, pace: 'instant' });
  useProfile.setState({ name: 'Roya', avatar: 'lion', seated: true });
  useUi.setState({ screen: 'menu', overlay: 'none', toasts: [] });
});
afterEach(() => {
  act(() => leave());
  cleanup();
  vi.restoreAllMocks();
});

describe('app', () => {
  it('greets a newcomer once, with a default name if none is typed', async () => {
    useProfile.setState({ name: '', seated: false });
    const { unmount } = render(<App />);
    expect(screen.queryByRole('button', { name: 'Play Solo' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sit down' }));
    expect(screen.getByRole('button', { name: 'Play Solo' })).toBeTruthy();
    expect(useProfile.getState().name).not.toBe('');
    unmount();
    useProfile.setState({ name: '', seated: false });
    render(<App />);
    await user.type(screen.getByLabelText('Nickname'), 'Sara');
    await user.click(screen.getByRole('button', { name: 'Sit down' }));
    expect(useProfile.getState()).toMatchObject({ name: 'Sara', seated: true });
  });

  it('switches to Persian and right-to-left without leaving the page', async () => {
    render(<App />);
    await user.click(screen.getByRole('button', { name: /فارسی/ }));
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.queryByRole('button', { name: 'Play Solo' })).toBeNull();
    expect(JSON.parse(localStorage.getItem('hokm:settings')!).state.lang).toBe('fa');
  });

  it('starts Solo with the chosen options, deals 13 cards and plays one', async () => {
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Play Solo' }));
    await user.click(screen.getByRole('radio', { name: /Quick/ }));
    await user.click(document.querySelector<HTMLElement>('.sheet-foot .primary')!);
    const cards = () => [...document.querySelectorAll<HTMLButtonElement>('.hand button')];
    await waitFor(
      () => {
        document.querySelector<HTMLElement>('.suits .go button, .suits button')?.click();
        expect(cards()).toHaveLength(13);
        expect(cards().some((c) => c.getAttribute('aria-disabled') === 'false')).toBe(true);
      },
      { timeout: 15_000, interval: 60 },
    );
    expect(screen.getByRole('region', { name: /Your Team/ }).textContent).toContain('0/3');
    const card = cards().find((c) => c.getAttribute('aria-disabled') === 'false')!;
    const id = card.dataset.card;
    act(() => card.click());
    expect(cards().find((c) => c.dataset.card === id)!.getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toHaveLength(13);
    act(() => cards().find((c) => c.dataset.card === id)!.click());
    await waitFor(() => expect(cards().some((c) => c.dataset.card === id)).toBe(false));
  });

  it('refuses a malformed room code', async () => {
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Join Room' }));
    await user.type(screen.getByRole('textbox'), 'ab');
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(screen.getByRole('alert').textContent).toContain('six characters');
  });
});
