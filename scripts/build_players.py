#!/usr/bin/env python3
"""Fetch active rosters for NFL/NBA/MLB/NHL and build web/data/players.json.

Sources:
  NFL  nflverse roster CSV (github.com/nflverse/nflverse-data)
  NBA  ESPN public API (stats.nba.com / nba_api blocks most non-browser clients)
  MLB  statsapi.mlb.com
  NHL  api-web.nhle.com

Responses are cached in data/raw/ for --max-age hours (default 20) so re-runs are cheap.
Run weekly (see .github/workflows/refresh.yml) to pick up trades, jersey/weight changes and ages.

Usage: python3 scripts/build_players.py [--season-nfl 2026] [--max-age 20] [--refresh]
"""
import argparse, csv, shutil, subprocess, datetime as dt, hashlib, io, json, os, re, sys, time, unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
RAW = os.path.join(DATA, "raw")
OUT = os.path.join(ROOT, "web", "data", "players.json")
UA = "Mozilla/5.0 (compatible; iknowball-data/1.0)"
MAX_AGE_H = 20
TODAY = dt.date.today()


# ---------- http + cache ----------
def fetch(url, binary=False):
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, hashlib.sha1(url.encode()).hexdigest()[:16])
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < MAX_AGE_H * 3600:
        data = open(path, "rb").read()
    else:
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
                with urllib.request.urlopen(req, timeout=45) as r:
                    data = r.read()
                break
            except Exception as e:
                if attempt == 3:
                    raise RuntimeError(f"fetch failed: {url}: {e}")
                time.sleep(1.5 * (attempt + 1))
        open(path, "wb").write(data)
    return data if binary else json.loads(data)


def pmap(fn, items, workers=12):
    with ThreadPoolExecutor(workers) as ex:
        return list(ex.map(fn, items))


# ---------- normalization ----------
def norm_name(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[.'’\-]", " ", s)
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", " ", s)
    return " ".join(s.split())


def norm_school(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[&.,\-]", " ", s)
    s = re.sub(r"\(([^)]*)\)", r" \1 ", s)
    s = " ".join(s.split())
    s = re.sub(r"\b(the|university of|university|univ of|univ|u of|college of|u)\b", " ", s)
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return " ".join(s.split())


def age_on(birth):
    if not birth:
        return None
    b = dt.date.fromisoformat(birth[:10])
    return TODAY.year - b.year - ((TODAY.month, TODAY.day) < (b.month, b.day))


def years_since(y):
    return int(y) if y not in (None, "", "NA") else None


# ---------- lookups ----------
TEAMS = json.load(open(os.path.join(DATA, "teams.json")))
CONF_RAW = json.load(open(os.path.join(DATA, "conferences.json")))
ALIASES = {norm_school(k): v for k, v in CONF_RAW["_aliases"].items()}
CONF = {}       # normalized school -> conference
CANON = {}      # normalized school -> display name
for conf, schools in CONF_RAW.items():
    if conf.startswith("_"):
        continue
    for sch in schools:
        CONF[norm_school(sch)] = conf
        base = re.sub(r" (FB|HE)$", "", sch)
        CANON.setdefault(norm_school(base), base)


def college_info(raw, league):
    """Return (display_name, conference) for a raw college string.
    nflverse lists transfers as "A; B" (not always in order): prefer a part with a known conference."""
    parts = [x.strip() for x in raw.split(";") if x.strip()]
    if len(parts) > 1:
        for part in parts:
            got = college_info(part, league)
            if got[1] != "Other":
                return got
        raw = parts[-1]
    n = norm_school(raw)
    if n in ALIASES:
        n = norm_school(ALIASES[n])
    display = CANON.get(n) or raw.strip()
    suffix = {"NFL": " fb", "NHL": " he"}.get(league)
    conf = (suffix and CONF.get(n + suffix)) or CONF.get(n) or "Other"
    return display, conf


ABBR = {k: v for k, v in json.load(open(os.path.join(DATA, "college_abbrevs.json"))).items() if not k.startswith("_")}


def college_abbr(name):
    """Short label for a tile. Hand-made list first, then: short names as-is, 'X State' -> 'X St',
    otherwise initials (e.g. 'Lenoir Rhyne' -> 'LR')."""
    if name in ABBR:
        return ABBR[name]
    if name in ("None", "Intl", "Juniors"):
        return name
    words = re.sub(r"\(.*?\)|\b(University|Univ\.?|College|of|Of|the|JC|CC)\b", " ", name).replace("-", " ").split()
    if len(words) == 2 and words[1] == "State" and len(words[0]) <= 5:
        return f"{words[0].upper()} ST"
    if len(words) == 1:
        return words[0].upper()[:7]
    return "".join(w if w.isupper() else w[0] for w in words if w[0].isalnum()).upper()[:6]


def load_allstars(league):
    path = os.path.join(DATA, "allstars", f"{league.lower()}.txt")
    names = [l.strip() for l in open(path) if l.strip() and not l.startswith("#")]
    return {norm_name(n): n for n in names}


def player(league, pid, name, team, jersey, height, weight, birth, draft, college_raw, no_college, allstar=False, pick=None, img=None):
    state = TEAMS[league].get(team)
    if state is None:
        raise KeyError(f"no state for {league}:{team}")
    if college_raw:
        college, conf = college_info(college_raw, league)
    else:
        college, conf = no_college, None
    try:
        jersey = int(jersey)
    except (TypeError, ValueError):
        jersey = None
    return {
        "id": f"{league}-{pid}", "name": name, "league": league, "team": team,
        "jersey": jersey, "height": int(round(float(height))) if height else None,
        "weight": int(round(float(weight))) if weight else None,
        "birth": birth[:10] if birth else None, "age": age_on(birth),
        "draft": years_since(draft), "pick": int(pick) if draft not in (None, "", "NA") and pick not in (None, "", "NA") else None, "college": college, "collegeAbbr": college_abbr(college), "conf": conf,
        "state": state, "allStar": allstar, "img": img or None,
    }


# ---------- NFL ----------
def nfl(season):
    url = f"https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{season}.csv"
    rows = list(csv.DictReader(io.StringIO(fetch(url, binary=True).decode())))
    latest = {}
    for r in rows:  # keep each player's latest week
        gid = r["gsis_id"] or r["full_name"]
        if gid not in latest or int(r["week"] or 0) >= int(latest[gid]["week"] or 0):
            latest[gid] = r
    out = []
    for gid, r in latest.items():
        if r["status"] not in ("ACT", "RES", "INA"):  # INA = inactive for that week, still rostered
            continue
        h = r["height"]
        if h and "-" in h:
            ft, inch = h.split("-"); h = int(ft) * 12 + int(inch)
        drafted = r["draft_club"] not in ("", "NA") or r["draft_number"] not in ("", "NA")
        out.append(player("NFL", gid, r["full_name"], r["team"], r["jersey_number"], h or None,
                          r["weight"] or None, r["birth_date"] or None,
                          r["entry_year"] if drafted else None,
                          r["college"] if r["college"] not in ("", "NA", "None", "No College") else None,
                          "None", pick=r["draft_number"] if drafted else None,
                          img=r["headshot_url"].replace("f_auto,q_auto", "f_auto,q_auto,w_300,c_fill,g_face")
                          if r["headshot_url"] not in ("", "NA") else None))
    return out


# ---------- NBA (ESPN) ----------
def nba():
    teams = fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams")
    teams = [t["team"] for t in teams["sports"][0]["leagues"][0]["teams"]]
    rosters = pmap(lambda t: (t["abbreviation"], fetch(
        f"https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{t['id']}/roster")), teams)
    athletes = [(abbr, a) for abbr, r in rosters for a in r["athletes"]]
    drafts = pmap(lambda x: fetch(
        f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/athletes/{x[1]['id']}").get("draft"),
        athletes)
    out = []
    for (abbr, a), d in zip(athletes, drafts):
        bp = a.get("birthPlace") or {}
        intl = bp.get("country") not in (None, "USA")
        out.append(player("NBA", a["id"], a["fullName"], abbr, a.get("jersey"), a.get("height"),
                          a.get("weight"), a.get("dateOfBirth"), d and d.get("year"),
                          (a.get("college") or {}).get("name"), "Intl" if intl else "None",
                          pick=d and d.get("selection"), img=(a.get("headshot") or {}).get("href")))
    return out


# ---------- MLB ----------
def mlb():
    season = TODAY.year if TODAY.month >= 3 else TODAY.year - 1
    teams = {t["id"]: t["abbreviation"] for t in
             fetch("https://statsapi.mlb.com/api/v1/teams?sportId=1")["teams"]}
    # 40-man rosters = "active players" for MLB
    rosters = pmap(lambda tid: (tid, fetch(
        f"https://statsapi.mlb.com/api/v1/teams/{tid}/roster?rosterType=40Man&season={season}")["roster"]),
        list(teams))
    ids = [(tid, e["person"]["id"]) for tid, r in rosters for e in r]
    people = {}
    chunks = [ids[i:i + 50] for i in range(0, len(ids), 50)]
    for res in pmap(lambda c: fetch("https://statsapi.mlb.com/api/v1/people?hydrate=awards,education,draft&personIds="
                                    + ",".join(str(p) for _, p in c))["people"], chunks, 6):
        for p in res:
            people[p["id"]] = p
    out = []
    for tid, pid in ids:
        p = people.get(pid)
        if not p:
            continue
        h = p.get("height", "")
        m = re.match(r"(\d+)' (\d+)", h)
        h = int(m.group(1)) * 12 + int(m.group(2)) if m else None
        cols = (p.get("education") or {}).get("colleges") or []
        allstar = any(a["id"] in ("ALAS", "NLAS") for a in p.get("awards", []))
        intl = p.get("birthCountry") not in (None, "USA")
        signed = [d for d in p.get("drafts", []) if str(d.get("year")) == str(p.get("draftYear"))]
        pick = signed[-1].get("pickNumber") if signed else None
        out.append(player("MLB", pid, p["fullName"], teams[tid], p.get("primaryNumber"), h, p.get("weight"),
                          p.get("birthDate"), p.get("draftYear"), cols[-1]["name"] if cols else None,
                          "Intl" if intl else "None", allstar, pick,
                          f"https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_213,q_auto:best/v1/people/{pid}/headshot/67/current"))
    return out


# ---------- NHL ----------
# NHL labels college seasons either "NCAA" or by hockey conference
NCAA_LEAGUES = {"NCAA", "H-East", "WCHA", "Big Ten", "CCHA", "ECAC", "NCHC", "AHA", "Atlantic"}
JUNIOR_LEAGUES = {"OHL", "WHL", "QMJHL", "USHL", "USNTDP", "U.S. National U18 Team", "NTDP", "BCHL", "AJHL"}


def nhl():
    abbrs = list(TEAMS["NHL"])
    rosters = pmap(lambda a: (a, fetch(f"https://api-web.nhle.com/v1/roster/{a}/current")), abbrs)
    skaters = [(a, p) for a, r in rosters for grp in ("forwards", "defensemen", "goalies") for p in r.get(grp, [])]
    landings = pmap(lambda x: fetch(f"https://api-web.nhle.com/v1/player/{x[1]['id']}/landing"), skaters)
    out = []
    for (abbr, p), land in zip(skaters, landings):
        seasons = land.get("seasonTotals", [])
        ncaa = [s for s in seasons if s.get("leagueAbbrev") in NCAA_LEAGUES]
        if ncaa:
            college = ncaa[-1]["teamName"]["default"]
            no_col = None
        else:
            college = None
            no_col = "Juniors" if any(s.get("leagueAbbrev") in JUNIOR_LEAGUES for s in seasons) else "Intl"
        name = f"{p['firstName']['default']} {p['lastName']['default']}"
        d = land.get("draftDetails")
        out.append(player("NHL", p["id"], name, abbr, p.get("sweaterNumber"), p.get("heightInInches"),
                          p.get("weightInPounds"), p.get("birthDate"), d and d.get("year"), college, no_col,
                          pick=d and d.get("overallPick"), img=p.get("headshot")))
    return out


# ---------- main ----------
def main():
    global MAX_AGE_H
    ap = argparse.ArgumentParser()
    ap.add_argument("--season-nfl", type=int, default=TODAY.year if TODAY.month >= 6 else TODAY.year - 1)
    ap.add_argument("--max-age", type=float, default=MAX_AGE_H)
    ap.add_argument("--refresh", action="store_true", help="ignore cache")
    a = ap.parse_args()
    MAX_AGE_H = 0 if a.refresh else a.max_age

    players = []
    for league, fn in (("NFL", lambda: nfl(a.season_nfl)), ("NBA", nba), ("MLB", mlb), ("NHL", nhl)):
        t = time.time()
        ps = fn()
        # dedupe (a player can appear twice mid-trade)
        seen, uniq = set(), []
        for p in ps:
            if p["id"] not in seen:
                seen.add(p["id"]); uniq.append(p)
        ps = uniq
        if league != "MLB":
            stars = load_allstars(league)
            hit = set()
            for p in ps:
                k = norm_name(p["name"])
                if k in stars:
                    p["allStar"] = True; hit.add(k)
            missing = sorted(stars[k] for k in stars if k not in hit)
            if missing:
                print(f"  {league}: {len(missing)} All-Star names not on an active roster "
                      f"(retired/FA/typo?): {', '.join(missing)}", file=sys.stderr)
        missing_fields = sum(1 for p in ps if None in (p["height"], p["age"]))
        print(f"{league}: {len(ps)} players, {sum(p['allStar'] for p in ps)} all-stars, "
              f"{missing_fields} with missing height/age ({time.time() - t:.0f}s)")
        players += ps

    # drop players we can't render clues for
    players = [p for p in players if None not in (p["height"], p["age"])]
    others = sorted({p["college"] for p in players if p["conf"] == "Other"})
    print(f"{len(others)} colleges mapped to 'Other' conference (add to data/conferences.json if needed)")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    meta = {"generated": TODAY.isoformat(), "count": len(players)}
    with open(OUT, "w") as f:
        json.dump({"meta": meta, "players": players}, f, separators=(",", ":"))
    print(f"wrote {OUT} ({len(players)} players)")
    shutil.copy(os.path.join(DATA, "adjacency.json"), os.path.join(os.path.dirname(OUT), "adjacency.json"))

    # collision check + Hard answer-pool exclusions
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "collisions.py")], check=True)


if __name__ == "__main__":
    main()
