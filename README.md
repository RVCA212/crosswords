# Crosswords

A 7-day Expert mini crossword challenge for Wylnn, with a fresh 7×7 puzzle for each day of the rolling week starting from Today. Tap any square to select an entry, tap the active clue or current gold square to switch between Across and Down, and use the built-in keyboard to fill the grid. The clue list jumps to any entry, and Check marks any wrong letters without revealing the answer. Progress is saved separately for each calendar day.

## Develop

```sh
npm install
npm run dev
```

`npm run dev` prints an address and a QR code. On your phone, scan the code with the camera, or open
Wylnn > Settings > Developer mode > Open a game from my computer and enter the address. Then tap
Connect and Play. The game reloads whenever you save a file, and what it logs with `console.log`
shows up in your terminal. Your phone and your computer need to be on the same network.

`npm run typecheck` checks the code with TypeScript.

## Publish

```sh
npx wylnn login --api <url>   # once, with the address of the Wylnn API
npm run publish               # builds the game and submits it for review
npx wylnn status              # shows how the review is going
```

Every release needs a higher `version` in `wylnn.json`.

## What is where

- `wylnn.json`: the game's id, name, version, icon and catalog listing.
- `src/index.tsx`: registers the game with Wylnn.
- `src/Game.tsx`: the game itself.
- `assets/celebration.mp3`: the cheer for a solved puzzle, mixed from CC0 recordings on Freesound by Sadiquecat (810904),
  JonathanHoleton (719476) and Kinoton (511788), with synthesized chimes.
- `assets/icon.png`: the catalog icon, a square PNG of at least 256x256 pixels. Replace it with your own.

Games can use React Native's core components and everything in `@wylnn/sdk`: save data, haptics,
sound, the pause state and safe-area insets. `wylnn build` tells you when something is not available
to games.
