# IKnowBall — Pitch & Build Prompt

## Pitch
IKnowBall is a daily Wordle-style game where you guess a mystery
athlete from the NFL, NBA, MLB, or NHL. Each guess shows how close
you are across 8 clues that work in all four sports. Fans have to
reason across leagues instead of memorizing one roster. Three modes
cover casual fans through hardcore fans: Easy (NBA + NFL stars),
Normal (stars from all four leagues), and Hard (every active
player).

Existing games (Poeltl, Weddle, WARdle) each cover one league.
Multi-league games use different clues per sport. IKnowBall uses
one shared clue set across all four leagues, plus a geography clue
(team state, with yellow for neighboring states).

## Build Prompt
Build a web app called IKnowBall: a daily player-guessing game.

### Modes
| Mode   | Leagues             | Pool                              | Approx. size | Guesses |
|--------|---------------------|-----------------------------------|--------------|---------|
| Easy   | NBA, NFL            | Active players with ≥1 All-Star/Pro Bowl nod | ~350   | 8  |
| Normal | NFL, NBA, MLB, NHL  | Active players with ≥1 All-Star/Pro Bowl nod | ~700   | 8  |
| Hard   | NFL, NBA, MLB, NHL  | All active players                | ~4,000+      | 10 |

- NFL Pro Bowl counts original selections only, not alternates.
- Each mode has its own daily answer (same for all users), picked
  deterministically by date + mode.
- Guesses are restricted to that mode's pool (autocomplete search).
- Weight daily selection so leagues are balanced (NFL shouldn't
  dominate).
- Separate stats/streaks per mode.

### Clues (shown per guess as a row of tiles)
| Clue       | Feedback |
|------------|----------|
| League     | green / gray |
| Jersey #   | green; yellow if within ±2; ↑/↓ arrow |
| Height     | ft/in; green; yellow if close (scaled per league); ↑/↓ |
| Weight     | lbs; green; yellow if close (scaled per league); ↑/↓ |
| Age        | green; yellow if within ±2 years; ↑/↓ |
| Draft year | green; yellow if within ±2; ↑/↓; "Undrafted" value |
| College    | green; yellow if same conference; "None/Intl/Juniors" value |
| Team state | green; yellow if neighboring state/province (incl. US–Canada borders) |

### Data
- Build players.json with all 8 fields plus an `allStar` flag, from:
  - MLB Stats API (statsapi.mlb.com)
  - NHL API (api-web.nhle.com)
  - nba_api (stats.nba.com)
  - nflverse / nfl_data_py
- Easy/Normal pools are filters on the full Hard pool.
- All-Star/Pro Bowl list: semi-manual, updated yearly.
- Hand-built lookups: team → state/province; state adjacency map
  (US + Canadian provinces); college → conference.
- Weekly refresh job for team, jersey, weight, age, and roster moves.
- Run a collision check per mode: report players sharing all 8
  clues or differing by only 1. Expect collisions in Hard mode;
  exclude colliding players from Hard's answer pool (they can
  still be guessed).

### UX
- Mode selector on the home screen; default to Normal.
- Mobile-first, shareable emoji result grid labeled with the mode.
- Stats: streak, win %, guess distribution per mode (localStorage).
- No position clue by design.
