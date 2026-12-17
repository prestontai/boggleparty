    const COMMON_WORD_SET = (() => {
      const set = new Set();
      let prev = "";
      const parts = COMMON_WORDS_ENCODED.split(",");
      for (let i = 0; i < parts.length; i++) {
        const tok = parts[i];
        if (!tok) continue;
        let j = 0;
        while (j < tok.length && tok.charCodeAt(j) >= 48 && tok.charCodeAt(j) <= 57) j++;
        const k = j ? parseInt(tok.slice(0, j), 10) : 0;
        const w = prev.slice(0, k) + tok.slice(j);
        set.add(w);
        prev = w;
      }
      return set;
    })();
    function isEverydayWord(w) {
      if (COMMON_WORD_SET.has(w)) return true;
      if (w.length >= 4) {
        if (w.endsWith("s") && COMMON_WORD_SET.has(w.slice(0, -1))) return true;
        if (w.endsWith("es") && COMMON_WORD_SET.has(w.slice(0, -2))) return true;
        if (w.endsWith("ed") && (COMMON_WORD_SET.has(w.slice(0, -2)) || COMMON_WORD_SET.has(w.slice(0, -1)))) return true;
        if (w.endsWith("ing") && (COMMON_WORD_SET.has(w.slice(0, -3)) || COMMON_WORD_SET.has(w.slice(0, -3) + "e"))) return true;
        if (w.endsWith("er") && (COMMON_WORD_SET.has(w.slice(0, -2)) || COMMON_WORD_SET.has(w.slice(0, -1)))) return true;
        if (w.endsWith("est") && (COMMON_WORD_SET.has(w.slice(0, -3)) || COMMON_WORD_SET.has(w.slice(0, -2)))) return true;
        if (w.endsWith("ly") && COMMON_WORD_SET.has(w.slice(0, -2))) return true;
        if (w.endsWith("ies") && COMMON_WORD_SET.has(w.slice(0, -3) + "y")) return true;
        if (w.endsWith("ied") && COMMON_WORD_SET.has(w.slice(0, -3) + "y")) return true;
      }
      return false;
    }

    const Dictionary = (() => {
      const words = new Set();
      const trie = Object.create(null);
      let ready = false;

      function init() {
        const parts = DICT_ENCODED.split(",");
        let prev = "";
        for (let i = 0; i < parts.length; i++) {
          const item = parts[i];
          if (!item) continue;
          const prefixLen = item.charCodeAt(0) - 48;
          const word = prev.slice(0, prefixLen) + item.slice(1);
          prev = word;
          words.add(word);
          let node = trie;
          for (let j = 0; j < word.length; j++) {
            const ch = word[j];
            if (!node[ch]) node[ch] = Object.create(null);
            node = node[ch];
          }
          node.$ = true;
        }
        ready = true;
      }

      function has(word) {
        return words.has(word.toLowerCase());
      }

      function getTrie() {
        return trie;
      }

      function count() {
        return words.size;
      }

      return { init, has, getTrie, count, isReady: () => ready };
    })();

    // =========================================================================
    // 4. DICE SETS & BOARD SOLVER (4x4, 5x5, 6x6)
    // =========================================================================
    // Modern Poggle 4x4, Big Poggle 5x5, and Super Big Poggle 6x6 dice distributions
    const DICE_4 = [
      "AAEEGN","ELRTTY","AOOTTW","ABBJOO","EHRTVW","CIMOTU","DISTTY","EIOSST",
      "DELRVY","ACHOPS","HIMNQU","EEINSU","EEGHNW","AFFKPS","HLNNRZ","DEILRX"
    ];

    const DICE_5 = [
      "AAAFRS","AAEEEE","AAFIRS","ADENNN","AEEEEM","AEEGMU","AEGMNN","AFIRSY",
      "BJKQXZ","CCNSTW","CEIILT","CEILPT","CEIPST","DDLNOR","DHHLOR","DHHNOT",
      "DHLNOR","EIIITT","EMOTTT","ENSSSU","FIPRSY","GORRVW","HIPRRY","NOOTUW","OOOTTU"
    ];

    const DICE_6 = [
      ...DICE_5,
      "AAAFRS","AEIOOU","CEILPT","DEILRX","EEINSU","HIMNQU","LNORST","MOQSTU","PRSTVY","AEGMNN","CCENST"
    ];

    const VOWEL_SET = new Set(["A","E","I","O","U","Qu"]);
    const RARE_SET = new Set(["Qu","J","X","Z"]);

    function createSeededRng(seedStr) {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      let a = h >>> 0;
      return function() {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function getTodayDateKey() {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    }

    function rollRawBoard(size, rng = Math.random) {
      const pool = size === 4 ? [...DICE_4] : size === 5 ? [...DICE_5] : [...DICE_6];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const grid = [];
      for (let i = 0; i < size * size; i++) {
        const die = pool[i % pool.length];
        const ch = die[Math.floor(rng() * die.length)];
        grid.push(ch === "Q" ? "Qu" : ch);
      }
      return grid;
    }

    function isBoardBalanced(grid, size) {
      const total = size * size;
      const minVowels = size === 4 ? 5 : size === 5 ? 8 : 12;
      const maxVowels = size === 4 ? 7 : size === 5 ? 12 : 17;
      const maxRare = size === 4 ? 1 : size === 5 ? 2 : 3;
      const maxDup = size === 4 ? 3 : size === 5 ? 4 : 5;

      let vowels = 0;
      let rare = 0;
      const counts = Object.create(null);

      for (let i = 0; i < total; i++) {
        const tile = grid[i];
        if (VOWEL_SET.has(tile)) vowels++;
        if (RARE_SET.has(tile)) rare++;
        counts[tile] = (counts[tile] || 0) + 1;
        if (counts[tile] > maxDup) return false;
      }
      if (vowels < minVowels || vowels > maxVowels) return false;
      if (rare > maxRare) return false;
      return true;
    }

    function getDeadTileIndices(solved, totalTiles, grid = null) {
      const used = new Uint8Array(totalTiles);
      for (const path of solved.values()) {
        for (let i = 0; i < path.length; i++) {
          used[path[i]] = 1;
        }
      }
      const dead = [];
      for (let i = 0; i < totalTiles; i++) {
        if (grid && !grid[i]) continue;
        if (!used[i]) dead.push(i);
      }
      return dead;
    }

    function repairDeadTiles(grid, size, minLen, editableSet = null) {
      const REPAIR_LETTERS = ["E", "A", "S", "R", "T", "I", "O", "N", "L", "D"];
      let solved = solveBoard(grid, size, minLen);
      let dead = getDeadTileIndices(solved, size * size, grid);
      let guard = 0;
      while (dead.length > 0 && guard < 18) {
        guard++;
        const idx = (editableSet ? dead.find(d => editableSet.has(d)) : undefined) ?? dead[0];
        if (!grid[idx]) break;
        let bestLetter = grid[idx];
        let bestDeadCount = dead.length;
        let bestWordCount = solved.size;

        for (let k = 0; k < REPAIR_LETTERS.length; k++) {
          const cand = REPAIR_LETTERS[k];
          if (cand === grid[idx]) continue;
          const prev = grid[idx];
          grid[idx] = cand;
          const testSolved = solveBoard(grid, size, minLen);
          const testDead = getDeadTileIndices(testSolved, size * size, grid);
          if (testDead.length < bestDeadCount || (testDead.length === bestDeadCount && testSolved.size > bestWordCount)) {
            bestDeadCount = testDead.length;
            bestWordCount = testSolved.size;
            bestLetter = cand;
          }
          grid[idx] = prev;
          if (bestDeadCount === 0) break;
        }
        grid[idx] = bestLetter;
        solved = solveBoard(grid, size, minLen);
        dead = getDeadTileIndices(solved, size * size, grid);
      }
      return { board: grid, solved, deadCount: dead.length };
    }

    function generateBalancedBoard(size, minLen, rng = Math.random) {
      const targetWords = size === 4
        ? (minLen === 3 ? 55 : minLen === 4 ? 26 : 10)
        : size === 5
          ? (minLen === 3 ? 120 : minLen === 4 ? 60 : 22)
          : (minLen === 3 ? 200 : minLen === 4 ? 100 : 40);
      const targetLong = size === 4 ? 8 : size === 5 ? 20 : 35;

      let bestBoard = null;
      let bestSolved = null;
      let bestScore = -1e9;

      for (let attempt = 0; attempt < 55; attempt++) {
        const candidate = rollRawBoard(size, rng);
        if (!isBoardBalanced(candidate, size)) continue;
        const solved = solveBoard(candidate, size, minLen);
        const dead = getDeadTileIndices(solved, size * size);
        let longCount = 0;
        for (const w of solved.keys()) {
          if (w.length >= 5) longCount++;
        }
        if (dead.length === 0 && solved.size >= targetWords && longCount >= targetLong) {
          return { board: candidate, solved };
        }
        const score = solved.size + longCount * 3 - dead.length * 120;
        if (score > bestScore) {
          bestScore = score;
          bestBoard = candidate;
          bestSolved = solved;
        }
      }
      if (!bestBoard) {
        bestBoard = rollRawBoard(size, rng);
      }
      // Guarantee zero dead letters via targeted tile repair if needed
      const repaired = repairDeadTiles(bestBoard, size, minLen);
      return { board: repaired.board, solved: repaired.solved };
    }

    function pickWeightedSurvivalLetter(existingGrid) {
      let vowels = 0;
      let activeCount = 0;
      for (let i = 0; i < existingGrid.length; i++) {
        if (!existingGrid[i]) continue;
        activeCount++;
        if (VOWEL_SET.has(existingGrid[i])) vowels++;
      }
      const needVowel = (vowels / Math.max(1, activeCount)) < 0.36;
      const V_POOL = "EEEEAAAAIIIOOOU";
      const C_POOL = "RRRRTTTTSSSSNNNNLLLLDDDDCCCCMMPPBGHWYFKV";
      const src = needVowel ? V_POOL : (Math.random() < 0.36 ? V_POOL : C_POOL);
      return src[Math.floor(Math.random() * src.length)];
    }

    function createCenteredSurvivalBoard(minLen) {
      const core = generateBalancedBoard(4, minLen);
      const board36 = new Array(36).fill("");
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          board36[(r + 1) * 6 + (c + 1)] = core.board[r * 4 + c];
        }
      }
      const solved = solveBoard(board36, 6, minLen);
      return { board: board36, solved };
    }

    function expandSurvivalCenterOut(board36, currentStage, minLen) {
      const next = board36.slice();
      const newIndices = [];
      const nextStage = currentStage === 4 ? 5 : 6;
      if (currentStage === 4) {
        // Stage 1 (4x4 centered at rows 1..4, cols 1..4) -> Stage 2 (5x5: rows 0..4, cols 0..4)
        for (let r = 0; r <= 4; r++) {
          for (let c = 0; c <= 4; c++) {
            const idx = r * 6 + c;
            if (!next[idx]) {
              next[idx] = pickWeightedSurvivalLetter(next);
              newIndices.push(idx);
            }
          }
        }
      } else {
        // Stage 2 (5x5) -> Stage 3 (full 6x6)
        for (let idx = 0; idx < 36; idx++) {
          if (!next[idx]) {
            next[idx] = pickWeightedSurvivalLetter(next);
            newIndices.push(idx);
          }
        }
      }
      const repaired = repairDeadTiles(next, 6, minLen, new Set(newIndices));
      return { board: repaired.board, solved: repaired.solved, nextStage, newIndices };
    }

    function swapRandomTilesInPlace(board, size, minLen, protectedSet, swapCount = 3) {
      const candidates = [];
      for (let i = 0; i < board.length; i++) {
        if (board[i] && !protectedSet.has(i)) candidates.push(i);
      }
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      const swapped = candidates.slice(0, Math.min(swapCount, candidates.length));
      const next = board.slice();
      swapped.forEach(idx => {
        let ch = pickWeightedSurvivalLetter(next);
        if (ch === next[idx]) ch = pickWeightedSurvivalLetter(next);
        next[idx] = ch;
      });
      const repaired = repairDeadTiles(next, size, minLen);
      return { board: repaired.board, solved: repaired.solved, swapped };
    }

    function solveBoard(grid, size, minLen) {
      const trie = Dictionary.getTrie();
      const found = new Map(); // word -> [tileIndices]
      const visited = new Uint8Array(size * size);

      function dfs(idx, node, str, path) {
        if (!grid[idx]) return;
        const raw = grid[idx].toLowerCase();
        let cur = node;
        for (let k = 0; k < raw.length; k++) {
          cur = cur[raw[k]];
          if (!cur) return;
        }
        const nextWord = str + raw;
        path.push(idx);
        if (cur.$ && nextWord.length >= minLen && !found.has(nextWord)) {
          found.set(nextWord, path.slice());
        }
        if (nextWord.length < 10) {
          const r = Math.floor(idx / size);
          const c = idx % size;
          visited[idx] = 1;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
                const nIdx = nr * size + nc;
                if (!visited[nIdx]) {
                  dfs(nIdx, cur, nextWord, path);
                }
              }
            }
          }
          visited[idx] = 0;
        }
        path.pop();
      }

      for (let i = 0; i < size * size; i++) {
        dfs(i, trie, "", []);
      }
      return found;
    }

    function basePoints(word) {
      return Math.max(1, word.length - 2);
    }

    function survivalBoost(word) {
      if (word.length <= 3) return 2;
      if (word.length === 4) return 3;
      if (word.length === 5) return 4;
      return 5;
    }

    function isAdjacent(a, b, size) {
      const ra = Math.floor(a / size), ca = a % size;
      const rb = Math.floor(b / size), cb = b % size;
      return Math.abs(ra - rb) <= 1 && Math.abs(ca - cb) <= 1 && a !== b;
    }

