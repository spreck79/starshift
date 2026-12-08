/**
 * @OnlyCurrentDoc
 * Limits this script to the one Sheet it is attached to (Starshift scores).
 */
/* Starshift name check. Copyright (c) 2026 spreck79, MIT License.
   Blocks hateful, bullying and rude nicknames for the high-score board.
   The same function runs in the Google Apps Script (server/leaderboard.gs), so the
   board checks names again and nobody can skip the check.
   The word lists are stored in ROT13 so the file doesn't show slurs in plain text. */
var MorphNames = (function () {
  var ANY = ["avttre", "avttn", "snttbg", "sntbg", "ergneq", "genaal", "xvxr", "puvax", "jrgonpx", "enturnq", "gbjryurnq", "ornare", "anmv", "uvgyre", "urvy", "xxx", "fvrturvy", "juvgrcbjre", "juvgrcevqr", "xvyylbhefrys", "arpxlbhefrys", "fhvpvqr", "encvfg", "zbyrfg", "crqb", "crqbcuvyr", "cnrqb", "shpx", "fuvg", "phag", "ovgpu", "juber", "fyhg", "chffl", "nffubyr", "onfgneq", "cravf", "intvan", "cbea", "qhzonff", "fuvgurnq", "wnpxnff", "zbgures", "arteb", "tlcfl", "fcnfgvp"];
  var WHOLE = ["xlf", "qvr", "xvyy", "encr", "snt", "fcvp", "tbbx", "pbba", "qlxr", "ubzb", "nff", "qvpx", "pbpx", "gvgf", "obbo", "frk", "cvff", "gjng", "ybfre", "vqvbg", "fghcvq", "qhzo", "zbeba", "htyl", "sngfb", "snggl", "sernx", "perrc", "fhpxf", "ungr", "ungre", "abobql", "jbeguyrff"];
  var DIGITS = ["1488", "14words"];
  var ALLOW = ["scunthorpe", "hitchcock", "shuttlecock", "peacock", "cockatoo", "cockpit", "raccoon", "racoon", "cocoon", "tycoon",
    "therapist", "therapy", "speedo", "torpedo", "dickens", "grapes", "grape", "drape", "scrape", "spicy", "spice", "assassin", "classic", "glass", "grass", "brass", "bass", "pass"];
  var LEET = { "0": "o", "1": "i", "2": "z", "3": "e", "4": "a", "5": "s", "6": "g", "7": "t", "8": "b", "9": "g",
    "@": "a", "$": "s", "!": "i", "|": "i", "+": "t", "(": "c", "<": "c" };

  function rot13(s) {
    return s.replace(/[a-z]/g, function (ch) { return String.fromCharCode((ch.charCodeAt(0) - 97 + 13) % 26 + 97); });
  }
  function collapse(s) { return s.replace(/(.)\1+/g, "$1"); }
  ANY = ANY.map(rot13); WHOLE = WHOLE.map(rot13);

  /* Returns { ok: true, name } or { ok: false, reason } */
  function check(input) {
    var name = String(input == null ? "" : input).replace(/\s+/g, " ").trim();
    if (name.length < 3 || name.length > 12) return { ok: false, reason: "Use 3 to 12 letters or numbers." };
    if (!/^[A-Za-z0-9 _.\-]+$/.test(name)) return { ok: false, reason: "Use only letters, numbers, spaces, dots, dashes or underscores." };

    var lower = name.toLowerCase();
    var digits = lower.replace(/[^a-z0-9]/g, "");
    for (var d = 0; d < DIGITS.length; d++) if (digits.indexOf(DIGITS[d]) >= 0) return refuse();

    var mapped = "";
    for (var i = 0; i < lower.length; i++) { var ch = lower[i]; mapped += LEET[ch] || ch; }
    var tokens = mapped.split(/[^a-z]+/).filter(Boolean);
    var joined = tokens.join("");
    var squashed = collapse(joined);
    var lettersOnly = lower.replace(/[^a-z]/g, "");   /* catches "k1ll" style where digits are just noise */
    /* everyday words that happen to contain a blocked word are allowed, but only as a whole word on their own
       (so "Peacock" is fine, while "the rapist" written with a space is still caught) */
    function unallow(list) { return list.map(function (tk) { return ALLOW.indexOf(tk) >= 0 ? "" : tk; }).filter(Boolean); }
    tokens = unallow(tokens);
    joined = tokens.join(""); squashed = collapse(joined);
    lettersOnly = unallow(lower.split(/[^a-z]+/).filter(Boolean)).join("");

    for (var a = 0; a < ANY.length; a++) {
      var w = ANY[a];
      var cw = collapse(w);
      if (joined.indexOf(w) >= 0 || lettersOnly.indexOf(w) >= 0 || squashed.indexOf(w) >= 0 ||
          (cw.length >= 4 && squashed.indexOf(cw) >= 0)) return refuse();
    }
    for (var b = 0; b < WHOLE.length; b++) {
      var v = WHOLE[b];
      for (var t = 0; t < tokens.length; t++) if (tokens[t] === v || collapse(tokens[t]) === v) return refuse();
      if (joined === v || squashed === v) return refuse();
      if (v.length >= 4 && v !== "kill" && (joined.indexOf(v) === 0 || joined.slice(-v.length) === v)) return refuse();
    }
    return { ok: true, name: name };
  }
  function refuse() { return { ok: false, reason: "Please pick a kinder name." }; }

  return { check: check };
})();

/* ---------------------------------------------------------------------------
   Starshift high-score board (Google Apps Script). Copyright (c) 2026 spreck79, MIT License.
   Paste this whole file into Extensions > Apps Script of a Google Sheet, then
   Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
   The name check above is a copy of site/js/names.js; keep them the same.
   --------------------------------------------------------------------------- */

var SHEET_NAME = 'Scores';
var MAX_SCORE = 5000000;     // anything above this is treated as fake
var TOP_N = 10;

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['When', 'Name', 'Score', 'Loop']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* Best score per name, highest first. Names that fail the check are never shown,
   even if someone typed them into the Sheet by hand. */
function top_() {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var rows = sh.getRange(2, 2, last - 1, 3).getValues();
  var best = {};
  rows.forEach(function (r) {
    var check = MorphNames.check(r[0]);
    var score = Number(r[1]);
    if (!check.ok || !isFinite(score)) return;
    var key = check.name.toLowerCase();
    if (!best[key] || score > best[key].score) best[key] = { name: check.name, score: score, loop: Number(r[2]) || 1 };
  });
  return Object.keys(best).map(function (k) { return best[k]; })
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, TOP_N);
}

function doGet() {
  return json_({ ok: true, top: top_() });
}

function doPost(e) {
  var data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, reason: 'Bad request.' }); }

  var check = MorphNames.check(data.name);
  if (!check.ok) return json_({ ok: false, reason: check.reason });

  var score = Math.floor(Number(data.score));
  var loop = Math.floor(Number(data.loop)) || 1;
  if (!isFinite(score) || score < 1 || score > MAX_SCORE) return json_({ ok: false, reason: 'That score does not look right.' });
  if (loop < 1 || loop > 99) return json_({ ok: false, reason: 'That score does not look right.' });
  // generous per-loop ceiling: combos, star rush, Golden x2 and 1UP bonuses can add up fast
  if (score > 150000 * loop) return json_({ ok: false, reason: 'That score does not look right.' });

  // one score per name every 20 seconds, to slow down spam
  var cache = CacheService.getScriptCache();
  var key = 'n:' + check.name.toLowerCase();
  if (cache.get(key)) return json_({ ok: false, reason: 'Slow down a little, then try again.' });
  cache.put(key, '1', 20);

  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    sheet_().appendRow([new Date(), check.name, score, loop]);
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true, top: top_() });
}
