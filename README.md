# IKnowBall

A daily Wordle-style game: guess the mystery athlete from the NFL, NBA, MLB, or NHL
using 8 clues shared across all four leagues.

Modes: **Easy** (NBA + NFL stars), **Normal** (stars from all four leagues), **Hard** (every active player).

See [docs/SPEC.md](docs/SPEC.md) for the full pitch and build spec.

## Layout
- `web/` — frontend app
- `scripts/` — data pipeline (fetch rosters, build `players.json`, collision check)
- `data/` — hand-built lookups (team → state, state adjacency, college → conference) and generated data
- `docs/` — spec and notes

## Running it
```sh
npm run data   # fetch rosters → web/data/players.json (+ collision check), cached in data/raw/
npm test       # game-logic tests
npm run dev    # http://localhost:8000
```
`web/` is a static site with no build step. It deploys to GitHub Pages (https://itayakad.github.io/iknowball/) on every push to `main` and after each weekly data refresh.

## Data notes
- **NBA comes from ESPN's public API**, not stats.nba.com / nba_api, which doesn't respond to non-browser clients.
- MLB "active" means a player on a 40-man roster. NFL "active" means rostered status ACT/RES/INA, with no practice squad.
- MLB All-Stars come from the API (awards). NBA, NFL and NHL lists live in `data/allstars/*.txt` and are **maintained by hand: verify before launch**. The build prints names that didn't match a roster.
- Colleges that aren't in `data/conferences.json` become "Other" (never yellow). The build prints how many there are.
- `.github/workflows/refresh.yml` rebuilds the data every Monday.
