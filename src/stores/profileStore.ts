import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AVATAR_IDS, type AvatarId } from '@/session/players';
import { jsonStorage } from './storage';

interface Profile {
  name: string;
  avatar: AvatarId;
  /** False until the welcome screen has been completed once. */
  seated: boolean;
  set: (p: Partial<Pick<Profile, 'name' | 'avatar' | 'seated'>>) => void;
}

/** Avatars from before the poster redesign, so a saved profile keeps a matching face. */
const RENAMED: Record<string, AvatarId> = {
  king: 'musician', queen: 'lady', falcon: 'driver', horse: 'teahouse', wolf: 'luti', peacock: 'singer', tiger: 'wrestler', fox: 'cat', crown: 'nowruz', diamond: 'grandma', joker: 'rooster',
};

export const useProfile = create<Profile>()(
  persist((set) => ({ name: '', avatar: 'lion', seated: false, set: (p) => set(p) }), {
    name: 'hokm:profile',
    version: 1,
    storage: jsonStorage,
    partialize: ({ name, avatar, seated }) => ({ name, avatar, seated }),
    merge: (saved, current) => {
      const p = (saved ?? {}) as Partial<Profile>;
      const name = typeof p.name === 'string' ? p.name.slice(0, 16) : '';
      const avatar = RENAMED[p.avatar as string] ?? p.avatar!;
      return { ...current, name, avatar: AVATAR_IDS.includes(avatar) ? avatar : current.avatar, seated: p.seated === true && name.trim() !== '' };
    },
  }),
);
