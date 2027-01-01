# Hokm Dorehami | حکم دورهمی

A 3D Hokm table for the browser. Play alone against computer players, or open a
room and send friends a link. No account, no server to run, no keys to set up.

- Solo with four computer levels, saved automatically and playable offline
- Private rooms for 2, 3 or 4 people, with the computer in the remaining seats
- Persian (right to left) and English, switchable at any time
- Installable, with a 2D table for devices without 3D graphics
- Starts with the best graphics the device may manage and steps down by itself if
  the picture is not smooth. **Settings > Graphics** sets a fixed level instead

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.19 or newer.

```
npm install
npm run dev
```

Open the address it prints, normally `http://localhost:5173`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run test` | Rules, computer players, room and interface tests |
| `npm run build` | Type check, then the finished site in `dist` |
| `npm run preview` | Serves `dist`, including the offline mode |
| `npm run test:e2e` | Browser tests in installed Google Chrome. Run `npm run build` first. The online ones need the internet |
| `npm run icons` | Draws the app icons again |

## Put it on Netlify

**By hand:** run `npm run build`, then drag the `dist` folder onto
[Netlify Drop](https://app.netlify.com/drop).

**From GitHub:** push the repository, then in Netlify choose *Add new project*,
*Import an existing project*, and pick it. `netlify.toml` already holds the build
command (`npm run build`) and the folder (`dist`). There are no environment
variables. Later pushes deploy by themselves.

Any other static host works too. It must use HTTPS, because browsers only allow
installation and offline mode there.

## Play with friends

1. Choose **Create Room**, then how many people are playing.
2. Send the link, the six-character code or the QR code.
3. Friends open the link, type a name and press **Ready**.
4. Press **Start Game**.

**The host must keep the game open.** The match runs in the host's browser tab, so
closing it ends the room for everyone. On a phone, switching to another app for
long can have the same effect. A computer makes the most reliable host.

A guest who refreshes or loses the connection returns to the same seat. After 30
seconds the computer plays for them until they are back.

An invitation made at `localhost` only works on your own computer. Deploy the site
to invite others.

## How multiplayer works

The browsers talk to each other directly over WebRTC, using
[PeerJS](https://peerjs.com). The free public PeerServer introduces them to each
other. After that, game messages do not pass through it.

When two networks do not allow a direct connection, the game switches to a relay by
itself: free public MQTT brokers (EMQX and HiveMQ) pass the messages on. Anyone can
listen to such a broker, so every message is encrypted between the guest and the host
with a fresh key. No account or key is needed. See `src/multiplayer/relay.ts`.

A phone pauses the page while its owner is in another app, for example to send the
invitation. Guests then see a waiting screen and get in once the host is back.

The host's browser deals, checks every move and sends each guest only what that
guest may see: their own cards and the number of cards others hold.

What this does not protect against:

- **A dishonest host.** All the cards are in the host's browser, and someone with
  technical skill could look at them or change the deal. Play with people you trust.
- **A public server outage.** PeerServer and the brokers are free services without a
  guarantee. Rooms work while at least one of them does. Solo is not affected.

The return ticket that gives a guest their seat back is stored only in that guest's
browser. It is never part of the invitation link.

## When a friend cannot connect

1. Ask the host to open the game page again, and compare the room code.
2. Reload the page on both sides, so everyone has the same version.
3. Switch between Wi-Fi and mobile data, and turn off any VPN.
4. Let someone else create the room.

You can add a TURN server of your own in `OPTIONS` in `src/multiplayer/peer.ts`.
Everything in that file is visible to every visitor, so use only credentials that are
short-lived or meant to be public.

## The Netlify badge

Free Netlify sites show a "Powered by Netlify" button in the bottom right corner. It
takes every tap there, so the game moves its own buttons out of the way
(`src/table/badge.ts`). Where your plan allows it, you can switch the badge off under
*Project configuration > General*.

## Make it yours

| To change | Look in |
| --- | --- |
| Card faces and backs | `src/art/cardPainter.ts`, `src/art/court.ts` |
| Suits, patterns, avatars | `src/art/suits.ts`, `src/art/patterns.ts`, `src/art/avatars.ts` |
| Table themes | `src/three/theme.ts`, and `THEME_IDS` in `src/stores/settingsStore.ts` |
| Room, table, lights | `src/three/Courtyard.tsx`, `src/three/Decor.tsx`, `src/three/Table.tsx`; colours in `src/three/theme.ts` |
| Interface colours and type | `src/styles/base.css` |
| Texts | `src/i18n/en.ts`, `src/i18n/fa.ts` |
| Music and sounds | `src/audio/music.ts`, `src/audio/engine.ts` |
| Speed of play | `src/session/timing.ts` |
| Computer names | `src/session/players.ts` |
| App icon | `scripts/make-icons.mjs` |

Cards, avatars, textures and sounds are drawn or synthesised by the code, so there are
no image or audio files to license. The fonts come from Fontsource under the SIL Open
Font License.

## How the code is arranged

| Folder | Role |
| --- | --- |
| `src/game` | The rules, with no knowledge of the screen or network |
| `src/ai` | Computer players. They receive the same limited view a person has |
| `src/session` | Runs a match and connects it to the interface |
| `src/multiplayer` | Rooms, messages and WebRTC |
| `src/table` | Positions shared by the 3D table, the 2D table and the card buttons |
| `src/three` | The 3D scene |
| `src/components` | Menus, lobby and game interface |
| `tests` | Automated tests |

## Rules used here

Seven tricks win a hand and score one point. A 7 to 0 win (Kot) scores two, and three
if the losing side held the Hakem (Hakem Koti). The winners keep the Hakem, otherwise
it passes to the player on the right. Play moves counterclockwise.
