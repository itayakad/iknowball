# Athletele

A daily Wordle-style game: guess the mystery athlete from the NFL, NBA, MLB, or NHL
using 8 clues shared across all four leagues.

Modes: **Easy** (NBA + NFL stars), **Normal** (stars from all four leagues), **Hard** (every active player).

See [docs/SPEC.md](docs/SPEC.md) for the full pitch and build spec.

## Layout
- `web/` — frontend app
- `scripts/` — data pipeline (fetch rosters, build `players.json`, collision check)
- `data/` — hand-built lookups (team → state, state adjacency, college → conference) and generated data
- `docs/` — spec and notes
