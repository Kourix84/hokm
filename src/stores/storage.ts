import { createJSONStorage, type StateStorage } from 'zustand/middleware';

/** LocalStorage that never throws: blocked storage falls back to memory for this visit. */
const memory = new Map<string, string>();
let blocked = false;

export const safeStorage = {
  getItem(k: string): string | null {
    try {
      return localStorage.getItem(k) ?? memory.get(k) ?? null;
    } catch {
      return memory.get(k) ?? null;
    }
  },
  setItem(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      blocked = true;
      memory.set(k, v);
    }
  },
  removeItem(k: string): void {
    memory.delete(k);
    try {
      localStorage.removeItem(k);
    } catch {
      /* already gone */
    }
  },
} satisfies StateStorage;
export const storageBlocked = () => blocked;

/** Corrupted JSON is treated as missing instead of crashing on startup. */
export const jsonStorage = createJSONStorage(() => ({
  ...safeStorage,
  getItem: (k: string) => {
    const raw = safeStorage.getItem(k);
    if (raw === null) return null;
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      safeStorage.removeItem(k);
      return null;
    }
  },
}));
