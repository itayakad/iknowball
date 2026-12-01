// Pure game logic (no DOM) — shared by the app and tests.

export const MODES = {
  easy:   { label: "Easy",   leagues: ["NBA", "NFL"],               stars: true,  guesses: 6 },
  normal: { label: "Normal", leagues: ["NFL", "NBA", "MLB", "NHL"], stars: true,  guesses: 8 },
  hard:   { label: "Hard",   leagues: ["NFL", "NBA", "MLB", "NHL"], stars: false, guesses: 10 },
};

// "Close" thresholds for yellow. Height and pick scale with the answer's league.
export const CLOSE = {
  jersey: 2, age: 2, draft: 2,
  height: { NFL: 2, NBA: 3, MLB: 2, NHL: 2 },   // inches
  pick: { NFL: 10, NBA: 5, MLB: 15, NHL: 10 },     // overall draft pick #
};

export const NO_COLLEGE = new Set(["None", "Intl", "Juniors"]);

// The puzzle rolls over at midnight in the player's own time zone.
export const EPOCH = "2026-11-30"; // puzzle #1

export function todayKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA").format(now); // local YYYY-MM-DD
}

export function dayNumber(key) {
  return Math.round((Date.parse(key + "T00:00:00Z") - Date.parse(EPOCH + "T00:00:00Z")) / 864e5) + 1;
}

export function pool(players, mode) {
  const m = MODES[mode];
  return players.filter((p) => m.leagues.includes(p.league) && (!m.stars || p.allStar));
}

export function answerPool(players, mode, excluded = []) {
  const ex = new Set(mode === "hard" ? excluded : []);
  return pool(players, mode).filter((p) => !ex.has(p.id));
}

// --- deterministic randomness ---
export function hash(str) { // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function rng(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, seed) {
  const a = [...arr], r = rng(seed);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// League is chosen uniformly per day (so NFL's huge roster doesn't dominate), then the player comes
// from a fixed shuffle of that league's pool, walked one step per day → no repeats until it cycles.
export function dailyAnswer(players, mode, key, excluded = []) {
  const candidates = answerPool(players, mode, excluded);
  const leagues = MODES[mode].leagues.filter((l) => candidates.some((p) => p.league === l));
  const day = dayNumber(key);
  // Balanced league rotation: shuffle the league order for each block of N days.
  const block = Math.floor((day - 1) / leagues.length);
  const order = shuffled(leagues, hash(`${mode}|block|${block}`));
  const league = order[(((day - 1) % leagues.length) + leagues.length) % leagues.length];
  const lp = candidates.filter((p) => p.league === league).sort((a, b) => (a.id < b.id ? -1 : 1));
  const perm = shuffled(lp, hash(`${mode}|${league}`));
  const visit = Math.floor((day - 1) / leagues.length); // nth time this league comes up
  return perm[((visit % perm.length) + perm.length) % perm.length];
}

// --- clue comparison ---
// Each result: { key, value (display), status: "green"|"yellow"|"gray", arrow: "up"|"down"|null }
// arrow points toward the answer ("up" = answer is higher).
function numeric(key, g, a, close) {
  const gv = g[key], av = a[key];
  if (gv == null || av == null) {
    return { status: gv === av ? "green" : "gray", arrow: null };
  }
  if (gv === av) return { status: "green", arrow: null };
  return { status: Math.abs(gv - av) <= close ? "yellow" : "gray", arrow: av > gv ? "up" : "down" };
}

export function fmtHeight(inches) {
  return inches == null ? "—" : `${Math.floor(inches / 12)}'${inches % 12}"`;
}

export function compare(g, a, adjacency) {
  const out = [];
  out.push({ key: "league", label: "League", value: g.league, status: g.league === a.league ? "green" : "gray", arrow: null });
  out.push({ key: "jersey", label: "#", value: g.jersey ?? "—", ...numeric("jersey", g, a, CLOSE.jersey) });
  out.push({ key: "height", label: "Ht", value: fmtHeight(g.height), ...numeric("height", g, a, CLOSE.height[a.league]) });
  out.push({ key: "age", label: "Age", value: g.age, ...numeric("age", g, a, CLOSE.age) });

  // Draft: "Undrafted" (null) only matches itself.
  let draft;
  if (g.draft == null || a.draft == null) draft = { status: g.draft === a.draft ? "green" : "gray", arrow: null };
  else draft = numeric("draft", g, a, CLOSE.draft);
  out.push({ key: "draft", label: "Draft", value: g.draft ?? "Undrafted", ...draft });

  // Pick: overall selection #. Undrafted only matches undrafted. Arrow "up" = answer went later.
  let pick;
  if (g.pick == null || a.pick == null) pick = { status: g.pick === a.pick ? "green" : "gray", arrow: null };
  else pick = numeric("pick", g, a, CLOSE.pick[a.league]);
  out.push({ key: "pick", label: "Pick", value: g.pick == null ? "—" : `#${g.pick}`, ...pick });

  let col = "gray";
  if (g.college === a.college) col = "green";
  else if (g.conf && g.conf === a.conf && g.conf !== "Other") col = "yellow";
  out.push({ key: "college", label: "College", value: g.collegeAbbr || g.college, full: g.college, sub: g.conf && g.conf !== "Other" ? g.conf : null, status: col, arrow: null });

  let st = "gray";
  if (g.state === a.state) st = "green";
  else if ((adjacency[a.state] || []).includes(g.state)) st = "yellow";
  out.push({ key: "state", label: "State", value: g.state, status: st, arrow: null });
  return out;
}

// --- hints ---
// A hint reveals the answer's value for one column nobody has gotten green yet.
export function hintCandidates(guessRows, hinted = []) {
  const keys = guessRows.length ? guessRows[0].map((c) => c.key) : ["league", "jersey", "height", "age", "draft", "pick", "college", "state"];
  return keys.filter((k) => !hinted.includes(k) && !guessRows.some((r) => r.find((c) => c.key === k)?.status === "green"));
}

// --- sharing ---
const EMOJI = { green: "🟩", yellow: "🟨", gray: "⬛" };

export function shareText(mode, key, rows, won, hints = 0) {
  const m = MODES[mode];
  const head = `IKnowBall ${m.label} #${dayNumber(key)} ${won ? rows.length : "X"}/${m.guesses}${hints ? ` 💡${hints}` : ""}`;
  return [head, ...rows.map((r) => r.map((c) => EMOJI[c.status]).join(""))].join("\n");
}

// --- search ---
export function normalize(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’-]/g, "").trim();
}

export function search(poolPlayers, query, exclude = new Set(), limit = 8) {
  const q = normalize(query);
  if (!q) return [];
  const starts = [], contains = [];
  for (const p of poolPlayers) {
    if (exclude.has(p.id)) continue;
    const n = p._n ??= normalize(p.name);
    if (n.startsWith(q) || n.split(" ").some((w) => w.startsWith(q))) starts.push(p);
    else if (n.includes(q)) contains.push(p);
  }
  return [...starts, ...contains].slice(0, limit);
}
