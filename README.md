# Starshift

One game that keeps changing shape. Grab the star and the board morphs into a
surprise next game: snake, brick breaker, falling blocks, mine sweeper or a
shooter. What you leave behind flies across the board and becomes the new
pieces. Play all five to finish a loop; each loop gets a little faster.

**Type:** website, plain HTML/CSS/JS (no build step).

**Play:** https://spreck79.github.io/starshift/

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
