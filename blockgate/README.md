# BlockGate

A sliding-block puzzle PWA: drag each block out through the gate of its color.

- Levels are generated from a fixed seed, so level N is always the same board.
- Every level is solvable by construction: blocks are placed in reverse solving order, and each one must be able to escape with all earlier-placed blocks still present.
- No timer, no lives, no boosters, no ads. Undo and restart are unlimited.
- Progress (current level, unlocked level, best move counts) is saved in the browser's localStorage.
- Bump `CACHE` in sw.js when changing files so installed copies update.
