    // =========================================================================
    // 5. APP STATE & SIMULATED PARTY BOTS
    // =========================================================================
    // Hidden backend bot archetypes (never displayed on frontend)
    const BOT_PROFILES = [
      { id: "bot1", name: "Maya", avatar: "🦊", specialty: "short_sprinter" },
      { id: "bot2", name: "Devon", avatar: "🦉", specialty: "long_hunter" },
      { id: "bot3", name: "Kai", avatar: "🐙", specialty: "quirky_letters" }
    ];

    const State = {
      screen: "lobby", // lobby | game | scoreboard
      config: {
        mode: "party", // party | survival | daily
        gridSize: 4,
        timerSec: 90,
        minLen: 3,
        playerCount: 3,
        botSkill: "sharp", // casual | sharp | pro
        survivalSkill: "sharp" // casual | sharp | pro
      },
      board: [],
      solvedWords: new Map(), // word -> path[]
      foundWords: [], // [{ word, pts }]
      foundSet: new Set(),
      bots: [], // [{ id, name, avatar, words: Set, planned: [{t, word}] }]
      selectedPath: [],
      tileEls: [],
      isSwiping: false,
      activePointerId: null,
      pointerMovedTiles: false,
      activeGridSize: 4,
      survivalStage: 1,
      activeMinLen: 3,
      timeLeft: 90,
      maxTime: 90,
      isPaused: false,
      dailyDateKey: "",
      elapsedSec: 0,
      nextSwapAt: 0,
      pendingSwapIndices: [],
      timerInterval: null,
      hintTimeouts: [],
      audioStreak: 0,
      maxStreakThisRound: 0,
      rotatesThisRound: 0,
      hintsThisRound: 0,
      invalidsThisRound: 0,
      dupesThisRound: 0,
      pausesThisRound: 0,
      usedKeyboardThisRound: false,
      lastValidWordAt: 0,
      typedBuffer: "",
      invalidLockUntil: 0,
      liveRoomCode: "",
      liveRoundNum: 0,
      liveRevealAtMs: 0,
      liveRoundEndMs: 0,
      isLiveRound: false,
      inCountdown: false,
      roundRecorded: false,
      roundOutcome: "",
      roundLocked: false
    };

    // =========================================================================
    // 6. DOM REFERENCES & SCREEN SWITCHING
    // =========================================================================
    const els = {
      screenLobby: document.getElementById("screenLobby"),
      screenGame: document.getElementById("screenGame"),
      screenScoreboard: document.getElementById("screenScoreboard"),
      screenStats: document.getElementById("screenStats"),
      screenAchievements: document.getElementById("screenAchievements"),
      timerSection: document.getElementById("timerSection"),
      partyPlayersSection: document.getElementById("partyPlayersSection"),
      botSkillWrap: document.getElementById("botSkillWrap"),
      boardWrap: document.getElementById("boardWrap"),
      boardGrid: document.getElementById("boardGrid"),
      chainSvg: document.getElementById("chainSvg"),
      hudTimer: document.getElementById("hudTimer"),
      hudTimeBoost: document.getElementById("hudTimeBoost"),
      soloHudScore: document.getElementById("soloHudScore"),
      soloHudWords: document.getElementById("soloHudWords"),
      survivalStrip: document.getElementById("survivalStrip"),
      survivalStageText: document.getElementById("survivalStageText"),
      survivalNextEvent: document.getElementById("survivalNextEvent"),
      timerBox: document.getElementById("timerBox"),
      timerBar: document.getElementById("timerBar"),
      liveWordText: document.getElementById("liveWordText"),
      liveWordPts: document.getElementById("liveWordPts"),
      feedbackToast: document.getElementById("feedbackToast"),
      partyFeedCard: document.getElementById("partyFeedCard"),
      partyRoster: document.getElementById("partyRoster"),
      winnerHeadline: document.getElementById("winnerHeadline"),
      winnerSubline: document.getElementById("winnerSubline"),
      podiumGrid: document.getElementById("podiumGrid"),
      scoreboardStatsLine: document.getElementById("scoreboardStatsLine"),
      missedWordsList: document.getElementById("missedWordsList"),
      miniBoardGrid: document.getElementById("miniBoardGrid"),
      miniBoardTitle: document.getElementById("miniBoardTitle"),
      almostWordsList: document.getElementById("almostWordsList"),
      almostMiniBoardGrid: document.getElementById("almostMiniBoardGrid"),
      almostMiniBoardTitle: document.getElementById("almostMiniBoardTitle")
    };

    let liveBeginActiveClockFn = null;

    const MODAL_BACK_STACK = [
      ["dailyEndConfirmModal", () => closeDailyEndConfirm(false)],
      ["leaveRoomConfirmModal", () => { if (typeof LiveRoomController !== "undefined") LiveRoomController.closeLeaveConfirm(); }],
      ["avatarPickerModal", () => AvatarStore.closeModal()],
      ["dailyLeaderboardModal", () => { if (typeof DailyLeaderboardUI !== "undefined") DailyLeaderboardUI.closeModal(); }],
      ["partyRoomModal", () => LiveRoomController.closeModal()],
      ["helpModal", (el) => el.classList.add("hidden")],
      ["gameMenuModal", () => closeGameMenu(false)],
      ["settingsModal", () => closeSettingsModal()]
    ];
    function isAnyModalOpen() {
      for (const [id] of MODAL_BACK_STACK) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains("hidden")) return true;
      }
      return false;
    }
    function closeTopmostModal() {
      for (const [id, closeFn] of MODAL_BACK_STACK) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains("hidden")) {
          closeFn(el);
          return true;
        }
      }
      return false;
    }
    function closeAllModals() {
      for (const [id, closeFn] of MODAL_BACK_STACK) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains("hidden")) {
          if (id === "gameMenuModal") closeGameMenu(true);
          else if (id === "dailyEndConfirmModal") closeDailyEndConfirm(true);
          else closeFn(el);
        }
      }
    }

    function showScreen(name) {
      closeAllModals();
      if (name !== "scoreboard") {
        stopCelebration();
        cancelSecondaryScoreboardRender();
        cancelScoreReveal(false);
        clearLiveRevealTimers();
        if (mpResultVoiceTimer) { clearTimeout(mpResultVoiceTimer); mpResultVoiceTimer = null; }
        liveRevealStage = "idle";
        liveRevealJustEnteredPodium = false;
        lastScoreboardStandingsSig = "";
        lastRenderedReactions.clear();
        offlineMyReaction = "";
        botReactionsMap.clear();
        renderLiveReactionBar(false);
      }
      if (name !== "game" && typeof WakeLockManager !== "undefined") WakeLockManager.release();
      if (typeof invalidateBoardGeometry === "function") invalidateBoardGeometry();
      State.screen = name;
      const inGame = name === "game";
      const locked = name === "lobby" || name === "game" || name === "scoreboard";
      document.documentElement.classList.toggle("in-game", inGame);
      document.body.classList.toggle("in-game", inGame);
      document.documentElement.classList.toggle("viewport-locked", locked);
      document.body.classList.toggle("viewport-locked", locked);
      if (name === "scoreboard" && typeof setResultsPage === "function") {
        setResultsPage(0, false);
      }
      els.screenLobby.classList.toggle("hidden", name !== "lobby");
      els.screenGame.classList.toggle("hidden", name !== "game");
      els.screenScoreboard.classList.toggle("hidden", name !== "scoreboard");
      els.screenStats.classList.toggle("hidden", name !== "stats");
      els.screenAchievements.classList.toggle("hidden", name !== "achievements");
      const appHdr = document.getElementById("appHeader");
      if (appHdr) appHdr.classList.toggle("hidden", name === "game");
      if (typeof CloudBackup !== "undefined" && typeof CloudBackup.onScreenChange === "function") {
        CloudBackup.onScreenChange(name);
      }
      if (name === "lobby") {
        if (typeof HistoryStore !== "undefined") HistoryStore.renderLobbyStrip();
        if (typeof AchievementsStore !== "undefined") AchievementsStore.renderDockCount();
        const inLiveRoom = typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom();
        if (inLiveRoom) {
          State.config.mode = "party";
          if (typeof setSegmentActive === "function") setSegmentActive("modeGroup", "mode", "party");
        } else {
          if (typeof DailyStore !== "undefined") DailyStore.renderLobbyBadge();
          if (State.config.mode === "daily" && typeof DailyStore !== "undefined" && typeof DailyLeaderboardUI !== "undefined" && typeof getTodayDateKey === "function" && DailyStore.getDayRecord(getTodayDateKey())) {
            DailyLeaderboardUI.syncPast7Ranks();
          }
        }
        syncLobbyModeVisibility();
        if (typeof LiveRoomController !== "undefined") LiveRoomController.renderUI();
      }
      // Always snap immediately to the top so the board / scoreboard is centered in view
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }

    function clearTimers() {
      if (State.timerInterval) {
        clearInterval(State.timerInterval);
        State.timerInterval = null;
      }
      if (typeof tileNewTimer !== "undefined" && tileNewTimer) {
        clearTimeout(tileNewTimer);
        tileNewTimer = null;
      }
      State.hintTimeouts.forEach(t => clearTimeout(t));
      State.hintTimeouts = [];
      State.liveRevealAtMs = 0;
      State.liveRoundEndMs = 0;
      liveBeginActiveClockFn = null;
    }

    // =========================================================================
    // 7. ROUND LIFECYCLE
    // =========================================================================
    function buildBotsForRound(rng = Math.random, botCountOverride = null) {
      State.bots = [];
      if (State.config.mode !== "party") return;
      const numBots = botCountOverride !== null
        ? Math.max(0, Math.min(3, Number(botCountOverride) || 0))
        : Math.max(0, State.config.playerCount - 1);
      if (numBots <= 0) return;
      const allWords = Array.from(State.solvedWords.keys());
      if (!allWords.length) return;

      const QUIRKY_RX = /[qkxzjvwy]/;
      const SUFFIX_RX = /(s|es|ed|ing|er|est|ly)$/;

      // Human-like difficulty calibration + board-aware scaling
      const tierCfg = State.config.botSkill === "casual"
        ? { base90: 13, minCap: 3, maxCap: 24, maxBoardShare: 0.24, longBias: 0.05, medBias: 0.20 }
        : State.config.botSkill === "sharp"
          ? { base90: 22, minCap: 5, maxCap: 38, maxBoardShare: 0.38, longBias: 0.14, medBias: 0.28 }
          : { base90: 36, minCap: 7, maxCap: 54, maxBoardShare: 0.52, longBias: 0.22, medBias: 0.32 };

      // Expected baseline playable words for a normal board at this grid size & min length
      const sizeBase = State.activeGridSize === 4 ? 105 : State.activeGridSize === 5 ? 240 : 400;
      const minLenMult = State.config.minLen === 3 ? 1.0 : State.config.minLen === 4 ? 0.46 : 0.18;
      const expectedWords = Math.max(18, sizeBase * minLenMult);

      // Sub-linear human richness scaling: sparse boards drop bot scores, lush boards lift them moderately
      const richnessFactor = Math.max(0.58, Math.min(1.22, Math.pow(allWords.length / expectedWords, 0.42)));

      // Awkward-letter friction (Qu, J, X, Z, K, V, W slow down normal humans)
      const AWKWARD_TILES = new Set(["Qu", "J", "X", "Z", "K", "V", "W"]);
      let awkwardCount = 0;
      for (let t = 0; t < State.board.length; t++) {
        if (AWKWARD_TILES.has(State.board[t])) awkwardCount++;
      }
      const awkwardPenalty = Math.max(0.78, 1.0 - Math.max(0, awkwardCount - 1) * 0.045);

      // Human word-finding pace drops significantly when 3-letter (or 3 & 4-letter) words are disallowed
      const minLen = State.config.minLen;
      const minLenPace = minLen === 3 ? 1.0 : minLen === 4 ? 0.62 : 0.32;
      const minLenShareMult = minLen === 3 ? 1.0 : minLen === 4 ? 0.84 : 0.65;
      const effMinCap = minLen === 3 ? tierCfg.minCap : minLen === 4 ? Math.max(2, Math.round(tierCfg.minCap * 0.65)) : Math.max(1, Math.round(tierCfg.minCap * 0.4));
      const effMaxCap = Math.max(effMinCap + 2, Math.round(tierCfg.maxCap * minLenPace));

      const timeScale = Math.pow(State.config.timerSec / 90, 0.85);
      const baseTarget = Math.max(
        effMinCap,
        Math.min(effMaxCap, Math.round(tierCfg.base90 * minLenPace * timeScale * richnessFactor))
      );

      // Subtle hidden specialty pool so bots play with distinct word-finding styles
      const specialties = ["short_sprinter", "long_hunter", "quirky_letters", "suffix_chainer"];
      shuffleInPlace(specialties, rng);

      for (let i = 0; i < numBots; i++) {
        const prof = BOT_PROFILES[i];
        const spec = prof.specialty || specialties[i % specialties.length];

        // Specialty-adjusted volume (sprinter boost softens on 4+/5+ boards since quick 3-letter bursts don't exist)
        const sprinterMult = minLen === 3 ? 1.22 : minLen === 4 ? 1.12 : 1.06;
        const volMult = spec === "short_sprinter" ? sprinterMult
          : spec === "long_hunter" ? 0.80
          : spec === "quirky_letters" ? 0.94
          : 1.04;

        // Kai (quirky_letters) handles Qu/K/X/Z boards comfortably; others feel human letter friction
        const boardFriction = spec === "quirky_letters" ? (awkwardCount >= 2 ? 1.06 : 1.0) : awkwardPenalty;
        const maxHumanOnBoard = Math.max(1, Math.floor(allWords.length * tierCfg.maxBoardShare * minLenShareMult));
        const targetCount = Math.min(
          maxHumanOnBoard,
          Math.max(effMinCap, Math.round(baseTarget * volMult * boardFriction * (0.86 + rng() * 0.28)))
        );

        // Score every word on the board by this bot's hidden specialty + difficulty tier
        const weighted = allWords.map(w => {
          let weight = 1.0;
          const len = w.length;
          const hasQuirky = QUIRKY_RX.test(w);
          const hasQorK = w.includes("q") || w.includes("k") || w.includes("x") || w.includes("z");

          // Base difficulty length profile (relative to minLen so 4+ and 5+ modes stay balanced)
          if (len <= minLen + 1) weight *= (1.0 - tierCfg.longBias - tierCfg.medBias) * 2.2;
          else if (len === minLen + 2) weight *= tierCfg.medBias * 2.4;
          else weight *= tierCfg.longBias * 2.6;

          // Hidden specialty multipliers (relative to minLen)
          if (spec === "short_sprinter") {
            if (len === minLen) weight *= 3.2;
            else if (len === minLen + 1) weight *= 2.0;
            else if (len >= minLen + 3) weight *= 0.28;
          } else if (spec === "long_hunter") {
            if (len >= minLen + 3) weight *= 4.0;
            else if (len === minLen + 2) weight *= 2.1;
            else if (len === minLen) weight *= 0.38;
          } else if (spec === "quirky_letters") {
            if (hasQorK) weight *= 5.5;
            else if (hasQuirky) weight *= 2.6;
          } else if (spec === "suffix_chainer") {
            if (SUFFIX_RX.test(w)) weight *= 2.8;
          }

          // Human-familiarity bias: strongly favor recognizable everyday words over obscure Scrabble deep cuts
          // (keeps targetCount, board scaling, and length distribution identical — difficulty unchanged)
          const everyday = isEverydayWord(w);
          const awkwardCluster = /(aa|ae|ao|eu|ii|oe|uu|kh|zh|cz|q(?!u))/.test(w) || /(ae|ii|os|um)$/.test(w);
          const commonBoost = State.config.botSkill === "casual" ? 8.5 : State.config.botSkill === "sharp" ? 6.5 : 4.8;
          const obscurePen = State.config.botSkill === "casual" ? 0.05 : State.config.botSkill === "sharp" ? 0.09 : 0.16;

          if (everyday) {
            weight *= commonBoost;
          } else if (len === 3 || awkwardCluster) {
            weight *= obscurePen;
          } else {
            weight *= 0.45;
          }

          return { w, weight: Math.max(0.02, weight) };
        });

        // Weighted sampling without replacement
        const picked = [];
        const pool = weighted.slice();
        while (picked.length < targetCount && pool.length > 0) {
          let totalW = 0;
          for (let k = 0; k < pool.length; k++) totalW += pool[k].weight;
          let r = rng() * totalW;
          let chosenIdx = pool.length - 1;
          for (let k = 0; k < pool.length; k++) {
            r -= pool[k].weight;
            if (r <= 0) { chosenIdx = k; break; }
          }
          const word = pool[chosenIdx].w;
          picked.push(word);
          pool.splice(chosenIdx, 1);

          // Suffix-chainer / short-sprinter occasionally grabs a morphological sibling right away
          if ((spec === "suffix_chainer" || spec === "short_sprinter") && picked.length < targetCount && rng() < 0.35) {
            const sibIdx = pool.findIndex(p => p.w === word + "s" || p.w === word + "ed" || p.w === word + "ing");
            if (sibIdx !== -1) {
              picked.push(pool[sibIdx].w);
              pool.splice(sibIdx, 1);
            }
          }
        }

        const planned = picked.map(word => ({
          t: Math.floor(3 + Math.pow(rng(), 1.32) * Math.max(5, State.config.timerSec - 5)),
          word
        })).sort((a, b) => a.t - b.t);

        State.bots.push({
          id: prof.id,
          name: prof.name,
          avatar: prof.avatar,
          words: new Set(),
          planned
        });
      }
    }

    const SURVIVAL_STAGES = {
      1: { rows: 4, cols: 4, label: "4×4", nextDir: "Up" },
      2: { rows: 5, cols: 4, label: "5×4", nextDir: "Right" },
      3: { rows: 5, cols: 5, label: "5×5", nextDir: "Down" },
      4: { rows: 6, cols: 5, label: "6×5", nextDir: "Left" },
      5: { rows: 6, cols: 6, label: "6×6", nextDir: "" }
    };

    function getSurvivalStageDims(stage) {
      return SURVIVAL_STAGES[stage] || SURVIVAL_STAGES[1];
    }

    const SURVIVAL_START_SEC = 45;
    const SURVIVAL_SWAP_WARN_SEC = 6;

    // Calibrated to Easy / Med / Hard bot pace (~0.144 / 0.244 / 0.400 words/sec):
    // 45s start (60s cap), 4 directional expansions every 25s (6x6 at 100s), 6s swap warning.
    // Simulated 3+ letter runs: EasyBot in Easy ~2:04, MedBot in Med ~2:23,
    // HardBot in Med ~2:57 (~3 min), HardBot in Hard ~2:04 (~2 min, all expanded).
    const SURVIVAL_TIERS = {
      casual: {
        label: "Easy",
        maxClock: 60,
        expandSecs: [25, 50, 75, 100],
        expandWords: [4, 8, 12, 16],
        swapInterval: 16,
        swapCount: 3,
        boosts: [5.4, 6.8, 8.2, 9.6],
        decayStart: 35,
        decayHalf: 115,
        minBoostMult: 0.25,
        drainStages: [0.85, 0.94, 1.04, 1.15, 1.32],
        drainRampPerSec: 0.015
      },
      sharp: {
        label: "Med",
        maxClock: 60,
        expandSecs: [25, 50, 75, 100],
        expandWords: [7, 14, 21, 28],
        swapInterval: 13,
        swapCount: 3,
        boosts: [3.6, 4.8, 6.1, 7.5],
        decayStart: 30,
        decayHalf: 120,
        minBoostMult: 0.24,
        drainStages: [0.90, 1.00, 1.12, 1.24, 1.36],
        drainRampPerSec: 0.014
      },
      pro: {
        label: "Hard",
        maxClock: 60,
        expandSecs: [25, 50, 75, 100],
        expandWords: [11, 22, 33, 44],
        swapInterval: 11,
        swapCount: 4,
        boosts: [1.9, 2.7, 3.6, 4.6],
        decayStart: 25,
        decayHalf: 88,
        minBoostMult: 0.20,
        drainStages: [0.96, 1.08, 1.20, 1.34, 1.58],
        drainRampPerSec: 0.032
      }
    };

    function getSurvivalTier() {
      return SURVIVAL_TIERS[State.config.survivalSkill] || SURVIVAL_TIERS.sharp;
    }

    function getSurvivalDrainRate(elapsedSec, stage) {
      const tier = getSurvivalTier();
      const st = clamp(Number(stage) || 1, 1, 5);
      if (st < 5) return tier.drainStages[st - 1];
      const past = Math.max(0, (Number(elapsedSec) || 0) - tier.expandSecs[3]);
      return Math.min(5.0, tier.drainStages[4] + past * tier.drainRampPerSec);
    }

    function computeSurvivalWordBoost(word) {
      const tier = getSurvivalTier();
      const idx = Math.min(3, Math.max(0, String(word || "").length - 3));
      const base = tier.boosts[idx];
      const minLenMult = State.activeMinLen === 5 ? 2.0 : State.activeMinLen === 4 ? 1.35 : 1.0;
      const decay = Math.max(
        tier.minBoostMult,
        1 / (1 + Math.max(0, State.elapsedSec - tier.decayStart) / tier.decayHalf)
      );
      return Math.max(0.4, Math.round(base * minLenMult * decay * 10) / 10);
    }

    function pickPendingSwapIndices(count) {
      const protectedSet = new Set(State.selectedPath);
      const candidates = [];
      for (let i = 0; i < State.board.length; i++) {
        if (State.board[i] && !protectedSet.has(i)) candidates.push(i);
      }
      shuffleInPlace(candidates);
      return candidates.slice(0, Math.min(count, candidates.length));
    }

    function applyPendingSwapWarningVisuals() {
      const warnSet = new Set(State.pendingSwapIndices);
      for (let i = 0; i < State.tileEls.length; i++) {
        const el = State.tileEls[i];
        if (el) el.classList.toggle("tile-swap-warn", warnSet.has(i));
      }
    }

    function swapSpecificTilesInPlace(board, size, minLen, targetIndices, protectedSet, desiredCount) {
      const chosen = [];
      const chosenSet = new Set();
      (Array.isArray(targetIndices) ? targetIndices : []).forEach(idx => {
        if (board[idx] && !protectedSet.has(idx) && !chosenSet.has(idx)) {
          chosen.push(idx);
          chosenSet.add(idx);
        }
      });
      if (chosen.length < desiredCount) {
        const extras = [];
        for (let i = 0; i < board.length; i++) {
          if (board[i] && !protectedSet.has(i) && !chosenSet.has(i)) extras.push(i);
        }
        shuffleInPlace(extras);
        for (let i = 0; i < extras.length && chosen.length < desiredCount; i++) {
          chosen.push(extras[i]);
          chosenSet.add(extras[i]);
        }
      }
      const next = board.slice();
      chosen.forEach(idx => {
        let ch = pickWeightedSurvivalLetter(next);
        if (ch === next[idx]) ch = pickWeightedSurvivalLetter(next);
        next[idx] = ch;
      });
      const repaired = repairDeadTiles(next, size, minLen);
      return { board: repaired.board, solved: repaired.solved, swapped: chosen };
    }

    function updateSurvivalStrip() {
      if (State.config.mode !== "survival") {
        els.survivalStrip.classList.add("hidden");
        return;
      }
      els.survivalStrip.classList.remove("hidden");
      const tier = getSurvivalTier();
      const st = clamp(Number(State.survivalStage) || 1, 1, 5);
      const dims = getSurvivalStageDims(st);
      const drain = getSurvivalDrainRate(State.elapsedSec, st);
      const drainTag = drain > 1.05 ? ` · ${drain.toFixed(1)}× Drain` : "";
      if (st < 5) {
        const expIdx = st - 1;
        const rem = Math.max(0, tier.expandSecs[expIdx] - State.elapsedSec);
        const wordsRem = Math.max(0, tier.expandWords[expIdx] - State.foundWords.length);
        els.survivalStageText.textContent = `Stage ${st}/5 · ${dims.label} · ${tier.label}${drainTag}`;
        els.survivalNextEvent.textContent = `Expand ${dims.nextDir} in ${rem}s (or ${wordsRem} words)`;
      } else {
        const rem = Math.max(0, State.nextSwapAt - State.elapsedSec);
        els.survivalStageText.textContent = `Max Grid · 6×6 · ${tier.label}${drainTag}`;
        if (rem <= SURVIVAL_SWAP_WARN_SEC && State.pendingSwapIndices.length > 0) {
          els.survivalNextEvent.textContent = `⚠️ Swapping ${State.pendingSwapIndices.length} tiles in ${Math.max(0, rem)}s!`;
        } else {
          els.survivalNextEvent.textContent = `Letter swap in ${rem}s`;
        }
      }
    }

    function triggerSurvivalExpansion() {
      if (State.survivalStage >= 5) return;
      const tier = getSurvivalTier();
      const res = expandSurvivalCenterOut(State.board, State.survivalStage, State.activeMinLen);
      State.board = res.board;
      State.survivalStage = res.nextStage;
      State.solvedWords = res.solved;
      State.pendingSwapIndices = [];
      if (State.survivalStage === 5) {
        State.nextSwapAt = State.elapsedSec + tier.swapInterval;
      }
      clearSelection();
      renderBoard(res.newIndices);
      AudioEngine.boardExpand();
      HapticsEngine.trigger("valid");
      const dirTitle = res.direction ? res.direction[0].toUpperCase() + res.direction.slice(1) : "";
      const dimsLabel = getSurvivalStageDims(State.survivalStage).label;
      setFeedback(`Board expanded ${dirTitle} (${dimsLabel})!`, "good");
      updateSurvivalStrip();
    }

    function triggerSurvivalTileSwap() {
      const tier = getSurvivalTier();
      const protectedSet = new Set(State.selectedPath);
      const targets = State.pendingSwapIndices.slice();
      State.pendingSwapIndices = [];
      const res = swapSpecificTilesInPlace(
        State.board,
        State.activeGridSize,
        State.activeMinLen,
        targets,
        protectedSet,
        tier.swapCount
      );
      State.board = res.board;
      State.solvedWords = res.solved;
      State.nextSwapAt = State.elapsedSec + tier.swapInterval;
      renderBoard(res.swapped);
      AudioEngine.tileSwap();
      HapticsEngine.trigger("select");
      setFeedback(`${res.swapped.length} letters swapped on the 6×6 grid!`, "warn");
      updateSurvivalStrip();
    }

    // Screen Wake Lock Manager (keeps phone screen awake during active rounds; auto-releases on pause/end/lobby)
    const WakeLockManager = (() => {
      let sentinel = null;
      async function acquire() {
        if (!("wakeLock" in navigator) || document.hidden) return;
        if (sentinel && !sentinel.released) return;
        try {
          sentinel = await navigator.wakeLock.request("screen");
          sentinel.addEventListener("release", () => { sentinel = null; });
        } catch (_) {
          sentinel = null;
        }
      }
      function release() {
        if (!sentinel) return;
        const s = sentinel;
        sentinel = null;
        try { s.release().catch(() => {}); } catch (_) {}
      }
      return { acquire, release };
    })();

    function setPaused(paused) {
      if (State.screen !== "game" || State.isLiveRound) return;
      const next = !!paused;
      const changed = next !== State.isPaused;
      State.isPaused = next;
      const ov = document.getElementById("pauseOverlay");
      const btn = document.getElementById("btnPause");
      if (ov) ov.classList.toggle("hidden", !State.isPaused);
      if (btn) btn.textContent = State.isPaused ? "▶ Resume" : "⏸ Pause";
      if (State.isPaused) {
        if (changed) State.pausesThisRound++;
        clearSelection();
        WakeLockManager.release();
      } else {
        WakeLockManager.acquire();
      }
    }

    function startRound(reuseBoard = false, liveOpts = null) {
      if (State.screen === "scoreboard" && !State.isLiveRound && !State.roundRecorded && typeof flushUnrecordedOfflineRound === "function") {
        flushUnrecordedOfflineRound();
      }
      clearTimers();
      cancelSecondaryScoreboardRender();
      cancelScoreReveal(false);
      clearLiveRevealTimers();
      offlineMyReaction = "";
      botReactionsMap.clear();
      liveRevealStage = "idle";
      liveRevealJustEnteredPodium = false;
      if (newHighTimer) { clearTimeout(newHighTimer); newHighTimer = null; }
      if (mpResultVoiceTimer) { clearTimeout(mpResultVoiceTimer); mpResultVoiceTimer = null; }
      mpLeadInitialized = false;
      mpWasLeading = false;
      mpLeadEverTrailing = false;
      mpThirtySpoken = false;
      lastPartyRosterCount = 0;
      lastPartyTopPts = 0;
      lastPartyTopGap = 999;
      if (boostTimer) { clearTimeout(boostTimer); boostTimer = null; }
      State.isPaused = false;
      State.inCountdown = false;
      State.isSwiping = false;
      State.activePointerId = null;
      State.roundRecorded = false;
      State.roundOutcome = "";
      State.roundLocked = false;
      clearSelection();
      lastHudSec = -1;
      lastHudRatio = "";
      lastHudTier = "";
      WakeLockManager.acquire();
      const ov = document.getElementById("pauseOverlay");
      const cdOv = document.getElementById("roundCountdownOverlay");
      const pBtn = document.getElementById("btnPause");
      if (ov) ov.classList.add("hidden");
      if (cdOv) cdOv.classList.add("hidden");
      if (typeof closeDailyEndConfirm === "function") closeDailyEndConfirm();
      if (pBtn) pBtn.textContent = "⏸ Pause";

      const isLive = !!liveOpts;
      const isDaily = !isLive && State.config.mode === "daily";
      const isSurvival = !isLive && State.config.mode === "survival";

      if (isLive) {
        State.config.mode = "party";
        State.config.gridSize = liveOpts.gridSize;
        State.config.minLen = liveOpts.minLen;
        State.config.timerSec = liveOpts.timerSec;
        State.config.botSkill = liveOpts.botSkill;
        State.isLiveRound = true;
        State.liveRoomCode = liveOpts.roomCode;
        State.liveRoundNum = liveOpts.boardNum;
        State.liveRevealAtMs = Number(liveOpts.revealAtMs) || 0;
        State.liveRoundEndMs = State.liveRevealAtMs > 0
          ? State.liveRevealAtMs + (Number(liveOpts.timerSec) || 90) * 1000
          : 0;
      } else {
        State.isLiveRound = false;
        State.liveRoomCode = "";
        State.liveRoundNum = 0;
        State.liveRevealAtMs = 0;
        State.liveRoundEndMs = 0;
      }

      State.dailyDateKey = isDaily ? getTodayDateKey() : "";
      State.activeGridSize = isDaily ? 4 : (isSurvival ? 6 : State.config.gridSize);
      State.survivalStage = isSurvival ? 1 : 0;
      const effectiveMinLen = isDaily ? 3 : State.config.minLen;
      State.activeMinLen = effectiveMinLen;
      State.elapsedSec = 0;
      State.nextSwapAt = 0;
      State.pendingSwapIndices = [];

      if (isDaily) {
        const rng = createSeededRng("poggle_daily_" + State.dailyDateKey);
        const generated = generateBalancedBoard(4, 3, rng);
        State.board = generated.board;
        State.solvedWords = generated.solved;
      } else if (isSurvival) {
        const generated = createCenteredSurvivalBoard(effectiveMinLen);
        State.board = generated.board;
        State.solvedWords = generated.solved;
      } else if (isLive) {
        const rng = createSeededRng("poggle_live_v1|" + liveOpts.roundSeed);
        const generated = generateBalancedBoard(State.activeGridSize, effectiveMinLen, rng);
        State.board = generated.board;
        State.solvedWords = generated.solved;
      } else if (!reuseBoard || !State.board.length || State.board.length !== State.activeGridSize * State.activeGridSize) {
        const generated = generateBalancedBoard(State.activeGridSize, effectiveMinLen);
        State.board = generated.board;
        State.solvedWords = generated.solved;
      } else {
        State.solvedWords = solveBoard(State.board, State.activeGridSize, effectiveMinLen);
      }

      State.foundWords = [];
      State.foundSet = new Set();
      State.selectedPath = [];
      State.audioStreak = 0;
      State.maxStreakThisRound = 0;
      State.rotatesThisRound = 0;
      State.hintsThisRound = 0;
      State.invalidsThisRound = 0;
      State.dupesThisRound = 0;
      State.pausesThisRound = 0;
      State.usedKeyboardThisRound = false;
      State.lastValidWordAt = 0;
      State.typedBuffer = "";
      State.invalidLockUntil = 0;
      State.maxTime = isDaily ? 90 : (State.config.mode === "survival" ? SURVIVAL_START_SEC : State.config.timerSec);
      State.timeLeft = State.maxTime;
      if (isLive) {
        const botRng = createSeededRng("poggle_live_bots_v1|" + liveOpts.roundSeed);
        buildBotsForRound(botRng, liveOpts.botCount);
      } else {
        buildBotsForRound();
      }

      showScreen("game");
      renderBoard();
      renderPartyRoster();
      updateHUD();
      updateSurvivalStrip();
      if (typeof LiveRoomController !== "undefined") LiveRoomController.renderUI();
      setFeedback(
        isLive
          ? `Room ${liveOpts.roomCode} · Board #${liveOpts.boardNum} — swipe letters…`
          : "Swipe letters to make a word…",
        "neutral"
      );

      els.boardWrap.classList.remove("board-rattle");
      void els.boardWrap.offsetWidth;
      els.boardWrap.classList.add("board-rattle");
      boardAnimUntil = Date.now() + 460;

      AudioEngine.unlock();
      VoiceoverEngine.unlock();
      VoiceoverEngine.resetRound();
      if (VoiceoverEngine.isEnabled() && (isLive || (State.config.mode === "party" && State.bots.length > 0))) {
        VoiceoverEngine.preloadPack("multiplayer");
      }

      const isMidRoundJoin = !!(isLive && liveOpts.revealAtMs && typeof window.LiveParty !== "undefined"
        && (liveOpts.revealAtMs - window.LiveParty.getServerNowMs()) <= 150);
      const isLiveRematchNow = isLive && typeof LiveRoomController !== "undefined" && LiveRoomController.isCurrentRoundRematch();
      const isOfflinePartyRematch = !isLive && reuseBoard && State.config.mode === "party" && State.bots.length > 0;
      const startCueKey = isMidRoundJoin
        ? "round_start"
        : ((isLiveRematchNow || isOfflinePartyRematch)
            ? "mp_rematch_start"
            : (isLive ? "mp_round_start" : "round_start"));
      let countdownVoiceHandled = false;

      let liveClockStarted = false;
      const beginActiveClock = () => {
        if (liveClockStarted) return;
        liveClockStarted = true;
        State.inCountdown = false;
        if (cdOv) cdOv.classList.add("hidden");
        if (isLive && computeLiveServerClock()) {
          const offsetNow = (typeof window.LiveParty !== "undefined" && typeof window.LiveParty.getState === "function")
            ? Number(window.LiveParty.getState().clockOffsetMs || 0)
            : 0;
          if (isMidRoundJoin && State.timeLeft <= 0 && offsetNow === 0) {
            State.timeLeft = 1;
          }
          if (isMidRoundJoin && State.timeLeft <= 33) {
            mpThirtySpoken = true;
          }
          advanceBotsToElapsed();
          updateHUD();
          if (isMidRoundJoin) {
            renderPartyRoster();
            if (State.elapsedSec > 2) setFeedback("Joined mid-round — go!", "good");
          }
          if (State.timeLeft <= 0) {
            endRound();
            return;
          }
        }
        AudioEngine.boardShuffle();
        const startAudioT = setTimeout(() => {
          AudioEngine.roundStart();
          if (!countdownVoiceHandled) {
            VoiceoverEngine.triggerCue(startCueKey);
          }
        }, 180);
        State.hintTimeouts.push(startAudioT);
        HapticsEngine.trigger("select");

        State.timerInterval = setInterval(() => {
          if (State.isPaused || State.inCountdown) return;
          State.elapsedSec++;
          if (isLive && computeLiveServerClock()) {
            // Live clock already synced to server timestamps
          } else if (State.config.mode === "survival") {
            const drain = getSurvivalDrainRate(State.elapsedSec, State.survivalStage);
            State.timeLeft = Math.max(0, State.timeLeft - drain);
          } else {
            State.timeLeft--;
          }

          // Survival mode: expand Up -> Right -> Down -> Left (4 expansions to 6x6), then warn 6s before swapping letters
          if (State.config.mode === "survival" && State.timeLeft > 0) {
            const tier = getSurvivalTier();
            if (State.survivalStage < 5) {
              const expIdx = State.survivalStage - 1;
              if (State.elapsedSec >= tier.expandSecs[expIdx] || State.foundWords.length >= tier.expandWords[expIdx]) {
                triggerSurvivalExpansion();
              }
            } else {
              const remSwap = State.nextSwapAt - State.elapsedSec;
              if (remSwap <= SURVIVAL_SWAP_WARN_SEC && remSwap > 0 && State.pendingSwapIndices.length === 0) {
                State.pendingSwapIndices = pickPendingSwapIndices(tier.swapCount);
                applyPendingSwapWarningVisuals();
                HapticsEngine.trigger("tick");
              } else if (remSwap <= 0) {
                triggerSurvivalTileSwap();
              }
            }
            updateSurvivalStrip();
          }

          // Advance deterministic bots
          advanceBotsToElapsed();

          updateHUD();

          if (!mpThirtySpoken && State.timeLeft <= 30 && State.maxTime > 30) {
            mpThirtySpoken = true;
            const isCloseRace = State.config.mode === "party" && lastPartyRosterCount >= 2 && lastPartyTopPts > 0 && lastPartyTopGap <= 6;
            VoiceoverEngine.triggerCue(isCloseRace ? "mp_thirty_close" : "thirty_sec");
          }
          if (State.timeLeft <= 10 && State.timeLeft > 0) {
            VoiceoverEngine.triggerCue("ten_sec");
          }
          if (State.timeLeft > 0 && State.timeLeft <= 10) {
            AudioEngine.tickUrgent(State.timeLeft);
            HapticsEngine.trigger("tick");
          }
          if (State.timeLeft <= 0) {
            endRound();
          }
        }, 1000);
      };
      if (isLive) {
        liveBeginActiveClockFn = beginActiveClock;
      }

      // Synchronized 3-2-1 countdown for Live Party Rooms
      if (isLive && liveOpts.revealAtMs && typeof window.LiveParty !== "undefined") {
        const remMs = liveOpts.revealAtMs - window.LiveParty.getServerNowMs();
        if (remMs > 150) {
          State.inCountdown = true;
          countdownVoiceHandled = true;
          const lbl = document.getElementById("countdownRoomLabel");
          const num = document.getElementById("countdownNumber");
          if (lbl) lbl.textContent = `Room ${liveOpts.roomCode} · Board #${liveOpts.boardNum}`;
          if (cdOv) cdOv.classList.remove("hidden");
          if (remMs >= 1500) {
            VoiceoverEngine.triggerCue(startCueKey);
          }
          let lastCdSec = 0;
          const stepCountdown = () => {
            if (State.screen !== "game" || !State.isLiveRound) return;
            const left = liveOpts.revealAtMs - window.LiveParty.getServerNowMs();
            if (left <= 0) {
              beginActiveClock();
              return;
            }
            const sec = Math.max(1, Math.ceil(left / 1000));
            if (sec !== lastCdSec) {
              lastCdSec = sec;
              if (num) num.textContent = String(sec);
              AudioEngine.countdownTick(sec);
              HapticsEngine.trigger("tick");
            }
            const t = setTimeout(stepCountdown, 120);
            State.hintTimeouts.push(t);
          };
          stepCountdown();
          return;
        }
      }
      beginActiveClock();
    }

    function advanceBotsToElapsed() {
      if (!State.bots.length) return;
      let botUpdated = false;
      State.bots.forEach(bot => {
        while (bot.planned.length && bot.planned[0].t <= State.elapsedSec) {
          const item = bot.planned.shift();
          bot.words.add(item.word);
          botUpdated = true;
        }
      });
      if (botUpdated) renderPartyRoster();
    }

    function computeLiveServerClock() {
      if (!State.liveRevealAtMs || typeof window.LiveParty === "undefined") return false;
      const nowMs = window.LiveParty.getServerNowMs();
      State.elapsedSec = Math.max(0, Math.floor((nowMs - State.liveRevealAtMs) / 1000));
      State.timeLeft = State.liveRoundEndMs > 0
        ? Math.max(0, Math.ceil((State.liveRoundEndMs - nowMs) / 1000))
        : Math.max(0, State.maxTime - State.elapsedSec);
      return true;
    }

    function syncLiveRoundClock() {
      if (State.screen !== "game" || !State.isLiveRound || !State.liveRevealAtMs || typeof window.LiveParty === "undefined") {
        return false;
      }
      const nowMs = window.LiveParty.getServerNowMs();
      if (nowMs < State.liveRevealAtMs) return false;
      if (State.inCountdown && typeof liveBeginActiveClockFn === "function") {
        liveBeginActiveClockFn();
        return true;
      }
      computeLiveServerClock();
      advanceBotsToElapsed();
      updateHUD();
      if (State.timeLeft <= 0) {
        endRound();
      }
      return true;
    }

    function endRound(skipRemoteFinish = false, endedEarly = false) {
      State.roundLocked = true;
      clearSelection();
      clearTimers();
      clearLiveRevealTimers();
      if (mpResultVoiceTimer) { clearTimeout(mpResultVoiceTimer); mpResultVoiceTimer = null; }
      offlineMyReaction = "";
      botReactionsMap.clear();
      liveRoundEndedAt = Date.now();
      lastLiveRevealedTotal = 0;
      liveRevealJustEnteredPodium = false;
      State.inCountdown = false;
      const cdOv = document.getElementById("roundCountdownOverlay");
      if (cdOv) cdOv.classList.add("hidden");
      closeAllModals();
      WakeLockManager.release();

      const isLive = !!(State.isLiveRound && State.config.mode === "party" && typeof LiveRoomController !== "undefined");
      const liveServerEarly = isLive && typeof LiveRoomController.isCurrentRoundEndedEarly === "function"
        ? LiveRoomController.isCurrentRoundEndedEarly() === true
        : false;
      const isEarlyEnd = Boolean((endedEarly && State.timeLeft > 0) || liveServerEarly);
      if (isEarlyEnd && State.config.mode === "party") {
        State.roundOutcome = (!isLive && State.bots.length > 0) ? "forfeit" : "no_contest";
      } else {
        State.roundOutcome = "";
      }

      AudioEngine.roundEnd();
      if (!isEarlyEnd) {
        VoiceoverEngine.triggerCue("times_up");
      }
      HapticsEngine.trigger("roundEnd");

      const isOfflinePartyBots = !isLive && State.config.mode === "party" && State.bots.length > 0;
      const shouldTally = isLive || (isOfflinePartyBots && State.roundOutcome !== "forfeit");
      if (shouldTally) {
        const myBasePts = State.foundWords.reduce((s, item) => s + item.pts, 0);
        liveRevealBasePts = myBasePts;
        liveRevealStage = "tally";
        if (isLive) {
          LiveRoomController.onRoundFinished(State.liveRoundNum, Array.from(State.foundSet), myBasePts, skipRemoteFinish, isEarlyEnd);
        }
        const reduceMotion = prefersReducedMotion();
        liveRevealMinTimer = setTimeout(() => {
          liveRevealMinTimer = null;
          liveRevealMinDone = true;
          if (liveRevealStage === "tally" && (!State.isLiveRound || (typeof LiveRoomController !== "undefined" && !LiveRoomController.isWaitingForSubmissions()))) {
            enterLiveRevealPodium();
          }
        }, reduceMotion ? 0 : LIVE_TALLY_MIN_MS);
        if (isLive) {
          liveRevealCapTimer = setTimeout(() => {
            liveRevealCapTimer = null;
            if (liveRevealStage === "tally") {
              enterLiveRevealPodium();
            }
          }, LIVE_TALLY_CAP_MS);
        }
      } else {
        liveRevealStage = "idle";
        liveRevealBasePts = 0;
      }

      renderScoreboard();
      showScreen("scoreboard");
    }

    // =========================================================================
    // 8. BOARD RENDERING, ROTATION & POINTER/TAP/KEYBOARD INPUT
    // =========================================================================
    let tileNewTimer = null;
    function renderBoard(highlightNewIndices = []) {
      if (tileNewTimer) {
        clearTimeout(tileNewTimer);
        tileNewTimer = null;
      }
      const size = State.activeGridSize;
      const newSet = new Set(highlightNewIndices);
      const warnSet = new Set(State.pendingSwapIndices);
      els.boardGrid.style.gridTemplateColumns = `repeat(${size}, minmax(0, 1fr))`;
      els.boardGrid.dataset.grid = String(size);

      els.boardGrid.innerHTML = State.board.map((letter, idx) => {
        if (!letter) {
          return `<div class="poggle-slot-locked aspect-square" aria-hidden="true"></div>`;
        }
        const display = String(letter).toUpperCase();
        const isQu = display.length > 1;
        const warnCls = warnSet.has(idx) ? "tile-swap-warn" : "";
        return `
        <div data-idx="${idx}" data-qu="${isQu ? "1" : "0"}" class="poggle-tile ${newSet.has(idx) ? "tile-new" : ""} ${warnCls} aspect-square flex items-center justify-center">
          ${display}
        </div>
      `;
      }).join("");

      State.tileEls = new Array(State.board.length).fill(null);
      els.boardGrid.querySelectorAll(".poggle-tile").forEach(el => {
        const i = Number(el.dataset.idx);
        if (!Number.isNaN(i)) State.tileEls[i] = el;
      });
      invalidateBoardGeometry();
      if (highlightNewIndices.length > 0) {
        const newIds = highlightNewIndices.slice();
        boardAnimUntil = Math.max(boardAnimUntil, Date.now() + 500);
        tileNewTimer = setTimeout(() => {
          tileNewTimer = null;
          for (let i = 0; i < newIds.length; i++) {
            const el = State.tileEls[newIds[i]];
            if (el) el.classList.remove("tile-new");
          }
          invalidateBoardGeometry();
        }, 480);
      }
      prevSelectedIndices.clear();
      prevLastIdx = -1;
      prevLiveWord = "";
      prevLivePts = "";
      prevHasPath = null;
      updateSelectionVisuals();
    }

    function rotateBoardClockwise() {
      if (State.screen !== "game" || State.isPaused || State.inCountdown) return;
      const n = State.activeGridSize;
      const next = new Array(n * n);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          next[c * n + (n - 1 - r)] = State.board[r * n + c];
        }
      }
      if (State.pendingSwapIndices.length) {
        State.pendingSwapIndices = State.pendingSwapIndices.map(idx => {
          const r = Math.floor(idx / n), c = idx % n;
          return c * n + (n - 1 - r);
        });
      }
      State.board = next;
      State.solvedWords = solveBoard(State.board, n, State.activeMinLen);
      clearSelection();
      renderBoard();
      State.rotatesThisRound++;
      AudioEngine.boardShuffle();
      HapticsEngine.trigger("select");
    }

    let trailOuterPoly = null;
    let trailInnerPoly = null;
    let trailVisible = false;
    let lastTrailPoints = "";
    let trailRafId = 0;
    const prevSelectedIndices = new Set();
    let prevLastIdx = -1;
    let prevLiveWord = "";
    let prevLivePts = "";
    let prevHasPath = null;
    let lastFeedbackTone = "neutral";
    const FEEDBACK_TONE_CLASSES = ["feedback-neutral", "feedback-good", "feedback-warn", "feedback-bad"];

    function ensureTrailPolylines() {
      if (trailOuterPoly && trailInnerPoly && els.chainSvg.contains(trailOuterPoly)) return;
      const ns = "http://www.w3.org/2000/svg";
      trailOuterPoly = document.createElementNS(ns, "polyline");
      trailOuterPoly.setAttribute("fill", "none");
      trailOuterPoly.setAttribute("stroke", "rgba(56,189,248,0.88)");
      trailOuterPoly.setAttribute("stroke-width", "9");
      trailOuterPoly.setAttribute("stroke-linecap", "round");
      trailOuterPoly.setAttribute("stroke-linejoin", "round");
      trailOuterPoly.style.display = "none";

      trailInnerPoly = document.createElementNS(ns, "polyline");
      trailInnerPoly.setAttribute("fill", "none");
      trailInnerPoly.setAttribute("stroke", "rgba(255,255,255,0.65)");
      trailInnerPoly.setAttribute("stroke-width", "2.5");
      trailInnerPoly.setAttribute("stroke-linecap", "round");
      trailInnerPoly.setAttribute("stroke-linejoin", "round");
      trailInnerPoly.style.display = "none";

      els.chainSvg.appendChild(trailOuterPoly);
      els.chainSvg.appendChild(trailInnerPoly);
      trailVisible = false;
      lastTrailPoints = "";
    }

    function cancelTrailRaf() {
      if (trailRafId) {
        cancelAnimationFrame(trailRafId);
        trailRafId = 0;
      }
    }

    function hideTrailPolylines() {
      if (trailVisible && trailOuterPoly && trailInnerPoly) {
        trailOuterPoly.style.display = "none";
        trailInnerPoly.style.display = "none";
        trailVisible = false;
      }
      lastTrailPoints = "";
    }

    function renderSwipeSvgTrail() {
      const path = State.selectedPath;
      const showRubberBand = State.isSwiping && swipeGeometry && swipePointerRel && path.length >= 1;
      if (path.length < 2 && !showRubberBand) {
        hideTrailPolylines();
        return;
      }
      let pts;
      if (swipeGeometry) {
        pts = [];
        for (let i = 0; i < path.length; i++) {
          const g = swipeGeometry.tiles[path[i]];
          if (g) pts.push(`${g.relX},${g.relY}`);
        }
      } else {
        const wrapRect = els.boardWrap.getBoundingClientRect();
        pts = [];
        for (let i = 0; i < path.length; i++) {
          const el = State.tileEls[path[i]];
          if (!el) continue;
          const r = el.getBoundingClientRect();
          pts.push(`${(r.left - wrapRect.left + r.width / 2).toFixed(1)},${(r.top - wrapRect.top + r.height / 2).toFixed(1)}`);
        }
      }
      if (showRubberBand) pts.push(swipePointerRel);
      if (pts.length < 2) {
        hideTrailPolylines();
        return;
      }
      ensureTrailPolylines();
      const joined = pts.join(" ");
      if (joined !== lastTrailPoints) {
        trailOuterPoly.setAttribute("points", joined);
        trailInnerPoly.setAttribute("points", joined);
        lastTrailPoints = joined;
      }
      if (!trailVisible) {
        trailOuterPoly.style.display = "";
        trailInnerPoly.style.display = "";
        trailVisible = true;
      }
    }

    function updateSelectionVisuals() {
      const path = State.selectedPath;
      const pathSet = path.length ? new Set(path) : null;
      const lastIdx = path.length ? path[path.length - 1] : -1;

      // Remove .selected only from tiles that left the path
      prevSelectedIndices.forEach(idx => {
        if (!pathSet || !pathSet.has(idx)) {
          const tile = State.tileEls[idx];
          if (tile) tile.classList.remove("selected");
          prevSelectedIndices.delete(idx);
        }
      });
      // Add .selected only to newly entered tiles
      if (pathSet) {
        pathSet.forEach(idx => {
          if (!prevSelectedIndices.has(idx)) {
            const tile = State.tileEls[idx];
            if (tile) tile.classList.add("selected");
            prevSelectedIndices.add(idx);
          }
        });
      }
      // Swap .selected-last only when the last tile changed
      if (lastIdx !== prevLastIdx) {
        if (prevLastIdx !== -1) {
          const oldLast = State.tileEls[prevLastIdx];
          if (oldLast) oldLast.classList.remove("selected-last");
        }
        if (lastIdx !== -1) {
          const newLast = State.tileEls[lastIdx];
          if (newLast) newLast.classList.add("selected-last");
        }
        prevLastIdx = lastIdx;
      }

      renderSwipeSvgTrail();

      // Update live word preview only when text/visibility changed
      const word = path.length ? path.map(i => State.board[i]).join("") : "";
      if (word !== prevLiveWord) {
        els.liveWordText.textContent = word;
        prevLiveWord = word;
      }
      const nextPts = word.length >= State.activeMinLen ? `+${basePoints(word)}` : "";
      if (nextPts !== prevLivePts) {
        if (nextPts) {
          els.liveWordPts.textContent = nextPts;
          els.liveWordPts.classList.remove("hidden");
        } else {
          els.liveWordPts.classList.add("hidden");
        }
        prevLivePts = nextPts;
      }

      const hasPath = path.length > 0;
      if (hasPath !== prevHasPath) {
        els.feedbackToast.classList.toggle("hidden", hasPath);
        prevHasPath = hasPath;
      }
    }

    function clearSelection() {
      cancelTrailRaf();
      State.isSwiping = false;
      State.activePointerId = null;
      State.pointerMovedTiles = false;
      swipeGeometry = null;
      swipePointerRel = null;
      State.selectedPath = [];
      State.typedBuffer = "";
      updateSelectionVisuals();
    }

    function setFeedback(msg, tone = "neutral") {
      els.feedbackToast.textContent = msg;
      const safeTone = (tone === "good" || tone === "warn" || tone === "bad") ? tone : "neutral";
      if (safeTone !== lastFeedbackTone) {
        els.feedbackToast.classList.remove(...FEEDBACK_TONE_CLASSES);
        els.feedbackToast.classList.add(`feedback-${safeTone}`);
        lastFeedbackTone = safeTone;
      }
    }

    const ALL_FLASH_CLASSES = ["valid-expand", "valid-flash", "dup-expand", "dup-flash", "invalid-expand", "invalid-flash"];
    function flashTiles(indices, kind, colorDelayMs, totalMs) {
      const expandCls = `${kind}-expand`;
      const flashCls = `${kind}-flash`;
      const targets = [];
      for (let i = 0; i < indices.length; i++) {
        const tile = State.tileEls[indices[i]];
        if (!tile) continue;
        clearTimeout(tile._flashT1);
        clearTimeout(tile._flashT2);
        tile.classList.remove(...ALL_FLASH_CLASSES, "tile-new");
        targets.push(tile);
      }
      if (!targets.length) return;
      // Single batched reflow for all submitted tiles
      void els.boardGrid.offsetWidth;
      for (let i = 0; i < targets.length; i++) {
        const tile = targets[i];
        tile.classList.add(expandCls);
        tile._flashT1 = setTimeout(() => tile.classList.add(flashCls), colorDelayMs);
        tile._flashT2 = setTimeout(() => tile.classList.remove(expandCls, flashCls), totalMs);
      }
    }

    function submitCurrentWord() {
      if (State.selectedPath.length === 0) return;
      if (State.screen !== "game" || State.roundLocked || State.isPaused || State.inCountdown) {
        clearSelection();
        return;
      }
      const word = State.selectedPath.map(i => State.board[i]).join("").toLowerCase();
      const usedPath = State.selectedPath.slice();
      clearSelection();

      if (word.length < State.activeMinLen) {
        AudioEngine.wordInvalid();
        HapticsEngine.trigger("invalid");
        setFeedback(`Too short (min ${State.activeMinLen} letters)`, "bad");
        return;
      }

      if (State.foundSet.has(word)) {
        State.dupesThisRound++;
        AudioEngine.wordDuplicate();
        flashTiles(usedPath, "dup", 70, 340);
        setFeedback(`"${word.toUpperCase()}" already found`, "warn");
        return;
      }

      if (!Dictionary.isReady() || !Dictionary.has(word)) {
        State.invalidsThisRound++;
        State.invalidLockUntil = Date.now() + 150;
        AudioEngine.wordInvalid();
        HapticsEngine.trigger("invalid");
        flashTiles(usedPath, "invalid", 40, 190);
        els.boardWrap.classList.remove("board-shake");
        void els.boardWrap.offsetWidth;
        els.boardWrap.classList.add("board-shake");
        boardAnimUntil = Date.now() + 360;
        setFeedback(`"${word.toUpperCase()}" not in word bank`, "bad");
        return;
      }

      // Valid word!
      const pts = basePoints(word);
      State.foundSet.add(word);
      State.foundWords.unshift({ word, pts });
      if (State.isLiveRound && State.timeLeft > 5 && typeof LiveRoomController !== "undefined") {
        const liveTotal = State.foundWords.reduce((s, item) => s + item.pts, 0);
        LiveRoomController.onValidWord(State.liveRoundNum, liveTotal, State.foundWords.length);
      }

      flashTiles(usedPath, "valid", 85, 400);

      // Survival mode decaying time boost calibrated to difficulty
      let boostText = "";
      if (State.config.mode === "survival") {
        const tier = getSurvivalTier();
        const boost = computeSurvivalWordBoost(word);
        const boostLabel = Number.isInteger(boost) ? `${boost}` : boost.toFixed(1);
        State.timeLeft = Math.min(tier.maxClock, State.timeLeft + boost);
        State.maxTime = Math.max(State.maxTime, State.timeLeft);
        boostText = ` · +${boostLabel}s!`;
        els.hudTimeBoost.textContent = `+${boostLabel}s`;
        els.hudTimeBoost.classList.remove("hidden");
        if (boostTimer) clearTimeout(boostTimer);
        boostTimer = setTimeout(() => { els.hudTimeBoost.classList.add("hidden"); boostTimer = null; }, 900);
      }

      const nowMs = Date.now();
      // Strict 0.75s rapid-streak window (matches AudioEngine combo escalation)
      if (State.lastValidWordAt > 0 && (nowMs - State.lastValidWordAt) <= 750) {
        State.audioStreak++;
      } else {
        State.audioStreak = 1;
      }
      State.lastValidWordAt = nowMs;
      if (State.audioStreak > State.maxStreakThisRound) State.maxStreakThisRound = State.audioStreak;

      AudioEngine.wordValid(word.length);
      VoiceoverEngine.onWordFound(word, State.audioStreak);
      HapticsEngine.trigger(word.length >= 6 ? "validBig" : "valid");
      const streakTag = State.audioStreak >= 3 ? ` · 🔥 ${State.audioStreak}×` : "";
      setFeedback(`+${pts} pt${pts > 1 ? "s" : ""} · ${word.toUpperCase()}${boostText}${streakTag}`, "good");

      renderPartyRoster();
      updateHUD();
    }

    // Pointer Swipe & Tap Handling
    let boardAnimUntil = 0;
    let cachedBoardGeometry = null;
    let swipeGeometry = null;
    let swipePointerRel = null;
    function invalidateBoardGeometry() {
      cachedBoardGeometry = null;
    }
    window.addEventListener("resize", invalidateBoardGeometry, { passive: true });
    window.addEventListener("orientationchange", invalidateBoardGeometry, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", invalidateBoardGeometry, { passive: true });
    }
    function captureSwipeGeometry() {
      const animating = Date.now() < boardAnimUntil;
      if (!animating && cachedBoardGeometry && cachedBoardGeometry.tiles.length === State.tileEls.length) {
        swipeGeometry = cachedBoardGeometry;
        return;
      }
      const wrapRect = els.boardWrap.getBoundingClientRect();
      const tiles = State.tileEls.map((el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          width: r.width, height: r.height,
          cx: r.left + r.width / 2, cy: r.top + r.height / 2,
          relX: (r.left - wrapRect.left + r.width / 2).toFixed(1),
          relY: (r.top - wrapRect.top + r.height / 2).toFixed(1)
        };
      });
      const geom = { wrapRect, tiles };
      if (!animating) cachedBoardGeometry = geom;
      swipeGeometry = geom;
    }

    function tileFromPoint(clientX, clientY, requireInnerHit = false, prevIdx = -1) {
      // Best-practice Word-grid/Strands Uniform Inscribed-Circle Hit-Testing:
      // Every neighbor tile uses a symmetric circular core (R = 0.41w) so orthogonal moves snap cleanly
      // while leaving wide diagonal corridors between corners so diagonal swipes never hijack onto orthogonal tiles.
      if (swipeGeometry) {
        const tiles = swipeGeometry.tiles;
        if (!requireInnerHit || prevIdx === -1) {
          for (let idx = 0; idx < tiles.length; idx++) {
            const r = tiles[idx];
            if (!r || !State.board[idx]) continue;
            if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
              return idx;
            }
          }
          return -1;
        }

        const size = State.activeGridSize;
        const pr = Math.floor(prevIdx / size), pc = prevIdx % size;
        const backIdx = State.selectedPath.length >= 2 ? State.selectedPath[State.selectedPath.length - 2] : -1;
        let bestIdx = -1;
        let bestDist = Infinity;

        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = pr + dr, nc = pc + dc;
            if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
            const idx = nr * size + nc;
            const r = tiles[idx];
            if (!r || !State.board[idx]) continue;
            const radius = r.width * (idx === backIdx ? 0.37 : 0.41);
            const dist = Math.hypot(clientX - r.cx, clientY - r.cy);
            if (dist <= radius && dist < bestDist) {
              bestDist = dist;
              bestIdx = idx;
            }
          }
        }
        return bestIdx;
      }

      const el = document.elementFromPoint(clientX, clientY);
      if (!el) return -1;
      const tile = el.closest(".poggle-tile");
      if (!tile || !els.boardGrid.contains(tile)) return -1;
      const idx = Number(tile.dataset.idx);
      return State.board[idx] ? idx : -1;
    }

    function triggerSwipeStepHaptic(path, fallbackKind) {
      const w = path.map(i => State.board[i]).join("").toLowerCase();
      if (w.length >= State.activeMinLen && State.foundSet.has(w)) {
        return;
      }
      if (w.length >= State.activeMinLen && Dictionary.isReady() && Dictionary.has(w)) {
        HapticsEngine.trigger("realWordPreview");
      } else {
        HapticsEngine.trigger(fallbackKind);
      }
    }

    function handleSwipeSample(clientX, clientY) {
      const path = State.selectedPath;
      const last = path[path.length - 1];
      if (swipeGeometry) {
        const w = swipeGeometry.wrapRect;
        swipePointerRel = `${(clientX - w.left).toFixed(1)},${(clientY - w.top).toFixed(1)}`;
      }
      const idx = tileFromPoint(clientX, clientY, true, last);
      if (idx === -1 || idx === last) return false;

      // Backtrack
      if (path.length >= 2 && idx === path[path.length - 2]) {
        path.pop();
        State.pointerMovedTiles = true;
        AudioEngine.tileBacktrack();
        triggerSwipeStepHaptic(path, "backtrack");
        updateSelectionVisuals();
        return true;
      }

      if (!path.includes(idx) && isAdjacent(last, idx, State.activeGridSize)) {
        path.push(idx);
        State.pointerMovedTiles = true;
        AudioEngine.tileSelect(path.length - 1);
        triggerSwipeStepHaptic(path, "select");
        updateSelectionVisuals();
        return true;
      }
      return false;
    }

    els.boardGrid.addEventListener("pointerdown", (e) => {
      if (State.isSwiping || State.screen !== "game" || State.isPaused || State.inCountdown || Date.now() < State.invalidLockUntil) return;
      captureSwipeGeometry();
      const idx = tileFromPoint(e.clientX, e.clientY, false, -1);
      if (idx === -1) {
        swipeGeometry = null;
        swipePointerRel = null;
        return;
      }
      e.preventDefault();

      // Always start a fresh swipe — never hold or stick tiles from a prior tap
      State.isSwiping = true;
      State.activePointerId = e.pointerId;
      State.pointerMovedTiles = false;
      State.typedBuffer = "";
      State.selectedPath = [idx];
      swipePointerRel = `${(e.clientX - swipeGeometry.wrapRect.left).toFixed(1)},${(e.clientY - swipeGeometry.wrapRect.top).toFixed(1)}`;
      AudioEngine.tileSelect(0);
      HapticsEngine.trigger("select");
      updateSelectionVisuals();
    });

    window.addEventListener("pointermove", (e) => {
      if (!State.isSwiping || State.screen !== "game" || (State.activePointerId !== null && e.pointerId !== State.activePointerId)) return;
      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : null;
      let changed = false;
      if (events && events.length > 0) {
        for (let i = 0; i < events.length; i++) {
          if (handleSwipeSample(events[i].clientX, events[i].clientY)) changed = true;
        }
      } else {
        changed = handleSwipeSample(e.clientX, e.clientY);
      }
      // Update live fingertip rubber-band line via rAF so high-frequency pointermove never thrashes the DOM
      if (!changed && swipeGeometry && swipePointerRel && State.selectedPath.length >= 1) {
        if (!trailRafId) {
          trailRafId = requestAnimationFrame(() => {
            trailRafId = 0;
            if (State.isSwiping && swipeGeometry && swipePointerRel && State.selectedPath.length >= 1) {
              renderSwipeSvgTrail();
            }
          });
        }
      }
    });

    function finishSwipeGesture(e) {
      if (!State.isSwiping) return;
      if (e && State.activePointerId !== null && e.pointerId !== State.activePointerId) return;
      if (State.screen !== "game" || State.roundLocked || State.isPaused || State.inCountdown) {
        clearSelection();
        return;
      }
      cancelTrailRaf();
      State.isSwiping = false;
      State.activePointerId = null;
      swipeGeometry = null;
      swipePointerRel = null;
      if (State.pointerMovedTiles && State.selectedPath.length >= 2) {
        submitCurrentWord();
      } else {
        // Release immediately on single tap — never leave a tile stuck/held
        clearSelection();
      }
    }

    window.addEventListener("pointerup", finishSwipeGesture);
    window.addEventListener("pointercancel", finishSwipeGesture);

    // Keyboard Support (type to find path on board)
    function findPathForPrefix(prefix, maxSteps = 0) {
      const target = prefix.toLowerCase();
      if (!target) return [];
      const size = State.activeGridSize;
      const visited = new Uint8Array(size * size);
      let steps = 0;

      function dfs(idx, pos, path) {
        if (maxSteps > 0 && ++steps > maxSteps) return null;
        if (!State.board[idx]) return null;
        const tileText = State.board[idx].toLowerCase();
        if (!target.startsWith(tileText, pos)) return null;
        const nextPos = pos + tileText.length;
        path.push(idx);
        if (nextPos === target.length) return path;
        visited[idx] = 1;
        const r = Math.floor(idx / size), c = idx % size;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
              const nIdx = nr * size + nc;
              if (!visited[nIdx]) {
                const res = dfs(nIdx, nextPos, path);
                if (res) return res;
                if (maxSteps > 0 && steps > maxSteps) {
                  visited[idx] = 0;
                  path.pop();
                  return null;
                }
              }
            }
          }
        }
        visited[idx] = 0;
        path.pop();
        return null;
      }

      for (let i = 0; i < size * size; i++) {
        if (maxSteps > 0 && steps > maxSteps) break;
        const res = dfs(i, 0, []);
        if (res) return res;
      }
      return null;
    }

    window.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
      const isTextInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);

      // Block accidental browser Back/Forward everywhere outside text inputs; only block Arrow keys during gameplay
      if (!isTextInput) {
        if (
          e.key === "BrowserBack" || e.key === "BrowserForward" ||
          ((e.altKey || e.metaKey) && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "[" || e.key === "]"))
        ) {
          e.preventDefault();
          return;
        }
        if (State.screen === "game" && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          return;
        }
        if (e.key === "Backspace" && (State.screen !== "game" || State.isPaused || isAnyModalOpen())) {
          e.preventDefault();
          return;
        }
      }

      if (isAnyModalOpen()) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeTopmostModal();
        }
        return;
      }
      if (isTextInput) return;
      if (State.screen !== "game" || State.isPaused || State.inCountdown) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (State.typedBuffer.length >= State.activeMinLen) State.usedKeyboardThisRound = true;
        submitCurrentWord();
      } else if (e.key === "Escape") {
        clearSelection();
      } else if (e.key === " ") {
        e.preventDefault();
        rotateBoardClockwise();

      } else if (e.key === "Backspace") {
        e.preventDefault();
        if (State.typedBuffer.length > 0) {
          State.typedBuffer = State.typedBuffer.slice(0, -1);
          const path = findPathForPrefix(State.typedBuffer);
          State.selectedPath = path || [];
          AudioEngine.tileBacktrack();
          updateSelectionVisuals();
        } else if (State.selectedPath.length > 0) {
          State.selectedPath.pop();
          AudioEngine.tileBacktrack();
          updateSelectionVisuals();
        }
      } else if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (Date.now() < State.invalidLockUntil) return;
        const candidate = State.typedBuffer + e.key.toLowerCase();
        const path = findPathForPrefix(candidate);
        if (path) {
          State.typedBuffer = candidate;
          State.selectedPath = path;
          AudioEngine.tileSelect(path.length - 1);
          HapticsEngine.trigger("select");
          updateSelectionVisuals();
        } else if (e.key.toLowerCase() === "q") {
          const quPath = findPathForPrefix(candidate + "u");
          if (quPath) {
            State.typedBuffer = candidate + "u";
            State.selectedPath = quPath;
            AudioEngine.tileSelect(quPath.length - 1);
            updateSelectionVisuals();
          }
        }
      }
    });

    // =========================================================================
    // 9. HINT ANIMATOR (LIGHTBULB)
    // =========================================================================
    function showHint() {
      if (State.screen !== "game" || State.isPaused || State.inCountdown) return;
      State.hintTimeouts.forEach(t => clearTimeout(t));
      State.hintTimeouts = [];

      const unfound = [];
      for (const [w, path] of State.solvedWords.entries()) {
        if (!State.foundSet.has(w)) unfound.push({ w, path });
      }
      if (!unfound.length) {
        setFeedback("You found every single word on this board!", "good");
        return;
      }

      // Prefer a 4-6 letter word if available
      const nice = unfound.filter(x => x.w.length >= 4 && x.w.length <= 6);
      const pick = (nice.length ? nice : unfound)[Math.floor(Math.random() * (nice.length ? nice.length : unfound.length))];

      State.hintsThisRound++;
      AudioEngine.hintPing();
      HapticsEngine.trigger("select");
      setFeedback(`Hint: ${pick.w.length}-letter word starting with "${State.board[pick.path[0]].toUpperCase()}"`, "warn");

      // Clear any previous hint glow
      els.boardGrid.querySelectorAll(".poggle-tile").forEach(t => t.classList.remove("hint-glow"));

      pick.path.forEach((tileIdx, step) => {
        const t = setTimeout(() => {
          const el = els.boardGrid.querySelector(`[data-idx="${tileIdx}"]`);
          if (el) el.classList.add("hint-glow");
        }, step * 210);
        State.hintTimeouts.push(t);
      });

      const clearT = setTimeout(() => {
        els.boardGrid.querySelectorAll(".poggle-tile").forEach(t => t.classList.remove("hint-glow"));
      }, pick.path.length * 210 + 950);
      State.hintTimeouts.push(clearT);
    }

    // =========================================================================
    // 10. HUD, WORD BANK & PARTY ROSTER RENDERING
    // =========================================================================
    let lastHudSec = -1;
    let lastHudRatio = "";
    let lastHudTier = "";
    const HUD_TIMER_CLASSES = ["hud-timer-normal", "hud-timer-warn", "hud-timer-urgent"];

    function syncSoloHudStats() {
      const showSolo = !!els.partyFeedCard && els.partyFeedCard.classList.contains("hidden");
      if (els.soloHudScore) {
        els.soloHudScore.classList.toggle("hidden", !showSolo);
        if (showSolo) {
          const pts = State.foundWords.reduce((s, item) => s + item.pts, 0);
          els.soloHudScore.textContent = `${pts} ${pts === 1 ? "pt" : "pts"}`;
        }
      }
      if (els.soloHudWords) {
        els.soloHudWords.classList.toggle("hidden", !showSolo);
        if (showSolo) {
          const wc = State.foundSet.size;
          els.soloHudWords.textContent = `${wc} ${wc === 1 ? "word" : "words"}`;
        }
      }
    }

    function updateHUD() {
      const displaySec = State.timeLeft > 0 ? Math.ceil(State.timeLeft) : 0;
      if (displaySec !== lastHudSec) {
        els.hudTimer.textContent = formatTime(displaySec);
        lastHudSec = displaySec;
      }
      const ratio = Math.max(0, Math.min(1, State.timeLeft / Math.max(1, State.maxTime)));
      const ratioStr = ratio.toFixed(4);
      if (ratioStr !== lastHudRatio) {
        els.timerBar.style.transform = `scaleX(${ratioStr})`;
        lastHudRatio = ratioStr;
      }

      const tier = displaySec <= 10 ? "urgent" : displaySec <= 20 ? "warn" : "normal";
      if (tier !== lastHudTier) {
        els.timerBox.classList.toggle("timer-urgent", tier === "urgent");
        els.hudTimer.classList.remove(...HUD_TIMER_CLASSES);
        els.hudTimer.classList.add(`hud-timer-${tier}`);
        lastHudTier = tier;
      }
      syncSoloHudStats();
    }

    function renderPartyRoster() {
      const liveHumanPlayers = (State.isLiveRound && typeof LiveRoomController !== "undefined")
        ? LiveRoomController.getLiveRosterEntries()
        : [];
      if (State.config.mode !== "party" || (State.bots.length === 0 && liveHumanPlayers.length === 0)) {
        lastPartyRosterCount = 0;
        lastPartyTopPts = 0;
        lastPartyTopGap = 999;
        els.partyFeedCard.classList.add("hidden");
        syncSoloHudStats();
        return;
      }
      els.partyFeedCard.classList.remove("hidden");
      syncSoloHudStats();

      const computeBotPts = (bot) => {
        let pts = 0;
        bot.words.forEach(w => { pts += basePoints(w); });
        return pts;
      };
      const botEntries = State.bots.map(bot => ({ id: bot.id, name: bot.name, avatar: bot.avatar, pts: computeBotPts(bot), isYou: false }));
      const youPts = State.foundWords.reduce((s, item) => s + item.pts, 0);
      const entries = liveHumanPlayers.length
        ? [...liveHumanPlayers.map(p => ({ ...p, id: p.uid, pts: p.isYou ? youPts : p.pts })), ...botEntries]
        : [{ id: "local_you", name: AvatarStore.getNickname(), avatar: "🎮", pts: youPts, isYou: true }, ...botEntries];
      entries.sort((a, b) => b.pts - a.pts || (b.isYou ? 1 : 0) - (a.isYou ? 1 : 0));
      const topPts = entries.length ? entries[0].pts : 0;
      lastPartyRosterCount = entries.length;
      lastPartyTopPts = topPts;
      lastPartyTopGap = entries.length >= 2 ? (entries[0].pts - entries[1].pts) : 999;
      if (State.screen === "game" && !State.inCountdown && !State.isPaused && entries.length >= 2 && State.elapsedSec >= 12 && State.timeLeft > 12 && lastPartyTopPts >= 6) {
        let bestOtherPts = -1;
        for (const p of entries) {
          if (!p.isYou && p.pts > bestOtherPts) bestOtherPts = p.pts;
        }
        if (bestOtherPts >= 0) {
          const isStrictlyLeading = youPts > bestOtherPts;
          const isStrictlyTrailing = bestOtherPts > youPts;
          if (!mpLeadInitialized) {
            mpLeadInitialized = true;
            mpWasLeading = isStrictlyLeading;
            mpLeadEverTrailing = isStrictlyTrailing;
          } else if (isStrictlyLeading && !mpWasLeading && mpLeadEverTrailing) {
            mpWasLeading = true;
            VoiceoverEngine.triggerCue("mp_take_lead");
          } else if (isStrictlyTrailing && mpWasLeading) {
            mpWasLeading = false;
            mpLeadEverTrailing = true;
            VoiceoverEngine.triggerCue("mp_lost_lead");
          } else {
            if (isStrictlyTrailing) mpLeadEverTrailing = true;
            if (isStrictlyLeading) mpWasLeading = true;
          }
        }
      }
      els.partyRoster.className = entries.length > 4
        ? "party-roster-scroll no-scrollbar w-full"
        : "grid grid-flow-col auto-cols-fr gap-1.5 w-full";

      els.partyRoster.innerHTML = entries.map((p, idx) => {
        const crown = idx === 0 && topPts > 0 ? "👑" : "";
        const stars = (State.isLiveRound && typeof LiveRoomController !== "undefined" && p.id)
          ? LiveRoomController.getStars(p.id)
          : 0;
        const starHtml = stars > 0 ? `<span class="shrink-0 text-[10px] font-black text-[#ffe600]">★${stars}</span>` : "";
        const pillCls = p.isYou ? "hud-roster-pill is-you" : "hud-roster-pill";
        return `
          <div class="flex min-w-0 items-center justify-between gap-1 rounded-full ${pillCls} px-2 py-1 text-[11px] font-extrabold shadow-sm">
            <span class="flex min-w-0 items-center gap-1 truncate">
              <span class="shrink-0">${crown || p.avatar}</span>
              <span class="truncate">${escapeHtml(p.name)}</span>
              ${starHtml}
            </span>
            <span class="shrink-0 tabular-nums font-black ${p.isYou ? "text-[#32f58c]" : "text-[#ffe600]"}">${p.pts}</span>
          </div>
        `;
      }).join("");
    }

    function pickMultiplayerResultCue(players, youObj, isLiveRound, liveWinStreak) {
      if (!Array.isArray(players) || players.length < 2 || !youObj) return "";
      const topTotal = Number(players[0].total) || 0;
      if (topTotal <= 0) return "";
      const yourTotal = Number(youObj.total) || 0;
      const topTiedCount = players.filter(p => (Number(p.total) || 0) === topTotal).length;
      if (yourTotal === topTotal && topTiedCount >= 2) return "mp_tie";
      const yourRank = players.findIndex(p => p === youObj || p.isYou) + 1;
      const sumBase = (p) => ((p && Array.isArray(p.scored)) ? p.scored.reduce((s, item) => s + (Number(item.base) || 0), 0) : 0);
      if (yourRank === 1 && topTiedCount === 1) {
        if (isLiveRound && liveWinStreak >= 2) return "mp_win_streak";
        const winMargin = topTotal - (Number(players[1].total) || 0);
        if (winMargin >= 1 && winMargin <= 3) return "mp_win_close";
        if ((Number(youObj.uniqueCount) || 0) >= 1 && sumBase(youObj) <= sumBase(players[1])) return "mp_win_uniques";
        return "mp_win";
      }
      if (yourRank === 2) {
        const deficit = topTotal - yourTotal;
        if (deficit >= 1 && deficit <= 3) return "mp_close_second";
      }
      return "";
    }

    // DailyStore, HistoryStore, AchievementsStore, escapeHtml & formatTime extracted to storage.js

    // Scoreboard, 2-stage tally, reactions, confetti celebration, and mini-board extracted to scoreboard.js
    let mpLeadInitialized = false;
    let mpWasLeading = false;
    let mpLeadEverTrailing = false;
    let mpThirtySpoken = false;
    let lastPartyRosterCount = 0;
    let lastPartyTopPts = 0;
    let lastPartyTopGap = 999;
    let boostTimer = null;

    // =========================================================================
    // 12. EVENT LISTENERS & INITIALIZATION
    // =========================================================================
    function bindSegmentGroup(groupId, attr, onSelect) {
      const group = document.getElementById(groupId);
      if (!group) return;
      group.querySelectorAll("button").forEach(btn => {
        btn.addEventListener("click", () => {
          group.querySelectorAll("button").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          AudioEngine.tileSelect(2);
          HapticsEngine.trigger("select");
          onSelect(btn.dataset[attr]);
        });
      });
    }

    function setSegmentActive(groupId, attr, value) {
      const group = document.getElementById(groupId);
      if (!group) return;
      const target = String(value);
      group.querySelectorAll("button").forEach(b => {
        b.classList.toggle("active", b.dataset[attr] === target);
      });
    }

    function renderSurvivalLobbySummary() {
      const descEl = document.getElementById("survivalTierDesc");
      if (!descEl) return;
      const skill = State.config.survivalSkill;
      if (skill === "casual") {
        descEl.textContent = "Easy · Gentle drain · 3 tiles swap · 60s max clock";
      } else if (skill === "pro") {
        descEl.textContent = "Hard · Fast drain · 4 tiles swap · 60s max clock";
      } else {
        descEl.textContent = "Med · Balanced drain · 3 tiles swap · 60s max clock";
      }
    }

    function syncLobbyModeVisibility() {
      const isParty = State.config.mode === "party";
      const isSurvival = State.config.mode === "survival";
      const isDaily = State.config.mode === "daily";
      const inLiveRoom = typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom();
      const modeWrap = document.getElementById("modeGroupWrap");
      if (modeWrap) modeWrap.classList.toggle("hidden", inLiveRoom);
      const middleSlot = document.getElementById("lobbyMiddleSlot");
      if (middleSlot) {
        middleSlot.classList.toggle("mode-party", isParty && !inLiveRoom);
        middleSlot.classList.toggle("mode-live-room", inLiveRoom);
      }
      const lobbyLiveBtn = document.getElementById("btnLobbyLivePlay");
      if (lobbyLiveBtn) lobbyLiveBtn.classList.toggle("hidden", !isParty || inLiveRoom);
      if (els.timerSection) els.timerSection.classList.toggle("hidden", !isParty && !inLiveRoom);
      if (els.partyPlayersSection) els.partyPlayersSection.classList.toggle("hidden", !isParty || inLiveRoom);
      const survDiffEl = document.getElementById("survivalDiffSection");
      if (survDiffEl) survDiffEl.classList.toggle("hidden", !isSurvival || inLiveRoom);
      const survPanel = document.getElementById("survivalSummaryPanel");
      if (survPanel) survPanel.classList.toggle("hidden", !isSurvival || inLiveRoom);
      if (els.botSkillWrap) {
        els.botSkillWrap.classList.toggle("opacity-40", State.config.playerCount === 1);
        els.botSkillWrap.classList.toggle("pointer-events-none", State.config.playerCount === 1);
      }
      const gridMinEl = document.getElementById("gridMinLenSection");
      if (gridMinEl) gridMinEl.classList.toggle("hidden", isDaily && !inLiveRoom);
      const gridColEl = document.getElementById("gridPickerCol");
      if (gridColEl) gridColEl.classList.toggle("hidden", isSurvival && !inLiveRoom);
      const minLenColEl = document.getElementById("minLenPickerCol");
      if (minLenColEl) minLenColEl.classList.toggle("col-span-2", isSurvival && !inLiveRoom);
      const dailyPanel = document.getElementById("dailySummaryPanel");
      if (dailyPanel) dailyPanel.classList.toggle("hidden", !isDaily || inLiveRoom);
      if (inLiveRoom) {
        const dailyDot = document.getElementById("dailyUnplayedDot");
        if (dailyDot) dailyDot.classList.add("hidden");
      }
      const startBtn = document.getElementById("btnStartGame");
      if (startBtn && !isDaily && !inLiveRoom) {
        startBtn.textContent = isSurvival ? "START SURVIVAL" : "START ROUND";
        startBtn.disabled = false;
      }
    }

    function applyLobbyConfig(cfg = {}) {
      if (cfg.mode === "party" || cfg.mode === "survival" || cfg.mode === "daily") {
        State.config.mode = cfg.mode;
      }
      if ([4, 5, 6].includes(Number(cfg.gridSize))) State.config.gridSize = Number(cfg.gridSize);
      if ([3, 4, 5].includes(Number(cfg.minLen))) State.config.minLen = Number(cfg.minLen);
      if ([30, 60, 90, 120, 180].includes(Number(cfg.timerSec))) State.config.timerSec = Number(cfg.timerSec);
      if ([1, 2, 3, 4].includes(Number(cfg.playerCount))) State.config.playerCount = Number(cfg.playerCount);
      if (cfg.botSkill === "casual" || cfg.botSkill === "sharp" || cfg.botSkill === "pro") {
        State.config.botSkill = cfg.botSkill;
      }
      if (cfg.survivalSkill === "casual" || cfg.survivalSkill === "sharp" || cfg.survivalSkill === "pro") {
        State.config.survivalSkill = cfg.survivalSkill;
      }

      setSegmentActive("modeGroup", "mode", State.config.mode);
      setSegmentActive("gridGroup", "grid", State.config.gridSize);
      setSegmentActive("minLenGroup", "minlen", State.config.minLen);
      setSegmentActive("timerGroup", "time", State.config.timerSec);
      setSegmentActive("playerCountGroup", "players", State.config.playerCount);
      setSegmentActive("botSkillGroup", "skill", State.config.botSkill);
      setSegmentActive("survivalDiffGroup", "survSkill", State.config.survivalSkill);

      const isSurvival = State.config.mode === "survival";
      const isDaily = State.config.mode === "daily";
      syncLobbyModeVisibility();
      if (isSurvival) {
        renderSurvivalLobbySummary();
        if (typeof HistoryStore !== "undefined" && typeof HistoryStore.renderLobbyStrip === "function") {
          HistoryStore.renderLobbyStrip();
        }
      }
      if (isDaily) {
        DailyStore.renderLobbyBadge();
        const completedToday = typeof getTodayDateKey === "function" && !!DailyStore.getDayRecord(getTodayDateKey());
        if (completedToday && typeof DailyLeaderboardUI !== "undefined") {
          if (typeof DailyLeaderboardUI.prefetchToday === "function") DailyLeaderboardUI.prefetchToday();
          if (typeof DailyLeaderboardUI.syncPast7Ranks === "function") DailyLeaderboardUI.syncPast7Ranks();
        }
      }
      if (typeof LiveRoomController !== "undefined") LiveRoomController.renderUI();
    }

    bindSegmentGroup("modeGroup", "mode", (val) => {
      if (typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) return;
      applyLobbyConfig({ mode: val });
    });

    function handleLobbyRuleChange(key, patchKey, val) {
      const next = Number(val);
      if (typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        if (!LiveRoomController.isHost()) return;
        const r = window.LiveParty && window.LiveParty.getState().room;
        if (r && r.status !== "lobby") return;
        State.config[key] = next;
        LiveRoomController.pushHostSettings({ [patchKey]: next });
        return;
      }
      State.config[key] = next;
    }

    bindSegmentGroup("gridGroup", "grid", (val) => handleLobbyRuleChange("gridSize", "gridSize", val));
    bindSegmentGroup("minLenGroup", "minlen", (val) => handleLobbyRuleChange("minLen", "minLen", val));
    bindSegmentGroup("timerGroup", "time", (val) => handleLobbyRuleChange("timerSec", "timerSec", val));

    bindSegmentGroup("playerCountGroup", "players", (val) => {
      State.config.playerCount = Number(val);
      els.botSkillWrap.classList.toggle("opacity-40", State.config.playerCount === 1);
      els.botSkillWrap.classList.toggle("pointer-events-none", State.config.playerCount === 1);
    });

    bindSegmentGroup("botSkillGroup", "skill", (val) => {
      State.config.botSkill = val;
    });

    bindSegmentGroup("survivalDiffGroup", "survSkill", (val) => {
      State.config.survivalSkill = val;
      renderSurvivalLobbySummary();
    });

    document.getElementById("btnStartGame").addEventListener("click", () => {
      if (typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        LiveRoomController.hostStartRound(false);
        return;
      }
      startRound(false);
    });
    document.getElementById("btnPlayAgain").addEventListener("click", () => {
      if (typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        LiveRoomController.hostStartRound(false);
        return;
      }
      startRound(false);
    });

    const initSuggestionBox = (() => {
      const SUGGESTION_MAX_CHARS = 150;
      const SUGGESTION_COOLDOWN_MS = 15000;
      const input = document.getElementById("suggestionInput");
      const counter = document.getElementById("suggestionCharCount");
      const statusEl = document.getElementById("suggestionStatus");
      const sendBtn = document.getElementById("btnSendSuggestion");
      let sending = false;
      let lastSentAt = 0;

      function setStatus(msg, cls = "text-slate-300") {
        if (!statusEl) return;
        statusEl.textContent = msg;
        statusEl.className = `text-[11px] font-bold truncate min-w-0 ${cls}`;
      }

      function syncUi() {
        if (!input || !counter || !sendBtn) return;
        if (input.value.length > SUGGESTION_MAX_CHARS) {
          input.value = input.value.slice(0, SUGGESTION_MAX_CHARS);
        }
        const len = input.value.length;
        counter.textContent = `${len} / ${SUGGESTION_MAX_CHARS}`;
        counter.classList.toggle("suggestion-counter-warn", len >= 120 && len < SUGGESTION_MAX_CHARS);
        counter.classList.toggle("suggestion-counter-max", len >= SUGGESTION_MAX_CHARS);
        sendBtn.disabled = sending || input.value.trim().length < 1;
      }

      if (input) {
        input.addEventListener("input", () => {
          if (statusEl && statusEl.textContent && !sending) setStatus("");
          syncUi();
        });
      }
      if (sendBtn && input) {
        sendBtn.addEventListener("click", async () => {
          if (sending) return;
          const clean = input.value.trim();
          if (!clean) {
            syncUi();
            return;
          }
          if (lastSentAt > 0 && Date.now() - lastSentAt < SUGGESTION_COOLDOWN_MS) {
            setStatus("Please wait a few seconds before sending another.", "text-[#ffe600]");
            return;
          }
          if (!window.LiveParty || typeof window.LiveParty.submitSuggestion !== "function") {
            setStatus("Still connecting — try again in a moment.", "text-rose-300");
            return;
          }
          sending = true;
          input.disabled = true;
          sendBtn.disabled = true;
          sendBtn.innerHTML = '<span class="inline-flex items-center justify-center gap-1.5"><span class="btn-spinner" aria-hidden="true"></span><span>Sending…</span></span>';
          setStatus("");
          try {
            const name = (typeof AvatarStore !== "undefined" && typeof AvatarStore.getNickname === "function")
              ? AvatarStore.getNickname()
              : "You";
            const res = await window.LiveParty.submitSuggestion({
              text: clean,
              name,
              appVersion: typeof APP_VERSION === "string" ? APP_VERSION : "v0"
            });
            if (res && res.ok) {
              input.value = "";
              lastSentAt = Date.now();
              if (typeof AudioEngine !== "undefined") AudioEngine.wordValid(4);
              if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("valid");
              setStatus("✓ Sent! Thanks for the feedback.", "text-[#32f58c]");
            } else {
              setStatus((res && res.message) || "Couldn't send — check connection.", "text-rose-300");
            }
          } catch (_) {
            setStatus("Couldn't send — check connection.", "text-rose-300");
          } finally {
            sending = false;
            input.disabled = false;
            sendBtn.textContent = "Send";
            syncUi();
          }
        });
      }

      return {
        onOpen() {
          if (!sending) setStatus("");
          syncUi();
        }
      };
    })();

    document.getElementById("btnOpenHelp").addEventListener("click", () => {
      initSuggestionBox.onOpen();
      document.getElementById("helpModal").classList.remove("hidden");
    });
    document.getElementById("btnCloseHelp").addEventListener("click", () => {
      document.getElementById("helpModal").classList.add("hidden");
    });
    document.getElementById("helpModal").addEventListener("click", (e) => {
      if (e.target.id === "helpModal") e.target.classList.add("hidden");
    });
    document.getElementById("btnRematchSame").addEventListener("click", () => {
      if (typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        if (LiveRoomController.isHost()) LiveRoomController.hostStartRound(true);
        return;
      }
      startRound(true);
    });
    function finishExitToLobby() {
      clearTimers();
      if (typeof newHighTimer !== "undefined" && newHighTimer) {
        clearTimeout(newHighTimer);
        newHighTimer = null;
      }
      if (typeof mpResultVoiceTimer !== "undefined" && mpResultVoiceTimer) {
        clearTimeout(mpResultVoiceTimer);
        mpResultVoiceTimer = null;
      }
      if (typeof boostTimer !== "undefined" && boostTimer) {
        clearTimeout(boostTimer);
        boostTimer = null;
      }
      const cdOv = document.getElementById("roundCountdownOverlay");
      if (cdOv) cdOv.classList.add("hidden");
      closeDailyEndConfirm();
      State.inCountdown = false;
      closeGameMenu(true);
      if (State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        LiveRoomController.hostReturnToLobby();
      }
      State.isLiveRound = false;
      showScreen("lobby");
    }

    function exitToLobby() {
      if (State.screen === "scoreboard" && !State.isLiveRound && !State.roundRecorded && typeof flushUnrecordedOfflineRound === "function") {
        flushUnrecordedOfflineRound();
      }
      if (State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom() && !LiveRoomController.isHost()) {
        LiveRoomController.requestLeaveRoom();
        return;
      }
      if (State.screen === "game" && isOfficialFirstDailyTry()) {
        const pts = State.foundWords.reduce((s, item) => s + item.pts, 0);
        const wc = State.foundSet.size;
        openConfirmModal({
          icon: "📅",
          title: "End Daily Puzzle?",
          message: `This locks in your official 1st-try Daily score (${pts} pts · ${wc} word${wc === 1 ? "" : "s"}) with ${formatTime(Math.ceil(State.timeLeft))} left.`,
          cancelText: "Keep Playing",
          confirmText: "End & Lock",
          pauseWhileOpen: true,
          onConfirm: () => endRound(false, true)
        });
        return;
      }
      if (State.screen === "game" && State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom() && LiveRoomController.isHost()) {
        openConfirmModal({
          icon: "🏠",
          title: "Return Room to Lobby?",
          message: "This ends the active round for everyone in the room.",
          cancelText: "Keep Playing",
          confirmText: "Back to Lobby",
          onConfirm: () => finishExitToLobby()
        });
        return;
      }
      finishExitToLobby();
    }

    const dailyEndConfirmModal = document.getElementById("dailyEndConfirmModal");
    let confirmOnAccept = null;
    let confirmAutoPaused = false;
    function openConfirmModal({ icon = "📅", title = "Confirm", message = "", cancelText = "Keep Playing", confirmText = "Confirm", pauseWhileOpen = false, onConfirm = null } = {}) {
      if (!dailyEndConfirmModal) {
        if (typeof onConfirm === "function") onConfirm();
        return;
      }
      const iconEl = document.getElementById("dailyEndConfirmIcon");
      const titleEl = document.getElementById("dailyEndConfirmTitle");
      const msgEl = document.getElementById("dailyEndConfirmMsg");
      const cancelEl = document.getElementById("btnCancelDailyEnd");
      const confirmEl = document.getElementById("btnConfirmDailyEnd");
      if (iconEl) iconEl.textContent = icon;
      if (titleEl) titleEl.textContent = title;
      if (msgEl) msgEl.textContent = message;
      if (cancelEl) cancelEl.textContent = cancelText;
      if (confirmEl) confirmEl.textContent = confirmText;
      confirmOnAccept = typeof onConfirm === "function" ? onConfirm : null;
      if (pauseWhileOpen && State.screen === "game" && !State.isLiveRound && !State.isPaused && !State.inCountdown) {
        setPaused(true);
        confirmAutoPaused = true;
      } else {
        confirmAutoPaused = false;
      }
      dailyEndConfirmModal.classList.remove("hidden");
    }
    function closeDailyEndConfirm(fromAccept = false) {
      const wasAutoPaused = confirmAutoPaused;
      confirmAutoPaused = false;
      confirmOnAccept = null;
      if (dailyEndConfirmModal) dailyEndConfirmModal.classList.add("hidden");
      if (!fromAccept && wasAutoPaused && State.screen === "game" && State.isPaused) {
        setPaused(false);
      }
    }
    function isOfficialFirstDailyTry() {
      return State.config.mode === "daily"
        && !State.isLiveRound
        && State.timeLeft > 0
        && !!State.dailyDateKey
        && typeof DailyStore !== "undefined"
        && !DailyStore.getDayRecord(State.dailyDateKey);
    }
    function requestEndRound() {
      if (State.screen !== "game") return;
      if (isOfficialFirstDailyTry()) {
        const pts = State.foundWords.reduce((s, item) => s + item.pts, 0);
        const wc = State.foundSet.size;
        openConfirmModal({
          icon: "📅",
          title: "End Daily Puzzle?",
          message: `This locks in your official 1st-try Daily score (${pts} pts · ${wc} word${wc === 1 ? "" : "s"}) with ${formatTime(Math.ceil(State.timeLeft))} left.`,
          cancelText: "Keep Playing",
          confirmText: "End & Lock",
          pauseWhileOpen: true,
          onConfirm: () => endRound(false, true)
        });
        return;
      }
      if (State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom() && LiveRoomController.isHost() && State.timeLeft > 0) {
        openConfirmModal({
          icon: "⚖️",
          title: "End Round for Everyone?",
          message: "Ends the current board early for the whole room (No Contest — no stars awarded).",
          cancelText: "Keep Playing",
          confirmText: "End Round",
          onConfirm: () => endRound(false, true)
        });
        return;
      }
      endRound(false, true);
    }

    document.getElementById("btnBackLobby").addEventListener("click", exitToLobby);
    document.getElementById("btnLogoHome").addEventListener("click", exitToLobby);

    document.getElementById("btnPause").addEventListener("click", () => setPaused(!State.isPaused));
    document.getElementById("btnResumeOverlay").addEventListener("click", () => setPaused(false));
    document.getElementById("btnRotate").addEventListener("click", rotateBoardClockwise);
    document.getElementById("btnHint").addEventListener("click", showHint);
    document.getElementById("btnEndNow").addEventListener("click", () => requestEndRound());
    const btnCancelDailyEnd = document.getElementById("btnCancelDailyEnd");
    if (btnCancelDailyEnd) btnCancelDailyEnd.addEventListener("click", () => closeDailyEndConfirm(false));
    const btnConfirmDailyEnd = document.getElementById("btnConfirmDailyEnd");
    if (btnConfirmDailyEnd) {
      btnConfirmDailyEnd.addEventListener("click", () => {
        const fn = confirmOnAccept;
        closeDailyEndConfirm(true);
        if (typeof fn === "function") fn();
      });
    }
    if (dailyEndConfirmModal) {
      dailyEndConfirmModal.addEventListener("click", (e) => {
        if (e.target === dailyEndConfirmModal) closeDailyEndConfirm(false);
      });
    }
    const btnDailyToggleMyWords = document.getElementById("btnDailyToggleMyWords");
    if (btnDailyToggleMyWords) {
      btnDailyToggleMyWords.addEventListener("click", () => {
        const drawer = document.getElementById("dailyMyWordsDrawer");
        if (!drawer) return;
        const opening = drawer.classList.contains("hidden");
        drawer.classList.toggle("hidden", !opening);
        btnDailyToggleMyWords.setAttribute("aria-expanded", String(opening));
        const cur = btnDailyToggleMyWords.textContent || "Words ▾";
        btnDailyToggleMyWords.textContent = cur.replace(/[▾▴]$/, opening ? "▴" : "▾");
      });
    }

    // Top mini-cluster & in-game menu wiring (auto-pauses offline rounds while open)
    const gameMenuModal = document.getElementById("gameMenuModal");
    let menuAutoPaused = false;
    function closeGameMenu(keepPaused = false) {
      const wasAutoPaused = menuAutoPaused;
      menuAutoPaused = false;
      if (gameMenuModal) gameMenuModal.classList.add("hidden");
      if (wasAutoPaused && !keepPaused && State.screen === "game" && State.isPaused) {
        setPaused(false);
      }
    }
    function openGameMenu() {
      if (!gameMenuModal) return;
      if (State.screen === "game" && !State.isLiveRound && !State.isPaused && !State.inCountdown) {
        setPaused(true);
        menuAutoPaused = true;
      } else {
        menuAutoPaused = false;
      }
      const mPause = document.getElementById("menuBtnPause");
      if (mPause) {
        mPause.classList.toggle("hidden", State.isLiveRound);
        mPause.textContent = (State.isPaused && !menuAutoPaused) ? "▶ Resume Round" : "⏸ Pause Round";
      }
      syncSettingsUI();
      gameMenuModal.classList.remove("hidden");
    }
    document.getElementById("btnGameExit").addEventListener("click", exitToLobby);
    document.getElementById("btnGameMenu").addEventListener("click", openGameMenu);
    document.getElementById("btnCloseGameMenu").addEventListener("click", () => closeGameMenu(false));
    if (gameMenuModal) {
      gameMenuModal.addEventListener("click", (e) => { if (e.target === gameMenuModal) closeGameMenu(false); });
    }
    document.getElementById("menuBtnPause").addEventListener("click", () => {
      if (menuAutoPaused) {
        closeGameMenu(true);
        return;
      }
      const wasPaused = State.isPaused;
      closeGameMenu(true);
      setPaused(!wasPaused);
    });

    // Seasonal Theme Engine delegated to themes.js
    const getSeasonalThemeForToday = () => ThemeEngine.getSeasonalThemeForToday();
    const applySeasonalTheme = (playFx = false) => ThemeEngine.applySeasonalTheme(playFx);
    ThemeEngine.applySeasonalTheme(false);

    function toggleSound() {
      const next = !AudioEngine.isEnabled();
      AudioEngine.setEnabled(next);
      syncSettingsUI();
      if (next) AudioEngine.tileSelect(3);
    }
    function toggleHaptics() {
      const next = !HapticsEngine.isEnabled();
      HapticsEngine.setEnabled(next);
      syncSettingsUI();
      if (next) HapticsEngine.trigger("select");
    }
    function toggleThemeMode() {
      const next = ThemeEngine.getThemeMode() === "classic" ? "auto" : "classic";
      ThemeEngine.setThemeMode(next);
      syncSettingsUI();
    }
    const menuBtnSoundEl = document.getElementById("menuBtnSound");
    if (menuBtnSoundEl) menuBtnSoundEl.addEventListener("click", toggleSound);
    const menuBtnVoiceEl = document.getElementById("menuBtnVoice");
    if (menuBtnVoiceEl) menuBtnVoiceEl.addEventListener("click", toggleVoiceover);
    const btnOpenAvatarPickerEl = document.getElementById("btnOpenAvatarPicker");
    if (btnOpenAvatarPickerEl) btnOpenAvatarPickerEl.addEventListener("click", () => AvatarStore.openModal());
    const btnCloseAvatarPickerEl = document.getElementById("btnCloseAvatarPicker");
    if (btnCloseAvatarPickerEl) btnCloseAvatarPickerEl.addEventListener("click", () => AvatarStore.closeModal());
    const avatarPickerModalEl = document.getElementById("avatarPickerModal");
    if (avatarPickerModalEl) {
      avatarPickerModalEl.addEventListener("click", (e) => {
        if (e.target === avatarPickerModalEl) AvatarStore.closeModal();
      });
    }

    // Settings Modal & 2-Style Letter SFX Sync (Soft Keys / Creamy)
    const settingsModalEl = document.getElementById("settingsModal");
    function syncSettingsUI() {
      const soundOn = AudioEngine.isEnabled();
      const style = AudioEngine.getSfxStyle();
      document.querySelectorAll("[data-sfx-style]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.sfxStyle === style);
      });
      const chime = AudioEngine.getChimeMode();
      document.querySelectorAll("[data-chime-mode]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.chimeMode === chime);
      });
      const sfxGrp = document.getElementById("settingsSfxStyleGroup");
      const chimeGrp = document.getElementById("settingsChimeModeGroup");
      if (sfxGrp) sfxGrp.classList.toggle("opacity-50-compat", !soundOn);
      if (chimeGrp) chimeGrp.classList.toggle("opacity-50-compat", !soundOn);
      const sfxHint = document.getElementById("settingsSfxHint");
      const chimeHint = document.getElementById("settingsChimeHint");
      if (sfxHint) sfxHint.textContent = soundOn ? "Tap any style to preview the sound." : "Turn Sound On to hear letter tap previews.";
      if (chimeHint) chimeHint.textContent = soundOn ? "Tap any chime to preview it." : "Turn Sound On to hear word chime previews.";

      const sBtn = document.getElementById("settingsBtnSound");
      const vBtn = document.getElementById("settingsBtnVoice");
      const hBtn = document.getElementById("settingsBtnHaptics");
      const tBtn = document.getElementById("settingsBtnTheme");
      if (sBtn) sBtn.textContent = soundOn ? "🔊 Sound: On" : "🔇 Sound: Off";
      if (vBtn) vBtn.textContent = VoiceoverEngine.isEnabled() ? "🇬🇧 Voice: On" : "🔇 Voice: Off";
      if (hBtn) hBtn.textContent = HapticsEngine.isEnabled() ? "📳 Haptics: On" : "📴 Haptics: Off";
      if (tBtn) tBtn.textContent = ThemeEngine.getThemeMode() === "classic" ? "🎨 Theme: Classic" : "🎨 Theme: Auto";
      const mSnd = document.getElementById("menuBtnSound");
      const mVce = document.getElementById("menuBtnVoice");
      if (mSnd) mSnd.textContent = soundOn ? "🔊 Sound: On" : "🔇 Sound: Off";
      if (mVce) mVce.textContent = VoiceoverEngine.isEnabled() ? "🇬🇧 Voice: On" : "🔇 Voice: Off";
    }
    function openSettingsModal() {
      syncSettingsUI();
      if (settingsModalEl) settingsModalEl.classList.remove("hidden");
    }
    function closeSettingsModal() {
      if (settingsModalEl) settingsModalEl.classList.add("hidden");
    }
    const btnOpenSettingsEl = document.getElementById("btnOpenSettings");
    if (btnOpenSettingsEl) btnOpenSettingsEl.addEventListener("click", openSettingsModal);
    const btnCloseSettingsEl = document.getElementById("btnCloseSettings");
    if (btnCloseSettingsEl) btnCloseSettingsEl.addEventListener("click", closeSettingsModal);
    if (settingsModalEl) {
      settingsModalEl.addEventListener("click", (e) => {
        if (e.target === settingsModalEl) closeSettingsModal();
      });
    }
    document.querySelectorAll("[data-sfx-style]").forEach(btn => {
      btn.addEventListener("click", () => {
        AudioEngine.setSfxStyle(btn.dataset.sfxStyle);
        syncSettingsUI();
        AudioEngine.unlock();
        // Play a 3-tap preview cadence so the user hears the exact feel
        AudioEngine.tileSelect(0);
        setTimeout(() => AudioEngine.tileSelect(2), 95);
        setTimeout(() => AudioEngine.tileSelect(4), 190);
        HapticsEngine.trigger("select");
      });
    });
    document.querySelectorAll("[data-chime-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.chimeMode;
        AudioEngine.setChimeMode(mode);
        syncSettingsUI();
        AudioEngine.unlock();
        // Preview the selected mode immediately
        AudioEngine.tileSelect(0);
        setTimeout(() => AudioEngine.tileSelect(1), 85);
        setTimeout(() => AudioEngine.tileSelect(2), 170);
        setTimeout(() => AudioEngine.wordValid(4), 270);
        HapticsEngine.trigger("valid");
      });
    });
    const settingsBtnSoundEl = document.getElementById("settingsBtnSound");
    if (settingsBtnSoundEl) settingsBtnSoundEl.addEventListener("click", toggleSound);
    const settingsBtnVoiceEl = document.getElementById("settingsBtnVoice");
    if (settingsBtnVoiceEl) settingsBtnVoiceEl.addEventListener("click", toggleVoiceover);
    const settingsBtnHapticsEl = document.getElementById("settingsBtnHaptics");
    if (settingsBtnHapticsEl) settingsBtnHapticsEl.addEventListener("click", toggleHaptics);
    const settingsBtnThemeEl = document.getElementById("settingsBtnTheme");
    if (settingsBtnThemeEl) settingsBtnThemeEl.addEventListener("click", toggleThemeMode);
    document.getElementById("menuBtnEnd").addEventListener("click", () => { closeGameMenu(true); requestEndRound(); });
    document.getElementById("menuBtnLobby").addEventListener("click", () => {
      closeGameMenu(true);
      exitToLobby();
    });

    function toggleVoiceover() {
      const next = !VoiceoverEngine.isEnabled();
      VoiceoverEngine.setEnabled(next);
      syncSettingsUI();
      if (next) {
        VoiceoverEngine.unlock();
        VoiceoverEngine.triggerCue("streak_3");
      }
    }

    function openStatsScreen() {
      clearTimers();
      HistoryStore.renderStatsScreen();
      showScreen("stats");
    }

    document.getElementById("btnLobbyOpenStats").addEventListener("click", openStatsScreen);
    document.getElementById("btnLobbyOpenAch").addEventListener("click", () => {
      clearTimers();
      AchievementsStore.renderScreen();
      showScreen("achievements");
    });
    document.getElementById("btnAchBack").addEventListener("click", () => showScreen("lobby"));
    document.getElementById("btnStatsBack").addEventListener("click", () => showScreen("lobby"));
    bindSegmentGroup("historyFilterGroup", "hfilter", (val) => HistoryStore.setFilter(val));
    bindSegmentGroup("achFilterGroup", "afilter", (val) => AchievementsStore.setFilter(val));

    window.addEventListener("resize", () => {
      if (State.screen === "game") updateSelectionVisuals();
    });

    if (typeof DailyLeaderboardUI !== "undefined") DailyLeaderboardUI.bindModalEvents();

    let allowIntentionalReload = false;

    // Safe in-place asset refresh: fetches latest index.html & manifest.json and updates SW cache
    // WITHOUT clearing localStorage scores/history/achievements or deleting offline assets if offline.
    function showUpdateToast(msg, isError = false) {
      let el = document.getElementById("updateStatusToast");
      if (!el) {
        el = document.createElement("div");
        el.id = "updateStatusToast";
        el.className = "pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-[#1e0338] px-4 py-2 text-xs font-extrabold shadow-xl transition-opacity duration-300";
        document.body.appendChild(el);
      }
      el.style.background = isError ? "#ff2e93" : "#32f58c";
      el.style.color = isError ? "#ffffff" : "#1e0338";
      el.textContent = msg;
      el.style.opacity = "1";
      clearTimeout(el._hideTimer);
      el._hideTimer = setTimeout(() => { el.style.opacity = "0"; }, 2800);
    }

    const MODULAR_ASSETS = [
      "./tailwind.css",
      "./styles.css",
      "./data.js",
      "./audio.js",
      "./avatars.js",
      "./qr.js",
      "./engine.js",
      "./storage.js",
      "./themes.js",
      "./live-room.js",
      "./scoreboard.js",
      "./app.js",
      "./multiplayer.js",
      "./manifest.json",
      "./firebase-applet-config.json",
      "./icons/favicon.svg",
      "./icons/icon-192.png",
      "./icons/apple-touch-icon.png"
    ];

    async function refreshLatestAssets() {
      const btn = document.getElementById("btnRefreshAssets");
      const icon = document.getElementById("iconRefreshAssets");
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      if (icon) icon.classList.add("animate-spin");

      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
        const ts = Date.now();
        let resp;
        try {
          resp = await fetch(`./index.html?nocache=${ts}`, { cache: "no-store", signal: controller ? controller.signal : undefined });
        } finally {
          if (timer) clearTimeout(timer);
        }

        const ct = (resp && resp.headers ? (resp.headers.get("content-type") || "") : "").toLowerCase();
        if (!resp || !resp.ok || resp.redirected || !ct.includes("text/html")) {
          throw new Error("offline_or_invalid");
        }
        const htmlText = await resp.clone().text();
        if (!htmlText.includes("POGGLE") || !htmlText.includes("Poggle Party")) {
          throw new Error("captive_portal");
        }

        // Parse exact versioned CSS/JS/manifest URLs from the fresh index.html and union with MODULAR_ASSETS
        const assetsToFetch = new Set(MODULAR_ASSETS);
        const htmlUrlRx = /(?:src|href)=["'](\.\/[^"'#]+\.(?:js|css)(?:\?[^"'#]*)?)["']/gi;
        let urlMatch;
        while ((urlMatch = htmlUrlRx.exec(htmlText)) !== null) {
          assetsToFetch.add(urlMatch[1]);
        }

        // Fetch fresh modular CSS/JS/manifest files before touching cache
        const fetchedAssets = [];
        await Promise.all(Array.from(assetsToFetch).map(async (assetPath) => {
          try {
            const sep = assetPath.includes("?") ? "&" : "?";
            const r = await fetch(`${assetPath}${sep}nocache=${ts}`, { cache: "no-store" });
            const act = (r.headers.get("content-type") || "").toLowerCase();
            if (r && r.ok && !r.redirected && !act.includes("text/html")) {
              fetchedAssets.push([assetPath, r]);
            }
          } catch (_) {}
        }));

        // Update existing Poggle caches in-place (keeps all localStorage scores intact)
        if ("caches" in window) {
          const keys = await caches.keys();
          const poggleKeys = keys.filter(k => k.startsWith("poggle-party-pwa"));
          const targetKeys = poggleKeys.length ? poggleKeys : [`poggle-party-pwa-${APP_VERSION}`];
          const cleanResp = new Response(htmlText, {
            status: 200,
            statusText: "OK",
            headers: { "Content-Type": "text/html; charset=utf-8" }
          });

          for (const k of targetKeys) {
            const cache = await caches.open(k);
            await cache.put("./index.html", cleanResp.clone());
            await cache.put("./", cleanResp.clone());
            for (const [assetPath, assetResp] of fetchedAssets) {
              await cache.put(assetPath, assetResp.clone());
            }
          }
        }

        if ("serviceWorker" in navigator) {
          try {
            const reg = await navigator.serviceWorker.getRegistration("./");
            if (reg) {
              await reg.update();
              if (reg.waiting && typeof reg.waiting.postMessage === "function") {
                try { reg.waiting.postMessage({ type: "SKIP_WAITING" }); } catch (_) {}
              }
            }
          } catch (_) {}
        }

        allowIntentionalReload = true;
        showUpdateToast("Updated! Reloading…");
        setTimeout(() => window.location.reload(), 250);
      } catch (_) {
        showUpdateToast("Offline — kept cached app & saved scores", true);
        btn.disabled = false;
        if (icon) icon.classList.remove("animate-spin");
      }
    }


    // LiveRoomController extracted to live-room.js

    // Curated Patch Notes & Version Badge in Settings
    const APP_VERSION = "v98";
    const PATCH_SEEN_KEY = "poggle_last_seen_version_v1";
    const MAX_PATCH_NOTES = 5;
    const PATCH_NOTES = [
      {
        version: "v98",
        date: "Dec 25, 2026",
        title: "Suggestion Box in Rules & Tips",
        items: [
          "Added a 150-character Suggestion Box at the bottom of Rules & Tips so players can send ideas, bug reports, or feature requests directly from the app"
        ]
      },
      {
        version: "v97",
        date: "Dec 25, 2026",
        title: "Live Play Sync Reliability & Score Lock Fixes",
        items: [
          "Fixed a last-second swipe race that could add an extra local word after a round ended and cause mismatched scores between phones",
          "Upgraded Live Play results syncing with active fallback checks, faster retries, a manual Check button, and an option for the host to start the next round if a player takes too long to sync",
          "Added active room checking and resume/reconnect recovery so members automatically join newly started rounds without refreshing"
        ]
      },
      {
        version: "v96",
        date: "Dec 25, 2026",
        title: "Interactive Past 7 Days Daily Rankings",
        items: [
          "Tap any day in the Past 7 Days strip on the Daily tab to jump straight to that day's Top 10 ranking (including days you didn't play)",
          "Replaced the Today/Yesterday toggle in Daily Ranking with left/right day arrows and a 7-day dot indicator to browse the past week"
        ]
      },
      {
        version: "v95",
        date: "Dec 25, 2026",
        title: "Silent Cloud Backup & Mid-Round Join Fix",
        items: [
          "Added silent, offline-first backend backups for your stats, history, achievements, Daily progress, profile, and settings between games",
          "Fixed a server rule that blocked first-time joiners from entering an in-progress Live Play room"
        ]
      },
      {
        version: "v94",
        date: "Dec 25, 2026",
        title: "Cleaner Link Preview Card & Messenger Support",
        items: [
          "Redesigned the shared link preview card with a cleaner wordmark and a 4×4 POGGLE / PARTY / FAST board",
          "Added full Open Graph metadata and a lightweight JPEG preview image for reliable Facebook Messenger, WhatsApp, and iMessage link previews"
        ]
      },
      {
        version: "v93",
        date: "Dec 25, 2026",
        title: "Cleaner Top Header",
        items: [
          "Removed the duplicate Live Play button from the top header since Live Play now lives directly in the Lobby"
        ]
      },
      {
        version: "v92",
        date: "Dec 25, 2026",
        title: "Faster Live Play Connections & Cleaner Daily Tab",
        items: [
          "Faster Firestore room creation and joining via Firebase preconnect hints, inlined config, and fewer sequential round-trips",
          "Removed the streak pill from the Daily mode tab button so only the unplayed notification dot appears there"
        ]
      },
      {
        version: "v91",
        date: "Dec 25, 2026",
        title: "Live Room Loading Indicator & Seamless Refresh Updates",
        items: [
          "Added inline loading spinners when creating a Live Play room ('Creating room…') and starting a hosted round ('Starting…'), locking controls while requests finish",
          "Added atomic version-stamped CSS/JS asset caching so refreshing after an update never mixes old and new app versions"
        ]
      },
      {
        version: "v90",
        date: "Dec 25, 2026",
        title: "Mobile UX Overhaul, Settings & Modular Refactor",
        items: [
          "Fluid Party & Live Room lobby layout, 'Lobby' heading, swipe-only gameplay (removed tap-to-chain), and live solo Score/Words HUD pills",
          "Full-screen modal scrims, auto-pausing Game Menu & Daily exit/end confirms, persistent Sound/Voice/Haptics/Theme settings, and persistent lifetime Stats records",
          "Modular codebase refactor extracting themes.js and scoreboard.js from app.js, plus compiled CSS & mobile touch-target polish"
        ]
      },
      {
        version: "v89",
        date: "Dec 25, 2026",
        title: "Fluid Lobby Cards & Daily Reminder Dot",
        items: [
          "Redesigned the Survival lobby with a fluid info card, personal best badge, live difficulty summary, and full-width Min Letters picker while keeping mode tabs and Start buttons anchored",
          "Refined Daily lobby spacing and proportions across mobile screen heights, with single-line mode tabs and a corner streak badge",
          "Added a pulsing notification dot on the Daily button whenever today's puzzle hasn't been played yet"
        ]
      },
      {
        version: "v88",
        date: "Dec 25, 2026",
        title: "Daily Puzzle Refresh & Mid-Round Live Join",
        items: [
          "Simplified Daily Puzzle lobby with a focused rules card on first entry, larger 7-day points + #rank history after playing, and a Today's Ranking card with a live Top 3 preview",
          "Unified Daily Rankings on Top 10 across results and the ranking modal, pinning your rank below a points-to-Top-10 gap divider when ranked #11+, plus a collapsible Your Words drawer",
          "Join active Live Play rooms mid-round whenever 30s+ remain, with live countdown badges in Open Rooms"
        ]
      },
      {
        version: "v87",
        date: "Dec 24, 2026",
        title: "Share Preview Cards, Icons & Daily End Guard",
        items: [
          "Added rich link preview cards, favicon, and iOS home-screen icon for shared game links",
          "Added a confirmation prompt when ending your official 1st-try Daily Puzzle early so you don't accidentally lock in an incomplete score",
          "Added automated CI smoke tests for every update"
        ]
      },
      {
        version: "v86",
        date: "Dec 24, 2026",
        title: "Synced Live Play Countdown Voiceover",
        items: [
          "Live Play start and rematch voiceovers now play during the 3-2-1 countdown overlay so 'go!' lands right as the board reveals",
          "Added subtle 3-2-1 countdown ticks and preloaded Live Play voiceovers when creating or joining a room"
        ]
      },
      {
        version: "v85",
        date: "Dec 24, 2026",
        title: "Party Forfeit, No Contest & Survival Rebalance",
        items: [
          "Ending a single-player Party vs. Bots round early now counts as a Forfeit (bots win, logged in History without setting records or unlocking achievements)",
          "Ending a Live Play or Solo Party round early now finishes as No Contest (no winners, losers, or stars)",
          "Increased Survival Mode starting bank time by +15s (45s start / 60s cap), lengthened pre-swap warning by +3s (6s), slowed expansion cadence to every 25s, and re-tuned Easy, Med, and Hard difficulty curves"
        ]
      },
      {
        version: "v84",
        date: "Dec 23, 2026",
        title: "4-Step Survival & Codebase Cleanup",
        items: [
          "Survival Mode now expands 4 times directionally (Up → Right → Down → Left) from 4×4 to 6×6, with re-tuned Easy, Med, and Hard difficulty curves",
          "Fixed a visual glitch where expanded Survival tiles re-flipped when scoring words on them",
          "Removed legacy fallbacks, cleaned up unused bundles, and streamlined shared code across modules"
        ]
      },
      {
        version: "v83",
        date: "Dec 23, 2026",
        title: "Hamster Avatar",
        items: [
          "Replaced Mochi Cat with a new Hamster avatar in Profile & Avatar"
        ]
      },
      {
        version: "v82",
        date: "Dec 23, 2026",
        title: "Bot Emoji Reactions & Multiplayer Voiceovers",
        items: [
          "Updated post-round emoji reactions to 😂 😡 😏 🫩",
          "Bots now react on the Results podium in both Live Play and Party Mode—including an exclusive 🤖 reaction",
          "Added 11 new British host voiceover callouts for multiplayer starts, rematches, mid-round lead changes, close finishes, ties, 2× Unique swings, and win streaks",
          "Moved all 23 voice clips to lazy-loaded binary MP3 files cached separately across updates, cutting cold-load size by ~39%"
        ]
      },
      {
        version: "v81",
        date: "Dec 23, 2026",
        title: "Emoji Reactions, Auto-Rejoin & Stability Polish",
        items: [
          "Added live post-round emoji reactions (👏 🔥 😱 😂) on Live Play Results",
          "Auto-rejoin active Live Play rooms after an accidental page refresh",
          "Added non-intrusive Update Ready banner in Lobby instead of abrupt reloads",
          "Fixed Android Back modal order, Live Play clock resync on resume, Help modal Live Play guide, and leave-tab warning in rooms"
        ]
      },
      {
        version: "v80",
        date: "Dec 23, 2026",
        title: "Live Open Rooms Fix, Blooper Avatar & Polish",
        items: [
          "Fixed Open Rooms query ordering and added live real-time Open Rooms updates while browsing",
          "Added confirmation prompt before leaving Live Play rooms",
          "Added custom Blooper cat avatar in Profile & Avatar",
          "Sponsored promo card on Almost Words now dismisses after tapping its action button"
        ]
      },
      {
        version: "v79",
        date: "Dec 23, 2026",
        title: "Dismissible Results Achievements Banner",
        items: [
          "Tap the unlocked achievements banner on the results screen to dismiss it"
        ]
      }
    ];

    function getLatestPatchNoteVersion() {
      return PATCH_NOTES.length ? PATCH_NOTES[0].version : APP_VERSION;
    }
    function hasUnreadPatchNotes() {
      try { return localStorage.getItem(PATCH_SEEN_KEY) !== getLatestPatchNoteVersion(); } catch (_) { return false; }
    }
    function markPatchNotesSeen() {
      try { localStorage.setItem(PATCH_SEEN_KEY, getLatestPatchNoteVersion()); } catch (_) {}
      syncPatchNotesBadges();
    }
    function syncPatchNotesBadges() {
      const unread = hasUnreadPatchNotes();
      const dot = document.getElementById("settingsUpdateDot");
      const pill = document.getElementById("patchNotesNewBadge");
      const ver = document.getElementById("settingsVersionBadge");
      if (dot) dot.classList.toggle("hidden", !unread);
      if (pill) pill.classList.toggle("hidden", !unread);
      if (ver) ver.textContent = APP_VERSION;
    }
    function renderPatchNotes() {
      const panel = document.getElementById("patchNotesPanel");
      if (!panel) return;
      panel.innerHTML = PATCH_NOTES.slice(0, MAX_PATCH_NOTES).map((entry, idx) => `
        <div class="${idx > 0 ? "pt-2 border-t border-white/10" : ""}">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-black text-white">${entry.title}</span>
            <span class="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#ffe600]">${entry.version} · ${entry.date}</span>
          </div>
          <ul class="mt-1 space-y-0.5 pl-3.5 list-disc text-[11px] leading-snug text-purple-100/90">
            ${entry.items.map(it => `<li>${it}</li>`).join("")}
          </ul>
        </div>
      `).join("");
    }
    (function initPatchNotes() {
      try {
        const rawHist = localStorage.getItem("poggle_party_history_v1");
        if (localStorage.getItem(PATCH_SEEN_KEY) === null
          && (!rawHist || rawHist === "[]")
          && !localStorage.getItem("poggle_daily_meta_v1")) {
          markPatchNotesSeen();
        }
      } catch (_) {}
      renderPatchNotes();
      syncPatchNotesBadges();
      const btn = document.getElementById("btnTogglePatchNotes");
      const panel = document.getElementById("patchNotesPanel");
      const chev = document.getElementById("patchNotesChev");
      if (!btn || !panel) return;
      btn.addEventListener("click", () => {
        const opening = panel.classList.contains("hidden");
        panel.classList.toggle("hidden", !opening);
        btn.setAttribute("aria-expanded", String(opening));
        if (chev) chev.style.transform = opening ? "rotate(180deg)" : "";
        if (opening) markPatchNotesSeen();
      });
    })();

    const btnRefreshAssetsEl = document.getElementById("btnRefreshAssets");
    if (btnRefreshAssetsEl) {
      btnRefreshAssetsEl.addEventListener("click", refreshLatestAssets);
    }

    // Prevent Firefox native drag ghosting and iOS Safari rubber-band scrolling while swiping tiles
    els.boardGrid.addEventListener("dragstart", (e) => e.preventDefault());
    els.boardGrid.addEventListener("touchmove", (e) => {
      if (State.screen === "game" && !State.isPaused) e.preventDefault();
    }, { passive: false });
    const unlockAllAudio = () => {
      AudioEngine.unlock();
      VoiceoverEngine.unlock();
    };
    window.addEventListener("touchstart", unlockAllAudio, { passive: true, once: true });
    window.addEventListener("pointerdown", unlockAllAudio, { passive: true, once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (State.screen === "game" && !State.isPaused && State.timeLeft > 0) {
          setPaused(true);
        }
      } else {
        unlockAllAudio();
        if (State.screen === "lobby" && typeof DailyStore !== "undefined") {
          DailyStore.renderLobbyBadge();
        }
        if (State.screen === "game" && State.isLiveRound) {
          syncLiveRoundClock();
        }
        if (State.screen === "game" && !State.isPaused) WakeLockManager.acquire();
      }
    });
    window.addEventListener("pagehide", () => {
      if (typeof LiveRoomController !== "undefined") LiveRoomController.stopScanner();
      if (State.screen === "game" && !State.isPaused && State.timeLeft > 0) {
        setPaused(true);
      }
    });

    // Accidental-Exit Navigation Guard (Android/iOS Back swipe, hardware Back, & mid-round/room unload)
    let navGuardArmed = false;
    let lastLobbyBackAt = 0;

    function armNavGuard() {
      try {
        history.pushState({ poggleGuard: true }, "", window.location.href);
        navGuardArmed = true;
      } catch (_) {}
    }

    window.addEventListener("popstate", () => {
      // 1. Close topmost open modal first (strictly ordered by visual stacking)
      for (const [id, closeFn] of MODAL_BACK_STACK) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains("hidden")) {
          closeFn(el);
          armNavGuard();
          return;
        }
      }

      // 2. Never leave an active round on accidental Back swipe
      if (State.screen === "game") {
        setFeedback("Use Menu or Exit to leave round", "warn");
        armNavGuard();
        return;
      }

      // 3. On Results / Stats / Achievements, Back returns cleanly to Lobby
      if (State.screen !== "lobby") {
        exitToLobby();
        armNavGuard();
        return;
      }

      // 4. On Lobby, require double-Back within 2s to exit Poggle
      const now = Date.now();
      if (now - lastLobbyBackAt > 2000) {
        lastLobbyBackAt = now;
        showUpdateToast("Press Back again to exit");
        armNavGuard();
      }
    });

    // Prompt before closing/refreshing tab during an active round or while inside a Live Play room
    window.addEventListener("beforeunload", (e) => {
      if (allowIntentionalReload) return;
      const inGame = State.screen === "game" && State.timeLeft > 0;
      const inLiveRoom = typeof LiveRoomController !== "undefined" && typeof LiveRoomController.isInRoom === "function" && LiveRoomController.isInRoom();
      if (inGame || inLiveRoom) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    // Non-intrusive PWA Update Ready Banner Controller
    let userTriggeredSwReload = false;
    const SwUpdater = (() => {
      let waitingWorker = null;
      let updateReady = false;
      function showBanner(worker = null) {
        if (worker) waitingWorker = worker;
        updateReady = true;
        const banner = document.getElementById("swUpdateBanner");
        if (banner) banner.classList.remove("hidden");
      }
      function applyUpdate() {
        if (!updateReady && !waitingWorker) return;
        userTriggeredSwReload = true;
        allowIntentionalReload = true;
        const banner = document.getElementById("swUpdateBanner");
        if (banner) {
          banner.disabled = true;
          const span = banner.querySelector("span");
          if (span) span.textContent = "Reloading latest version…";
        }
        if (waitingWorker && typeof waitingWorker.postMessage === "function") {
          try { waitingWorker.postMessage({ type: "SKIP_WAITING" }); } catch (_) {}
          setTimeout(() => { window.location.reload(); }, 1500);
        } else {
          window.location.reload();
        }
      }
      return { showBanner, applyUpdate };
    })();
    const swUpdateBannerEl = document.getElementById("swUpdateBanner");
    if (swUpdateBannerEl) {
      swUpdateBannerEl.addEventListener("click", () => SwUpdater.applyUpdate());
    }

    // Boot Dictionary, Offline Storage, Audio & Service Worker immediately (do not block on window.load / external fonts)
    (function bootApp() {
      Dictionary.init();
      HistoryStore.init().then(() => {
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.onLocalStoresReady === "function") {
          CloudBackup.onLocalStoresReady();
        }
      }).catch(() => {});
      DailyStore.renderLobbyBadge();
      AchievementsStore.renderDockCount();
      AvatarStore.renderEverywhere();
      syncSettingsUI();
      if (typeof initResultsPager === "function") initResultsPager();
      showScreen("lobby");
      LiveRoomController.consumeUrlParamsOnBoot();
      requestAnimationFrame(() => document.documentElement.classList.remove("app-booting"));
      if (!navGuardArmed) armNavGuard();
      if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost")) {
        const hadController = !!navigator.serviceWorker.controller;
        let reloadedForUpdate = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (hadController && !reloadedForUpdate) {
            if (userTriggeredSwReload) {
              reloadedForUpdate = true;
              allowIntentionalReload = true;
              window.location.reload();
              return;
            }
            SwUpdater.showBanner(null);
          }
        });
        navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" })
          .then((reg) => {
            if (reg.waiting && hadController) {
              SwUpdater.showBanner(reg.waiting);
            }
            reg.addEventListener("updatefound", () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener("statechange", () => {
                if (installing.state === "installed" && navigator.serviceWorker.controller) {
                  SwUpdater.showBanner(reg.waiting || installing);
                }
              });
            });
            try { reg.update(); } catch (_) {}
          })
          .catch(() => {});
      }
    })();
  