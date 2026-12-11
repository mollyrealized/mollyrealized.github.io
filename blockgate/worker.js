// Builds upcoming levels in the background so the next level is ready the moment you clear one.
importScripts('logic.js');
self.onmessage = e => self.postMessage({ n: e.data, board: self.BlockGate.generateLevel(e.data) });
