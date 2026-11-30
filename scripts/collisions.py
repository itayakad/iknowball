#!/usr/bin/env python3
"""Collision check per mode.

A *collision* = two players in the same mode pool with identical values on all 8 clues
(they'd be indistinguishable). A *near-collision* = identical on 7 of 8.

Writes web/data/collisions.json with `hardExcluded`: ids that can't be Hard's daily answer
(they can still be guessed). Easy/Normal collisions are reported loudly since those pools are hand-curated.

Usage: python3 scripts/collisions.py [--verbose]
"""
import json, os, sys
from collections import defaultdict
from itertools import combinations

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "web", "data", "players.json")
OUT = os.path.join(ROOT, "web", "data", "collisions.json")
CLUES = ("league", "jersey", "height", "weight", "age", "draft", "college", "state")

MODES = {
    "easy": lambda p: p["allStar"] and p["league"] in ("NBA", "NFL"),
    "normal": lambda p: p["allStar"],
    "hard": lambda p: True,
}


def key(p, skip=None):
    return tuple(p[c] for i, c in enumerate(CLUES) if i != skip)


def check(pool):
    full = defaultdict(list)
    for p in pool:
        full[key(p)].append(p)
    exact = [g for g in full.values() if len(g) > 1]
    near = []
    for i, clue in enumerate(CLUES):
        groups = defaultdict(list)
        for p in pool:
            groups[key(p, i)].append(p)
        for g in groups.values():
            for a, b in combinations(g, 2):
                if a[clue] != b[clue]:
                    near.append((clue, a, b))
    return exact, near


def fmt(p):
    return f"{p['name']} ({p['league']} {p['team']})"


def main():
    verbose = "--verbose" in sys.argv
    players = json.load(open(PLAYERS))["players"]
    result = {}
    for mode, f in MODES.items():
        pool = [p for p in players if f(p)]
        exact, near = check(pool)
        print(f"[{mode}] pool={len(pool)}  collisions={len(exact)} groups  near-collisions={len(near)} pairs")
        for g in exact:
            print("   COLLISION: " + " = ".join(fmt(p) for p in g))
        shown = near if verbose else near[:10]
        for clue, a, b in shown:
            print(f"   near ({clue} only): {fmt(a)} vs {fmt(b)}")
        if len(near) > len(shown):
            print(f"   ... {len(near) - len(shown)} more (use --verbose)")
        result[mode] = sorted(p["id"] for g in exact for p in g)
    json.dump({"hardExcluded": result["hard"], "collisions": result}, open(OUT, "w"), indent=1)
    print(f"wrote {OUT}: {len(result['hard'])} players excluded from Hard answers")


if __name__ == "__main__":
    main()
