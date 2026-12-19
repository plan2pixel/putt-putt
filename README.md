# Putt Putt Physics

Nine little mini golf holes with bumpers, sand, water, slopes, a windmill and a moving wall.

![Putt Putt Physics](docs/screenshot.png)

## How to play

- Drag back from anywhere on the course, like a catapult, and let go to putt. The further you pull, the harder the shot.
- Or use the keyboard: ← → to aim, ↑ ↓ to set the power, then Space.
- Sand slows the ball down. Water costs a stroke and puts you back where you played from. Arrows on the grass show slopes.
- After 10 strokes on one hole you pick up and move on.
- **All 9 holes** or a **Quick 3** for a first go.
- Each hole ends with a little card and a Next hole button, and the round ends with a full scorecard.
- Press the pause button, P or Esc to pause. On a phone held upright, the course turns on its side to fill the screen.

## How it's made

- TypeScript and an HTML canvas, built with [Vite](https://vite.dev).
- Physics by [Matter.js](https://brm.io/matter-js/), with gravity turned off and air friction standing in for grass. Bumpers have a bounciness above 1, so they kick the ball away faster than it arrived.
- The course lives in `src/holes.ts` as plain data, so adding a hole is just adding an object.
- Sounds are made in code with the Web Audio API. Best rounds are saved with `localStorage`.
- Made with AI (Claude) for [Tinkerbin](https://tinkerbin.co.uk).

## Licence

MIT
