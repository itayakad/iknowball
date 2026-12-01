import { MODES, todayKey, dayNumber, pool, answerPool, dailyAnswer, compare, shareText, search, hintCandidates } from "./game.js";

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

let players, adjacency, excluded, byId;
let mode = store.get("iknowball:mode", "normal");
let key = todayKey();
let state; // { guesses: [ids], done, won }
// Infinite mode: unlimited random puzzles after the daily one. Lives in memory only; no stats.
let infinite = null; // { answer: id, guesses, done, won } or null
let active = -1; // highlighted suggestion

async function load() {
  const [p, a, c] = await Promise.all(
    ["data/players.json", "data/adjacency.json", "data/collisions.json"].map((u) => fetch(u).then((r) => r.json())));
  players = p.players; adjacency = a; excluded = c.hardExcluded || [];
  byId = new Map(players.map((x) => [x.id, x]));
  setMode(mode);
  if (!store.get("iknowball:seenHelp", false)) { $("helpDlg").showModal(); store.set("iknowball:seenHelp", true); }
}

const gameKey = () => `iknowball:game:${mode}`;
const statsKey = () => `iknowball:stats:${mode}`;

function setMode(m) {
  infinite = null;
  mode = m; store.set("iknowball:mode", m);
  document.querySelectorAll(".modes button").forEach((b) => b.setAttribute("aria-selected", b.dataset.mode === m));
  const saved = store.get(gameKey(), null);
  state = saved && saved.day === key ? saved : { day: key, guesses: [], done: false, won: false };
  state.hints ??= [];
  state.guesses = state.guesses.filter((id) => byId.has(id)); // survive data refreshes
  renderBoard();
}

const game = () => infinite || state;
function answer() { return infinite ? byId.get(infinite.answer) : dailyAnswer(players, mode, key, excluded); }

function startInfinite() {
  const daily = dailyAnswer(players, mode, key, excluded).id;
  const prev = infinite?.answer;
  const candidates = answerPool(players, mode, excluded).filter((p) => p.id !== daily && p.id !== prev);
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  infinite = { answer: pick.id, guesses: [], done: false, won: false, hints: [] };
  renderBoard();
  $("guess").focus();
}

function backToDaily() { infinite = null; renderBoard(); }

// ---------- board ----------
function renderBoard() {
  const board = $("board");
  board.querySelectorAll(".row:not(.head)").forEach((r) => r.remove());
  const a = answer();
  renderHintRow();
  [...game().guesses].reverse().forEach((id, i) => board.appendChild(row(byId.get(id), a, false)));
  updateStatus();
}

// ---------- hints ----------
const guessRows = () => { const a = answer(); return game().guesses.map((id) => compare(byId.get(id), a, adjacency)); };

// Pinned row under the header: revealed columns show the answer's value, the rest show "?".
function renderHintRow() {
  const board = $("board");
  board.querySelector(".hintrow")?.remove();
  const g = game();
  if (!g.hints.length) return;
  const a = answer();
  const r = document.createElement("div");
  r.className = "row hintrow";
  r.innerHTML = `<div class="name"><b>💡 Hints</b><small>${g.hints.length} used</small></div>`;
  compare(a, a, adjacency).forEach((c) => {
    const t = document.createElement("div");
    const shown = g.hints.includes(c.key);
    t.className = `tile hint${shown ? "" : " empty"}`;
    t.innerHTML = `<span class="v"></span>${shown && c.sub ? "<small></small>" : ""}`;
    t.querySelector(".v").textContent = shown ? c.value : "?";
    if (shown && c.sub) t.querySelector("small").textContent = c.sub;
    if (shown && c.full && c.full !== c.value) t.title = c.full;
    t.setAttribute("aria-label", shown ? `Hint — ${c.label}: ${c.full || c.value}` : `${c.label}: no hint`);
    r.appendChild(t);
  });
  board.querySelector(".head").after(r);
}

function useHint() {
  if (!players) return;
  const g = game();
  if (g.done) return;
  const options = hintCandidates(guessRows(), g.hints);
  if (!options.length) return;
  g.hints.push(options[Math.floor(Math.random() * options.length)]);
  if (!infinite) store.set(gameKey(), state);
  renderHintRow();
  updateStatus();
}

function updateHintBtn() {
  const g = game(), b = $("hintBtn");
  const left = g.done ? 0 : hintCandidates(guessRows(), g.hints).length;
  b.disabled = !left;
  b.textContent = g.hints.length ? `💡 Hint (${g.hints.length} used)` : "💡 Hint";
  b.title = left ? "Reveal one column you haven't solved yet" : "No columns left to reveal";
}

function row(g, a, animate) {
  const r = document.createElement("div");
  r.className = "row";
  const name = document.createElement("div");
  name.className = "name";
  name.innerHTML = `<b></b><small></small>`;
  name.querySelector("b").textContent = g.name;
  name.querySelector("small").textContent = `${g.league} · ${g.team}`;
  r.appendChild(name);
  compare(g, a, adjacency).forEach((c, i) => {
    const t = document.createElement("div");
    t.className = `tile ${c.status}${animate ? " flip" : ""}`;
    if (animate) t.style.animationDelay = `${i * 90}ms`;
    t.dataset.label = c.label;
    const arrow = c.arrow === "up" ? "↑" : c.arrow === "down" ? "↓" : "";
    t.innerHTML = `<span class="v"></span>${arrow ? `<span class="arrow">${arrow}</span>` : ""}${c.sub ? `<small></small>` : ""}`;
    t.querySelector(".v").textContent = c.value;
    if (c.sub) t.querySelector("small").textContent = c.sub;
    if (c.full && c.full !== c.value) t.title = c.full;
    t.setAttribute("aria-label", `${c.label}: ${c.full || c.value}${c.sub ? " (" + c.sub + ")" : ""}, ${c.status}${arrow ? ", answer is " + (c.arrow === "up" ? "higher" : "lower") : ""}`);
    r.appendChild(t);
  });
  return r;
}

function updateStatus() {
  const g = game();
  const input = $("guess");
  input.disabled = g.done;
  renderBubbles();
  updateHintBtn();
  $("infBar").hidden = !infinite;
  const res = $("result");
  if (g.done) {
    const a = answer();
    res.hidden = false;
    res.className = `result ${g.won ? "win" : "loss"}`;
    res.innerHTML = `<img class="headshot" alt="" hidden><div class="msg"><span></span> <b></b> <small></small></div><div class="actions"></div>`;
    const img = res.querySelector(".headshot");
    if (a.img) {
      img.onload = () => { img.hidden = false; };
      img.onerror = () => img.remove(); // missing photo: just show the text
      img.alt = a.name;
      img.referrerPolicy = "no-referrer";
      img.src = a.img;
    } else img.remove();
    res.querySelector("span").textContent = g.won ? `Got it in ${g.guesses.length}!` : "The answer was";
    res.querySelector("b").textContent = a.name;
    res.querySelector("small").textContent = `${a.league} · ${a.team}`;
    const actions = res.querySelector(".actions");
    const btn = (label, cls, fn) => {
      const b = document.createElement("button"); b.className = cls; b.textContent = label; b.onclick = fn; actions.appendChild(b);
    };
    if (infinite) {
      btn("Next player ∞", "primary", startInfinite);
      btn("Back to daily", "ghost", backToDaily);
      input.placeholder = "Nice — go again?";
    } else {
      btn("Share", "ghost", share);
      btn("Play Infinite ∞", "primary", startInfinite);
      input.placeholder = `Come back tomorrow for #${dayNumber(key) + 1}`;
    }
  } else {
    res.hidden = true;
    input.placeholder = "Type a player name…";
  }
}

// One bubble per allowed guess: filled as guesses are used, green on the winning guess.
function renderBubbles() {
  const g = game(), max = MODES[mode].guesses, used = g.guesses.length;
  const wrap = $("bubbles");
  wrap.innerHTML = "";
  for (let i = 0; i < max; i++) {
    const b = document.createElement("span");
    b.className = "bubble" + (i < used ? (g.won && i === used - 1 ? " win" : " used") : "");
    wrap.appendChild(b);
  }
  wrap.setAttribute("aria-label", `${used} of ${max} guesses used`);
}

// ---------- guessing ----------
function submit(p) {
  const g = game();
  if (g.done || g.guesses.includes(p.id)) return;
  const a = answer();
  g.guesses.push(p.id);
  ($("board").querySelector(".hintrow") || $("board").querySelector(".head")).after(row(p, a, true));
  const max = MODES[mode].guesses;
  const over = p.id === a.id || g.guesses.length >= max;
  if (infinite) { if (over) { g.done = true; g.won = p.id === a.id; } }
  else {
    if (over) finish(p.id === a.id);
    store.set(gameKey(), state);
  }
  $("guess").value = ""; closeSuggest();
  updateStatus();
}

function finish(won) {
  state.done = true; state.won = won;
  const s = store.get(statsKey(), { played: 0, wins: 0, streak: 0, best: 0, dist: {}, last: null });
  if (s.last !== key) {
    s.played++; s.last = key;
    s.hints = (s.hints || 0) + state.hints.length;
    if (won) {
      s.wins++; s.dist[state.guesses.length] = (s.dist[state.guesses.length] || 0) + 1;
      s.streak = s.lastWin && dayNumber(key) - dayNumber(s.lastWin) === 1 ? s.streak + 1 : 1;
      s.lastWin = key;
    } else s.streak = 0;
    s.best = Math.max(s.best, s.streak);
    store.set(statsKey(), s);
  }
  setTimeout(() => showStats(), 1400);
}

// ---------- autocomplete ----------
function suggest() {
  const q = $("guess").value;
  const list = $("suggestions");
  const results = search(pool(players, mode), q, new Set(game().guesses));
  list.innerHTML = "";
  active = results.length ? 0 : -1;
  results.forEach((p, i) => {
    const li = document.createElement("li");
    li.role = "option"; li.id = `opt-${i}`;
    li.innerHTML = `<span></span><small></small>`;
    li.querySelector("span").textContent = p.name;
    li.querySelector("small").textContent = `${p.league} · ${p.team}`;
    li.onmousedown = (e) => { e.preventDefault(); submit(p); };
    li._p = p;
    list.appendChild(li);
  });
  if (q && !results.length) {
    const li = document.createElement("li");
    li.className = "empty"; li.textContent = `No ${MODES[mode].label} player matches`;
    list.appendChild(li);
  }
  highlight();
}

function highlight() {
  [...$("suggestions").children].forEach((li, i) => li.classList.toggle("active", i === active));
  $("guess").setAttribute("aria-activedescendant", active >= 0 ? `opt-${active}` : "");
}

function closeSuggest() { $("suggestions").innerHTML = ""; active = -1; }

$("guess").addEventListener("input", suggest);
$("guess").addEventListener("blur", () => setTimeout(closeSuggest, 100));
$("guess").addEventListener("keydown", (e) => {
  const items = [...$("suggestions").children].filter((li) => li._p);
  if (e.key === "ArrowDown") { active = Math.min(active + 1, items.length - 1); highlight(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { active = Math.max(active - 1, 0); highlight(); e.preventDefault(); }
  else if (e.key === "Enter" && items[active]) { submit(items[active]._p); e.preventDefault(); }
  else if (e.key === "Escape") closeSuggest();
});

// ---------- stats / share ----------
function showStats() {
  const s = store.get(statsKey(), { played: 0, wins: 0, streak: 0, best: 0, dist: {} });
  $("statsTitle").textContent = `${MODES[mode].label} statistics`;
  const pct = s.played ? Math.round((100 * s.wins) / s.played) : 0;
  $("statNums").innerHTML = [[s.played, "Played"], [pct, "Win %"], [s.streak, "Streak"], [s.best, "Best"], [s.hints || 0, "Hints used"]]
    .map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join("");
  const max = MODES[mode].guesses;
  const top = Math.max(1, ...Object.values(s.dist));
  let html = "";
  for (let i = 1; i <= max; i++) {
    const n = s.dist[i] || 0;
    const mine = state.done && state.won && state.guesses.length === i;
    html += `<div class="bar"><span>${i}</span><div class="${mine ? "mine" : ""}" style="width:${Math.max(7, (100 * n) / top)}%">${n}</div></div>`;
  }
  $("dist").innerHTML = html;
  $("shareRow").hidden = !state.done;
  $("statsDlg").showModal();
}

function countdown() {
  // time until the player's local midnight
  const now = new Date();
  const ms = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
  const h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  $("countdown").textContent = `Next puzzle in ${h}h ${m}m`;
  if (players && todayKey() !== key) { key = todayKey(); if (!infinite) setMode(mode); } // rolled over while open
}

async function share() {
  const a = dailyAnswer(players, mode, key, excluded); // share is always the daily result
  const rows = state.guesses.map((id) => compare(byId.get(id), a, adjacency));
  const text = shareText(mode, key, rows, state.won, state.hints.length) + `\n${location.origin}${location.pathname}`;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* user cancelled */ }
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 1800);
}

document.querySelectorAll(".modes button").forEach((b) => (b.onclick = () => { closeSuggest(); setMode(b.dataset.mode); }));
$("helpBtn").onclick = () => $("helpDlg").showModal();
$("statsBtn").onclick = showStats;
$("shareBtn").onclick = share;
$("hintBtn").onclick = useHint;
$("infExit").onclick = backToDaily;
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
countdown(); setInterval(countdown, 30000);
// Catch rollovers that happen while the tab is in the background or the device slept.
document.addEventListener("visibilitychange", () => { if (!document.hidden && players) countdown(); });

load().catch((e) => { document.querySelector("main").textContent = "Couldn't load player data."; console.error(e); });
