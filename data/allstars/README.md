Semi-manual All-Star lists (one name per line, `#` comments allowed). Update yearly.
- nba.txt — NBA All-Star selections (any year), active players.
- nfl.txt — NFL Pro Bowl ORIGINAL selections only (no alternates/replacements).
- nhl.txt — NHL All-Star Game selections.
- MLB is pulled automatically from the MLB Stats API awards (ALAS/NLAS).
Names are matched to rosters after normalization (accents, punctuation, Jr./III stripped).
`scripts/build_players.py` reports names that matched nobody, so you can catch spelling drift.
Compiled from memory through mid-2026 — verify against official lists before launch.
