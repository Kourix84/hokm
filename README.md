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

Two friends can play with two computers or choose real two-player Hokm. Three friends
can play with one computer or everybody for themselves.

**If the host goes, the room stays.** The match runs in the host's browser tab.

- Reloading that page brings the room back with the same code, cards and score. A
  host who closed the page finds **Back to Your Room** in the menu for six hours.
- A host who leaves can pass the room on. The next friend's browser takes over and the
  hand goes on.
- When a host disappears without a word, friends are offered to carry on after about
  12 seconds, and the room moves by itself after about 45. Only the score is known to
  them, so the unfinished hand is dealt again. The former host can come back as a guest.

Somebody has to be there: if everybody closes the page, the room waits for its host.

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
- **A curious successor.** Whoever takes the room over from a leaving host receives the
  hand in progress, all cards included, because their browser has to run it from there.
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
| Spoken lines | Put recordings into `src/voices`, see the README there |
| Things to throw | `src/components/game/Throws.tsx`, `src/session/players.ts` |
| Computer names | `src/session/players.ts` |
| App icon | `scripts/make-icons.mjs` |

Cards, avatars, textures and sounds are drawn or synthesised by the code, so there are
no image or audio files to license. Spoken lines use the Persian voice of the device if it
has one, and a hummed melody if not, until you add recordings. The fonts come from Fontsource under the SIL Open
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

**Three players.** Everybody for themselves, 17 cards each, without the two of clubs.
Most tricks win the hand, which ends when nobody can catch the leader. If two tie at the
top, the third player wins it.

**Two players.** Five cards each. The Hakem names trump and throws away three, the other
player two. Then they draw in turns: keep the card and throw the next one away, or pass it
and take the next one, until both hold 13.

These follow [Pagat](https://www.pagat.com/whist/hokm.html). **House rules** change how the
first Hakem is found, whether Hakem Koti counts two or three points, and whether the crown
moves on when the Hakem wins.

**The daily hand** is dealt from the date in your local time, so no server is involved. The
computer players answer the same cards in the same way for everybody. The result is kept in
the browser only.
