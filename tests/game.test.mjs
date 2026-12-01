import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODES, pool, answerPool, dailyAnswer, compare, shareText, search, dayNumber, todayKey, hintCandidates } from "../web/game.js";

const { players } = JSON.parse(readFileSync(new URL("../web/data/players.json", import.meta.url)));
const adj = JSON.parse(readFileSync(new URL("../web/data/adjacency.json", import.meta.url)));
const days = (n, start = "2026-11-30") => Array.from({ length: n }, (_, i) =>
  new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10));

test("pool sizes are in the expected range", () => {
  const e = pool(players, "easy").length, n = pool(players, "normal").length, h = pool(players, "hard").length;
  assert.ok(e > 200 && e < 450, `easy ${e}`);
  assert.ok(n > 450 && n < 900, `normal ${n}`);
  assert.ok(h > 3500, `hard ${h}`);
  assert.ok(pool(players, "easy").every((p) => ["NBA", "NFL"].includes(p.league) && p.allStar));
});

test("daily answer is deterministic, in the answer pool, and differs by mode", () => {
  for (const m of Object.keys(MODES)) {
    const a = dailyAnswer(players, m, "2026-12-05"), b = dailyAnswer(players, m, "2026-12-05");
    assert.equal(a.id, b.id);
    assert.ok(answerPool(players, m).some((p) => p.id === a.id));
  }
});

test("leagues are balanced and answers don't repeat within a cycle", () => {
  for (const m of Object.keys(MODES)) {
    const counts = {}, seen = new Set();
    const ds = days(120);
    for (const d of ds) {
      const a = dailyAnswer(players, m, d);
      counts[a.league] = (counts[a.league] || 0) + 1;
      assert.ok(!seen.has(a.id), `${m} repeated ${a.name}`);
      seen.add(a.id);
    }
    const vals = Object.values(counts);
    assert.equal(vals.length, MODES[m].leagues.length);
    assert.ok(Math.max(...vals) - Math.min(...vals) <= 1, JSON.stringify(counts));
  }
});

test("hard excludes collisions from answers", () => {
  const victim = pool(players, "hard")[0];
  const ap = answerPool(players, "hard", [victim.id]);
  assert.ok(!ap.some((p) => p.id === victim.id));
});

const base = { id: "a", name: "A", league: "NBA", team: "LAL", jersey: 23, height: 81, age: 30,
  draft: 2015, pick: 20, college: "Kentucky", conf: "SEC", state: "CA" };
const st = (g, a = base) => Object.fromEntries(compare(g, a, adj).map((c) => [c.key, [c.status, c.arrow]]));

test("compare: exact match is all green", () => {
  assert.ok(Object.values(st(base)).every(([s]) => s === "green"));
});
test("compare: numeric yellow + arrows", () => {
  const r = st({ ...base, jersey: 21, height: 78, pick: 26, age: 33, draft: 2017 });
  assert.deepEqual(r.jersey, ["yellow", "up"]);
  assert.deepEqual(r.height, ["yellow", "up"]); // NBA ±3
  assert.deepEqual(r.pick, ["gray", "down"]);    // NBA ±5
  assert.deepEqual(r.age, ["gray", "down"]);
  assert.deepEqual(r.draft, ["yellow", "down"]);
});
test("compare: undrafted, conference, neighbors incl. Canada", () => {
  assert.deepEqual(st({ ...base, draft: null }).draft, ["gray", null]);
  assert.deepEqual(st({ ...base, pick: null }).pick, ["gray", null]);
  assert.deepEqual(st({ ...base, pick: 18 }).pick, ["yellow", "up"]);
  assert.deepEqual(st({ ...base, draft: null }, { ...base, draft: null }).draft, ["green", null]);
  assert.equal(st({ ...base, college: "Florida" }).college[0], "yellow");
  assert.equal(st({ ...base, college: "X", conf: "Other" }, { ...base, college: "Y", conf: "Other" }).college[0], "gray");
  assert.equal(st({ ...base, state: "NV" }).state[0], "yellow");
  assert.equal(st({ ...base, state: "NY" }, { ...base, state: "ON" }).state[0], "yellow");
  assert.equal(st({ ...base, state: "WA" }, { ...base, state: "BC" }).state[0], "yellow");
  assert.equal(st({ ...base, state: "TX" }).state[0], "gray");
});

test("share text labels the mode", () => {
  const rows = [compare({ ...base, state: "TX" }, base, adj), compare(base, base, adj)];
  const t = shareText("hard", "2026-12-01", rows, true);
  assert.match(t.split("\n")[0], /^IKnowBall Hard #2 2\/10$/);
  assert.equal(t.split("\n")[2], "🟩".repeat(8));
});

test("search is accent-insensitive and ranks prefix matches", () => {
  const r = search(pool(players, "normal"), "doncic");
  assert.ok(r.some((p) => p.name.includes("Don")), "Luka Dončić found");
  assert.equal(search(pool(players, "normal"), "").length, 0);
});

test("day numbers", () => {
  assert.equal(dayNumber("2026-11-30"), 1);
  assert.match(todayKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test("hints only offer columns that aren't green yet", () => {
  assert.equal(hintCandidates([]).length, 8);
  const rows = [compare({ ...base, state: "TX", jersey: 1 }, base, adj)];
  const c = hintCandidates(rows);
  assert.deepEqual(c.sort(), ["jersey", "state"]);
  assert.deepEqual(hintCandidates(rows, ["state"]), ["jersey"]);
  assert.match(shareText("easy", "2026-11-30", rows, false, 2).split("\n")[0], /X\/6 💡2$/);
});
