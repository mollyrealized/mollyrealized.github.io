// BlockGate - game logic and level generator (no DOM here, so it can be tested in Node)
(function (root) {
  'use strict';

  // ---------- seeded random ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randInt(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

  // ---------- shapes ----------
  function norm(cells) {
    const mx = Math.min(...cells.map(c => c[0]));
    const my = Math.min(...cells.map(c => c[1]));
    const out = cells.map(c => [c[0] - mx, c[1] - my]);
    out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    return out;
  }
  function rotations(cells) {
    const seen = new Set();
    const out = [];
    let cur = cells;
    for (let m = 0; m < 2; m++) {
      for (let r = 0; r < 4; r++) {
        cur = norm(cur.map(([x, y]) => [-y, x]));
        const key = JSON.stringify(cur);
        if (!seen.has(key)) { seen.add(key); out.push(cur); }
      }
      cur = norm(cells.map(([x, y]) => [-x, y]));
    }
    return out;
  }
  // tier = earliest level the shape family appears
  const FAMILIES = [
    { tier: 1, w: 3, base: [[0, 0]] },
    { tier: 1, w: 5, base: [[0, 0], [1, 0]] },
    { tier: 1, w: 3, base: [[0, 0], [1, 0], [2, 0]] },
    { tier: 2, w: 3, base: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    { tier: 3, w: 4, base: [[0, 0], [0, 1], [1, 1]] },
    { tier: 6, w: 3, base: [[0, 0], [0, 1], [0, 2], [1, 2]] },
    { tier: 9, w: 2, base: [[0, 0], [1, 0], [2, 0], [1, 1]] },
    { tier: 12, w: 2, base: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  ];
  function pickWeighted(rng, pool) {
    const total = pool.reduce((s, p) => s + p.weight, 0);
    let r = rng() * total;
    for (const p of pool) { r -= p.weight; if (r <= 0) return p; }
    return pool[pool.length - 1];
  }
  function extent(cells) {
    return {
      w: Math.max(...cells.map(c => c[0])) + 1,
      h: Math.max(...cells.map(c => c[1])) + 1,
    };
  }

  // ---------- board helpers ----------
  // board: {W, H, walls:Set("x,y"), gates:[{side,start,len,color}], blocks:[{id,color,cells,x,y,gone}]}
  function occupancy(board, ignoreId) {
    const occ = new Map();
    for (const k of board.walls) occ.set(k, -1);
    for (const b of board.blocks) {
      if (b.gone || b.id === ignoreId) continue;
      for (const [cx, cy] of b.cells) occ.set((b.x + cx) + ',' + (b.y + cy), b.id);
    }
    return occ;
  }
  function fits(board, occ, cells, x, y) {
    for (const [cx, cy] of cells) {
      const ax = x + cx, ay = y + cy;
      if (ax < 0 || ay < 0 || ax >= board.W || ay >= board.H) return false;
      if (occ.has(ax + ',' + ay)) return false;
    }
    return true;
  }
  const DIRS = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

  // Can the block, sitting at (x,y), slide out through `side` right now?
  function exitGate(board, occ, block, x, y, side) {
    const cells = block.cells.map(([cx, cy]) => [x + cx, y + cy]);
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    let touching, lo, hi;
    if (side === 'top') { touching = minY === 0; lo = minX; hi = maxX; }
    else if (side === 'bottom') { touching = maxY === board.H - 1; lo = minX; hi = maxX; }
    else if (side === 'left') { touching = minX === 0; lo = minY; hi = maxY; }
    else { touching = maxX === board.W - 1; lo = minY; hi = maxY; }
    if (!touching) return null;
    const gate = board.gates.find(g => g.side === side && g.color === block.color && lo >= g.start && hi < g.start + g.len);
    if (!gate) return null;
    // every cell must have a clear run to the edge (cells of the block itself don't count)
    const own = new Set(cells.map(c => c[0] + ',' + c[1]));
    const [dx, dy] = DIRS[side];
    for (const [ax, ay] of cells) {
      let px = ax + dx, py = ay + dy;
      while (px >= 0 && py >= 0 && px < board.W && py < board.H) {
        const k = px + ',' + py;
        if (!own.has(k) && occ.has(k)) return null;
        px += dx; py += dy;
      }
    }
    return gate;
  }

  // BFS: can this block reach any exit, given the other blocks currently present?
  function canEscape(board, block) {
    const occ = occupancy(board, block.id);
    const start = block.x + ',' + block.y;
    const seen = new Set([start]);
    const queue = [[block.x, block.y]];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const side of ['top', 'bottom', 'left', 'right']) {
        if (exitGate(board, occ, block, x, y, side)) return true;
      }
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (seen.has(k)) continue;
        if (!fits(board, occ, block.cells, nx, ny)) continue;
        seen.add(k);
        queue.push([nx, ny]);
      }
    }
    return false;
  }

  // ---------- level generator ----------
  // Levels are built by playing the game backwards from an empty board. Each step is either
  //  - add a block that could leave right now (the reverse of taking it off), or
  //  - slide a block one cell (the reverse of sliding it back).
  // Every step is recorded, so running the record backwards is a full solution: every level
  // is solvable by construction, and the stored solution is replayed in the tests to prove it.
  // Because blocks are slid around between additions, the board can be packed far tighter
  // than if every block had to be able to leave from where it was first put.
  function levelParams(level) {
    // Share of the open (non-wall) cells covered by blocks. It climbs quickly and levels off
    // near 87%, so after the first few dozen levels there is very little spare room.
    const fill = 0.30 + 0.57 * (1 - Math.exp(-(level - 1) / 20));
    return {
      W: 9,
      H: 12,
      colors: level < 5 ? 2 : level < 15 ? 3 : level < 30 ? 4 : 5,
      fill: Math.min(0.87, fill),
      // Once the board is built, leftover gaps are packed with 1x1 squares, as the pro games
      // do. Up to this share of the open cells is added on top, ramping in from level 6 to 30.
      topUp: level < 6 ? 0 : 0.08 * Math.min(1, (level - 5) / 25),
      // Wall cells are spent on connected structures (bars, L shapes, peninsulas off the edge,
      // corner notches) so walls shape the board instead of sitting around as lone squares.
      wallCells: level < 4 ? 0 : Math.min(20, 3 + Math.floor((level - 4) * 0.6)),
      // Random slides made after the board is full, leaning toward positions where few blocks
      // can leave right away, so solving means moving pieces out of each other's way.
      scramble: level < 3 ? 0 : Math.min(600, 2 * level * level),
      // Gates are 2 or 3 cells wide (no block is wider than 3).
      maxGate: level < 6 ? 2 : 3,
      candidates: level <= 2 ? 1 : Math.min(4, 2 + Math.floor(level / 4)),
    };
  }

  function makeGates(rng, p) {
    const gates = [];
    const sideLen = s => (s === 'top' || s === 'bottom') ? p.W : p.H;
    for (let c = 0; c < p.colors; c++) {
      for (let tries = 0; tries < 60; tries++) {
        const side = pick(rng, ['top', 'bottom', 'left', 'right']);
        const len = randInt(rng, 2, p.maxGate);
        const start = randInt(rng, 0, sideLen(side) - len);
        // keep at least one cell of wall between gates on the same side
        const clash = gates.some(g => g.side === side && start < g.start + g.len + 1 && g.start < start + len + 1);
        if (clash) continue;
        gates.push({ side, start, len, color: c });
        break;
      }
    }
    return gates;
  }

  // ---------- walls ----------
  // Cells just inside each gate are kept clear so no wall ever plugs an exit.
  function gateApproach(board) {
    const no = new Set();
    for (const g of board.gates) {
      for (let i = g.start; i < g.start + g.len; i++) {
        for (let d = 0; d < 2; d++) {
          const [x, y] = g.side === 'top' ? [i, d] : g.side === 'bottom' ? [i, board.H - 1 - d]
            : g.side === 'left' ? [d, i] : [board.W - 1 - d, i];
          no.add(x + ',' + y);
        }
      }
    }
    return no;
  }
  // Every open cell must still connect to every other one.
  function openConnected(board, walls) {
    let start = null, open = 0;
    for (let y = 0; y < board.H; y++) for (let x = 0; x < board.W; x++) {
      if (!walls.has(x + ',' + y)) { open++; if (!start) start = [x, y]; }
    }
    if (!start) return false;
    const seen = new Set([start[0] + ',' + start[1]]);
    const stack = [start];
    while (stack.length) {
      const [x, y] = stack.pop();
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (nx < 0 || ny < 0 || nx >= board.W || ny >= board.H || seen.has(k) || walls.has(k)) continue;
        seen.add(k); stack.push([nx, ny]);
      }
    }
    return seen.size === open;
  }
  function wallShape(rng, board) {
    const W = board.W, H = board.H, cells = [];
    const run = (x, y, dx, dy, n) => { for (let i = 0; i < n; i++) cells.push([x + dx * i, y + dy * i]); };
    const kind = pick(rng, ['peninsula', 'peninsula', 'bar', 'ell', 'ell', 'notch']);
    if (kind === 'peninsula') {
      // a wall sticking straight in from one edge
      const side = pick(rng, ['top', 'bottom', 'left', 'right']);
      const n = randInt(rng, 2, 5);
      if (side === 'top') run(randInt(rng, 1, W - 2), 0, 0, 1, n);
      else if (side === 'bottom') run(randInt(rng, 1, W - 2), H - 1, 0, -1, n);
      else if (side === 'left') run(0, randInt(rng, 1, H - 2), 1, 0, n);
      else run(W - 1, randInt(rng, 1, H - 2), -1, 0, n);
    } else if (kind === 'bar') {
      const n = randInt(rng, 2, 4);
      if (rng() < 0.5) run(randInt(rng, 1, W - 1 - n), randInt(rng, 1, H - 2), 1, 0, n);
      else run(randInt(rng, 1, W - 2), randInt(rng, 1, H - 1 - n), 0, 1, n);
    } else if (kind === 'ell') {
      const a = randInt(rng, 2, 3), b = randInt(rng, 2, 3);
      const x = randInt(rng, 1, W - 2), y = randInt(rng, 1, H - 2);
      const sx = rng() < 0.5 ? 1 : -1, sy = rng() < 0.5 ? 1 : -1;
      run(x, y, sx, 0, a);
      run(x, y + sy, 0, sy, b - 1);
    } else {
      // a corner cut out of the board, so it stops being a plain rectangle
      const w = randInt(rng, 1, 2), h = randInt(rng, 1, 3);
      const right = rng() < 0.5, bottom = rng() < 0.5;
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++)
        cells.push([right ? W - 1 - i : i, bottom ? H - 1 - j : j]);
    }
    return cells;
  }
  function makeWalls(rng, board, budget) {
    const no = gateApproach(board);
    for (let tries = 0; tries < 80 && board.walls.size < budget; tries++) {
      const cells = wallShape(rng, board);
      const keys = cells.map(([x, y]) => x + ',' + y);
      if (board.walls.size + keys.length > budget + 1) continue;
      if (cells.some(([x, y]) => x < 0 || y < 0 || x >= board.W || y >= board.H)) continue;
      if (keys.some(k => no.has(k) || board.walls.has(k))) continue;
      const next = new Set([...board.walls, ...keys]);
      if (!openConnected(board, next)) continue;
      board.walls = next;
    }
  }

  // ---------- building ----------
  // Every change to the board while building goes through these two helpers, which log it.
  function slideBlock(board, b, dx, dy, log) {
    b.x += dx; b.y += dy;
    log.push([b.id, dx, dy]);
  }
  // Does the block cover any of the two rows of cells just inside another color's gate?
  function inMouth(board, b) {
    if (!board.mouths) {
      board.mouths = board.gates.map(g => ({ color: g.color, cells: gateApproach({ W: board.W, H: board.H, gates: [g] }) }));
    }
    return board.mouths.some(m => m.color !== b.color && b.cells.some(([cx, cy]) => m.cells.has((b.x + cx) + ',' + (b.y + cy))));
  }
  function along(g) { return (g.side === 'top' || g.side === 'bottom') ? 'w' : 'h'; }

  // Try to add one block of `color` in a spot from which it can leave right now.
  // `exact` forces the block to be exactly as wide as the gate (used for each color's first
  // block, so each gate is never wider than the largest block of its color).
  function addBlock(board, rng, pool, color, log, exact) {
    const gate = board.gates.find(g => g.color === color);
    if (!gate) return null;
    const fitsGate = s => { const e = extent(s.cells)[along(gate)]; return exact ? e === gate.len : e <= gate.len; };
    const choices = pool.filter(fitsGate);
    if (!choices.length) return null;
    const occ = occupancy(board);
    for (let t = 0; t < 4; t++) {
      const shape = pickWeighted(rng, choices);
      const e = extent(shape.cells);
      const spots = [];
      for (let y = 0; y <= board.H - e.h; y++) for (let x = 0; x <= board.W - e.w; x++) {
        if (fits(board, occ, shape.cells, x, y)) spots.push([x, y]);
      }
      // look through the spots in random order; once at least 16 have been checked and one
      // works, keep the escapable one farthest from the gate
      for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
      let best = null, bestD = -1, checked = 0;
      for (const [x, y] of spots) {
        if (best && checked >= 16) break;
        checked++;
        const cand = { id: board.blocks.length, color, cells: shape.cells, x, y, gone: false };
        // stay out of the openings of other colors' gates where possible
        const d = gateDistance(board, cand) + rng() - (inMouth(board, cand) ? 6 : 0);
        if (d <= bestD) continue;
        if (!canEscape(board, cand)) continue;
        best = cand; bestD = d;
      }
      if (best) {
        board.blocks.push(best);
        log.push(['add', best.id]);
        return best;
      }
    }
    return null;
  }

  // Random one-cell slides. mode 'build': blocks drift away from the gates. mode 'free': any
  // slide. mode 'lock': the walk prefers positions where fewer blocks can leave right away,
  // and the board is left at the most locked-up position it found.
  function shuffle(board, rng, steps, log, mode) {
    const lean = mode === 'lock';
    const live = board.blocks.filter(b => !b.gone);
    if (!live.length || !steps) return;
    const dirs = Object.values(DIRS);
    let fc = lean ? freeCount(board) : 0;
    let bestLen = log.length, bestFc = fc;
    for (let s = 0; s < steps; s++) {
      const b = pick(rng, live);
      const [dx, dy] = pick(rng, dirs);
      const occ = occupancy(board, b.id);
      if (!fits(board, occ, b.cells, b.x + dx, b.y + dy)) continue;
      if (mode === 'free') { slideBlock(board, b, dx, dy, log); continue; }
      if (!lean) {
        // While building, blocks drift away from the gates, so the openings stay clear for the
        // next block to come in and the far corners fill up.
        const before = gateClearance(board, b);
        b.x += dx; b.y += dy;
        const after = gateClearance(board, b);
        b.x -= dx; b.y -= dy;
        if (after > before || rng() < 0.3) slideBlock(board, b, dx, dy, log);
        continue;
      }
      b.x += dx; b.y += dy;
      const nfc = freeCount(board);
      b.x -= dx; b.y -= dy;
      if (nfc <= fc || rng() < 0.25) {
        slideBlock(board, b, dx, dy, log);
        fc = nfc;
        if (fc <= bestFc) { bestFc = fc; bestLen = log.length; }
      }
    }
    // roll back to the most locked-up position seen (undoing the logged slides past it)
    while (lean && log.length > bestLen) {
      const [id, dx, dy] = log.pop();
      const b = board.blocks[id];
      b.x -= dx; b.y -= dy;
    }
  }

  function shapePool(level) {
    const pool = [];
    for (const f of FAMILIES) {
      if (level < f.tier) continue;
      const rots = rotations(f.base);
      // Single squares slip through any gap, which makes packed boards easy, so they get
      // rarer as levels climb.
      const w = f.base.length === 1 ? f.w * Math.max(0.08, 0.4 - level * 0.008) : f.w;
      for (const s of rots) pool.push({ cells: s, weight: w / rots.length });
    }
    return pool;
  }

  function generateCandidate(level, rng) {
    const p = levelParams(level);
    const board = { W: p.W, H: p.H, walls: new Set(), gates: makeGates(rng, p), blocks: [] };
    makeWalls(rng, board, p.wallCells);
    const pool = shapePool(level);
    const colors = board.gates.map(g => g.color);
    const open = p.W * p.H - board.walls.size;
    const target = Math.round(open * p.fill);
    const log = [];
    let filled = 0;
    // each color's first block is exactly as wide as its gate
    for (const c of colors) {
      const b = addBlock(board, rng, pool, c, log, true);
      if (!b) return null;
      filled += b.cells.length;
    }
    let misses = 0;
    for (let round = 0; round < 400 && filled < target; round++) {
      // add to the color with the fewest blocks so far, so the board stays mixed
      const counts = {};
      for (const b of board.blocks) counts[b.color] = (counts[b.color] || 0) + 1;
      const fewest = Math.min(...colors.map(c => counts[c] || 0));
      const first = rng() < 0.6 ? pick(rng, colors.filter(c => (counts[c] || 0) === fewest)) : pick(rng, colors);
      // if that color has no room, try the others before giving up on this round
      const order = [first, ...colors.filter(c => c !== first).sort((a, c) => (counts[a] || 0) - (counts[c] || 0) || rng() - 0.5)];
      let b = null;
      for (const color of order) { b = addBlock(board, rng, pool, color, log, false); if (b) break; }
      if (b) {
        filled += b.cells.length; misses = 0;
        // a few slides after each block carry it (and its neighbors) away from the exits
        shuffle(board, rng, 6, log, 'build');
      } else {
        // stuck: shuffle the board (with no drift) to open fresh gaps; give up after a while
        if (++misses >= 40) break;
        shuffle(board, rng, 30, log, 'free');
      }
    }
    board.filled = filled;
    board.target = target;
    board.log = log;
    return board;
  }

  // How far a block sits from the nearest gate of any color.
  function gateClearance(board, b) {
    const n = b.cells.length;
    const cx = b.x + b.cells.reduce((a, c) => a + c[0], 0) / n;
    const cy = b.y + b.cells.reduce((a, c) => a + c[1], 0) / n;
    let best = Infinity;
    for (const g of board.gates) {
      const m = g.start + g.len / 2 - 0.5;
      const gx = g.side === 'left' ? -1 : g.side === 'right' ? board.W : m;
      const gy = g.side === 'top' ? -1 : g.side === 'bottom' ? board.H : m;
      best = Math.min(best, Math.abs(cx - gx) + Math.abs(cy - gy));
    }
    return best;
  }

  // How far a block sits from the nearest gate of its color (block center to gate middle).
  function gateDistance(board, b) {
    const n = b.cells.length;
    const cx = b.x + b.cells.reduce((a, c) => a + c[0], 0) / n;
    const cy = b.y + b.cells.reduce((a, c) => a + c[1], 0) / n;
    let best = Infinity;
    for (const g of board.gates) {
      if (g.color !== b.color) continue;
      const m = g.start + g.len / 2 - 0.5;
      const gx = g.side === 'left' ? -1 : g.side === 'right' ? board.W : m;
      const gy = g.side === 'top' ? -1 : g.side === 'bottom' ? board.H : m;
      best = Math.min(best, Math.abs(cx - gx) + Math.abs(cy - gy));
    }
    return best;
  }

  // Quick check used by older code: can blocks be taken off one at a time, without sliding
  // any other block first? (Scrambled boards usually need slides, so this often says no.)
  function solvable(board) {
    const b = Object.assign({}, board, { blocks: board.blocks.map(x => Object.assign({}, x)) });
    let left = b.blocks.length;
    while (left) {
      const next = b.blocks.find(x => !x.gone && canEscape(b, x));
      if (!next) return false;
      next.gone = true;
      left--;
    }
    return true;
  }

  // Turn the build log into a solution in playing order: [id, dx, dy] slides and ['exit', id].
  function solutionFromLog(log) {
    const out = [];
    for (let i = log.length - 1; i >= 0; i--) {
      const s = log[i];
      if (s[0] === 'add') out.push(['exit', s[1]]);
      else out.push([s[0], -s[1], -s[2]]);
    }
    return out;
  }

  // Play a solution on a copy of the board under the real rules. Returns true only if every
  // slide is legal, every exit is possible when it is taken, and the board ends empty.
  function checkSolution(board, sol) {
    const b = Object.assign({}, board, { blocks: board.blocks.map(x => Object.assign({}, x)) });
    for (const s of sol) {
      if (s[0] === 'exit') {
        const blk = b.blocks[s[1]];
        if (!blk || blk.gone || !canEscape(b, blk)) return false;
        blk.gone = true;
      } else {
        const blk = b.blocks[s[0]];
        if (!blk || blk.gone) return false;
        if (!fits(b, occupancy(b, blk.id), blk.cells, blk.x + s[1], blk.y + s[2])) return false;
        blk.x += s[1]; blk.y += s[2];
      }
    }
    return b.blocks.every(x => x.gone);
  }

  // ---------- packing gaps with squares ----------
  // A 1x1 square can be dropped into an empty cell of the finished board if the stored
  // solution still works with it there: play the solution, take the square off the first
  // moment it can leave, and make sure no move before that needs its cell. Returns the step
  // at which the square leaves, or -1 if the cell won't do.
  function squareFits(board, sol, sx, sy, color) {
    const occ = occupancy(board);
    const key = sx + ',' + sy;
    if (occ.has(key)) return -1;
    const gates = board.gates.filter(g => g.color === color);
    if (!gates.length) return -1;
    const pos = board.blocks.map(b => [b.x, b.y]);
    const cellsOf = (i, x, y) => board.blocks[i].cells.map(([cx, cy]) => (x + cx) + ',' + (y + cy));
    // can a square at (sx,sy) reach a cell on the edge inside one of its color's gates?
    function out() {
      const seen = new Set([key]);
      const stack = [[sx, sy]];
      while (stack.length) {
        const [x, y] = stack.pop();
        for (const g of gates) {
          const along = (g.side === 'top' || g.side === 'bottom') ? x : y;
          const atEdge = g.side === 'top' ? y === 0 : g.side === 'bottom' ? y === board.H - 1
            : g.side === 'left' ? x === 0 : x === board.W - 1;
          if (atEdge && along >= g.start && along < g.start + g.len) return true;
        }
        for (const [dx, dy] of Object.values(DIRS)) {
          const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
          if (nx < 0 || ny < 0 || nx >= board.W || ny >= board.H || seen.has(k) || occ.has(k)) continue;
          seen.add(k); stack.push([nx, ny]);
        }
      }
      return false;
    }
    for (let i = 0; i < sol.length; i++) {
      if (out()) return i;
      const st = sol[i];
      if (st[0] === 'exit') {
        const id = st[1];
        // the block's way out must not run through the square's cell
        if (!exitAvoiding(board, occ, id, pos[id][0], pos[id][1], key)) return -1;
        for (const k of cellsOf(id, pos[id][0], pos[id][1])) occ.delete(k);
      } else {
        const id = st[0];
        for (const k of cellsOf(id, pos[id][0], pos[id][1])) occ.delete(k);
        pos[id][0] += st[1]; pos[id][1] += st[2];
        const now = cellsOf(id, pos[id][0], pos[id][1]);
        if (now.includes(key)) return -1;
        for (const k of now) occ.set(k, id);
      }
    }
    return out() ? sol.length : -1;
  }

  // canEscape for block `id` at (x,y) using an occupancy map, with cell `blocked` also taken.
  function exitAvoiding(board, occ, id, x0, y0, blocked) {
    const b = board.blocks[id];
    const own = new Map();
    for (const [k, v] of occ) if (v !== id) own.set(k, v);
    own.set(blocked, -2);
    const tmp = Object.assign({}, b, { x: x0, y: y0 });
    const seen = new Set([x0 + ',' + y0]);
    const queue = [[x0, y0]];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const side of ['top', 'bottom', 'left', 'right']) {
        if (exitGate(board, own, tmp, x, y, side)) return true;
      }
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (seen.has(k) || !fits(board, own, b.cells, nx, ny)) continue;
        seen.add(k); queue.push([nx, ny]);
      }
    }
    return false;
  }

  // Fill gaps with squares until `count` are placed or no gap works. Of the cells that work,
  // the one whose square has to wait longest before it can leave is used first, so the
  // squares end up locked in rather than lying loose by a gate.
  function packSquares(board, sol, rng, count) {
    for (let n = 0; n < count; n++) {
      const counts = {};
      for (const b of board.blocks) if (b.cells.length === 1) counts[b.color] = (counts[b.color] || 0) + 1;
      const colors = [...new Set(board.gates.map(g => g.color))]
        .sort((a, c) => (counts[a] || 0) - (counts[c] || 0) || rng() - 0.5);
      const occ = occupancy(board);
      const empty = [];
      for (let y = 0; y < board.H; y++) for (let x = 0; x < board.W; x++) if (!occ.has(x + ',' + y)) empty.push([x, y]);
      if (empty.length <= 3) return sol; // always leave a little room to move
      let best = null;
      // colors with the fewest squares get first pick; any color will do if those can't fit
      for (const color of colors) {
        for (const [x, y] of empty) {
          const at = squareFits(board, sol, x, y, color);
          if (at < 0) continue;
          const score = at + rng();
          if (!best || score > best.score) best = { x, y, color, at, score };
        }
        if (best && best.at > 0) break;
      }
      if (!best) return sol;
      const id = board.blocks.length;
      board.blocks.push({ id, color: best.color, cells: [[0, 0]], x: best.x, y: best.y, gone: false });
      sol = sol.slice(0, best.at).concat([['exit', id]], sol.slice(best.at));
    }
    return sol;
  }

  function freeCount(board) {
    return board.blocks.filter(b => !b.gone && canEscape(board, b)).length;
  }

  function generateLevel(level) {
    const rng = mulberry32(level * 9973 + 1234567);
    const p = levelParams(level);
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < p.candidates || (!best && i < p.candidates + 200); i++) {
      const b = generateCandidate(level, rng);
      if (!b) continue;
      const spread = b.blocks.reduce((a, x) => a + gateDistance(b, x), 0) / Math.max(1, b.blocks.length);
      // reaching the fill target matters most; then an even mix of colors, spread-out pieces
      // and few free ones
      const counts = b.gates.map(g => b.blocks.filter(x => x.color === g.color).length);
      const uneven = Math.max(...counts) - Math.min(...counts);
      const score = 4 * Math.min(b.filled, b.target) - 3 * uneven - 2 * freeCount(b) + spread;
      if (score > bestScore) { best = b; bestScore = score; }
    }
    // Shuffle only the chosen board, so the extra work happens once per level.
    shuffle(best, rng, p.scramble, best.log, 'lock');
    let sol = solutionFromLog(best.log);
    if (p.topUp) {
      const open = best.W * best.H - best.walls.size;
      const used = best.blocks.reduce((a, x) => a + x.cells.length, 0);
      const want = Math.min(Math.round(open * 0.95), Math.round(open * (p.fill + p.topUp))) - used;
      if (want > 0) sol = packSquares(best, sol, rng, want);
    }
    // put the block list in a shuffled order so ids don't reveal the solution
    const order = best.blocks.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const newId = [];
    order.forEach((oldI, n) => { newId[oldI] = n; });
    const out = {
      W: best.W, H: best.H, walls: best.walls, gates: best.gates,
      blocks: order.map((i, n) => Object.assign({}, best.blocks[i], { id: n })),
    };
    out.solution = sol.map(s => s[0] === 'exit' ? ['exit', newId[s[1]]] : [newId[s[0]], s[1], s[2]]);
    return out;
  }

  const api = { generateLevel, levelParams, occupancy, fits, exitGate, canEscape, solvable, checkSolution, freeCount, DIRS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlockGate = api;
})(this);
