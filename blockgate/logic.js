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
  function shapePool(level) {
    const pool = [];
    for (const f of FAMILIES) {
      if (level < f.tier) continue;
      const rots = rotations(f.base);
      // On big later boards, fewer single squares so the board isn't confetti.
      const w = f.base.length === 1 ? f.w * 0.4 : f.w;
      for (const s of rots) pool.push({ cells: s, weight: w / rots.length });
    }
    return pool;
  }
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
  // Blocks are placed in reverse solving order: each new block must be able to escape
  // with every earlier-placed block still on the board. Removing them newest-first
  // therefore always works, so every level is solvable.
  function levelParams(level) {
    return {
      // One fine-grained 9 x 12 board from level 1. Difficulty comes from packing in more pieces,
      // a few walls and new shapes, with only a handful of gates, each taking many pieces.
      W: 9,
      H: 12,
      colors: level < 5 ? 2 : level < 15 ? 3 : level < 30 ? 4 : 5,
      fill: Math.min(0.66, 0.22 + level * 0.011),
      walls: level >= 8 ? Math.min(7, 1 + Math.floor((level - 8) / 6)) : 0,
      maxGate: level >= 25 ? 5 : level >= 10 ? 4 : 3,
      candidates: level <= 2 ? 1 : Math.min(10, 3 + level),
    };
  }

  function makeGates(rng, p) {
    const gates = [];
    const sideLen = s => (s === 'top' || s === 'bottom') ? p.W : p.H;
    for (let c = 0; c < p.colors; c++) {
      for (let tries = 0; tries < 60; tries++) {
        const side = pick(rng, ['top', 'bottom', 'left', 'right']);
        const len = randInt(rng, 2, Math.min(p.maxGate, sideLen(side) - 1));
        const start = randInt(rng, 0, sideLen(side) - len);
        const clash = gates.some(g => g.side === side && start < g.start + g.len + 0 && g.start < start + len);
        if (clash) continue;
        gates.push({ side, start, len, color: c });
        break;
      }
    }
    return gates;
  }

  function generateCandidate(level, rng) {
    const p = levelParams(level);
    const board = { W: p.W, H: p.H, walls: new Set(), gates: makeGates(rng, p), blocks: [] };
    const colorsWithGates = [...new Set(board.gates.map(g => g.color))];
    for (let i = 0; i < p.walls; i++) {
      const x = randInt(rng, 1, p.W - 2), y = randInt(rng, 1, p.H - 2);
      board.walls.add(x + ',' + y);
    }
    const pool = shapePool(level);
    const free = p.W * p.H - board.walls.size;
    let filled = 0, id = 0;
    const needColor = [...colorsWithGates];
    for (let attempt = 0, tries = Math.round(900 * free / 42); attempt < tries && filled < free * p.fill; attempt++) {
      // favor colors that have few blocks so far, to keep the board mixed
      const counts = {};
      for (const b of board.blocks) counts[b.color] = (counts[b.color] || 0) + 1;
      const wts = colorsWithGates.map(c => ({ c, weight: 1 / Math.pow(1 + (counts[c] || 0), 3) }));
      const fewest = Math.min(...colorsWithGates.map(c => counts[c] || 0));
      const behind = colorsWithGates.filter(c => (counts[c] || 0) === fewest);
      const color = needColor.length ? needColor[0] : rng() < 0.6 ? pick(rng, behind) : pickWeighted(rng, wts).c;
      const myGates = board.gates.filter(g => g.color === color);
      const shape = pickWeighted(rng, pool);
      const e = extent(shape.cells);
      const ok = myGates.some(g => (g.side === 'top' || g.side === 'bottom') ? e.w <= g.len : e.h <= g.len);
      if (!ok) continue;
      // Try several spots and keep the one farthest from this color's gates, so pieces
      // end up scattered across the board instead of stacked beside their own exit.
      const occ = occupancy(board);
      let block = null, bestD = -1;
      for (let t = 0; t < 8; t++) {
        const x = randInt(rng, 0, p.W - e.w), y = randInt(rng, 0, p.H - e.h);
        if (!fits(board, occ, shape.cells, x, y)) continue;
        const cand = { id: id, color, cells: shape.cells, x, y, gone: false };
        const d = gateDistance(board, cand);
        if (d <= bestD) continue;
        if (!canEscape(board, cand)) continue;
        block = cand; bestD = d;
      }
      if (!block) continue;
      board.blocks.push(block);
      id++;
      filled += shape.cells.length;
      if (needColor.length && needColor[0] === color) needColor.shift();
    }
    return board;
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

  // A board is solvable if blocks can be taken off one at a time until none are left.
  // Removing a block only ever frees space, so taking off any free block first never hurts.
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

  // Shrink each gate to the size of the largest block of its color (measured along the gate),
  // sliding the smaller opening within the old one to a spot that keeps the level solvable.
  // Returns false if some gate can't be shrunk that way.
  function fitGates(board) {
    for (const g of board.gates) {
      const mine = board.blocks.filter(b => b.color === g.color);
      if (!mine.length) continue;
      const along = (g.side === 'top' || g.side === 'bottom') ? 'w' : 'h';
      const need = Math.max(...mine.map(b => extent(b.cells)[along]));
      if (need >= g.len) continue;
      const orig = g.start, origLen = g.len;
      const starts = [];
      for (let s = orig; s <= orig + origLen - need; s++) starts.push(s);
      const mid = orig + (origLen - need) / 2;
      starts.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
      let done = false;
      for (const s of starts) {
        g.start = s; g.len = need;
        if (solvable(board)) { done = true; break; }
      }
      if (!done) { g.start = orig; g.len = origLen; return false; }
    }
    return true;
  }

  function freeCount(board) {
    return board.blocks.filter(b => canEscape(board, b)).length;
  }

  function generateLevel(level) {
    const rng = mulberry32(level * 9973 + 1234567);
    const p = levelParams(level);
    let best = null, bestScore = -Infinity, loose = null;
    // Keep generating until at least one candidate has every gate fitted to its blocks.
    for (let i = 0; i < p.candidates || (!best && i < p.candidates + 40); i++) {
      const b = generateCandidate(level, rng);
      if (!fitGates(b)) { if (!loose) loose = b; continue; }
      const cells = b.blocks.reduce((s, x) => s + x.cells.length, 0);
      const spread = b.blocks.reduce((a, x) => a + gateDistance(b, x), 0) / Math.max(1, b.blocks.length);
      const score = cells - 3 * freeCount(b) + 2 * spread;
      if (score > bestScore) { best = b; bestScore = score; }
    }
    if (!best) best = loose;
    // put the block list in a shuffled order so ids don't reveal the solution
    const order = best.blocks.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    best.blocks = order.map((i, n) => Object.assign({}, best.blocks[i], { id: n }));
    return best;
  }

  const api = { generateLevel, levelParams, occupancy, fits, exitGate, canEscape, solvable, DIRS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlockGate = api;
})(this);
