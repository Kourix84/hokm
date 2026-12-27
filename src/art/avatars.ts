import type { AvatarId } from '@/session/players';

/**
 * Twelve regulars of an old Tehran teahouse, drawn like matchbox labels: flat colour,
 * one thick ink line, sun rays behind. viewBox 0 0 100 100.
 */
const K = '#17303a';
const RED = '#c22a2a';
const TEAL = '#17717a';
const SAF = '#f2bd45';
const CR = '#fff6df';
const HAIR = '#22282c';
const LIP = '#c4453f';

/** Draws a shape and its mirror image around x = 50. */
const both = (s: string) => `${s}<g transform="matrix(-1 0 0 1 100 0)">${s}</g>`;
/** Outlined shape. */
const o = (d: string, fill: string, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${K}" stroke-width="${w}" stroke-linejoin="round"/>`;
/** Shape without an outline. */
const p = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (d: string, c = K, w = 2.2) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const ring = (x: number, y: number, r: number, fill: string, w = 2.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${K}" stroke-width="${w}"/>`;
const at = (t: string, s: string) => `<g transform="${t}">${s}</g>`;

const body = (fill: string) => o('M8 104C9 86 26 78 50 78S91 86 92 104Z', fill);
const neck = (skin: string, wide = 0) => o(`M${41 - wide} 66V80C${44 - wide} 87 ${56 + wide} 87 ${59 + wide} 80V66Z`, skin);
const ears = (skin: string) => both(o('M32 45C27 41 24.6 45 26 50C27 55 30 57 33 56Z', skin, 2));
const face = (skin: string) => o('M31 43C31 64 39 76 50 76S69 64 69 43C69 31 61 26 50 26S31 31 31 43Z', skin);
const cheeks = (c = 'rgba(214,74,58,.38)') => both(dot(38, 58, 4.4, c));
/** Eye with a heavy upper lid, the way sign painters did them. */
const eye = (x: number, y: number, look = 0) => `<ellipse cx="${x}" cy="${y}" rx="4.6" ry="3.7" fill="#fff"/>${dot(x + look, y + 0.3, 2.5, K)}${line(`M${x - 5} ${y - 1}C${x - 2.6} ${y - 5} ${x + 2.6} ${y - 5} ${x + 5} ${y - 1}`, K, 2.2)}`;
const eyes = (y = 48, look = 0) => eye(41, y, look) + eye(59, y, look);
const nose = (c: string, y = 0) => line(`M50.6 ${47 + y}C51.6 ${52 + y} 54 ${55 + y} 53.4 ${57.4 + y}C52 ${59.4 + y} 49 ${59.2 + y} 47.4 ${58.2 + y}`, c, 2);
const brows = (c = HAIR, w = 3.6, y = 0) => both(line(`M35.4 ${41.5 + y}C38 ${38.6 + y} 42.6 ${38.4 + y} 46 ${40.6 + y}`, c, w));
const smile = (y = 67) => line(`M43 ${y}C46 ${y + 3.6} 54 ${y + 3.6} 57 ${y}`, K, 2.2);
const lips = (y = 66) => o(`M43.6 ${y}C46 ${y - 2.6} 48.6 ${y - 2.4} 50 ${y - 1.2}C51.4 ${y - 2.4} 54 ${y - 2.6} 56.4 ${y}C54 ${y + 4.4} 46 ${y + 4.4} 43.6 ${y}Z`, LIP, 1.6);
const flower = (x: number, y: number, s: number, c: string) => at(`translate(${x} ${y}) scale(${s})`, [0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-3.4" rx="2.3" ry="3" fill="${c}" transform="rotate(${a})"/>`).join('') + dot(0, 0, 1.7, SAF));

const ART: Record<AvatarId, { bg: [string, string]; art: string }> = {
  luti: {
    bg: [SAF, '#e8a62b'],
    art:
      body('#2b3238') + o('M36 80L50 97L64 80L58 74H42Z', CR) + neck('#dba06a') + o('M14 84C24 78 33 78 39 82L31 104H8Z', RED) + line('M20 84L16 102M27 81L22 103M11 92L35 90M9 99L33 98', '#f7d9c4', 1.6) +
      ears('#dba06a') + face('#e6b07c') + p('M32 52C33 66 41 75 50 75S67 66 68 52C66 62 60 64 50 64S34 62 32 52Z', '#c08a5c', 'opacity=".55"') + brows(HAIR, 4.6, 0.6) + eyes(48.4, 1) + nose('#a4683a') +
      o('M50 60.4C45 56.4 38 58 34.4 62.6C31.6 66 27.6 64.6 27 60.6C24.6 67.6 31 71.6 37 69.6C42 68 46 66.4 50 66.4S58 68 63 69.6C69 71.6 75.4 67.6 73 60.6C72.4 64.6 68.4 66 65.6 62.6C62 58 55 56.4 50 60.4Z', HAIR, 1.4) +
      at('rotate(-6 50 30)', o('M29 31C27 12 36 5 43 7.4C46 8.4 48 10.4 50 10.4S54 8.4 57 7.4C64 5 73 12 71 31Z', '#2b3238') + o('M28.6 24C42 28 58 28 71.4 24V32H28.6Z', RED, 2) + o('M11 33C22 25 34 29.6 50 29.6S78 25 89 33C84 40 66 38.6 50 38.6S16 40 11 33Z', '#2b3238')),
  },
  wrestler: {
    bg: ['#2b8f93', TEAL],
    art:
      both(at('rotate(-24 16 70)', o('M10 98L9 46C8 34 11 27 16 27S24 34 23 46L22 98Z', '#b5722f') + line('M9.4 52H22.6M9.6 58H22.4', SAF, 2.6))) +
      o('M2 104C3 84 20 76 50 76S97 84 98 104Z', '#dc9f68') + line('M34 98C40 92 46 94 50 97C54 94 60 92 66 98', '#a4683a', 2) + neck('#dc9f68', 6) + ears('#dc9f68') + face('#e8b17b') +
      p('M34 36C38 28 46 27 52 28C44 30 38 33 36 40Z', '#f6cfa1') + brows(HAIR, 4.8) + eyes(48) + nose('#a4683a') + cheeks() +
      o('M50 60C44 55 36 57.4 32 63C28 68.6 20.4 66.4 21 58.4C15.6 68 24.4 76 34 72C41 69 46 66.8 50 66.8S59 69 66 72C75.6 76 84.4 68 79 58.4C79.6 66.4 72 68.6 68 63C64 57.4 56 55 50 60Z', HAIR, 1.4) + line('M46 72.4H54', K, 2),
  },
  teahouse: {
    bg: ['#e2574a', RED],
    art:
      body('#7a4a28') + o('M37 80L50 96L63 80L58 75H42Z', CR) + neck('#dfa872') + ears('#dfa872') + face('#ecba88') + p('M32 53C33 66 41 75 50 75S67 66 68 53C65 66 58 69 50 69S35 66 32 53Z', '#9a9c98', 'opacity=".45"') +
      both(p('M31.4 46C30.6 40 32 36 34 33L36 42Z', '#b9bdb8')) + brows('#8b908d', 4) + eyes(48) + both(line('M33 54C34 55.6 36 56.4 38 56', '#b5774a', 1.5)) + nose('#a8703f') + cheeks() +
      o('M50 60.4C44 56.6 36 59 31.6 66C38 65.4 44 69.4 50 66.6C56 69.4 62 65.4 68.4 66C64 59 56 56.6 50 60.4Z', '#d5d8d2', 1.6) +
      o('M29.6 34C28 18 38 13 50 13S72 18 70.4 34C58 28.6 42 28.6 29.6 34Z', CR) + line('M35 26L40 20L45 26L50 20L55 26L60 20L65 26', TEAL, 2) +
      o('M66 82C74 77 84 79 90 86L95 104H72Z', CR) + line('M75 80L82 104M83 81L91 104', RED, 2.4) +
      at('translate(24 88)', o('M-7 -12H7C6 -6 4.4 -4 5.4 1C6.4 6 4 9 0 9S-6.4 6 -5.4 1C-4.4 -4 -6 -6 -7 -12Z', CR, 2) + p('M-5.4 -7.6H5.4C4.4 -4 3.6 -2.6 4.2 1.6C4.8 5.6 3 7.4 0 7.4S-4.8 5.6 -4.2 1.6C-3.6 -2.6 -4.4 -4 -5.4 -7.6Z', '#b4430f') + line('M-2 -16C-4 -19 0 -20 -2 -23M3 -16C1 -19 5 -20 3 -23', CR, 1.8)),
  },
  driver: {
    bg: ['#f79a3e', '#ea7f22'],
    art:
      body('#3e6d94') + o('M36 80L50 92L64 80L70 86L58 98L50 92L42 98L30 86Z', '#5a8bb3') + neck('#d99b66') + ears('#d99b66') + face('#e6ad79') + p('M32 52C33 66 41 75 50 75S67 66 68 52C66 64 60 62 50 62S34 64 32 52Z', '#6d6457', 'opacity=".42"') +
      brows(HAIR, 4) + eyes(48.4, -1) + nose('#a4683a') + o('M50 60.6C46 58.4 40 59.4 37 63.4C42 64.4 46 65 50 64.4S58 64.4 63 63.4C60 59.4 54 58.4 50 60.6Z', HAIR, 1.2) + line('M45 69.4C48 71.4 53 71 57 68', K, 2.2) + line('M56 68.6L68 65', '#f2dcae', 2) +
      o('M27 37C24 20 36 13 52 14C68 15 76 24 73 36C62 31 40 31 27 37Z', '#8a7b5d') + line('M50 14.4L49 31M36 18.6L38 32M63 18L61 31', K, 1.4) + dot(51, 14, 2.4, K) + o('M25 38C36 29.6 58 29.6 70 34C62 38 44 37 31 42C27 43 23.6 41 25 38Z', '#6f6248') +
      line('M12 104C14 88 30 84 50 84S86 88 88 104', K, 9) + line('M12 104C14 88 30 84 50 84S86 88 88 104', '#4b545a', 5),
  },
  nowruz: {
    bg: ['#4aa36b', '#358a57'],
    art:
      body('#2f6fae') + neck('#eebf95') + ears('#eebf95') + face('#f4caa0') + both(p('M31.6 48C27.6 42 29 36 33 33L36 44Z', CR)) +
      o('M31 50C27 66 30 86 50 100C70 86 73 66 69 50C66 59 60 61 50 61S34 59 31 50Z', CR) + line('M41 72C42 80 45 86 48 90M59 72C58 80 55 86 52 90M50 74V92', '#c9cfc4', 2) +
      o('M50 60.6C44 56 36 58 32 64C39 63.6 44 69 50 66.4C56 69 61 63.6 68 64C64 58 56 56 50 60.6Z', '#ffffff', 1.6) + brows('#e9ecdf', 5) + brows(K, 1, -2.6) + eyes(48) + cheeks('rgba(222,66,52,.55)') + nose('#b9714a') + p('M45.6 68.6C48 71.4 52 71.4 54.4 68.6Z', LIP) +
      o('M30 35C28 12 40 3 50 3S72 12 70 35C58 29 42 29 30 35Z', '#a5672f') + o('M28.6 36C42 28 58 28 71.4 36L70.8 27.4C58 20.6 42 20.6 29.2 27.4Z', RED, 2) + [36, 43, 50, 57, 64].map((x, i) => dot(x, 28.2 - Math.sin(((i + 1) / 6) * Math.PI) * 2.6 + 1.6, 1.9, i % 2 ? CR : SAF)).join(''),
  },
  musician: {
    bg: ['#7d5aa0', '#694789'],
    art:
      body('#33404a') + o('M38 80L50 94L62 80L58 75H42Z', CR) + o('M43 83L50 87L57 83V91L50 88L43 91Z', RED, 1.8) + neck('#e2ab78') + both(o('M33 32C24 32 20 44 23 56C24 63 28 65 32 63Z', '#cfd3cc')) + face('#edbb8a') +
      p('M36 33C42 26 54 26 60 30C50 30 42 32 38 38Z', '#f9d9b3') + brows('#a4a9a4', 3.6) + both(ring(41, 48.6, 7.6, 'rgba(255,255,255,.5)', 2.2)) + line('M48.6 47C49.4 46.2 50.6 46.2 51.4 47', K, 2.2) + line('M33.6 47L29 45M66.4 47L71 45', K, 2.2) + both(dot(41, 49, 2.5, K)) + nose('#a8703f', 1) +
      o('M50 61.6C46 59.4 40 60.4 37.4 64.4C42 65 46 66 50 65.4S58 65 62.6 64.4C60 60.4 54 59.4 50 61.6Z', '#cfd3cc', 1.4) + o('M44.6 71C47 69.6 53 69.6 55.4 71C55 78 52 81 50 82C48 81 45 78 44.6 71Z', '#cfd3cc', 1.6) +
      at('rotate(30 78 72)', o('M75 14H81V66H75Z', '#8a4a20', 2) + o('M73 6H83V16H73Z', '#5a2d14', 2) + [24, 34, 44, 54].map((y) => line(`M75.4 ${y}H80.6`, CR, 1.4)).join('') + o('M78 60C88 60 90 70 86 76C94 84 90 98 78 98S62 84 70 76C66 70 68 60 78 60Z', '#c9762e') + ring(78, 84, 5, CR, 1.6) + line('M76.6 16V90M79.4 16V90', CR, 0.9)),
  },
  grandma: {
    bg: ['#59b3b0', '#3f9b9b'],
    art:
      o('M50 9C24 9 19 34 21 54C22 70 12 84 6 104H94C88 84 78 70 79 54C81 34 76 9 50 9Z', CR) + [[30, 22, 1, RED], [48, 15, 0.8, TEAL], [68, 21, 1, RED], [24, 46, 0.85, TEAL], [76, 46, 0.85, TEAL], [24, 72, 1.1, RED], [76, 72, 1.1, RED], [16, 90, 1, TEAL], [84, 90, 1, TEAL], [38, 92, 1.1, RED], [62, 92, 1.1, RED]].map(([x, y, s, c]) => flower(x as number, y as number, s as number, c as string)).join('') +
      o('M31 44C31 66 40 79 50 79S69 66 69 44C69 31 61 25 50 25S31 31 31 44Z', '#f3c79c') + o('M31.4 42C31 30 40 24.6 50 25C49 31 40 36 31.4 42ZM68.6 42C69 30 60 24.6 50 25C51 31 60 36 68.6 42Z', '#d9dcd5', 1.8) +
      brows('#a9ada6', 2.6, 1) + both(ring(41, 51, 7, 'rgba(255,255,255,.55)', 2.2)) + line('M48 50C49.4 49 50.6 49 52 50', K, 2.2) + both(line('M37.4 51.6C39 49 43 49 44.6 51.6', K, 2.4)) + nose('#b77a50', 3) + cheeks('rgba(222,66,52,.42)') + both(line('M39 62.6C38 65 38.4 67 39.6 69', '#c98d62', 1.5)) + smile(67.6) +
      line('M50 79C46 86 42 94 41 104M50 79C54 86 58 94 59 104', K, 2),
  },
  lady: {
    bg: ['#f0819a', '#e2657f'],
    art:
      o('M50 6C24 4 16 24 21 40C12 52 18 70 32 70H68C82 70 88 52 79 40C84 24 76 4 50 6Z', HAIR) + line('M29 24C34 15 44 12 54 13M24 54C24 60 28 64 32 65', '#5b666c', 2.4) + body(RED) + neck('#eebc90') + o('M34 81C42 90 58 90 66 81L70 84C60 97 40 97 30 84Z', CR, 2) +
      o('M32 42C32 63 40 75 50 75S68 63 68 42C68 32 60 27 50 27S32 32 32 42Z', '#f7cda3') + o('M32 44C32 28 46 26 56 25C64 26 69 34 68 46C66 38 60 34 54 33C46 37 36 37 32 44Z', HAIR, 1.4) + o('M25 27C38 17 62 17 75 27L73.6 34C61 24.6 39 24.6 26.4 34Z', SAF, 2) +
      both(o('M50 46.6C45 43 36 43 28.6 39.6C29.4 47 31.6 54.6 40 54.6C45.6 54.6 48.6 51 50 46.6Z', '#1f2a30', 2) + line('M35 46.4L39 45', '#7f9aa4', 2)) + nose('#bb7c52', 1) + cheeks('rgba(226,72,72,.34)') + lips(66.4) + dot(60.6, 63.4, 1.1, K) + both(ring(30.4, 60, 3, CR, 1.8)),
  },
  singer: {
    bg: ['#3a6fb5', '#2a5a9c'],
    art:
      [[50, 16, 15], [32, 20, 13], [68, 20, 13], [20, 36, 13], [80, 36, 13], [17, 54, 13], [83, 54, 13], [24, 71, 12], [76, 71, 12]].map(([x, y, r]) => ring(x!, y!, r!, '#8d3b1c')).join('') + `<ellipse cx="50" cy="46" rx="31" ry="31" fill="#8d3b1c"/>` + line('M22 34C24 30 27 29 30 30M78 34C76 30 73 29 70 30M42 14C46 11 54 11 58 14M16 56C16 61 19 64 23 64', '#c56a3c', 2.4) +
      body('#7a3f98') + neck('#e9b385') + both(p('M20 92L22 95.4L26 96L23 98.6L24 102.6L20 100.4L16 102.6L17 98.6L14 96L18 95.4Z', SAF)) + o('M32 43C32 64 40 76 50 76S68 64 68 43C68 33 60 28 50 28S32 33 32 43Z', '#f4c598') + o('M32 45C31 30 42 27 50 27S69 30 68 45C62 40 56 36 50 35C44 36 38 40 32 45Z', '#8d3b1c', 1.4) +
      brows('#5e2410', 2.6, 1.4) + both(p('M35 46.4C37 41.6 44 41.6 47 46Z', '#3aa7ad')) + eyes(48.6) + both(line('M36 46.6L32.6 44.4', K, 2)) + nose('#b9744a') + cheeks('rgba(226,72,72,.4)') + o('M42.6 64.6C46 63 54 63 57.4 64.6C57 72 53 73.6 50 73.6S43 72 42.6 64.6Z', '#7c1f22', 1.8) + p('M44.6 65.6H55.4L54.6 67.6H45.4Z', '#fff') + both(ring(29.6, 63, 4.4, 'none', 4.4) + `<circle cx="29.6" cy="63" r="4.4" fill="none" stroke="${SAF}" stroke-width="2"/>`) +
      at('rotate(-26 66 88)', o('M62 82H70L69 106H63Z', '#4b545a', 2) + ring(66, 76, 7.4, '#cfd6d6', 2.2) + line('M60 73H72M59.6 77.6H72.4M66 69V83', K, 1.1)),
  },
  lion: {
    bg: ['#e2574a', RED],
    art:
      Array.from({ length: 14 }, (_, i) => `<path d="M50 53L40 15C46 6 54 6 60 15Z" fill="${i % 2 ? '#d9822b' : '#b9601c'}" stroke="${K}" stroke-width="2.2" stroke-linejoin="round" transform="rotate(${(i * 360) / 14} 50 53)"/>`).join('') +
      both(ring(30, 32, 7.4, '#f0b44a') + dot(30, 32, 3.4, '#b9601c')) + o('M27 49C27 34 38 27.6 50 27.6S73 34 73 49C73 59 68 63 66 71C62 80 56 83 50 83S38 80 34 71C32 63 27 59 27 49Z', '#f7c35c') +
      p('M42 60C36 62 34 68 36 73C39 79 44 81.6 50 81.6S61 79 64 73C66 68 64 62 58 60Z', '#ffe9b4') + brows('#8b4412', 3.8, 0.6) + eyes(49) + o('M42.8 58.4C46 56 54 56 57.2 58.4C56 63.4 52.6 65.4 50 66.4C47.4 65.4 44 63.4 42.8 58.4Z', K, 1) + line('M50 66V70.4M50 70.4C47 74.6 42 74 40 71M50 70.4C53 74.6 58 74 60 71', K, 2.2) + both(line('M37 66L26 64M37 69.6L27 71.6', K, 1.4)),
  },
  cat: {
    bg: [SAF, '#e8a62b'],
    art:
      o('M14 104C14 88 28 78 50 78S86 88 86 104Z', CR) + both(o('M22 48L20 13L45 27Z', CR) + p('M26.6 36L25.6 21.6L36.6 28.4Z', '#f0a49a')) +
      o('M50 23C30 23 20 36 20 50L12 54L19 58L13 65L22 66C26 78 38 84 50 84S74 78 78 66L87 65L81 58L88 54L80 50C80 36 70 23 50 23Z', CR) + p('M50 23.6C45 24 42 25 39 26.4L46 38L50 30L54 38L61 26.4C58 25 55 24 50 23.6Z', '#c9b48c') +
      both(`<ellipse cx="38.6" cy="50" rx="7" ry="6.4" fill="#4fb6c9" stroke="${K}" stroke-width="2.2"/><ellipse cx="39" cy="50" rx="2.3" ry="5" fill="${K}"/>` + dot(37, 47.6, 1.6, '#fff')) + o('M45.6 60C48 58.6 52 58.6 54.4 60C54 63 52 64.4 50 65.4C48 64.4 46 63 45.6 60Z', '#ea7f7a', 1.8) + line('M50 65.4V68M50 68C47.6 71.6 43.6 71.6 41.6 69M50 68C52.4 71.6 56.4 71.6 58.4 69', K, 2.2) + both(line('M34 63L18 60.6M34 66.4L20 70', K, 1.4)) +
      o('M50 90L33 81.6V99.6ZM50 90L67 81.6V99.6Z', RED) + ring(50, 90.4, 4.6, SAF),
  },
  rooster: {
    bg: ['#59b3b0', '#3f9b9b'],
    art:
      o('M20 104C22 82 30 70 34 56C36 40 44 30 56 30C68 30 75 40 74 52C73 66 82 78 90 104Z', '#d9822b') + o('M26 104C28 90 36 84 42 76L48 84L55 76L61 85L69 77C76 84 82 92 84 104Z', TEAL) + line('M38 92C42 88 44 88 48 92M54 92C58 88 60 88 64 92M70 95C73 92 74 92 77 95', SAF, 2.2) +
      line('M38 62C42 66 44 67 48 66M37 71C41 74 45 75 50 73M58 70C62 73 66 73 70 70', '#a4511a', 2.2) +
      o('M38 34C30 28 32 17 40 18C39 8 50 5 54 12C58 4 69 7 68 17C76 15 80 26 72 34C68 38 62 31 56 31S44 38 38 34Z', RED) + ring(58, 45, 6.4, '#fff', 2.2) + dot(59.6, 45.4, 3, K) + line('M51 38.4C54 36 60 35.8 64 38', K, 2.6) +
      o('M72 44L93 51.6L72 57C69 53 69 48 72 44Z', SAF) + line('M71 51.4H86', K, 1.8) + o('M66 58C74 57 77 64 74 71C71 77 64 76 62.6 69C62 64 63 60 66 58Z', RED),
  },
};

const rays = Array.from({ length: 12 }, (_, i) => `<path d="M50 52L42.6 -8H57.4Z" transform="rotate(${i * 30} 50 52)"/>`).join('');

/** Complete round label as an SVG string. `id` keeps clip ids unique within a page. */
export function avatarSvg(a: AvatarId, id = a as string): string {
  const { bg, art } = ART[a];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256"><defs><clipPath id="c-${id}"><circle cx="50" cy="50" r="50"/></clipPath></defs><g clip-path="url(#c-${id})"><rect width="100" height="100" fill="${bg[1]}"/><g fill="${bg[0]}">${rays}</g>${art}</g></svg>`;
}
export const avatarUrl = (a: AvatarId): string => `data:image/svg+xml,${encodeURIComponent(avatarSvg(a))}`;
