# BlockGate

A sliding-block puzzle PWA: drag each block out through the gate of its color.

- Levels are generated from a fixed seed, so level N is always the same board.
- Every level is solvable by construction: the board is built by playing backwards from an empty board (adding a block that could leave right now, or sliding a block one cell), and every step is logged. The log, reversed, is a full solution; it is stored on the board as `solution`, and `checkSolution` replays it under the real rules.
- Boards get tighter as levels climb: blocks cover about 30% of the open cells at level 1, about 65% by level 20 and about 85% from level 60 on.
- No timer, no lives, no boosters, no ads. Undo and restart are unlimited.
- Progress (current level, unlocked level, best move counts) is saved in the browser's localStorage.
- Bump `CACHE` in sw.js when changing files so installed copies update.
