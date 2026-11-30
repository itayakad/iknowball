import { MODES, todayKey, dayNumber, pool, dailyAnswer, compare, shareText, search } from "./game.js";

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

let players, adjacency, excluded, byId;
let mode = store.get("athletele:mode", "normal");
let key = todayKey();
let state; // { guesses: [ids], done, won }
let active = -1; // highlighted suggestion

const DESC = {
  easy: "NBA + NFL stars · 8 guesses",
  normal: "Stars from all four leagues · 8 guesses",
  hard: "Every active player · 10 guesses",
};

async function load() {
  const [p, a, c] = await Promise.all(
    ["data/players.json", "data/adjacency.json", "data/collisions.json"].map((u) => fetch(u).then((r) => r.json())));
  players = p.players; adjacency = a; excluded = c.hardExcluded || [];
  byId = new Map(players.map((x) => [x.id, x]));
  setMode(mode);
  if (!store.get("athletele:seenHelp", false)) { $("helpDlg").showModal(); store.set("athletele:seenHelp", true); }
}

const gameKey = () => `athletele:game:${mode}`;
const statsKey = () => `athletele:stats:${mode}`;

function setMode(m) {
  mode = m; store.set("athletele:mode", m);
  document.querySelectorAll(".modes button").forEach((b) => b.setAttribute("aria-selected", b.dataset.mode === m));
  $("modeDesc").textContent = DESC[m];
  const saved = store.get(gameKey(), null);
  state = saved && saved.day === key ? saved : { day: key, guesses: [], done: false, won: false };
  state.guesses = state.guesses.filter((id) => byId.has(id)); // survive data refreshes
  renderBoard();
}

function answer() { return dailyAnswer(players, mode, key, excluded); }

// ---------- board ----------
function renderBoard() {
  const board = $("board");
  board.querySelectorAll(".row:not(.head)").forEach((r) => r.remove());
  const a = answer();
  [...state.guesses].reverse().forEach((id, i) => board.appendChild(row(byId.get(id), a, false)));
  updateStatus();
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
    t.setAttribute("aria-label", `${c.label}: ${c.value}${c.sub ? " (" + c.sub + ")" : ""}, ${c.status}${arrow ? ", answer is " + (c.arrow === "up" ? "higher" : "lower") : ""}`);
    r.appendChild(t);
  });
  return r;
}

function updateStatus() {
  const max = MODES[mode].guesses;
  const input = $("guess");
  input.disabled = state.done;
  $("counter").textContent = state.done ? "" : `Guess ${state.guesses.length + 1} of ${max}`;
  const res = $("result");
  if (state.done) {
    const a = answer();
    res.hidden = false;
    res.className = `result ${state.won ? "win" : "loss"}`;
    res.innerHTML = `<div><span></span> <b></b> <small></small></div><button class="primary" id="resShare">Share</button>`;
    res.querySelector("span").textContent = state.won ? `Got it in ${state.guesses.length}!` : "The answer was";
    res.querySelector("b").textContent = a.name;
    res.querySelector("small").textContent = `${a.league} · ${a.team}`;
    $("resShare").onclick = share;
    input.placeholder = `Come back tomorrow for #${dayNumber(key) + 1}`;
  } else {
    res.hidden = true;
    input.placeholder = "Type a player name…";
  }
}

// ---------- guessing ----------
function submit(p) {
  if (state.done || state.guesses.includes(p.id)) return;
  const a = answer();
  state.guesses.push(p.id);
  $("board").querySelector(".head").after(row(p, a, true));
  const max = MODES[mode].guesses;
  if (p.id === a.id) finish(true);
  else if (state.guesses.length >= max) finish(false);
  store.set(gameKey(), state);
  $("guess").value = ""; closeSuggest();
  updateStatus();
}

function finish(won) {
  state.done = true; state.won = won;
  const s = store.get(statsKey(), { played: 0, wins: 0, streak: 0, best: 0, dist: {}, last: null });
  if (s.last !== key) {
    s.played++; s.last = key;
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
  const results = search(pool(players, mode), q, new Set(state.guesses));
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
  $("statNums").innerHTML = [[s.played, "Played"], [pct, "Win %"], [s.streak, "Streak"], [s.best, "Best"]]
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
  // time until midnight ET
  const now = new Date();
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const ms = 864e5 - (et.getHours() * 3600 + et.getMinutes() * 60 + et.getSeconds()) * 1000;
  const h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  $("countdown").textContent = `Next puzzle in ${h}h ${m}m`;
  if (todayKey() !== key) { key = todayKey(); setMode(mode); } // rolled over while open
}

async function share() {
  const a = answer();
  const rows = state.guesses.map((id) => compare(byId.get(id), a, adjacency));
  const text = shareText(mode, key, rows, state.won) + `\n${location.origin}${location.pathname}`;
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
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
countdown(); setInterval(countdown, 30000);

load().catch((e) => { document.querySelector("main").textContent = "Couldn't load player data."; console.error(e); });
