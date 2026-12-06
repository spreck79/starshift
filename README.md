# Starshift

One game that keeps changing shape. Start as a snake, grab the star, and the
game morphs into a brick breaker, then falling blocks, then a mine sweeper, and
round again, a little faster each loop. What you leave behind carries over:
your snake becomes the bricks, unbroken bricks become junk rows, your stack
becomes safe tiles, and flagged mines become bonus snacks.

**Type:** website, plain HTML/CSS/JS (no build step).

## Play locally

Open `site/index.html` in a browser. No server needed.

## Controls

| | Keyboard | Touch |
| --- | --- | --- |
| Snake | Arrows / WASD | Swipe, or the arrow buttons |
| Brick breaker | Left / Right, Space to launch | Drag the paddle, tap to launch |
| Falling blocks | Left / Right, Up to rotate, Down to drop faster, Space to drop | Drag sideways, tap to rotate, flick down to drop |
| Mine sweeper | Click to open, right-click to flag (or arrows + Space / F) | Tap to open, long-press to flag, or the Flag button |

P or Esc pauses.

## Extras

- **Combo:** chain points quickly for up to x4. Finishing a mode fast gives a speed bonus.
  Each full loop gives +1 life (up to 5).
- **Comfort mode:** you can't lose, but the score doesn't count for Best or the high scores.
- **Online high scores:** a Google Sheet plus a small Apps Script (`server/leaderboard.gs`).
  Setup: `docs/leaderboard-setup.md`. Hateful, bullying and rude nicknames are refused
  by both the game and the script.
- **Privacy:** `site/privacy.html` explains what is collected (only a submitted nickname,
  score, loop and time). Linked in the footer and next to the nickname box.
- **Phones:** made for portrait phones; touch controls appear on touch screens, and a
  sideways phone pauses the game with a "turn upright" notice.

## Publish

The `site/` folder is the whole game. Publish it with GitHub Pages
(Settings > Pages, deploy from a GitHub Actions workflow or from the branch
with `site/` as the source).

## License

Code: MIT, see `LICENSE`. The spreck79 name, logos, icons, banners and
lettering are all rights reserved and are not covered by the MIT license.
