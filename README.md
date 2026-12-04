# Undervisited Radar

Entry for the make.fun bounty "Undervisited Radar: Rank the Next Roblox
Breakout". `main.ts` (Node 22, plain JS syntax) reads each snapshot
`<id>.in` from `MAKEFUN_INPUT_DIR` (default `/input`) and writes a ranked
list of at most 10 game ids to `<id>.out` in `MAKEFUN_OUTPUT_DIR`
(default `/output`).

Approach: classify the week (none/quiet/normal/viral) from the platform
drift of established games, then project each eligible game's visits
30 days out with a damped log-linear trend scaled by staying-power
signals (favorites ratio, session length), filtering one-day spikes and
old games. List length follows the week kind; a "none" week yields an
empty list.

Referral: https://make.fun/r/9t6v33w6
