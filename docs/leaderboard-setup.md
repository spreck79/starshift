# Online high scores: setup (about 5 minutes)

The high scores live in a Google Sheet in your Google Drive. A small Google
Apps Script attached to the Sheet takes scores from the game, checks the
name, and sends back the top 10.

1. Make a new Google Sheet. Name it **Starshift scores**.
2. In the Sheet: **Extensions > Apps Script**.
3. Delete the sample code, then paste everything from `server/leaderboard.gs`. Save.
4. **Deploy > New deployment**. Click the gear and pick **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy** and allow access when Google asks.
6. Copy the **Web app URL** (it ends in `/exec`).
7. Paste it into `site/js/config.js`:
   `leaderboardUrl: "https://script.google.com/macros/s/.../exec"`

The game then shows a **High scores** button and a nickname box after each game.

## Good to know

- **Names:** the game and the script both check names. Hateful, bullying and rude
  names are refused, and names only allow letters, numbers, spaces, dots, dashes
  and underscores. A bad name typed straight into the Sheet is never shown.
  No filter is perfect: to remove a name, delete its row in the **Scores** tab.
- **Cheating:** a browser game can't fully stop fake scores. The script refuses
  scores that are impossible for the loop reached, and one score per name every
  20 seconds. Delete any row you don't like.
- **Comfort mode** and **Free play** scores are never sent.
- **Privacy:** nicknames and scores are public on the board. The Sheet stays
  private to you; players only see the top 10 names and scores.
- **Updating the script:** after pasting new code, use **Deploy > Manage
  deployments > Edit > Version: New version** so the URL stays the same.
- The name check in `server/leaderboard.gs` is a copy of `site/js/names.js`.
  Keep the two the same if you change the word lists.
