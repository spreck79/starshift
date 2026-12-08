# Starshift

One game that keeps changing shape. Grab the star and the board morphs into a
surprise next game: snake, brick breaker, falling blocks, mine sweeper, a
shooter or a runner. What you leave behind flies across the board and becomes
the new pieces. Play all six to finish a loop; each loop gets a little faster, and each
game levels up (II, III, IV) every time it comes back in the same run.

**Type:** website, plain HTML/CSS/JS (no build step).

**Play:** https://starshift.spreck79.com/

## Play locally

Open `site/index.html` in a browser. No server needed.

## Controls

| | Keyboard | Touch |
| --- | --- | --- |
| Snake | Arrows / WASD | Swipe anywhere, or tap where to turn |
| Brick breaker | Left / Right, Space to launch | Drag the paddle, tap to launch |
| Falling blocks | Left / Right, Up to rotate, Down to drop faster, Space to drop | Drag sideways, tap to rotate, flick down to drop |
| Mine sweeper | Click to open, right-click to flag (or arrows + Space / F), H for a hint | Tap to open, long-press to flag, or the Flag and Hint buttons |
| Shooter | Left / Right (it fires by itself) | Drag the ship |
| Runner | Left / Right to change lane, Up or Space to jump | Swipe left / right, tap or swipe up to jump |

Pause with the ❚❚ button, or P / Esc.

## Extras

- **Star rush:** grab the star fast for a bonus that shrinks over time. In Mine sweeper it's a fuse.
- **Combo:** chain points quickly for up to ×4.
- **Power-ups:** golden snack (slow motion), multiball, bomb piece, radar, spread shot, shield.
- **1UPs:** an extra life turns up now and then, more often the fewer lives you have (up to 4).
  Grab it before it gets away.
- **Twists:** each new loop brings a 15-second surprise: Mirror, Turbo or Golden (double points).
- **Comfort mode:** you can't lose, but the score doesn't count for Best or the high scores.
- **Free play:** pick one game and keep playing it. Every star starts a new round that is a bit faster
  (Snake keeps half its length, the Falling blocks stack loses its bottom half, Mine sweeper starts fresh).
  Comfort can be switched on too. Free play scores don't count for Best or the high scores.
- **Music and sound:** made live in the browser (no audio files). Each game has its own tune, and
  the music morphs with the board. The header button cycles Music, Sound and Muted.
- **Online high scores:** a Google Sheet plus a small Apps Script (`server/leaderboard.gs`).
  Setup: `docs/leaderboard-setup.md`. Hateful, bullying and rude nicknames are refused
  by both the game and the script.
- **Privacy:** `site/privacy.html` explains what is collected (only a submitted nickname,
  score, loop and time). Linked in the footer and next to the nickname box.
- **Phones:** made for portrait phones. No zooming while playing; Android goes full screen on
  Play, and on iPhone, Share > Add to Home Screen plays it full screen.

## Publish

The `site/` folder is the whole game. It publishes to GitHub Pages through the workflow in
`.github/workflows/pages.yml` on every push to `main`.

## License

Code: MIT, see `LICENSE`. The spreck79 name, logos, icons, banners and
lettering are all rights reserved and are not covered by the MIT license.
