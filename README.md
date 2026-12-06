# makefun-rubiks-solver

A Rubik's cube solver for the [make.fun](https://make.fun) bounty
**rubiks-cube-solver-01**: https://make.fun/bounty/rubiks-cube-solver-01-run-20261206

Kociemba two-phase search, strengthened: phase-1 solutions are enumerated by
increasing depth, each completed with an optimal phase-2 search, and the
inverse cube is searched as well; the shortest solution found wins. Search
effort is budgeted by node count (never the clock), so output is
deterministic.

## Run

Node 22, zero dependencies:

```sh
node main.ts
```

Reads `/input/<id>/cube.txt` (54-letter facelet strings, Kociemba order
U,R,F,D,L,B) and writes `/output/<id>/solution.txt` for every instance.

Cubie model and face-turn conventions derive from cubejs 1.3.2 (MIT) — see
NOTICE.
