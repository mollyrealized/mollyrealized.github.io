# BlockGate

A sliding-block puzzle PWA: drag each block out through the gate of its color.

- Levels are generated from a fixed seed, so level N is always the same board.
- Every level is solvable by construction: the board is built by playing backwards from an empty board (adding a block that could leave right now, or sliding a block one cell), and every step is logged. The log, reversed, is a full solution; it is stored on the board as `solution`, and `checkSolution` replays it under the real rules.
- Every block is a 1x1 square, so every gate is one cell wide (a gate is never wider than the widest block of its color).
- The board grows with level: 5x6 (levels 1-5), 6x7 (6-15), 6x8 (16-30), 7x9 (31-50), 8x10 (51-80), 8x11 (81-120), 9x12 (121 on).
- Boards fill up fast: blocks cover about 55% of the open cells at level 1, about 88% by level 20, and from about level 40 the board is full or nearly full.
- Colors are mixed across the board instead of bunching by their own gate: random slides while building carry squares away from their gates, and afterwards blocks are recolored to farther gates wherever the stored solution still works (a recolored block may wait, or step aside, until it can reach its new gate). The recoloring work is capped by a count of tries, so a level is the same on every device.
- No timer, no lives, no boosters, no ads. Undo and restart are unlimited.
- Progress (current level, unlocked level, best move counts) is saved in the browser's localStorage.
- Bump `CACHE` in sw.js when changing files so installed copies update.
