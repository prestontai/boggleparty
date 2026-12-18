    // =========================================================================
    // 5. APP STATE & SIMULATED PARTY BOTS
    // =========================================================================
    // Hidden backend bot archetypes (never displayed on frontend)
    const BOT_PROFILES = [
      { id: "bot1", name: "Maya", avatar: "🦊", color: "text-pink-300", specialty: "short_sprinter" },
      { id: "bot2", name: "Devon", avatar: "🦉", color: "text-cyan-300", specialty: "long_hunter" },
      { id: "bot3", name: "Kai", avatar: "🐙", color: "text-emerald-300", specialty: "quirky_letters" }
    ];

    const State = {
      screen: "lobby", // lobby | game | scoreboard
      config: {
        mode: "party", // party | survival
        gridSize: 4,
        timerSec: 90,
        minLen: 3,
        playerCount: 3,
        botSkill: "sharp" // casual | sharp | pro
      },
      board: [],
      solvedWords: new Map(), // word -> path[]
      foundWords: [], // [{ word, pts }]
      foundSet: new Set(),
      bots: [], // [{ id, name, avatar, words: Set, planned: [{t, word}], lastEvent }]
      selectedPath: [],
      tileEls: [],
      isSwiping: false,
      pointerMovedTiles: false,
      activeGridSize: 4,
      survivalStage: 4,
      activeMinLen: 3,
      timeLeft: 90,
      maxTime: 90,
      isPaused: false,
      dailyDateKey: "",
      elapsedSec: 0,
      survivalExpandCount: 0,
      nextSwapAt: 0,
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
      invalidLockUntil: 0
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
      btnHeaderLobby: document.getElementById("btnHeaderLobby"),
      timerSection: document.getElementById("timerSection"),
      partyPlayersSection: document.getElementById("partyPlayersSection"),
      botSkillWrap: document.getElementById("botSkillWrap"),
      boardWrap: document.getElementById("boardWrap"),
      boardGrid: document.getElementById("boardGrid"),
      chainSvg: document.getElementById("chainSvg"),
      hudTimer: document.getElementById("hudTimer"),
      hudTimeBoost: document.getElementById("hudTimeBoost"),
      survivalStrip: document.getElementById("survivalStrip"),
      survivalStageText: document.getElementById("survivalStageText"),
      survivalNextEvent: document.getElementById("survivalNextEvent"),
      timerBox: document.getElementById("timerBox"),
      timerBar: document.getElementById("timerBar"),
      liveWordText: document.getElementById("liveWordText"),
      liveWordPts: document.getElementById("liveWordPts"),
      feedbackToast: document.getElementById("feedbackToast"),
      tapActions: document.getElementById("tapActions"),
      partyFeedCard: document.getElementById("partyFeedCard"),
      partyRoster: document.getElementById("partyRoster"),
      winnerHeadline: document.getElementById("winnerHeadline"),
      winnerSubline: document.getElementById("winnerSubline"),
      podiumGrid: document.getElementById("podiumGrid"),
      scoreboardStatsLine: document.getElementById("scoreboardStatsLine"),
      panelMissedWords: document.getElementById("panelMissedWords"),
      missedWordsList: document.getElementById("missedWordsList"),
      miniBoardGrid: document.getElementById("miniBoardGrid"),
      miniBoardTitle: document.getElementById("miniBoardTitle"),
      almostWordsList: document.getElementById("almostWordsList"),
      almostMiniBoardGrid: document.getElementById("almostMiniBoardGrid"),
      almostMiniBoardTitle: document.getElementById("almostMiniBoardTitle")
    };


    // 3-Page Swipeable Results Pager (0: Results, 1: Almost Words, 2: Missed Words)
    let resultsPageIdx = 0;
    function setResultsPage(idx, playTick = true) {
      resultsPageIdx = Math.max(0, Math.min(2, Number(idx) || 0));
      const track = document.getElementById("resultsPagerTrack");
      const tabSum = document.getElementById("resultsTabSummary");
      const tabAlm = document.getElementById("resultsTabAlmost");
      const tabMis = document.getElementById("resultsTabMissed");
      if (track) track.style.transform = `translateX(-${(resultsPageIdx * 100 / 3).toFixed(4)}%)`;
      if (tabSum) tabSum.classList.toggle("active", resultsPageIdx === 0);
      if (tabAlm) tabAlm.classList.toggle("active", resultsPageIdx === 1);
      if (tabMis) tabMis.classList.toggle("active", resultsPageIdx === 2);
      if (playTick && typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
    }
    (function initResultsPager() {
      const tabSum = document.getElementById("resultsTabSummary");
      const tabAlm = document.getElementById("resultsTabAlmost");
      const tabMis = document.getElementById("resultsTabMissed");
      const vp = document.getElementById("resultsPagerViewport");
      if (tabSum) tabSum.addEventListener("click", () => setResultsPage(0, true));
      if (tabAlm) tabAlm.addEventListener("click", () => setResultsPage(1, true));
      if (tabMis) tabMis.addEventListener("click", () => setResultsPage(2, true));
      if (!vp) return;
      let startX = 0, startY = 0, tracking = false;
      vp.addEventListener("touchstart", (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
      }, { passive: true });
      vp.addEventListener("touchend", (e) => {
        if (!tracking || !e.changedTouches || !e.changedTouches.length) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          if (dx < 0 && resultsPageIdx < 2) setResultsPage(resultsPageIdx + 1, true);
          else if (dx > 0 && resultsPageIdx > 0) setResultsPage(resultsPageIdx - 1, true);
        }
      }, { passive: true });
    })();

    function showScreen(name) {
      if (name !== "scoreboard") stopCelebration();
      if (name !== "game" && typeof WakeLockManager !== "undefined") WakeLockManager.release();
      State.screen = name;
      const inGame = name === "game";
      const locked = name === "lobby" || name === "game" || name === "scoreboard";
      document.documentElement.classList.toggle("in-game", inGame);
      document.body.classList.toggle("in-game", inGame);
      document.documentElement.classList.toggle("viewport-locked", locked);
      document.body.classList.toggle("viewport-locked", locked);
      if (locked) {
        try { window.scrollTo(0, 0); } catch (_) {}
      }
      if (name === "scoreboard" && typeof setResultsPage === "function") {
        setResultsPage(0, false);
      }
      els.screenLobby.classList.toggle("hidden", name !== "lobby");
      els.screenGame.classList.toggle("hidden", name !== "game");
      els.screenScoreboard.classList.toggle("hidden", name !== "scoreboard");
      els.screenStats.classList.toggle("hidden", name !== "stats");
      els.screenAchievements.classList.toggle("hidden", name !== "achievements");
      els.btnHeaderLobby.classList.toggle("hidden", name === "lobby");
      const appHdr = document.getElementById("appHeader");
      if (appHdr) appHdr.classList.toggle("hidden", name === "game");
      if (name === "lobby") {
        if (typeof HistoryStore !== "undefined") HistoryStore.renderLobbyStrip();
        if (typeof AchievementsStore !== "undefined") AchievementsStore.renderDockCount();
        if (typeof DailyStore !== "undefined") DailyStore.renderLobbyBadge();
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
      State.hintTimeouts.forEach(t => clearTimeout(t));
      State.hintTimeouts = [];
    }

    // =========================================================================
    // 7. ROUND LIFECYCLE
    // =========================================================================
    function buildBotsForRound() {
      State.bots = [];
      if (State.config.mode !== "party" || State.config.playerCount <= 1) return;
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
      for (let i = specialties.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [specialties[i], specialties[j]] = [specialties[j], specialties[i]];
      }

      for (let i = 0; i < State.config.playerCount - 1; i++) {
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
          Math.max(effMinCap, Math.round(baseTarget * volMult * boardFriction * (0.86 + Math.random() * 0.28)))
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
          let r = Math.random() * totalW;
          let chosenIdx = pool.length - 1;
          for (let k = 0; k < pool.length; k++) {
            r -= pool[k].weight;
            if (r <= 0) { chosenIdx = k; break; }
          }
          const word = pool[chosenIdx].w;
          picked.push(word);
          pool.splice(chosenIdx, 1);

          // Suffix-chainer / short-sprinter occasionally grabs a morphological sibling right away
          if ((spec === "suffix_chainer" || spec === "short_sprinter") && picked.length < targetCount && Math.random() < 0.35) {
            const sibIdx = pool.findIndex(p => p.w === word + "s" || p.w === word + "ed" || p.w === word + "ing");
            if (sibIdx !== -1) {
              picked.push(pool[sibIdx].w);
              pool.splice(sibIdx, 1);
            }
          }
        }

        const planned = picked.map(word => ({
          t: Math.floor(3 + Math.pow(Math.random(), 1.32) * Math.max(5, State.config.timerSec - 5)),
          word
        })).sort((a, b) => a.t - b.t);

        State.bots.push({
          id: prof.id,
          name: prof.name,
          avatar: prof.avatar,
          color: prof.color,
          words: new Set(),
          planned,
          lastWordLen: null
        });
      }
    }

    function updateSurvivalStrip() {
      if (State.config.mode !== "survival") {
        els.survivalStrip.classList.add("hidden");
        return;
      }
      els.survivalStrip.classList.remove("hidden");
      const sz = State.survivalStage;
      if (sz === 4) {
        const rem = Math.max(0, 25 - State.elapsedSec);
        els.survivalStageText.textContent = `Stage 1 · 4×4 · Survived ${formatTime(State.elapsedSec)}`;
        els.survivalNextEvent.textContent = `5×5 expand in ${rem}s (or ${Math.max(0, 8 - State.foundWords.length)}w)`;
      } else if (sz === 5) {
        const rem = Math.max(0, 55 - State.elapsedSec);
        els.survivalStageText.textContent = `Stage 2 · 5×5 · Survived ${formatTime(State.elapsedSec)}`;
        els.survivalNextEvent.textContent = `6×6 expand in ${rem}s (or ${Math.max(0, 18 - State.foundWords.length)}w)`;
      } else {
        const rem = Math.max(0, State.nextSwapAt - State.elapsedSec);
        els.survivalStageText.textContent = `Max Grid · 6×6 · Survived ${formatTime(State.elapsedSec)}`;
        els.survivalNextEvent.textContent = `Letter swap in ${rem}s`;
      }
    }

    function triggerSurvivalExpansion() {
      const res = expandSurvivalCenterOut(State.board, State.survivalStage, State.activeMinLen);
      State.board = res.board;
      State.survivalStage = res.nextStage;
      State.solvedWords = res.solved;
      State.survivalExpandCount++;
      if (State.survivalStage === 6) {
        State.nextSwapAt = State.elapsedSec + 12;
      }
      clearSelection();
      renderBoard(res.newIndices);
      AudioEngine.boardExpand();
      VoiceoverEngine.speak("Board expanded!", true);
      HapticsEngine.trigger("valid");
      setFeedback(`Board expanded to ${State.survivalStage}×${State.survivalStage}!`, "good");
      updateSurvivalStrip();
    }

    function triggerSurvivalTileSwap() {
      const protectedSet = new Set(State.selectedPath);
      const res = swapRandomTilesInPlace(State.board, State.activeGridSize, State.config.minLen, protectedSet, 3);
      State.board = res.board;
      State.solvedWords = res.solved;
      State.nextSwapAt = State.elapsedSec + 12;
      renderBoard(res.swapped);
      AudioEngine.tileSwap();
      HapticsEngine.trigger("select");
      setFeedback(`3 letters swapped on the 6×6 grid!`, "warn");
      updateSurvivalStrip();
    }

    const DailyStore = (() => {
      const KEY = "poggle_daily_meta_v1";
      function load() {
        try {
          const raw = localStorage.getItem(KEY) || localStorage.getItem("boggle_daily_meta_v1");
          return raw ? JSON.parse(raw) : { streak: 0, bestStreak: 0, lastDate: "", days: {} };
        } catch (_) {
          return { streak: 0, bestStreak: 0, lastDate: "", days: {} };
        }
      }
      function save(data) {
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
      }
      function prevDayKey(dateKey) {
        const [y, m, d] = dateKey.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        dt.setDate(dt.getDate() - 1);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      }
      function recordCompletion(dateKey, score, words, longest) {
        const data = load();
        const isFirstToday = !data.days[dateKey];
        if (isFirstToday) {
          data.days[dateKey] = { firstScore: score, bestScore: score, words, longest };
          if (data.lastDate === prevDayKey(dateKey)) {
            data.streak = (data.streak || 0) + 1;
          } else if (data.lastDate !== dateKey) {
            data.streak = 1;
          }
          data.lastDate = dateKey;
          data.bestStreak = Math.max(data.bestStreak || 0, data.streak);
        } else {
          data.days[dateKey].bestScore = Math.max(data.days[dateKey].bestScore || 0, score);
        }
        save(data);
        renderLobbyBadge();
        return { isFirstToday, streak: data.streak, firstScore: data.days[dateKey].firstScore };
      }
      function formatDayShort(dateKey) {
        const [y, m, d] = dateKey.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()];
        return { wd, md: `${m}/${d}` };
      }

      function getPast7DateKeys() {
        const keys = [];
        const now = new Date();
        for (let offset = 6; offset >= 0; offset--) {
          const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
          keys.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
        }
        return keys;
      }

      function renderLobbyBadge() {
        const data = load();
        const today = getTodayDateKey();
        const badge = document.getElementById("dailyStreakBadge");
        const sub = document.getElementById("dailyStatusSub");
        if (badge) {
          if (data.streak > 0) {
            badge.textContent = `🔥${data.streak}`;
            badge.classList.remove("hidden");
          } else {
            badge.classList.add("hidden");
          }
        }
        if (sub) {
          sub.textContent = data.days[today]
            ? `Done today (${data.days[today].firstScore} pts)`
            : `${today} · 4×4 · 90s`;
        }

        // Render Daily Panel + Past 7 Days Scores
        const panelDate = document.getElementById("dailyPanelDate");
        const panelStreak = document.getElementById("dailyPanelStreak");
        const panelToday = document.getElementById("dailyPanelTodayStatus");
        const weekGrid = document.getElementById("dailyWeekHistory");
        const weekAvg = document.getElementById("dailyWeekAvg");
        const startBtn = document.getElementById("btnStartGame");

        if (panelDate) {
          const info = formatDayShort(today);
          panelDate.textContent = `Daily Puzzle · ${info.wd} ${info.md}`;
        }
        if (panelStreak) {
          panelStreak.textContent = `🔥 ${data.streak || 0}-Day Streak`;
        }
        const todayRec = data.days[today];
        if (panelToday) {
          panelToday.innerHTML = todayRec
            ? `<span class="text-[#32f58c]">✓ Completed today:</span> <b>${todayRec.firstScore} pts</b> (${todayRec.words} words)${todayRec.bestScore > todayRec.firstScore ? ` · Best replay: ${todayRec.bestScore}` : ""}`
            : `Ready to play today's official 90s board!`;
        }
        if (startBtn && State.config.mode === "daily") {
          startBtn.textContent = todayRec ? "REPLAY DAILY" : "PLAY DAILY PUZZLE";
        }

        if (weekGrid) {
          const keys = getPast7DateKeys();
          let playedCount = 0;
          let scoreSum = 0;
          weekGrid.innerHTML = keys.map(k => {
            const rec = data.days[k];
            const isToday = k === today;
            const { wd, md } = formatDayShort(k);
            if (rec) {
              playedCount++;
              scoreSum += Number(rec.firstScore || 0);
            }
            return `
              <div class="flex flex-col items-center justify-center rounded-xl border py-1.5 px-0.5 text-center ${
                isToday
                  ? "border-[#ffe600] bg-[#ffe600]/15"
                  : rec
                    ? "border-[#32f58c]/45 bg-[#32f58c]/15"
                    : "border-white/10 bg-white/5 opacity-65"
              }">
                <span class="text-[9px] font-extrabold uppercase ${isToday ? "text-[#ffe600]" : "text-white/75"}">${isToday ? "Today" : wd}</span>
                <span class="mt-0.5 text-xs font-black leading-none ${rec ? "text-[#32f58c]" : "text-white/40"}">${rec ? rec.firstScore : "—"}</span>
                <span class="mt-0.5 text-[8px] font-semibold text-white/60">${rec ? `${rec.words}w` : md}</span>
              </div>
            `;
          }).join("");

          if (weekAvg) {
            weekAvg.textContent = playedCount > 0
              ? `${playedCount}/7 played · Avg ${Math.round(scoreSum / playedCount)} pts`
              : "No daily rounds yet";
          }
        }
      }
      return { load, recordCompletion, renderLobbyBadge };
    })();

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
      if (State.screen !== "game") return;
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

    function startRound(reuseBoard = false) {
      clearTimers();
      State.isPaused = false;
      WakeLockManager.acquire();
      const ov = document.getElementById("pauseOverlay");
      const pBtn = document.getElementById("btnPause");
      if (ov) ov.classList.add("hidden");
      if (pBtn) pBtn.textContent = "⏸ Pause";

      const isDaily = State.config.mode === "daily";
      const isSurvival = State.config.mode === "survival";
      State.dailyDateKey = isDaily ? getTodayDateKey() : "";
      State.activeGridSize = isDaily ? 4 : (isSurvival ? 6 : State.config.gridSize);
      State.survivalStage = isSurvival ? 4 : State.activeGridSize;
      const effectiveMinLen = isDaily ? 3 : State.config.minLen;
      State.activeMinLen = effectiveMinLen;
      State.elapsedSec = 0;
      State.survivalExpandCount = 0;
      State.nextSwapAt = 0;

      if (isDaily) {
        const rng = createSeededRng("poggle_daily_" + State.dailyDateKey);
        const generated = generateBalancedBoard(4, 3, rng);
        State.board = generated.board;
        State.solvedWords = generated.solved;
      } else if (isSurvival) {
        const generated = createCenteredSurvivalBoard(effectiveMinLen);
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
      State.maxTime = isDaily ? 90 : (State.config.mode === "survival" ? 30 : State.config.timerSec);
      State.timeLeft = State.maxTime;
      buildBotsForRound();

      showScreen("game");
      renderBoard();
      renderPartyRoster();
      updateHUD();
      updateSurvivalStrip();
      setFeedback("Swipe letters to make a word…", "neutral");

      els.boardWrap.classList.remove("board-rattle");
      void els.boardWrap.offsetWidth;
      els.boardWrap.classList.add("board-rattle");

      AudioEngine.unlock();
      VoiceoverEngine.unlock();
      VoiceoverEngine.resetRound();
      AudioEngine.boardShuffle();
      setTimeout(() => {
        AudioEngine.roundStart();
        VoiceoverEngine.triggerCue("round_start");
      }, 180);
      HapticsEngine.trigger("select");

      State.timerInterval = setInterval(() => {
        if (State.isPaused) return;
        State.elapsedSec++;
        State.timeLeft--;

        // Survival mode: expand 4x4 -> 5x5 -> 6x6 from center out, then swap random letters every 12s
        if (State.config.mode === "survival" && State.timeLeft > 0) {
          if (State.survivalStage === 4 && (State.elapsedSec >= 25 || State.foundWords.length >= 8)) {
            triggerSurvivalExpansion();
          } else if (State.survivalStage === 5 && (State.elapsedSec >= 55 || State.foundWords.length >= 18)) {
            triggerSurvivalExpansion();
          } else if (State.survivalStage === 6 && State.elapsedSec >= State.nextSwapAt) {
            triggerSurvivalTileSwap();
          }
          updateSurvivalStrip();
        }

        // Advance bots
        if (State.bots.length) {
          let botUpdated = false;
          State.bots.forEach(bot => {
            while (bot.planned.length && bot.planned[0].t <= State.elapsedSec) {
              const item = bot.planned.shift();
              bot.words.add(item.word);
              bot.lastWordLen = item.word.length;
              botUpdated = true;
            }
          });
          if (botUpdated) renderPartyRoster();
        }

        updateHUD();

        if (State.timeLeft === 30 && State.maxTime > 30) {
          VoiceoverEngine.triggerCue("thirty_sec");
        }
        if (State.timeLeft === 10) {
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
    }

    function endRound() {
      clearTimers();
      WakeLockManager.release();
      AudioEngine.roundEnd();
      VoiceoverEngine.triggerCue("times_up");
      HapticsEngine.trigger("roundEnd");
      renderScoreboard();
      showScreen("scoreboard");
    }

    // =========================================================================
    // 8. BOARD RENDERING, ROTATION & POINTER/TAP/KEYBOARD INPUT
    // =========================================================================
    function renderBoard(highlightNewIndices = []) {
      const size = State.activeGridSize;
      const newSet = new Set(highlightNewIndices);
      els.boardGrid.style.gridTemplateColumns = `repeat(${size}, minmax(0, 1fr))`;
      els.boardGrid.dataset.grid = String(size);

      els.boardGrid.innerHTML = State.board.map((letter, idx) => {
        if (!letter) {
          return `<div class="poggle-slot-locked aspect-square" aria-hidden="true"></div>`;
        }
        const display = String(letter).toUpperCase();
        const isQu = display.length > 1;
        const suit = /^[AEIOU]$/.test(display) ? "crimson" : (isQu || /^[JKQVWXYZ]$/.test(display)) ? "jade" : "cobalt";
        return `
        <div data-idx="${idx}" data-suit="${suit}" data-qu="${isQu ? "1" : "0"}" data-xmas="${((Math.floor(idx / size) + (idx % size)) % 2 === 0) ? "red" : "green"}" class="poggle-tile ${newSet.has(idx) ? "tile-new" : ""} aspect-square flex items-center justify-center">
          ${display}
        </div>
      `;
      }).join("");

      State.tileEls = new Array(State.board.length).fill(null);
      els.boardGrid.querySelectorAll(".poggle-tile").forEach(el => {
        const i = Number(el.dataset.idx);
        if (!Number.isNaN(i)) State.tileEls[i] = el;
      });
      updateSelectionVisuals();
    }

    function rotateBoardClockwise() {
      if (State.screen !== "game" || State.isPaused) return;
      const n = State.activeGridSize;
      const next = new Array(n * n);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          next[c * n + (n - 1 - r)] = State.board[r * n + c];
        }
      }
      State.board = next;
      State.solvedWords = solveBoard(State.board, n, State.config.minLen);
      clearSelection();
      renderBoard();
      State.rotatesThisRound++;
      AudioEngine.boardShuffle();
      HapticsEngine.trigger("select");
    }

    function renderSwipeSvgTrail() {
      const path = State.selectedPath;
      const showRubberBand = State.isSwiping && swipeGeometry && swipePointerRel && path.length >= 1;
      if (path.length < 2 && !showRubberBand) {
        els.chainSvg.innerHTML = "";
        return;
      }
      let pts;
      if (swipeGeometry) {
        pts = path.map(idx => {
          const g = swipeGeometry.tiles[idx];
          return g ? `${g.relX},${g.relY}` : null;
        }).filter(Boolean);
      } else {
        const wrapRect = els.boardWrap.getBoundingClientRect();
        pts = path.map(idx => {
          const el = State.tileEls[idx];
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return `${(r.left - wrapRect.left + r.width / 2).toFixed(1)},${(r.top - wrapRect.top + r.height / 2).toFixed(1)}`;
        }).filter(Boolean);
      }
      const trailPts = showRubberBand ? [...pts, swipePointerRel] : pts;
      if (trailPts.length < 2) {
        els.chainSvg.innerHTML = "";
        return;
      }
      const joined = trailPts.join(" ");
      els.chainSvg.innerHTML = `
        <polyline points="${joined}" fill="none" stroke="rgba(56,189,248,0.88)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" />
        <polyline points="${joined}" fill="none" stroke="rgba(255,255,255,0.65)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      `;
    }

    function updateSelectionVisuals() {
      const path = State.selectedPath;
      const pathSet = path.length ? new Set(path) : null;
      const lastIdx = path.length ? path[path.length - 1] : -1;

      for (let idx = 0; idx < State.tileEls.length; idx++) {
        const tile = State.tileEls[idx];
        if (!tile) continue;
        tile.classList.toggle("selected", pathSet ? pathSet.has(idx) : false);
        tile.classList.toggle("selected-last", idx === lastIdx);
      }

      renderSwipeSvgTrail();

      // Update live word preview
      const word = path.map(i => State.board[i]).join("");
      els.liveWordText.textContent = word;
      if (word.length >= State.config.minLen) {
        els.liveWordPts.textContent = `+${basePoints(word)}`;
        els.liveWordPts.classList.remove("hidden");
      } else {
        els.liveWordPts.classList.add("hidden");
      }

      if (path.length > 0) {
        els.feedbackToast.classList.add("hidden");
        els.tapActions.classList.toggle("hidden", State.isSwiping);
      } else {
        els.feedbackToast.classList.remove("hidden");
        els.tapActions.classList.add("hidden");
      }
    }

    function clearSelection() {
      State.selectedPath = [];
      State.typedBuffer = "";
      updateSelectionVisuals();
    }

    function setFeedback(msg, tone = "neutral") {
      els.feedbackToast.textContent = msg;
      els.feedbackToast.className = "text-xs font-bold " + (
        tone === "good" ? "text-emerald-400" :
        tone === "warn" ? "text-amber-300" :
        tone === "bad" ? "text-rose-400" : "text-slate-400"
      );
    }

    const ALL_FLASH_CLASSES = ["valid-expand", "valid-flash", "dup-expand", "dup-flash", "invalid-expand", "invalid-flash"];
    function flashTiles(indices, kind, colorDelayMs, totalMs) {
      const expandCls = `${kind}-expand`;
      const flashCls = `${kind}-flash`;
      for (let i = 0; i < indices.length; i++) {
        const tile = State.tileEls[indices[i]];
        if (!tile) continue;
        clearTimeout(tile._flashT1);
        clearTimeout(tile._flashT2);
        tile.classList.remove(...ALL_FLASH_CLASSES);
        void tile.offsetWidth;
        tile.classList.add(expandCls);
        tile._flashT1 = setTimeout(() => tile.classList.add(flashCls), colorDelayMs);
        tile._flashT2 = setTimeout(() => tile.classList.remove(expandCls, flashCls), totalMs);
      }
    }

    function submitCurrentWord() {
      if (State.selectedPath.length === 0) return;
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

      if (!Dictionary.has(word)) {
        State.invalidsThisRound++;
        State.invalidLockUntil = Date.now() + 150;
        AudioEngine.wordInvalid();
        HapticsEngine.trigger("invalid");
        flashTiles(usedPath, "invalid", 40, 190);
        els.boardWrap.classList.remove("board-shake");
        void els.boardWrap.offsetWidth;
        els.boardWrap.classList.add("board-shake");
        setFeedback(`"${word.toUpperCase()}" not in word bank`, "bad");
        return;
      }

      // Valid word!
      const pts = basePoints(word);
      State.foundSet.add(word);
      State.foundWords.unshift({ word, pts });

      flashTiles(usedPath, "valid", 85, 400);

      // Survival mode time boost
      let boostText = "";
      if (State.config.mode === "survival") {
        const boost = survivalBoost(word);
        State.timeLeft = Math.min(60, State.timeLeft + boost);
        State.maxTime = Math.max(State.maxTime, State.timeLeft);
        boostText = ` · +${boost}s!`;
        els.hudTimeBoost.textContent = `+${boost}s`;
        els.hudTimeBoost.classList.remove("hidden");
        setTimeout(() => els.hudTimeBoost.classList.add("hidden"), 900);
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
    let swipeGeometry = null;
    let swipePointerRel = null;
    function captureSwipeGeometry() {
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
      swipeGeometry = { wrapRect, tiles };
    }

    function tileFromPoint(clientX, clientY, requireInnerHit = false, prevIdx = -1) {
      // Best-practice Boggle/Strands Uniform Inscribed-Circle Hit-Testing:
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
      if (w.length >= State.activeMinLen && Dictionary.has(w)) {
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
      if (State.screen !== "game" || State.isPaused || Date.now() < State.invalidLockUntil) return;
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
      State.pointerMovedTiles = false;
      State.typedBuffer = "";
      State.selectedPath = [idx];
      swipePointerRel = `${(e.clientX - swipeGeometry.wrapRect.left).toFixed(1)},${(e.clientY - swipeGeometry.wrapRect.top).toFixed(1)}`;
      AudioEngine.tileSelect(0);
      HapticsEngine.trigger("select");
      updateSelectionVisuals();
    });

    window.addEventListener("pointermove", (e) => {
      if (!State.isSwiping || State.screen !== "game") return;
      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : null;
      let changed = false;
      if (events && events.length > 0) {
        for (let i = 0; i < events.length; i++) {
          if (handleSwipeSample(events[i].clientX, events[i].clientY)) changed = true;
        }
      } else {
        changed = handleSwipeSample(e.clientX, e.clientY);
      }
      // Update live fingertip rubber-band line even while gliding across the gap between tiles
      if (!changed && swipeGeometry && swipePointerRel && State.selectedPath.length >= 1) {
        renderSwipeSvgTrail();
      }
    });

    function finishSwipeGesture() {
      if (!State.isSwiping) return;
      State.isSwiping = false;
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
    function findPathForPrefix(prefix) {
      const target = prefix.toLowerCase();
      if (!target) return [];
      const size = State.activeGridSize;
      const visited = new Uint8Array(size * size);

      function dfs(idx, pos, path) {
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
              }
            }
          }
        }
        visited[idx] = 0;
        path.pop();
        return null;
      }

      for (let i = 0; i < size * size; i++) {
        const res = dfs(i, 0, []);
        if (res) return res;
      }
      return null;
    }

    window.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
      const isTextInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);

      // Block accidental browser Back/Forward & directional navigation keys everywhere outside text inputs
      if (!isTextInput) {
        if (
          e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight" ||
          e.key === "BrowserBack" || e.key === "BrowserForward" ||
          ((e.altKey || e.metaKey) && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "[" || e.key === "]"))
        ) {
          e.preventDefault();
          return;
        }
        if (e.key === "Backspace" && (State.screen !== "game" || State.isPaused)) {
          e.preventDefault();
          return;
        }
      }

      if (State.screen !== "game" || State.isPaused) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (State.typedBuffer.length >= State.config.minLen) State.usedKeyboardThisRound = true;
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
      if (State.screen !== "game" || State.isPaused) return;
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
    function formatTime(sec) {
      const s = Math.max(0, sec);
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }

    function updateHUD() {
      els.hudTimer.textContent = formatTime(State.timeLeft);
      const pct = Math.max(0, Math.min(100, (State.timeLeft / Math.max(1, State.maxTime)) * 100));
      els.timerBar.style.width = `${pct}%`;

      if (State.timeLeft <= 10) {
        els.timerBox.classList.add("timer-urgent");
        els.hudTimer.className = "font-display text-2xl font-bold tracking-wider text-rose-300 tabular-nums leading-none";
      } else if (State.timeLeft <= 20) {
        els.timerBox.classList.remove("timer-urgent");
        els.hudTimer.className = "font-display text-2xl font-bold tracking-wider text-[#ffe600] tabular-nums leading-none";
      } else {
        els.timerBox.classList.remove("timer-urgent");
        els.hudTimer.className = "font-display text-2xl font-bold tracking-wider text-white tabular-nums leading-none";
      }


    }

    function renderPartyRoster() {
      if (State.config.mode !== "party" || State.bots.length === 0) {
        els.partyFeedCard.classList.add("hidden");
        return;
      }
      els.partyFeedCard.classList.remove("hidden");

      const youPts = State.foundWords.reduce((s, item) => s + item.pts, 0);
      const entries = [
        { name: AvatarStore.getNickname(), avatar: "🎮", pts: youPts, isYou: true },
        ...State.bots.map(bot => {
          let pts = 0;
          bot.words.forEach(w => { pts += basePoints(w); });
          return { name: bot.name, avatar: bot.avatar, pts, isYou: false };
        })
      ];
      entries.sort((a, b) => b.pts - a.pts || (b.isYou ? 1 : 0) - (a.isYou ? 1 : 0));
      const topPts = entries.length ? entries[0].pts : 0;

      els.partyRoster.innerHTML = entries.map((p, idx) => {
        const crown = idx === 0 && topPts > 0 ? "👑" : "";
        const style = p.isYou
          ? "border-[#32f58c]/70 bg-[#2d0854]/85 text-white"
          : "border-white/15 bg-[#2d0854]/55 text-purple-100";
        return `
          <div class="flex min-w-0 items-center justify-between gap-1 rounded-full border ${style} px-2 py-1 text-[11px] font-extrabold shadow-sm">
            <span class="flex min-w-0 items-center gap-1 truncate">
              <span class="shrink-0">${crown || p.avatar}</span>
              <span class="truncate">${p.name}</span>
            </span>
            <span class="shrink-0 tabular-nums font-black ${p.isYou ? "text-[#32f58c]" : "text-[#ffe600]"}">${p.pts}</span>
          </div>
        `;
      }).join("");
    }

    // =========================================================================
    // 10B. SCORE HISTORY & LIFETIME STATS STORE (DUAL localStorage + IndexedDB + JSON BACKUP)
    // =========================================================================
    const HistoryStore = (() => {
      const STORAGE_KEY = "poggle_party_history_v1";
      const LEGACY_STORAGE_KEY = "boggle_party_history_v1";
      const IDB_NAME = "poggle_party_offline_stats_db";
      const IDB_STORE = "kv";
      let cache = [];
      let filterMode = "all";
      let clearArmed = false;
      let clearArmTimer = null;
      let storageModeLabel = "Checking offline storage…";

      function openStatsDb() {
        return new Promise((resolve) => {
          try {
            if (!window.indexedDB) return resolve(null);
            const req = indexedDB.open(IDB_NAME, 1);
            req.onupgradeneeded = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
          } catch (_) { resolve(null); }
        });
      }

      async function idbGet(key) {
        const db = await openStatsDb();
        if (!db) return null;
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(IDB_STORE, "readonly");
            const req = tx.objectStore(IDB_STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
          } catch (_) { resolve(null); }
        });
      }

      async function idbSet(key, val) {
        const db = await openStatsDb();
        if (!db) return false;
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(IDB_STORE, "readwrite");
            tx.objectStore(IDB_STORE).put(val, key);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
          } catch (_) { resolve(false); }
        });
      }

      function readLocal() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY) || (typeof LEGACY_STORAGE_KEY !== "undefined" ? localStorage.getItem(LEGACY_STORAGE_KEY) : null);
          const arr = raw ? JSON.parse(raw) : [];
          return Array.isArray(arr) ? arr : [];
        } catch (_) {
          return [];
        }
      }

      function writeLocal(entries) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
          return true;
        } catch (_) {
          return false;
        }
      }

      async function init() {
        // Request persistent storage on mobile Chrome so data isn't evicted
        let persisted = false;
        try {
          if (navigator.storage && navigator.storage.persist) {
            persisted = await navigator.storage.persist();
          }
        } catch (_) {}

        const localArr = readLocal();
        const idbArr = await idbGet(STORAGE_KEY);
        const merged = Array.isArray(idbArr) && idbArr.length >= localArr.length ? idbArr : localArr;
        cache = merged.slice(0, 50);

        // Mirror both ways if available
        const localOk = writeLocal(cache);
        const idbOk = await idbSet(STORAGE_KEY, cache);

        const proto = (window.location && window.location.protocol) || "";
        if (proto === "content:" || (!localOk && !idbOk)) {
          storageModeLabel = "⚠️ Opened from a temporary Android file URI (content://) — browser storage may reset. Use Export/Import JSON or open from an https:// host (e.g., GitHub Pages / Netlify) + Add to Home Screen.";
        } else if (proto === "file:") {
          storageModeLabel = `✅ Local file storage active (${idbOk ? "IndexedDB" : "localStorage"}) — keep the file in the same folder on your phone, or use Export JSON for backup.`;
        } else {
          storageModeLabel = `✅ Offline storage active (${localOk && idbOk ? "IndexedDB + localStorage" : idbOk ? "IndexedDB" : "localStorage"}${persisted ? " · persistent lock granted" : ""}).`;
        }

        renderLobbyStrip();
        updateHealthBanner();
      }

      function updateHealthBanner() {
        const el = document.getElementById("storageHealthBar");
        if (el) el.textContent = storageModeLabel;
      }

      function load() {
        if (!cache.length) {
          const localArr = readLocal();
          if (localArr.length) cache = localArr;
        }
        return cache;
      }

      function save(entries) {
        cache = entries.slice(0, 50);
        writeLocal(cache);
        idbSet(STORAGE_KEY, cache);
      }

      function record(entry) {
        const list = load().slice();
        list.unshift(entry);
        save(list);
        renderLobbyStrip();
      }

      function exportBackup() {
        const payload = {
          app: "poggle_party_clone",
          exportedAt: new Date().toISOString(),
          history: load()
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `poggle-party-stats-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }

      async function importBackup(file) {
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.history) ? parsed.history : null);
          if (!incoming) return;
          // Merge by timestamp to avoid duplicates
          const existing = load();
          const seen = new Set(existing.map(x => x.ts));
          const merged = [...existing];
          incoming.forEach(item => {
            if (item && typeof item.score === "number" && !seen.has(item.ts)) {
              merged.push(item);
              seen.add(item.ts);
            }
          });
          merged.sort((a, b) => (b.ts || 0) - (a.ts || 0));
          save(merged);
          renderLobbyStrip();
          renderStatsScreen();
          const el = document.getElementById("storageHealthBar");
          if (el) el.textContent = `✅ Imported ${incoming.length} round(s) into your history!`;
        } catch (_) {
          const el = document.getElementById("storageHealthBar");
          if (el) el.textContent = "⚠️ Could not read that JSON backup file.";
        }
      }

      function computeSummary(list) {
        let highScore = null;
        let longestWord = "";
        let longestMeta = "";
        let mostWords = 0;
        let mostWordsMeta = "";
        let mpGames = 0;
        let mpWins = 0;
        let bestSurvivalSec = 0;

        list.forEach(item => {
          if (!highScore || item.score > highScore.score) highScore = item;
          if (item.longest && item.longest.length > longestWord.length) {
            longestWord = item.longest;
            longestMeta = `${item.longest.length} letters · ${item.gridSize}×${item.gridSize}`;
          }
          if (item.wordCount > mostWords) {
            mostWords = item.wordCount;
            mostWordsMeta = `${item.gridSize}×${item.gridSize} ${item.mode === "survival" ? "Survival" : item.durationSec + "s"}`;
          }
          if (item.mode === "party" && item.playerCount > 1) {
            mpGames++;
            if (item.rank === 1) mpWins++;
          }
          if (item.mode === "survival" && item.durationSec > bestSurvivalSec) {
            bestSurvivalSec = item.durationSec;
          }
        });
        return { highScore, longestWord, longestMeta, mostWords, mostWordsMeta, mpGames, mpWins, bestSurvivalSec, total: list.length };
      }

      function renderLobbyStrip() {
        const list = load();
        const dockBest = document.getElementById("dockBestScore");
        if (!dockBest) return;
        if (!list.length) {
          dockBest.textContent = "Best: —";
          return;
        }
        const s = computeSummary(list);
        dockBest.textContent = s.highScore ? `Best: ${s.highScore.score}` : "Best: —";
      }

      function renderStatsScreen() {
        updateHealthBanner();
        const list = load();
        const s = computeSummary(list);

        document.getElementById("statHighScore").textContent = s.highScore ? `${s.highScore.score}` : "—";
        document.getElementById("statHighScoreMeta").textContent = s.highScore
          ? `${s.highScore.gridSize}×${s.highScore.gridSize} · ${s.highScore.mode === "survival" ? "Survival" : s.highScore.durationSec + "s"}`
          : "No rounds yet";

        document.getElementById("statLongestWord").textContent = s.longestWord || "—";
        document.getElementById("statLongestMeta").textContent = s.longestMeta || "Play a round!";

        document.getElementById("statMostWords").textContent = s.mostWords ? String(s.mostWords) : "—";
        document.getElementById("statMostWordsMeta").textContent = s.mostWordsMeta || "Single round";

        document.getElementById("statWinSummary").textContent = s.mpGames > 0 ? `${s.mpWins}/${s.mpGames} W` : String(s.total);
        document.getElementById("statBestSurvival").textContent = s.bestSurvivalSec > 0
          ? `Best survival: ${formatTime(s.bestSurvivalSec)}`
          : `${s.total} total round${s.total === 1 ? "" : "s"}`;

        const filtered = filterMode === "all" ? list : list.filter(x => x.mode === filterMode);
        document.getElementById("historyCountLabel").textContent = `${filtered.length} round${filtered.length === 1 ? "" : "s"} shown`;

        const box = document.getElementById("historyListContainer");
        if (!filtered.length) {
          box.innerHTML = `<div class="rounded-2xl border border-white/10 bg-[#170b42]/70 p-6 text-center text-xs text-slate-300">No completed rounds yet in this category. Finish a game to log your scores and longest words!</div>`;
          return;
        }

        box.innerHTML = filtered.map(item => {
          const dt = new Date(item.ts);
          const dateStr = isNaN(dt.getTime()) ? "" : dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
          const modeLabel = item.mode === "daily"
            ? `Daily · 90s`
            : item.mode === "survival"
              ? `Survival · ${formatTime(item.durationSec)}`
              : `Party · ${item.durationSec}s`;
          const badge = item.mode === "party" && item.playerCount > 1
            ? (item.rank === 1
                ? `<span class="rounded-lg border-2 border-[#170838] bg-[#ffe600] px-2 py-0.5 text-[10px] font-black text-[#170838]">🏆 #1/${item.playerCount}</span>`
                : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200">#${item.rank}/${item.playerCount}</span>`)
            : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">${item.mode === "daily" ? "📅 Daily" : (item.mode === "survival" ? "⏱️ Survival" : "Solo")}</span>`;

          return `
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#170838] bg-[#2a166b]/85 px-3.5 py-2.5 text-xs">
              <div class="space-y-0.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${badge}
                  <span class="font-extrabold text-white">${item.gridSize}×${item.gridSize} · ${modeLabel}</span>
                  <span class="text-[11px] text-slate-300">· ${dateStr}</span>
                </div>
                <div class="text-[11px] text-slate-200">
                  Words: <b>${item.wordCount}</b>${item.uniqueCount ? ` (${item.uniqueCount} unique 2×)` : ""} · Longest: <b class="uppercase text-[#32f58c]">${item.longest || "—"}</b>
                </div>
              </div>
              <div class="text-right">
                <div class="font-display text-xl font-black text-[#ffe600] leading-none">${item.score}</div>
                <div class="text-[10px] font-bold uppercase text-slate-300">pts</div>
              </div>
            </div>
          `;
        }).join("");
      }

      function setFilter(f) {
        filterMode = f;
        renderStatsScreen();
      }

      function handleClearClick(btn) {
        if (!clearArmed) {
          clearArmed = true;
          btn.textContent = "Confirm Clear?";
          clearArmTimer = setTimeout(() => {
            clearArmed = false;
            btn.textContent = "Clear";
          }, 3500);
          return;
        }
        clearArmed = false;
        if (clearArmTimer) clearTimeout(clearArmTimer);
        btn.textContent = "Clear";
        cache = [];
        try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
        idbSet(STORAGE_KEY, []);
        renderLobbyStrip();
        renderStatsScreen();
      }

      return { init, record, renderLobbyStrip, renderStatsScreen, setFilter, handleClearClick, exportBackup, importBackup };
    })();

    // =========================================================================
    // 10B-2. ACHIEVEMENTS & TROPHY ROOM STORE (80 MILESTONES: 20 PER CATEGORY)
    // =========================================================================
    const AchievementsStore = (() => {
      const STORAGE_KEY = "poggle_party_achievements_v1";
      const LEGACY_STORAGE_KEY = "boggle_party_achievements_v1";
      let activeFilter = "all";

      const CAT_META = {
        easy:      { label: "Easy",      cls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30" },
        difficult: { label: "Difficult", cls: "bg-rose-500/20 text-rose-300 border-rose-400/30" },
        grindy:    { label: "Grindy",    cls: "bg-amber-500/20 text-amber-300 border-amber-400/30" },
        silly:     { label: "Silly",     cls: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/30" }
      };

      const DEFS = [
        // ---- EASY (20) ----
        { id: "first_round",   cat: "easy", icon: "🎬", title: "First Round",        desc: "Complete your very first game",                     target: 1,   metric: p => p.roundsPlayed },
        { id: "first_five",    cat: "easy", icon: "🖐️", title: "High Five Words",    desc: "Find 5+ words in a single round",                   target: 5,   metric: p => p.bestWordsInRound },
        { id: "warm_up_10",    cat: "easy", icon: "✍️", title: "Warming Up",         desc: "Find 10+ words in a single round",                  target: 10,  metric: p => p.bestWordsInRound },
        { id: "solo_play",     cat: "easy", icon: "🎧", title: "Solo Explorer",      desc: "Complete a 1-player Solo round",                    target: 1,   metric: p => p.soloRounds },
        { id: "party_win",     cat: "easy", icon: "👑", title: "Party Champion",     desc: "Finish #1 against bots in Party Mode",              target: 1,   metric: p => p.partyWins },
        { id: "easy_win",      cat: "easy", icon: "🧸", title: "Easy Peasy",         desc: "Finish #1 on Easy bot difficulty",                  target: 1,   metric: p => p.easyWins },
        { id: "fresh_angle",   cat: "easy", icon: "🔄", title: "Fresh Perspective",  desc: "Rotate the board 90° during a round",               target: 1,   metric: p => p.totalRotates },
        { id: "little_nudge",  cat: "easy", icon: "💡", title: "Little Nudge",       desc: "Use a lightbulb hint during a round",               target: 1,   metric: p => p.totalHints },
        { id: "daily_1",       cat: "easy", icon: "📅", title: "Day One",            desc: "Complete your first Daily Puzzle",                  target: 1,   metric: p => p.bestDailyStreak },
        { id: "surv_start",    cat: "easy", icon: "⏳", title: "Survival Starter",   desc: "Play your first Survival Mode round",               target: 1,   metric: p => p.survivalRounds },
        { id: "word_5",        cat: "easy", icon: "🔤", title: "Five-Letter Fan",    desc: "Find a 5+ letter word in any round",                target: 5,   metric: p => p.longestWordLen },
        { id: "word_6",        cat: "easy", icon: "📏", title: "Wordsmith",          desc: "Find a 6+ letter word in any round",                target: 6,   metric: p => p.longestWordLen },
        { id: "unique_3",      cat: "easy", icon: "✨", title: "Double Trouble",     desc: "Score 3+ unique (2×) words in one Party round",     target: 3,   metric: p => p.bestUniqueInRound },
        { id: "streak_3_e",    cat: "easy", icon: "💨", title: "Speedy Trio",        desc: "Hit a 3+ word rapid streak (≤0.75s gaps)",          target: 3,   metric: p => p.bestStreak },
        { id: "score_25",      cat: "easy", icon: "🪙", title: "Quarter Score",      desc: "Score 25+ points in a single round",                target: 25,  metric: p => p.bestScore },
        { id: "score_50",      cat: "easy", icon: "🥈", title: "Half Century",       desc: "Score 50+ points in a single round",                target: 50,  metric: p => p.bestScore },
        { id: "blitz_30",      cat: "easy", icon: "⚡", title: "Quick Sprint",       desc: "Finish a 30-second Party blitz round",              target: 1,   metric: p => p.blitzRounds },
        { id: "grid_5x5",      cat: "easy", icon: "🟦", title: "Big Board Beginner", desc: "Complete a round on a 5×5 grid",                    target: 1,   metric: p => (p.gridsPlayed || []).includes(5) ? 1 : 0 },
        { id: "grid_6x6",      cat: "easy", icon: "🟪", title: "Super Grid Sampler", desc: "Complete a round on a 6×6 grid",                    target: 1,   metric: p => (p.gridsPlayed || []).includes(6) ? 1 : 0 },
        { id: "clean_round",   cat: "easy", icon: "🧼", title: "Clean Sweep",        desc: "Finish a round (5+ words) with 0 invalid guesses",  target: 1,   metric: p => p.cleanRounds },

        // ---- DIFFICULT (20) ----
        { id: "hard_slayer",   cat: "difficult", icon: "🔥", title: "Hard Bot Slayer",    desc: "Beat Hard bots in a Party Mode round",              target: 1,   metric: p => p.hardWins },
        { id: "full_house_hd", cat: "difficult", icon: "🏆", title: "Full House Crusher", desc: "Win a 4-player Party round on Hard difficulty",     target: 1,   metric: p => p.hard4pWins },
        { id: "med_4p_win",    cat: "difficult", icon: "🎯", title: "Medium Master",      desc: "Win a 4-player Party round on Medium difficulty",   target: 1,   metric: p => p.med4pWins },
        { id: "word_8",        cat: "difficult", icon: "💎", title: "Lexicon Legend",     desc: "Find an 8+ letter word in any round",               target: 8,   metric: p => p.longestWordLen },
        { id: "word_9",        cat: "difficult", icon: "🦖", title: "9-Letter Monster",   desc: "Find a 9+ letter word in any round",                target: 9,   metric: p => p.longestWordLen },
        { id: "word_10",       cat: "difficult", icon: "👑", title: "10-Letter Titan",    desc: "Find a 10-letter word in any round",                target: 10,  metric: p => p.longestWordLen },
        { id: "speed_5",       cat: "difficult", icon: "⚡", title: "Speed Demon",        desc: "Hit a 5+ word rapid streak (≤0.75s gaps)",          target: 5,   metric: p => p.bestStreak },
        { id: "speed_7",       cat: "difficult", icon: "🚀", title: "Untouchable Blur",   desc: "Hit a 7+ word rapid streak (≤0.75s gaps)",          target: 7,   metric: p => p.bestStreak },
        { id: "unique_15",     cat: "difficult", icon: "🌟", title: "Unique Genius",      desc: "Score 15+ unique (2×) words in one Party round",    target: 15,  metric: p => p.bestUniqueInRound },
        { id: "score_200",     cat: "difficult", icon: "💯", title: "Double Century",     desc: "Score 200+ points in a single round",               target: 200, metric: p => p.bestScore },
        { id: "score_300",     cat: "difficult", icon: "🌠", title: "Triple Century",     desc: "Score 300+ points in a single round",               target: 300, metric: p => p.bestScore },
        { id: "words_50",      cat: "difficult", icon: "⚙️", title: "Word Machine",       desc: "Find 50+ words in a single round",                  target: 50,  metric: p => p.bestWordsInRound },
        { id: "words_75",      cat: "difficult", icon: "🌋", title: "Seventy-Five Club",  desc: "Find 75+ words in a single round",                  target: 75,  metric: p => p.bestWordsInRound },
        { id: "sharpshooter",  cat: "difficult", icon: "🏹", title: "Sharpshooter",       desc: "Find 20+ words in a round with 0 invalid guesses",  target: 1,   metric: p => p.sharpshooterRounds },
        { id: "no_hint_hard",  cat: "difficult", icon: "🧠", title: "No Hints Needed",    desc: "Beat Hard bots without using a single hint",        target: 1,   metric: p => p.hardNoHintWins },
        { id: "blitz_boss",    cat: "difficult", icon: "🏎️", title: "Blitz Boss",         desc: "Score 30+ points in a 30-second round",             target: 30,  metric: p => p.bestBlitzScore },
        { id: "strict_4_win",  cat: "difficult", icon: "🔒", title: "Strictly Four",      desc: "Win a Party round with 4+ min word length",         target: 1,   metric: p => p.min4Wins },
        { id: "strict_5_win",  cat: "difficult", icon: "🗝️", title: "Five-Letter Purist", desc: "Win a Party round with 5+ min word length",         target: 1,   metric: p => p.min5Wins },
        { id: "surv_120",      cat: "difficult", icon: "🛡️", title: "Two-Min Survivor",   desc: "Survive 2+ minutes (120s) in Survival Mode",        target: 120, metric: p => p.bestSurvivalSec },
        { id: "blowout_40",    cat: "difficult", icon: "🥊", title: "Uncontested",        desc: "Win a Party round by 40+ points over 2nd place",    target: 40,  metric: p => p.bestWinMargin },

        // ---- GRINDY (20) ----
        { id: "collector_250",  cat: "grindy", icon: "📚", title: "Word Collector",       desc: "Find 250 total words across all rounds",            target: 250,   metric: p => p.totalWords },
        { id: "collector_1k",   cat: "grindy", icon: "🏛️", title: "Walking Dictionary",   desc: "Find 1,000 total words across all rounds",          target: 1000,  metric: p => p.totalWords },
        { id: "collector_2500", cat: "grindy", icon: "🐉", title: "Grand Lexicographer",  desc: "Find 2,500 total words across all rounds",          target: 2500,  metric: p => p.totalWords },
        { id: "collector_5k",   cat: "grindy", icon: "🌌", title: "Five Thousand Club",   desc: "Find 5,000 total words across all rounds",          target: 5000,  metric: p => p.totalWords },
        { id: "collector_10k",  cat: "grindy", icon: "👑", title: "Ten Thousand Titan",   desc: "Find 10,000 total words across all rounds",         target: 10000, metric: p => p.totalWords },
        { id: "pts_1k",         cat: "grindy", icon: "💰", title: "Point Hoarder",        desc: "Earn 1,000 lifetime points across all rounds",      target: 1000,  metric: p => p.totalPoints },
        { id: "pts_5k",         cat: "grindy", icon: "🏦", title: "Score Tycoon",         desc: "Earn 5,000 lifetime points across all rounds",      target: 5000,  metric: p => p.totalPoints },
        { id: "pts_15k",        cat: "grindy", icon: "💎", title: "Point Mogul",          desc: "Earn 15,000 lifetime points across all rounds",     target: 15000, metric: p => p.totalPoints },
        { id: "rounds_25",      cat: "grindy", icon: "🎟️", title: "Party Regular",        desc: "Complete 25 total rounds",                          target: 25,    metric: p => p.roundsPlayed },
        { id: "rounds_50",      cat: "grindy", icon: "🎉", title: "Fifty Rounds Deep",    desc: "Complete 50 total rounds",                          target: 50,    metric: p => p.roundsPlayed },
        { id: "rounds_100",     cat: "grindy", icon: "🎪", title: "Life of the Party",    desc: "Complete 100 total rounds",                         target: 100,   metric: p => p.roundsPlayed },
        { id: "rounds_250",     cat: "grindy", icon: "🏆", title: "Quarter-Thousand",     desc: "Complete 250 total rounds",                         target: 250,   metric: p => p.roundsPlayed },
        { id: "grid_master",    cat: "grindy", icon: "📐", title: "Grid Master",          desc: "Play on all 3 grid sizes (4×4, 5×5, 6×6)",          target: 3,     metric: p => (p.gridsPlayed || []).length },
        { id: "daily_7",        cat: "grindy", icon: "🗓️", title: "Daily Devotee",        desc: "Reach a 7-day Daily Puzzle streak",                 target: 7,     metric: p => p.bestDailyStreak },
        { id: "daily_30",       cat: "grindy", icon: "📆", title: "Daily Month",          desc: "Reach a 30-day Daily Puzzle streak",                target: 30,    metric: p => p.bestDailyStreak },
        { id: "wins_10",        cat: "grindy", icon: "🥇", title: "Ten-Time Champ",       desc: "Win 10 Party Mode rounds against bots",             target: 10,    metric: p => p.partyWins },
        { id: "wins_25",        cat: "grindy", icon: "🏅", title: "Twenty-Five Wins",     desc: "Win 25 Party Mode rounds against bots",             target: 25,    metric: p => p.partyWins },
        { id: "wins_50",        cat: "grindy", icon: "👑", title: "Fifty-Time Legend",    desc: "Win 50 Party Mode rounds against bots",             target: 50,    metric: p => p.partyWins },
        { id: "hard_vet_10",    cat: "grindy", icon: "⚔️", title: "Hard Mode Veteran",    desc: "Beat Hard bots 10 times",                           target: 10,    metric: p => p.hardWins },
        { id: "long_arch_50",   cat: "grindy", icon: "📜", title: "Long-Word Archivist",  desc: "Find 50 total words of 6+ letters across rounds",   target: 50,    metric: p => p.totalLongWords },

        // ---- SILLY (20) ----
        { id: "dizzy_5",        cat: "silly", icon: "🌀", title: "Dizzy Spells",         desc: "Rotate the board 5+ times in a single round",       target: 5,  metric: p => p.maxRotatesInRound },
        { id: "butterfingers",  cat: "silly", icon: "🙈", title: "Butterfingers",        desc: "Submit 8+ invalid words in a single round",         target: 8,  metric: p => p.maxInvalidsInRound },
        { id: "broken_record",  cat: "silly", icon: "🦜", title: "Broken Record",        desc: "Try submitting an already-found word 3+ times",     target: 3,  metric: p => p.maxDupesInRound },
        { id: "qu_word",        cat: "silly", icon: "🧀", title: "Qu-te Little Word",    desc: "Find any valid word containing QU",                 target: 1,  metric: p => p.foundQuWords },
        { id: "rare_letter",    cat: "silly", icon: "🔤", title: "Scrabble Flex",        desc: "Find a word containing X, Z, or J",                 target: 1,  metric: p => p.foundRareLetterWords },
        { id: "minimalist",     cat: "silly", icon: "🐌", title: "Minimalist",           desc: "Finish a round with 1 to 3 words (hey, it counts)", target: 1,  metric: p => p.minimalistRounds },
        { id: "zero_zen",       cat: "silly", icon: "🧘", title: "Zero-Point Zen",       desc: "Finish a round with 0 words (just vibing)",         target: 1,  metric: p => p.zeroWordRounds },
        { id: "survivor_6x6",   cat: "silly", icon: "⏱️", title: "Max Survivor",         desc: "Expand all the way to 6×6 in Survival Mode",        target: 1,  metric: p => p.survivalMaxGrid ? 1 : 0 },
        { id: "night_owl",      cat: "silly", icon: "🦉", title: "Night Owl",            desc: "Finish a round between midnight and 5 AM",          target: 1,  metric: p => p.nightOwlRounds },
        { id: "early_bird",     cat: "silly", icon: "🐦", title: "Early Bird",           desc: "Finish a round between 5 AM and 8 AM",              target: 1,  metric: p => p.earlyBirdRounds },
        { id: "lunch_poggle",   cat: "silly", icon: "🥪", title: "Lunch Break Poggle",   desc: "Finish a round between 12 PM and 2 PM",             target: 1,  metric: p => p.lunchRounds },
        { id: "palindrome",     cat: "silly", icon: "🪞", title: "Palindrome Party",     desc: "Find a palindrome word (reads same backwards!)",    target: 1,  metric: p => p.foundPalindromes },
        { id: "vowel_overload", cat: "silly", icon: "🫧", title: "Vowel Overload",       desc: "Find a single word containing 4+ vowels",           target: 1,  metric: p => p.foundVowelHeavy },
        { id: "double_letters", cat: "silly", icon: "👯", title: "Seeing Double",        desc: "Find a word with consecutive double letters",       target: 1,  metric: p => p.foundDoubleLetters },
        { id: "same_letter_3",  cat: "silly", icon: "🅰️", title: "Alliteration Fan",     desc: "Find 4+ words starting with the same letter",       target: 4,  metric: p => p.maxSameStartInRound },
        { id: "pluralizer",     cat: "silly", icon: "🐑", title: "Pluralizer",           desc: "Find both a word and its -s plural in one round",   target: 1,  metric: p => p.foundPluralPairs },
        { id: "pause_fan",      cat: "silly", icon: "⏸️", title: "Hold That Thought",    desc: "Pause the game 3+ times in a single round",         target: 3,  metric: p => p.maxPausesInRound },
        { id: "hint_addict",    cat: "silly", icon: "🔦", title: "Lamp Lover",           desc: "Tap the lightbulb hint 5+ times in one round",      target: 5,  metric: p => p.maxHintsInRound },
        { id: "kbd_warrior",    cat: "silly", icon: "⌨️", title: "Keyboard Warrior",     desc: "Submit a valid word by typing on a keyboard",       target: 1,  metric: p => p.keyboardRounds },
        { id: "close_call",     cat: "silly", icon: "😅", title: "By a Whisker",         desc: "Win a Party round by 3 points or fewer",            target: 1,  metric: p => p.closeCallWins }
      ];

      function defaultData() {
        return {
          unlocked: {},
          progress: {
            roundsPlayed: 0,
            soloRounds: 0,
            survivalRounds: 0,
            blitzRounds: 0,
            partyWins: 0,
            easyWins: 0,
            med4pWins: 0,
            hardWins: 0,
            hard4pWins: 0,
            hardNoHintWins: 0,
            min4Wins: 0,
            min5Wins: 0,
            closeCallWins: 0,
            cleanRounds: 0,
            sharpshooterRounds: 0,
            longestWordLen: 0,
            bestStreak: 0,
            bestUniqueInRound: 0,
            bestScore: 0,
            bestBlitzScore: 0,
            bestWinMargin: 0,
            bestSurvivalSec: 0,
            bestWordsInRound: 0,
            gridsPlayed: [],
            survivalMaxGrid: false,
            bestDailyStreak: 0,
            totalWords: 0,
            totalPoints: 0,
            totalLongWords: 0,
            totalRotates: 0,
            totalHints: 0,
            maxRotatesInRound: 0,
            maxHintsInRound: 0,
            maxPausesInRound: 0,
            maxInvalidsInRound: 0,
            maxDupesInRound: 0,
            maxSameStartInRound: 0,
            foundQuWords: 0,
            foundRareLetterWords: 0,
            foundPalindromes: 0,
            foundVowelHeavy: 0,
            foundDoubleLetters: 0,
            foundPluralPairs: 0,
            minimalistRounds: 0,
            zeroWordRounds: 0,
            nightOwlRounds: 0,
            earlyBirdRounds: 0,
            lunchRounds: 0,
            keyboardRounds: 0
          }
        };
      }

      function load() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY) || (typeof LEGACY_STORAGE_KEY !== "undefined" ? localStorage.getItem(LEGACY_STORAGE_KEY) : null);
          if (!raw) return defaultData();
          const parsed = JSON.parse(raw);
          return {
            unlocked: parsed.unlocked || {},
            progress: { ...defaultData().progress, ...(parsed.progress || {}) }
          };
        } catch (_) {
          return defaultData();
        }
      }

      function save(data) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (_) {}
      }

      function evaluateRound(ctx) {
        const data = load();
        const p = data.progress;
        p.roundsPlayed++;
        if (ctx.playerCount === 1 && ctx.mode === "party") p.soloRounds++;
        if (ctx.mode === "survival") {
          p.survivalRounds++;
          p.bestSurvivalSec = Math.max(p.bestSurvivalSec, ctx.durationSec);
        }
        if (ctx.mode === "party" && ctx.durationSec === 30) {
          p.blitzRounds++;
          p.bestBlitzScore = Math.max(p.bestBlitzScore, ctx.score);
        }

        p.totalWords += ctx.wordCount;
        p.totalPoints += ctx.score;
        p.totalLongWords += ctx.longWordsCount;
        p.bestScore = Math.max(p.bestScore, ctx.score);
        p.bestWordsInRound = Math.max(p.bestWordsInRound, ctx.wordCount);
        p.longestWordLen = Math.max(p.longestWordLen, ctx.longestLen);
        p.bestStreak = Math.max(p.bestStreak, ctx.maxStreak);
        p.bestUniqueInRound = Math.max(p.bestUniqueInRound, ctx.uniqueCount);
        if (!p.gridsPlayed.includes(ctx.gridSize)) p.gridsPlayed.push(ctx.gridSize);

        if (ctx.isPartyWin) {
          p.partyWins++;
          if (ctx.botSkill === "casual") p.easyWins++;
          if (ctx.botSkill === "sharp" && ctx.playerCount >= 4) p.med4pWins++;
          if (ctx.minLen === 4) p.min4Wins++;
          if (ctx.minLen >= 5) p.min5Wins++;
          if (ctx.winMargin > 0) p.bestWinMargin = Math.max(p.bestWinMargin, ctx.winMargin);
          if (ctx.winMargin >= 0 && ctx.winMargin <= 3) p.closeCallWins++;
        }
        if (ctx.beatHardBots) {
          p.hardWins++;
          if (ctx.playerCount >= 4) p.hard4pWins++;
          if (ctx.hints === 0) p.hardNoHintWins++;
        }
        if (ctx.mode === "survival" && ctx.gridSize >= 6) p.survivalMaxGrid = true;
        if (ctx.dailyStreak) p.bestDailyStreak = Math.max(p.bestDailyStreak, ctx.dailyStreak);

        if (ctx.wordCount >= 5 && ctx.invalids === 0) p.cleanRounds++;
        if (ctx.wordCount >= 20 && ctx.invalids === 0) p.sharpshooterRounds++;

        p.totalRotates += ctx.rotates;
        p.totalHints += ctx.hints;
        p.maxRotatesInRound = Math.max(p.maxRotatesInRound, ctx.rotates);
        p.maxHintsInRound = Math.max(p.maxHintsInRound, ctx.hints);
        p.maxPausesInRound = Math.max(p.maxPausesInRound, ctx.pauses);
        p.maxInvalidsInRound = Math.max(p.maxInvalidsInRound, ctx.invalids);
        p.maxDupesInRound = Math.max(p.maxDupesInRound, ctx.dupes);
        p.maxSameStartInRound = Math.max(p.maxSameStartInRound, ctx.maxSameStart);

        if (ctx.foundQu) p.foundQuWords++;
        if (ctx.foundRare) p.foundRareLetterWords++;
        if (ctx.foundPalindrome) p.foundPalindromes++;
        if (ctx.foundVowelHeavy) p.foundVowelHeavy++;
        if (ctx.foundDoubleLetter) p.foundDoubleLetters++;
        if (ctx.foundPluralPair) p.foundPluralPairs++;
        if (ctx.wordCount >= 1 && ctx.wordCount <= 3) p.minimalistRounds++;
        if (ctx.wordCount === 0) p.zeroWordRounds++;
        if (ctx.usedKeyboard) p.keyboardRounds++;

        const hr = new Date().getHours();
        if (hr >= 0 && hr < 5) p.nightOwlRounds++;
        if (hr >= 5 && hr < 8) p.earlyBirdRounds++;
        if (hr >= 12 && hr < 14) p.lunchRounds++;

        const newlyUnlocked = [];
        DEFS.forEach(def => {
          if (!data.unlocked[def.id] && def.metric(p) >= def.target) {
            data.unlocked[def.id] = Date.now();
            newlyUnlocked.push(def);
          }
        });

        save(data);
        renderDockCount();
        return newlyUnlocked;
      }

      function renderDockCount() {
        const data = load();
        const count = Object.keys(data.unlocked).length;
        const el = document.getElementById("dockAchCount");
        if (el) el.textContent = `${count} / ${DEFS.length}`;
      }

      function setFilter(cat) {
        activeFilter = cat;
        renderScreen();
      }

      function renderScreen() {
        const data = load();
        const p = data.progress;
        const unlockedCount = Object.keys(data.unlocked).length;

        const sub = document.getElementById("achSummarySub");
        if (sub) sub.textContent = `${unlockedCount} of ${DEFS.length} unlocked`;
        const bar = document.getElementById("achOverallBar");
        if (bar) bar.style.width = `${Math.round((unlockedCount / DEFS.length) * 100)}%`;

        const grid = document.getElementById("achievementsGrid");
        if (!grid) return;

        const list = activeFilter === "all" ? DEFS : DEFS.filter(d => d.cat === activeFilter);
        const sorted = list.slice().sort((a, b) => (data.unlocked[b.id] ? 1 : 0) - (data.unlocked[a.id] ? 1 : 0));

        grid.innerHTML = sorted.map(def => {
          const isUnlocked = !!data.unlocked[def.id];
          const cur = Math.min(def.target, def.metric(p));
          const pct = Math.min(100, Math.round((cur / def.target) * 100));
          const cm = CAT_META[def.cat];
          return `
            <div class="rounded-2xl border-2 ${isUnlocked ? "border-[#32f58c] bg-gradient-to-br from-[#2a166b] to-[#1b3a5c] shadow-[0_4px_0_#170838]" : "border-[#170838] bg-[#170b42]/80 opacity-85"} p-3">
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#170838] ${isUnlocked ? "bg-[#ffe600]" : "bg-[#2a166b] grayscale"} text-lg">${def.icon}</span>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-xs sm:text-sm font-black ${isUnlocked ? "text-white" : "text-slate-300"}">${def.title}</span>
                      <span class="rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${cm.cls}">${cm.label}</span>
                    </div>
                    <div class="text-[11px] text-slate-300 leading-snug mt-0.5">${def.desc}</div>
                  </div>
                </div>
                ${isUnlocked
                  ? '<span class="shrink-0 rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">✓</span>'
                  : `<span class="shrink-0 text-[10px] font-extrabold text-slate-400">${cur}/${def.target}</span>`
                }
              </div>
              <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/30">
                <div class="h-full rounded-full ${isUnlocked ? "bg-[#32f58c]" : "bg-[#ff2e93]"}" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        }).join("");
      }

      return { load, evaluateRound, renderDockCount, renderScreen, setFilter };
    })();

    // =========================================================================
    // 10C. HARD-BOT VICTORY CELEBRATION (OFFLINE 60FPS CONFETTI & STARBURST)
    // =========================================================================
    let celebrationRaf = null;

    function stopCelebration() {
      if (celebrationRaf) {
        cancelAnimationFrame(celebrationRaf);
        celebrationRaf = null;
      }
      const c = document.getElementById("celebrationCanvas");
      if (c) c.classList.add("hidden");
    }

    function launchHardWinCelebration() {
      stopCelebration();
      const canvas = document.getElementById("celebrationCanvas");
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      canvas.classList.remove("hidden");

      const COLORS = ["#ffe600", "#ff2e93", "#32f58c", "#38bdf8", "#ffffff", "#a855f7"];
      const particles = [];

      function addBurst(cx, cy, count) {
        for (let i = 0; i < count; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 3 + Math.random() * 9.5;
          particles.push({
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 4.5,
            w: 6 + Math.random() * 7,
            h: 4 + Math.random() * 6,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.28,
            color: COLORS[Math.floor(Math.random() * COLORS.length)],
            alpha: 1,
            shape: Math.random() < 0.25 ? "star" : "rect"
          });
        }
      }

      // Three staggered celebratory bursts across the screen
      addBurst(canvas.width * 0.5, canvas.height * 0.28, 70);
      setTimeout(() => {
        if (!canvas.classList.contains("hidden")) addBurst(canvas.width * 0.25, canvas.height * 0.35, 45);
      }, 320);
      setTimeout(() => {
        if (!canvas.classList.contains("hidden")) addBurst(canvas.width * 0.75, canvas.height * 0.35, 45);
      }, 620);

      const startAt = performance.now();
      function tick(now) {
        const elapsed = now - startAt;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.vy += 0.22; // gravity
          p.vx *= 0.99;
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vrot;
          if (elapsed > 2400) p.alpha -= 0.025;
          if (p.alpha <= 0 || p.y > canvas.height + 30) {
            particles.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          if (p.shape === "star") {
            ctx.beginPath();
            for (let s = 0; s < 5; s++) {
              const a = (s * 4 * Math.PI) / 5 - Math.PI / 2;
              const r = p.w * 0.65;
              if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
              else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
          ctx.restore();
        }

        if (particles.length > 0 && elapsed < 4200) {
          celebrationRaf = requestAnimationFrame(tick);
        } else {
          stopCelebration();
        }
      }
      celebrationRaf = requestAnimationFrame(tick);
    }

    // =========================================================================
    // 11. POGGLE PARTY SCOREBOARD (2x UNIQUE WORD SCORING)
    // =========================================================================
    function renderScoreboard() {
      const players = [
        { id: "you", name: AvatarStore.getNickname(), avatar: AvatarStore.getInlineBadgeHtml("h-7 w-7"), isYou: true, words: Array.from(State.foundSet) },
        ...State.bots.map(b => ({ id: b.id, name: b.name, avatar: b.avatar, isYou: false, words: Array.from(b.words) }))
      ];

      const isMultiplayer = players.length > 1;
      const wordCounts = new Map();
      players.forEach(p => {
        p.words.forEach(w => wordCounts.set(w, (wordCounts.get(w) || 0) + 1));
      });

      players.forEach(p => {
        let total = 0;
        let uniqueCount = 0;
        let longest = "";
        p.scored = p.words.map(w => {
          const base = basePoints(w);
          const unique = isMultiplayer && wordCounts.get(w) === 1;
          const pts = unique ? base * 2 : base;
          total += pts;
          if (unique) uniqueCount++;
          if (w.length > longest.length) longest = w;
          return { word: w, base, pts, unique };
        }).sort((a, b) => b.pts - a.pts || b.word.length - a.word.length);

        p.total = total;
        p.uniqueCount = uniqueCount;
        p.sharedCount = p.words.length - uniqueCount;
        p.longest = longest;
      });

      players.sort((a, b) => b.total - a.total || b.words.length - a.words.length);
      const top = players[0];
      const beatHardBots = isMultiplayer && top.isYou && State.config.botSkill === "pro";
      const prevHardWins = (typeof AchievementsStore !== "undefined" && AchievementsStore.load)
        ? (AchievementsStore.load().progress.hardWins || 0)
        : 0;
      const nextHardWinNum = beatHardBots ? prevHardWins + 1 : prevHardWins;
      const isHardMilestone = beatHardBots && (nextHardWinNum === 1 || nextHardWinNum === 5 || nextHardWinNum === 10);
      const hardBadgeEl = document.getElementById("hardWinBadge");
      if (hardBadgeEl) {
        if (isHardMilestone) {
          hardBadgeEl.textContent = nextHardWinNum === 1
            ? "🏆 CONGRATS! 1st Hard Mode Victory!"
            : nextHardWinNum === 5
              ? "🔥 CONGRATS! 5th Hard Mode Victory!"
              : "👑 CONGRATS! 10th Hard Mode Victory — Grandmaster!";
          hardBadgeEl.classList.remove("hidden");
        } else if (beatHardBots) {
          hardBadgeEl.textContent = `🏆 Hard Mode Defeated (Win #${nextHardWinNum})`;
          hardBadgeEl.classList.remove("hidden");
        } else {
          hardBadgeEl.classList.add("hidden");
        }
      }
      if (beatHardBots) {
        launchHardWinCelebration();
        AudioEngine.hardWinFanfare();
        HapticsEngine.trigger("valid");
      }

      const yourPlace = players.findIndex(p => p.isYou) + 1;
      const youPlayer = players.find(p => p.isYou);

      let dailyMeta = null;
      if (State.config.mode === "daily" && youPlayer) {
        dailyMeta = DailyStore.recordCompletion(State.dailyDateKey, youPlayer.total, youPlayer.words.length, youPlayer.longest || "");
      }

      els.winnerHeadline.textContent = State.config.mode === "daily"
        ? `📅 Daily Puzzle — ${youPlayer.total} pts`
        : isMultiplayer
          ? (top.isYou ? (top.name === "You" ? `🏆 You Win with ${top.total} pts!` : `🏆 ${top.name} Wins with ${top.total} pts!`) : `${youPlayer.name} Placed #${yourPlace} (${youPlayer.total} pts) · ${top.name} Wins`)
          : `🎉 Round Finished — ${top.total} pts`;

      const botDiffLabel = State.config.botSkill === "casual" ? "Easy" : State.config.botSkill === "sharp" ? "Med" : "Hard";
      els.winnerSubline.textContent = State.config.mode === "daily"
        ? `${State.dailyDateKey} · 4×4 Daily Board · 🔥 ${dailyMeta ? dailyMeta.streak : 1}-Day Streak${dailyMeta && !dailyMeta.isFirstToday ? ` (Official 1st try: ${dailyMeta.firstScore} pts)` : ""}`
        : State.config.mode === "survival"
          ? `Survival Mode · Survived ${formatTime(State.elapsedSec)} · Ended on ${State.survivalStage}×${State.survivalStage} Grid · Min ${State.config.minLen} Letters`
          : `${State.activeGridSize}×${State.activeGridSize} Grid · ${State.config.timerSec}s Party Round · Min ${State.config.minLen} Letters${isMultiplayer ? ` · ${botDiffLabel} Bots` : ""}`;

      // Podium Cards: Highlight YOU distinctly + tap any card to expand/collapse that player's words!
      els.podiumGrid.innerHTML = players.map((p, idx) => {
        const cardStyle = p.isYou
          ? (idx === 0
              ? "bg-gradient-to-b from-[#ff2e93] to-[#b91168] ring-[3px] ring-[#32f58c] shadow-[0_0_24px_rgba(50,245,140,0.45)]"
              : "bg-gradient-to-b from-[#1f4d7a] to-[#1a2b6b] ring-[3px] ring-[#32f58c] shadow-[0_0_22px_rgba(50,245,140,0.4)]")
          : "bg-gradient-to-b from-[#3b1b8c] to-[#23105c] opacity-95";
        return `
        <div class="podium-card shrink-0 rounded-2xl ${cardStyle} overflow-hidden">
          <button type="button" data-podium-toggle="${idx}" aria-expanded="false" class="w-full p-2.5 sm:p-3 text-left hover:brightness-105 active:brightness-95 transition">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-xl shrink-0">${p.avatar}</span>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 text-sm font-black text-white flex-wrap">
                    <span class="truncate">${p.name}</span>
                    ${p.isYou ? '<span class="rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">YOU</span>' : `<span class="rounded-md bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-purple-200">${botDiffLabel} Bot</span>`}
                    ${idx === 0 ? '<span title="1st Place">👑</span>' : ""}
                  </div>
                  <div class="text-[11px] font-bold ${p.isYou ? "text-[#32f58c]" : "text-slate-300"}">#${idx + 1} · ${p.words.length} words</div>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-2xl font-black leading-none ${p.isYou ? "text-[#ffe600]" : (idx === 0 ? "text-amber-200" : "text-white")}">${p.total}</div>
                <div class="text-[10px] uppercase tracking-wider text-slate-300">pts</div>
              </div>
            </div>
            <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-white/15 pt-2 text-[11px] text-slate-200">
              <span>${isMultiplayer ? `2× Unique: <b>${p.uniqueCount}</b>` : `Base Scoring`}</span>
              <span class="flex items-center gap-2">
                <span>Best: <b class="uppercase text-[#32f58c]">${p.longest || "—"}</b></span>
                <span data-podium-chev="${idx}" class="inline-block text-xs text-white/75 transition-transform duration-150">▾</span>
              </span>
            </div>
          </button>
          <div data-podium-words="${idx}" class="hidden border-t border-white/15 bg-black/25 px-3.5 py-2.5 flex max-h-[220px] flex-wrap content-start gap-1.5 overflow-y-auto">
            ${p.scored.length ? p.scored.map(item => `
              <span class="inline-flex items-center gap-1 rounded-lg border ${item.unique ? "border-amber-400/45 bg-amber-400/15" : "border-white/15 bg-white/10"} px-2 py-0.5 text-xs font-bold">
                <span class="uppercase ${item.unique ? "text-amber-200" : "text-white"}">${item.word}</span>
                <span class="text-[10px] ${item.unique ? "text-amber-300 font-black" : "text-slate-300"}">+${item.pts}${item.unique ? " (2×)" : ""}</span>
              </span>
            `).join("") : `<span class="text-xs text-slate-300/75 italic">No words found</span>`}
          </div>
        </div>
      `;
      }).join("");

      els.podiumGrid.querySelectorAll("[data-podium-toggle]").forEach(btn => {
        btn.addEventListener("click", () => {
          const i = btn.dataset.podiumToggle;
          const body = els.podiumGrid.querySelector(`[data-podium-words="${i}"]`);
          const chev = els.podiumGrid.querySelector(`[data-podium-chev="${i}"]`);
          if (!body) return;
          const isOpen = !body.classList.contains("hidden");
          // Collapse any other expanded player so cards stay tidy and never crowd each other
          els.podiumGrid.querySelectorAll("[data-podium-words]").forEach(el => {
            if (el !== body) el.classList.add("hidden");
          });
          els.podiumGrid.querySelectorAll("[data-podium-toggle]").forEach(b => {
            if (b !== btn) b.setAttribute("aria-expanded", "false");
          });
          els.podiumGrid.querySelectorAll("[data-podium-chev]").forEach(c => {
            if (c !== chev) c.style.transform = "";
          });
          body.classList.toggle("hidden", isOpen);
          btn.setAttribute("aria-expanded", String(!isOpen));
          if (chev) chev.style.transform = isOpen ? "" : "rotate(180deg)";
        });
      });

      const youObj = players.find(p => p.isYou);
      let isNewBest = false;
      const logicalGridSize = State.config.mode === "survival" ? State.survivalStage : State.activeGridSize;
      try {
        const pbKey = `poggle_pb_${State.config.mode}_${logicalGridSize}`;
        const legacyPbKey = `boggle_pb_${State.config.mode}_${logicalGridSize}`;
        const prevPb = Number(localStorage.getItem(pbKey) || localStorage.getItem(legacyPbKey) || "0");
        if (youObj.total > 0 && youObj.total > prevPb) {
          localStorage.setItem(pbKey, String(youObj.total));
          if (prevPb > 0) isNewBest = true;
        }
      } catch (_) {}
      if (isNewBest) {
        setTimeout(() => VoiceoverEngine.triggerCue("new_high"), 1600);
      }
      const yourRank = players.findIndex(p => p.isYou) + 1;
      HistoryStore.record({
        ts: Date.now(),
        mode: State.config.mode,
        gridSize: logicalGridSize,
        durationSec: State.config.mode === "survival" ? State.elapsedSec : State.config.timerSec,
        score: youObj.total,
        wordCount: youObj.words.length,
        uniqueCount: isMultiplayer ? youObj.uniqueCount : 0,
        longest: youObj.longest || "",
        rank: yourRank,
        playerCount: players.length
      });
      const yWords = youObj.words;
      const yWordSet = new Set(yWords);
      const foundQu = yWords.some(w => w.includes("qu"));
      const foundRare = yWords.some(w => /[xzj]/.test(w));
      const foundPalindrome = yWords.some(w => w.length >= 3 && w === w.split("").reverse().join(""));
      const foundVowelHeavy = yWords.some(w => (w.match(/[aeiou]/g) || []).length >= 4);
      const foundDoubleLetter = yWords.some(w => /(.)\1/.test(w));
      const foundPluralPair = yWords.some(w => yWordSet.has(w + "s"));
      const longWordsCount = yWords.filter(w => w.length >= 6).length;
      const startCounts = Object.create(null);
      let maxSameStart = 0;
      yWords.forEach(w => {
        const ch = w[0];
        startCounts[ch] = (startCounts[ch] || 0) + 1;
        if (startCounts[ch] > maxSameStart) maxSameStart = startCounts[ch];
      });
      const winMargin = (isMultiplayer && yourRank === 1 && players.length > 1) ? (players[0].total - players[1].total) : -1;

      const newlyUnlocked = AchievementsStore.evaluateRound({
        mode: State.config.mode,
        gridSize: logicalGridSize,
        durationSec: State.config.mode === "survival" ? State.elapsedSec : State.config.timerSec,
        minLen: State.config.minLen,
        botSkill: State.config.botSkill,
        score: youObj.total,
        wordCount: yWords.length,
        longWordsCount,
        uniqueCount: isMultiplayer ? youObj.uniqueCount : 0,
        longestLen: youObj.longest ? youObj.longest.length : 0,
        maxStreak: State.maxStreakThisRound,
        isPartyWin: isMultiplayer && yourRank === 1,
        beatHardBots,
        winMargin,
        playerCount: players.length,
        dailyStreak: dailyMeta ? dailyMeta.streak : 0,
        rotates: State.rotatesThisRound,
        hints: State.hintsThisRound,
        pauses: State.pausesThisRound,
        invalids: State.invalidsThisRound,
        dupes: State.dupesThisRound,
        maxSameStart,
        foundQu,
        foundRare,
        foundPalindrome,
        foundVowelHeavy,
        foundDoubleLetter,
        foundPluralPair,
        usedKeyboard: State.usedKeyboardThisRound
      });
      const achBanner = document.getElementById("newAchBanner");
      if (achBanner) {
        if (newlyUnlocked.length) {
          achBanner.innerHTML = `🏅 Achievement${newlyUnlocked.length > 1 ? "s" : ""} Unlocked: ` + newlyUnlocked.map(a => `${a.icon} ${a.title}`).join(" · ");
          achBanner.classList.remove("hidden");
        } else {
          achBanner.classList.add("hidden");
        }
      }
      els.scoreboardStatsLine.textContent = `You found ${youObj.words.length} of ${State.solvedWords.size} possible words${isNewBest ? " · 🏆 New Personal Best!" : ""}`;

      // Missed Words + "Almost Had It" (5+ letter extensions of words you found)
      const foundList = Array.from(State.foundSet).filter(w => w.length >= 3).sort((a, b) => b.length - a.length);
      const missed = [];
      for (const [w, path] of State.solvedWords.entries()) {
        if (!State.foundSet.has(w)) {
          let nearMissFrom = null;
          if (w.length >= 5 && foundList.length) {
            for (const f of foundList) {
              if (f.length < w.length && (w.startsWith(f) || w.endsWith(f))) {
                nearMissFrom = f;
                break;
              }
            }
          }
          missed.push({ word: w, pts: basePoints(w), path, nearMissFrom });
        }
      }
      missed.sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word));
      const mBadge = document.getElementById("resultsMissedCountBadge");
      if (mBadge) mBadge.textContent = `(${missed.length})`;
      const almostWords = missed.filter(m => m.nearMissFrom).slice(0, 60);
      const aBadge = document.getElementById("resultsAlmostCountBadge");
      if (aBadge) aBadge.textContent = `(${almostWords.length})`;
      const topMissed = missed.slice(0, 120);

      // Middle Page: Dedicated Almost Words (extensions of words you found)
      if (els.almostWordsList) {
        if (!almostWords.length) {
          els.almostWordsList.innerHTML = `<p class="text-xs text-slate-300/85">No near-miss word extensions this round — swipe → to see all Missed Words.</p>`;
        } else {
          els.almostWordsList.innerHTML = almostWords.map((m, i) => `
            <button data-almost-idx="${i}" class="almost-word-btn rounded-lg border border-amber-300/45 bg-[#2a1948] px-2.5 py-1 text-xs font-bold text-amber-100 hover:border-amber-200 hover:bg-amber-400/20 transition">
              <span class="uppercase">${m.word}</span>
              <span class="ml-1 text-[10px] text-amber-300/80">← ${m.nearMissFrom.toUpperCase()}</span>
              <span class="ml-1 text-[10px] font-black text-emerald-300">+${m.pts}</span>
            </button>
          `).join("");
        }
      }

      // Last Page: All Missed Words
      if (!topMissed.length) {
        els.missedWordsList.innerHTML = `<p class="text-xs text-emerald-300">Incredible — zero missed words!</p>`;
      } else {
        els.missedWordsList.innerHTML = topMissed.map((m, i) => `
          <button data-miss-idx="${i}" class="missed-word-btn rounded-lg border ${m.nearMissFrom ? "border-amber-300/40 bg-[#261b42]" : "border-white/10 bg-[#1e2436]"} px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-cyan-400/60 hover:bg-cyan-500/15 transition">
            ${m.nearMissFrom ? `<span class="mr-0.5 text-[10px]">🎯</span>` : ""}<span class="uppercase">${m.word}</span>
            <span class="ml-1 text-[10px] text-amber-300">+${m.pts}</span>
          </button>
        `).join("");
      }

      // 10% chance silly fake ad on results screen
      if (typeof FakeAds !== "undefined" && FakeAds.maybeRender) {
        FakeAds.maybeRender();
      }

      // Render Mini Boards (Almost page + Missed page)
      if (els.almostMiniBoardTitle) els.almostMiniBoardTitle.textContent = "Tap a word to trace path";
      if (els.almostMiniBoardGrid) renderMiniBoard([], els.almostMiniBoardGrid);
      if (els.almostWordsList) {
        els.almostWordsList.querySelectorAll(".almost-word-btn").forEach(btn => {
          btn.addEventListener("click", () => {
            const item = almostWords[Number(btn.dataset.almostIdx)];
            if (!item) return;
            if (els.almostMiniBoardTitle) {
              els.almostMiniBoardTitle.textContent = `Path: ${item.word.toUpperCase()} (+${item.pts} pts · from ${item.nearMissFrom.toUpperCase()})`;
            }
            renderMiniBoard(item.path, els.almostMiniBoardGrid);
            AudioEngine.tileSelect(Math.min(6, item.word.length - 3));
          });
        });
      }

      if (els.miniBoardTitle) els.miniBoardTitle.textContent = "Tap a word to trace path";
      renderMiniBoard([], els.miniBoardGrid);
      els.missedWordsList.querySelectorAll(".missed-word-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = topMissed[Number(btn.dataset.missIdx)];
          if (!item) return;
          const fromNote = item.nearMissFrom ? ` · from ${item.nearMissFrom.toUpperCase()}` : "";
          els.miniBoardTitle.textContent = `Path: ${item.word.toUpperCase()} (+${item.pts} pts${fromNote})`;
          renderMiniBoard(item.path, els.miniBoardGrid);
          AudioEngine.tileSelect(Math.min(6, item.word.length - 3));
        });
      });
    }

    function renderMiniBoard(highlightPath, targetGrid = els.miniBoardGrid) {
      if (!targetGrid) return;
      const size = State.activeGridSize;
      targetGrid.style.gridTemplateColumns = `repeat(${size}, minmax(0, 1fr))`;
      targetGrid.innerHTML = State.board.map((letter, idx) => {
        if (!letter) {
          return `<div class="aspect-square rounded-lg border border-dashed border-white/15 bg-white/5"></div>`;
        }
        const order = highlightPath.indexOf(idx);
        const active = order !== -1;
        return `
          <div class="relative aspect-square flex items-center justify-center rounded-lg text-sm font-black ${active ? "bg-[#32f58c] text-[#170838] border-2 border-[#170838] shadow-[0_3px_0_#0c7e40]" : "bg-[#3b147d] text-white border-2 border-[#170838]"}">
            ${letter}
            ${active ? `<span class="absolute top-0.5 right-1 text-[9px] font-black opacity-80">${order + 1}</span>` : ""}
          </div>
        `;
      }).join("");
    }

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

    bindSegmentGroup("modeGroup", "mode", (val) => {
      State.config.mode = val;
      const isParty = val === "party";
      const isDaily = val === "daily";
      els.timerSection.classList.toggle("hidden", !isParty);
      els.partyPlayersSection.classList.toggle("hidden", !isParty);
      const gridMinEl = document.getElementById("gridMinLenSection");
      if (gridMinEl) gridMinEl.classList.toggle("hidden", isDaily);
      const dailyPanel = document.getElementById("dailySummaryPanel");
      if (dailyPanel) dailyPanel.classList.toggle("hidden", !isDaily);
      const startBtn = document.getElementById("btnStartGame");
      if (startBtn && !isDaily) startBtn.textContent = "START ROUND";
      if (isDaily) DailyStore.renderLobbyBadge();
    });

    bindSegmentGroup("gridGroup", "grid", (val) => {
      State.config.gridSize = Number(val);
    });

    bindSegmentGroup("minLenGroup", "minlen", (val) => {
      State.config.minLen = Number(val);
    });

    bindSegmentGroup("timerGroup", "time", (val) => {
      State.config.timerSec = Number(val);
    });

    bindSegmentGroup("playerCountGroup", "players", (val) => {
      State.config.playerCount = Number(val);
      els.botSkillWrap.classList.toggle("opacity-40", State.config.playerCount === 1);
      els.botSkillWrap.classList.toggle("pointer-events-none", State.config.playerCount === 1);
    });

    bindSegmentGroup("botSkillGroup", "skill", (val) => {
      State.config.botSkill = val;
    });

    document.getElementById("btnStartGame").addEventListener("click", () => startRound(false));
    document.getElementById("btnPlayAgain").addEventListener("click", () => startRound(false));

    document.getElementById("btnOpenHelp").addEventListener("click", () => {
      document.getElementById("helpModal").classList.remove("hidden");
    });
    document.getElementById("btnCloseHelp").addEventListener("click", () => {
      document.getElementById("helpModal").classList.add("hidden");
    });
    document.getElementById("helpModal").addEventListener("click", (e) => {
      if (e.target.id === "helpModal") e.target.classList.add("hidden");
    });
    document.getElementById("btnCloseStudio").addEventListener("click", () => {
      document.getElementById("voiceStudioDrawer").classList.add("hidden");
    });
    document.getElementById("voiceStudioDrawer").addEventListener("click", (e) => {
      if (e.target.id === "voiceStudioDrawer") e.target.classList.add("hidden");
    });
    document.getElementById("btnRematchSame").addEventListener("click", () => startRound(true));
    document.getElementById("btnBackLobby").addEventListener("click", () => {
      clearTimers();
      showScreen("lobby");
    });
    document.getElementById("btnHeaderLobby").addEventListener("click", () => {
      clearTimers();
      showScreen("lobby");
    });
    document.getElementById("btnLogoHome").addEventListener("click", () => {
      clearTimers();
      showScreen("lobby");
    });

    document.getElementById("btnPause").addEventListener("click", () => setPaused(!State.isPaused));
    document.getElementById("btnResumeOverlay").addEventListener("click", () => setPaused(false));
    document.getElementById("btnRotate").addEventListener("click", rotateBoardClockwise);
    document.getElementById("btnHint").addEventListener("click", showHint);
    document.getElementById("btnEndNow").addEventListener("click", endRound);
    document.getElementById("btnClearSel").addEventListener("click", clearSelection);
    document.getElementById("btnSubmitSel").addEventListener("click", submitCurrentWord);

    // Top mini-cluster & in-game menu wiring
    const gameMenuModal = document.getElementById("gameMenuModal");
    function closeGameMenu() { if (gameMenuModal) gameMenuModal.classList.add("hidden"); }
    document.getElementById("btnGameExit").addEventListener("click", () => {
      clearTimers();
      closeGameMenu();
      showScreen("lobby");
    });
    document.getElementById("btnGameMenu").addEventListener("click", () => {
      if (gameMenuModal) gameMenuModal.classList.remove("hidden");
    });
    document.getElementById("btnCloseGameMenu").addEventListener("click", closeGameMenu);
    if (gameMenuModal) {
      gameMenuModal.addEventListener("click", (e) => { if (e.target === gameMenuModal) closeGameMenu(); });
    }
    document.getElementById("menuBtnPause").addEventListener("click", () => { closeGameMenu(); setPaused(!State.isPaused); });


    // Always-Auto Seasonal Theme Engine (Feb CNY, Mar Spring, Jun Summer, Sep Fall, Oct Halloween, Nov Thanksgiving, Dec Christmas)
    const SEASON_META = {
      cny:          { icon: "🧧", label: "Chinese New Year", meta: "#e81c24", emojis: ["🧧", "🏮", "🐉", "🎆", "🪙", "✨"], mode: "rise",  count: 18, garland: "cny" },
      spring:       { icon: "🌸", label: "Spring",           meta: "#7ad8b9", emojis: ["🌸", "🌷", "🦋", "🌼", "✨"],       mode: "fall",  count: 14, garland: "" },
      summer:       { icon: "☀️", label: "Summer",           meta: "#24b6f0", emojis: ["☀️", "🫧", "🌴", "🏖️", "🍦"],       mode: "rise",  count: 14, garland: "" },
      fall:         { icon: "🍂", label: "Fall",             meta: "#ff7324", emojis: ["🍂", "🍁", "🌰", "🌾", "✨"],       mode: "fall",  count: 15, garland: "" },
      halloween:    { icon: "🎃", label: "Halloween",        meta: "#1f0a40", emojis: ["👻", "🦇", "🎃", "🌙", "✨"],       mode: "float", count: 13, garland: "" },
      thanksgiving: { icon: "🦃", label: "Thanksgiving",     meta: "#f29d4b", emojis: ["🦃", "🥧", "🌽", "🍁", "🍂", "✨"], mode: "fall",  count: 16, garland: "" },
      christmas:    { icon: "🎄", label: "Christmas",        meta: "#6ec8ff", emojis: ["❄️", "❅", "❆", "❄️", "⛄", "❄️", "✨", "🎄", "🎁"], mode: "fall", count: 28, garland: "xmas" },
      classic:      { icon: "🎨", label: "Classic",          meta: "#62d0ff", emojis: [],                                   mode: "fall",  count: 0,  garland: "" }
    };
    const THEME_CLASSES = ["theme-cny", "theme-spring", "theme-summer", "theme-fall", "theme-halloween", "theme-thanksgiving", "theme-christmas"];

    function getSeasonalThemeForToday() {
      const m = new Date().getMonth(); // 1=Feb, 2=Mar, 5=Jun, 8=Sep, 9=Oct, 10=Nov, 11=Dec
      if (m === 1) return "cny";
      if (m === 2) return "spring";
      if (m === 5) return "summer";
      if (m === 8) return "fall";
      if (m === 9) return "halloween";
      if (m === 10) return "thanksgiving";
      if (m === 11) return "christmas";
      return "classic";
    }

    function renderSeasonalWhimsy(activeId) {
      const decor = document.getElementById("seasonalDecor");
      const garland = document.getElementById("seasonalGarland");
      const lobbyBadge = document.getElementById("lobbySeasonEmoji");
      const cfg = SEASON_META[activeId] || SEASON_META.classic;

      if (lobbyBadge) {
        if (activeId !== "classic") {
          lobbyBadge.textContent = cfg.icon;
          lobbyBadge.classList.remove("hidden");
        } else {
          lobbyBadge.textContent = "";
          lobbyBadge.classList.add("hidden");
        }
      }

      if (decor) {
        if (!cfg.emojis || !cfg.emojis.length) {
          decor.innerHTML = "";
        } else {
          const items = [];
          for (let i = 0; i < cfg.count; i++) {
            const em = cfg.emojis[i % cfg.emojis.length];
            const leftPct = ((i * 19 + 5) % 94) + 2;
            const dur = (7.5 + (i % 6) * 1.6).toFixed(1);
            const delay = (-1 * ((i * 1.37) % 10)).toFixed(2);
            const sway = ((i % 2 === 0 ? 1 : -1) * (14 + (i % 4) * 8)) + "px";
            const sz = (15 + (i % 4) * 5) + "px";
            const op = (0.48 + (i % 3) * 0.16).toFixed(2);
            const topPct = cfg.mode === "float" ? `top:${10 + ((i * 17) % 78)}vh;` : "";
            const cls = cfg.mode === "rise" ? "seasonal-particle rise" : cfg.mode === "float" ? "seasonal-particle float" : "seasonal-particle";
            const posStyle = cfg.mode === "float" ? topPct : `left:${leftPct}%;`;
            items.push(`<span class="${cls}" style="${posStyle}--dur:${dur}s;--delay:${delay}s;--sway:${sway};--sz:${sz};--op:${op}">${em}</span>`);
          }
          decor.innerHTML = items.join("");
        }
      }

      if (garland) {
        if (cfg.garland === "xmas") {
          const bulbColors = [
            { bg: "#ff2a3c", glow: "0 0 10px #ff2a3c" },
            { bg: "#ffd700", glow: "0 0 10px #ffd700" },
            { bg: "#29e368", glow: "0 0 10px #29e368" },
            { bg: "#4dd2ff", glow: "0 0 10px #4dd2ff" }
          ];
          const bulbs = [];
          for (let i = 0; i < 14; i++) {
            const c = bulbColors[i % bulbColors.length];
            const bd = ((i % 4) * 0.38).toFixed(2);
            bulbs.push(`<span class="xmas-bulb" style="background:${c.bg};box-shadow:${c.glow};--bd:${bd}s"></span>`);
          }
          garland.innerHTML = `<div class="xmas-garland">${bulbs.join("")}</div>`;
        } else if (cfg.garland === "cny") {
          const lanterns = [];
          for (let i = 0; i < 10; i++) {
            const bd = ((i % 3) * 0.45).toFixed(2);
            lanterns.push(`<span class="cny-lantern" style="--bd:${bd}s"></span>`);
          }
          garland.innerHTML = `<div class="xmas-garland">${lanterns.join("")}</div>`;
        } else {
          garland.innerHTML = "";
        }
      }
    }

    function applySeasonalTheme(playFx = false) {
      const activeId = getSeasonalThemeForToday();
      THEME_CLASSES.forEach(c => document.body.classList.remove(c));
      if (activeId !== "classic") {
        document.body.classList.add("theme-" + activeId);
      }
      const cfg = SEASON_META[activeId] || SEASON_META.classic;
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) themeMeta.setAttribute("content", cfg.meta);
      renderSeasonalWhimsy(activeId);
      if (playFx) {
        if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
        if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
      }
    }

    applySeasonalTheme(false);

    function toggleSound() {
      const next = !AudioEngine.isEnabled();
      AudioEngine.setEnabled(next);
      const iconSnd = document.getElementById("iconSound");
      if (iconSnd) iconSnd.textContent = next ? "🔊" : "🔇";
      const mSnd = document.getElementById("menuBtnSound");
      if (mSnd) mSnd.textContent = next ? "🔊 SFX: On" : "🔇 SFX: Off";
      if (typeof syncSettingsUI === "function") syncSettingsUI();
      if (next) AudioEngine.tileSelect(3);
    }
    const menuBtnSoundEl = document.getElementById("menuBtnSound");
    if (menuBtnSoundEl) menuBtnSoundEl.addEventListener("click", toggleSound);
    const menuBtnVoiceEl = document.getElementById("menuBtnVoice");
    if (menuBtnVoiceEl) menuBtnVoiceEl.addEventListener("click", () => { toggleVoiceover(); syncSettingsUI(); });
    const btnOpenAvatarPickerEl = document.getElementById("btnOpenAvatarPicker");
    if (btnOpenAvatarPickerEl) btnOpenAvatarPickerEl.addEventListener("click", () => AvatarStore.openModal());
    const gameAvatarBadgeEl = document.getElementById("gameAvatarBadge");
    if (gameAvatarBadgeEl) gameAvatarBadgeEl.addEventListener("click", () => AvatarStore.openModal());
    const btnCloseAvatarPickerEl = document.getElementById("btnCloseAvatarPicker");
    if (btnCloseAvatarPickerEl) btnCloseAvatarPickerEl.addEventListener("click", () => AvatarStore.closeModal());
    const avatarPickerModalEl = document.getElementById("avatarPickerModal");
    if (avatarPickerModalEl) {
      avatarPickerModalEl.addEventListener("click", (e) => {
        if (e.target === avatarPickerModalEl) AvatarStore.closeModal();
      });
    }

    // Settings Modal & 3-Style Letter SFX Sync (Creamy / Classic / Mahjong)
    const settingsModalEl = document.getElementById("settingsModal");
    function syncSettingsUI() {
      const style = AudioEngine.getSfxStyle();
      document.querySelectorAll("[data-sfx-style]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.sfxStyle === style);
      });
      const chime = AudioEngine.getChimeMode();
      document.querySelectorAll("[data-chime-mode]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.chimeMode === chime);
      });
      const sBtn = document.getElementById("settingsBtnSound");
      const vBtn = document.getElementById("settingsBtnVoice");
      if (sBtn) sBtn.textContent = AudioEngine.isEnabled() ? "🔊 Sound: On" : "🔇 Sound: Off";
      if (vBtn) vBtn.textContent = VoiceoverEngine.isEnabled() ? "🇬🇧 Voice: On" : "🔇 Voice: Off";
      const mSnd = document.getElementById("menuBtnSound");
      const mVce = document.getElementById("menuBtnVoice");
      if (mSnd) mSnd.textContent = AudioEngine.isEnabled() ? "🔊 SFX: On" : "🔇 SFX: Off";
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
    if (settingsBtnSoundEl) {
      settingsBtnSoundEl.addEventListener("click", () => {
        toggleSound();
      });
    }
    const settingsBtnVoiceEl = document.getElementById("settingsBtnVoice");
    if (settingsBtnVoiceEl) {
      settingsBtnVoiceEl.addEventListener("click", () => {
        toggleVoiceover();
        syncSettingsUI();
      });
    }
    document.getElementById("menuBtnEnd").addEventListener("click", () => { closeGameMenu(); endRound(); });
    document.getElementById("menuBtnLobby").addEventListener("click", () => { closeGameMenu(); clearTimers(); showScreen("lobby"); });


    function syncVoiceButtons() { syncSettingsUI(); }

    function toggleVoiceover() {
      const next = !VoiceoverEngine.isEnabled();
      VoiceoverEngine.setEnabled(next);
      syncVoiceButtons();
      if (next) {
        AudioEngine.streakStinger(3);
      }
    }


    const btnToggleStudioEl = document.getElementById("btnToggleStudio");
    if (btnToggleStudioEl) btnToggleStudioEl.addEventListener("click", () => {
      const drawer = document.getElementById("voiceStudioDrawer");
      drawer.classList.toggle("hidden");
      VoiceoverEngine.renderCueStudioList();
    });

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
    document.getElementById("btnClearHistory").addEventListener("click", (e) => HistoryStore.handleClearClick(e.currentTarget));
    document.getElementById("btnExportBackup").addEventListener("click", () => HistoryStore.exportBackup());
    document.getElementById("inputImportBackup").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) HistoryStore.importBackup(e.target.files[0]);
      e.target.value = "";
    });
    bindSegmentGroup("historyFilterGroup", "hfilter", (val) => HistoryStore.setFilter(val));
    bindSegmentGroup("achFilterGroup", "afilter", (val) => AchievementsStore.setFilter(val));

    document.getElementById("voiceClipUpload").addEventListener("change", (e) => {
      VoiceoverEngine.loadFiles(e.target.files);
    });

    document.getElementById("btnClearClips").addEventListener("click", () => {
      VoiceoverEngine.clearAllClips();
    });

    const GEMINI_KEY_STORAGE = "poggle_uk_gemini_key";
    const keyInputEl = document.getElementById("inputGeminiKey");
    if (keyInputEl) {
      try {
        const savedKey = localStorage.getItem(GEMINI_KEY_STORAGE);
        if (savedKey) keyInputEl.value = savedKey;
      } catch (_) {}
      keyInputEl.addEventListener("input", () => {
        try {
          const val = keyInputEl.value.trim();
          if (val) localStorage.setItem(GEMINI_KEY_STORAGE, val);
          else localStorage.removeItem(GEMINI_KEY_STORAGE);
        } catch (_) {}
      });
    }

    document.getElementById("btnGenAllUkClips").addEventListener("click", async () => {
      const btn = document.getElementById("btnGenAllUkClips");
      const keyInput = document.getElementById("inputGeminiKey");
      const voiceSel = document.getElementById("selGeminiVoice");
      const status = document.getElementById("studioGenStatus");
      try {
        const val = keyInput.value.trim();
        if (val) localStorage.setItem(GEMINI_KEY_STORAGE, val);
      } catch (_) {}
      VoiceoverEngine.unlock();
      btn.disabled = true;
      btn.classList.add("opacity-60");
      try {
        await VoiceoverEngine.generateAllWithGemini(keyInput.value, voiceSel.value, (msg) => {
          status.textContent = msg;
          status.className = "text-[11px] text-cyan-300";
        });
        status.textContent = "All 8 British woman clips generated & saved on your phone! Tap ▶ to preview or START ROUND.";
        status.className = "text-[11px] text-emerald-300 font-bold";
        VoiceoverEngine.triggerCue("round_start");
      } catch (err) {
        status.textContent = err && err.message ? err.message : "Could not generate clips. Check your Gemini API key.";
        status.className = "text-[11px] text-rose-400";
      } finally {
        btn.disabled = false;
        btn.classList.remove("opacity-60");
      }
    });

    document.getElementById("btnTestAudio").addEventListener("click", () => {
      AudioEngine.wordValid(4);
      HapticsEngine.trigger("valid");
      if (VoiceoverEngine.isEnabled()) {
        if (!VoiceoverEngine.playAnyClip()) {
          AudioEngine.streakStinger(4);
        }
      }
    });





    window.addEventListener("resize", () => {
      if (State.screen === "game") updateSelectionVisuals();
    });

    // Immediately populate front-page High Score, Achievements, and Daily badges from localStorage
    HistoryStore.renderLobbyStrip();
    AchievementsStore.renderDockCount();
    DailyStore.renderLobbyBadge();

    // Safe in-place asset refresh: fetches latest index.html & manifest.json and updates SW cache
    // WITHOUT clearing localStorage scores/history/achievements or deleting offline assets if offline.
    function showUpdateToast(msg, isError = false) {
      let el = document.getElementById("updateStatusToast");
      if (!el) {
        el = document.createElement("div");
        el.id = "updateStatusToast";
        el.className = "fixed bottom-5 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-[#1e0338] px-4 py-2 text-xs font-extrabold shadow-xl transition-opacity duration-300";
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
      "./styles.css",
      "./data.js",
      "./audio.js",
      "./avatars.js",
      "./engine.js",
      "./app.js",
      "./manifest.json"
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
          resp = await fetch(`./index.html?v=${ts}`, { cache: "no-store", signal: controller ? controller.signal : undefined });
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

        // Fetch fresh modular CSS/JS/manifest files before touching cache
        const fetchedAssets = [];
        await Promise.all(MODULAR_ASSETS.map(async (assetPath) => {
          try {
            const r = await fetch(`${assetPath}?v=${ts}`, { cache: "no-store" });
            const act = (r.headers.get("content-type") || "").toLowerCase();
            if (r && r.ok && !r.redirected && !act.includes("text/html")) {
              fetchedAssets.push([assetPath, r]);
            }
          } catch (_) {}
        }));

        // Update existing Poggle caches in-place (keeps Tailwind CDN & all localStorage scores intact)
        if ("caches" in window) {
          const keys = await caches.keys();
          const poggleKeys = keys.filter(k => k.startsWith("poggle-party-pwa"));
          const targetKeys = poggleKeys.length ? poggleKeys : ["poggle-party-pwa-v48"];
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
            if (reg) await reg.update();
          } catch (_) {}
        }

        showUpdateToast("Updated! Reloading…");
        setTimeout(() => window.location.reload(), 250);
      } catch (_) {
        showUpdateToast("Offline — kept cached app & saved scores", true);
        btn.disabled = false;
        if (icon) icon.classList.remove("animate-spin");
      }
    }


    // Curated Patch Notes & Version Badge in Settings
    const APP_VERSION = "v62";
    const PATCH_SEEN_KEY = "poggle_last_seen_version_v1";
    const MAX_PATCH_NOTES = 5;
    const PATCH_NOTES = [
      {
        version: "v62",
        date: "Dec 17, 2026",
        title: "Precision 8-Way Swiping & Custom Nickname",
        items: [
          "Upgraded to uniform inscribed-circle hitboxes (wide diagonal corridors) + live fingertip rubber-band trail for reliable 8-way swiping",
          "Added custom Nickname (1–10 chars) inside the Avatar modal — shown in Lobby, Gameplay roster, and Results podium"
        ]
      },
      {
        version: "v61",
        date: "Dec 17, 2026",
        title: "Snappier Swiping & Always-On Almost Page Ads",
        items: [
          "Instant zero-reflow tile swiping: removed 100ms color lag, sticky touch hover, and orthogonal border dead-zone",
          "Moved silly promo ads (50/50 Jon's Mahjong / Bloopers Cat Therapy) to the Almost Words page — always shown"
        ]
      },
      {
        version: "v60",
        date: "Dec 17, 2026",
        title: "3-Page Results, Snappier Swipes & Mobile Polish",
        items: [
          "Dedicated Almost Words middle swipe page (Results ↔ Almost ↔ Missed) with interactive board path tracing",
          "Lowered invalid-word lockout delay to 150ms for faster recovery",
          "Fixed Results player expansion overlap, enlarged Lobby buttons, and raised bottom bars on every screen"
        ]
      },
      {
        version: "v59",
        date: "Dec 17, 2026",
        title: "Mobile UI Overhaul & Swipeable Results",
        items: [
          "Zero-scroll Lobby, Gameplay, and 2-page swipeable Results (swipe left for Missed Words)",
          "Edge-to-edge board with larger Fredoka tiles, Ice-Cyan swipes, and Green/Yellow/Red feedback",
          "Centered top Avatar, Timer right above the board, bigger bottom buttons, and Settings Patch Notes"
        ]
      },
      {
        version: "v48",
        date: "Dec 17, 2026",
        title: "Distinct Haptics & Hard Mode Fanfare",
        items: [
          "Distinct Android & iOS Taptic haptics for correct (green) vs. wrong (red) words, plus 200ms wrong-word delay",
          "Triumphant victory fanfare & milestone congrats banners on 1st, 5th, and 10th Hard Mode wins",
          "Static high-contrast board tiles year-round and live top bot score strip during rounds"
        ]
      },
      {
        version: "v44",
        date: "Dec 17, 2026",
        title: "Wake Lock, Auto-Pause & Near-Misses",
        items: [
          "Screen Wake Lock keeps your phone awake mid-round and auto-pauses when switching apps",
          "Accidental back-navigation guard during gameplay and iOS Safari audio recovery",
          "Added 'Almost Had It' near-miss word highlights on the Results screen"
        ]
      },
      {
        version: "v38",
        date: "Dec 16, 2026",
        title: "Audio Polish & Voiceover Balance",
        items: [
          "Harmonized C-Major word chimes, simplified Chord vs. Minimal toggle, and balanced UK voiceovers",
          "Soft Keys & Creamy tile sound effects in Settings"
        ]
      }
    ];

    function hasUnreadPatchNotes() {
      try { return localStorage.getItem(PATCH_SEEN_KEY) !== APP_VERSION; } catch (_) { return false; }
    }
    function markPatchNotesSeen() {
      try { localStorage.setItem(PATCH_SEEN_KEY, APP_VERSION); } catch (_) {}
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
        if (State.screen === "game" && !State.isPaused) WakeLockManager.acquire();
      }
    });
    window.addEventListener("pagehide", () => {
      if (State.screen === "game" && !State.isPaused && State.timeLeft > 0) {
        setPaused(true);
      }
    });

    // Accidental-Exit Navigation Guard (Android/iOS Back swipe, hardware Back, & mid-round unload)
    let navGuardArmed = false;
    let lastLobbyBackAt = 0;

    function armNavGuard() {
      try {
        history.pushState({ poggleGuard: true }, "", window.location.href);
        navGuardArmed = true;
      } catch (_) {}
    }

    window.addEventListener("popstate", () => {
      // 1. Close any open modal first instead of navigating away
      const menuEl = document.getElementById("gameMenuModal");
      if (menuEl && !menuEl.classList.contains("hidden")) {
        closeGameMenu();
        armNavGuard();
        return;
      }
      if (settingsModalEl && !settingsModalEl.classList.contains("hidden")) {
        closeSettingsModal();
        armNavGuard();
        return;
      }
      if (avatarPickerModalEl && !avatarPickerModalEl.classList.contains("hidden")) {
        AvatarStore.closeModal();
        armNavGuard();
        return;
      }

      // 2. Never leave an active round on accidental Back swipe
      if (State.screen === "game") {
        armNavGuard();
        return;
      }

      // 3. On Results / Stats / Achievements, Back returns cleanly to Lobby
      if (State.screen !== "lobby") {
        clearTimers();
        showScreen("lobby");
        armNavGuard();
        return;
      }

      // 4. On Lobby, require double-Back within 2s to exit Poggle
      const now = Date.now();
      if (now - lastLobbyBackAt > 2000) {
        lastLobbyBackAt = now;
        armNavGuard();
      }
    });

    // Prompt before closing/refreshing tab during an active round
    window.addEventListener("beforeunload", (e) => {
      if (State.screen === "game" && State.timeLeft > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    // Boot Dictionary, Offline Storage, Audio & Service Worker immediately (do not block on window.load / external fonts)
    (function bootApp() {
      Dictionary.init();
      VoiceoverEngine.initEmbeddedClips();
      VoiceoverEngine.loadCachedClips();
      VoiceoverEngine.renderCueStudioList();
      HistoryStore.init();
      DailyStore.renderLobbyBadge();
      AchievementsStore.renderDockCount();
      AvatarStore.renderEverywhere();
      syncSettingsUI();
      showScreen("lobby");
      if (!navGuardArmed) armNavGuard();
      if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost")) {
        const hadController = !!navigator.serviceWorker.controller;
        let reloadedForUpdate = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (hadController && !reloadedForUpdate) {
            reloadedForUpdate = true;
            window.location.reload();
          }
        });
        navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" })
          .then((reg) => { try { reg.update(); } catch (_) {} })
          .catch(() => {});
      }
    })();
  