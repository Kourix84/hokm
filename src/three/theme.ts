import type { ThemeId } from '@/stores/settingsStore';

export type Tile = [star: string, cross: string, strap: string, core: string];
export interface TableTheme {
  felt: string;
  feltDark: string;
  line: string;
  accent: string;
  wood: [string, string, string];
  metal: string;
  metalRough: number;
  key: string;
  fill: string;
  /** Strength of the light that reaches everywhere. */
  day: number;
  lantern: string;
  rug: [string, string, string];
  /** The two tones of the sun rays behind the arcade. */
  sky: [string, string];
  sun: string;
  mountain: string;
  wall: Tile;
  trim: string;
  floor: Tile;
  tree: string;
}
export const THEMES: Record<ThemeId, TableTheme> = {
  // The poster itself: teal felt, pomegranate rug, saffron sky.
  royal: {
    felt: '#17857f', feltDark: '#0d5f62', line: '#ffe2a0', accent: '#f2bd45', wood: ['#a4501f', '#6f2f12', '#c8733a'], metal: '#eebb55', metalRough: 0.3,
    key: '#fff0d2', fill: '#e0a46a', day: 1.25, lantern: '#ffb45c', rug: ['#c42b2b', '#17404a', '#f2bd45'], sky: ['#f4c14d', '#eba92f'], sun: '#d2352f', mountain: '#2f7f8c',
    wall: ['#1d8d86', '#f7e8c4', '#17404a', '#e9a72c'], trim: '#c2462d', floor: ['#d29a62', '#c98d56', '#b97c48', '#dba970'], tree: '#2e7a4c',
  },
  midnight: {
    felt: '#1f4a94', feltDark: '#14316a', line: '#dfe8f5', accent: '#f2bd45', wood: ['#3b3450', '#241f35', '#574d73'], metal: '#cdd6e2', metalRough: 0.24,
    key: '#e6edff', fill: '#4a6aa8', day: 1.0, lantern: '#ffd48a', rug: ['#28549c', '#101d3d', '#d9c27a'], sky: ['#27539a', '#1f4584'], sun: '#f7ecc8', mountain: '#152c5a',
    wall: ['#2a5aa6', '#dbe4f0', '#14264a', '#f2bd45'], trim: '#1f3a6e', floor: ['#304a76', '#2b446f', '#233a62', '#3b5788'], tree: '#1c4a56',
  },
  burgundy: {
    felt: '#97223c', feltDark: '#681428', line: '#ffd591', accent: '#f2bd45', wood: ['#7a3818', '#4c1f0c', '#a1522a'], metal: '#d8a251', metalRough: 0.32,
    key: '#ffe2ba', fill: '#c06a50', day: 1.1, lantern: '#ff9d4a', rug: ['#17717a', '#4a1020', '#f2bd45'], sky: ['#e87a4a', '#dd6a3c'], sun: '#fbe3ae', mountain: '#7a2440',
    wall: ['#b2323c', '#f7e0bd', '#4a1020', '#17717a'], trim: '#17717a', floor: ['#a96c49', '#9f6341', '#8b5335', '#b87c58'], tree: '#3b6b3e',
  },
  onyx: {
    felt: '#343a42', feltDark: '#20242a', line: '#f2c462', accent: '#f2bd45', wood: ['#26282c', '#141518', '#3b3e44'], metal: '#e6bd72', metalRough: 0.22,
    key: '#fff0d8', fill: '#7d8794', day: 1.0, lantern: '#ffc987', rug: ['#c42b2b', '#1c1f24', '#e0b45c'], sky: ['#59616b', '#4d545d'], sun: '#f2bd45', mountain: '#2b3037',
    wall: ['#3a4049', '#d9d2c2', '#17191d', '#f2bd45'], trim: '#1c1f24', floor: ['#4c5159', '#464b52', '#3a3f46', '#5b616a'], tree: '#33473c',
  },
};
