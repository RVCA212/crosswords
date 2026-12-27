# Crosswords

Three bite-sized crossword puzzles for Wylnn. Tap a square to select an entry, tap it again to switch direction, and use the built-in keyboard to fill the grid. The clue list jumps to any entry, and Check marks any wrong letters without revealing the answer. Progress is saved separately for each puzzle.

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
- `assets/icon.png`: the catalog icon, a square PNG of at least 256x256 pixels. Replace it with your own.

Games can use React Native's core components and everything in `@wylnn/sdk`: save data, haptics,
sound, the pause state and safe-area insets. `wylnn build` tells you when something is not available
to games.
