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
      roundOutcome: ""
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
      missedWordsList: document.getElementById("missedWordsList"),
      miniBoardGrid: document.getElementById("miniBoardGrid"),
      miniBoardTitle: document.getElementById("miniBoardTitle"),
      almostWordsList: document.getElementById("almostWordsList"),
      almostMiniBoardGrid: document.getElementById("almostMiniBoardGrid"),
      almostMiniBoardTitle: document.getElementById("almostMiniBoardTitle")
    };


    // Deferred Page 2/3 scoreboard rendering (keeps t=0 transition instant on mobile)
    let secondaryScoreboardTask = null;
    let secondaryScoreboardRaf = 0;
    let secondaryScoreboardTimer = 0;
    function cancelSecondaryScoreboardRender() {
      if (secondaryScoreboardRaf) { cancelAnimationFrame(secondaryScoreboardRaf); secondaryScoreboardRaf = 0; }
      if (secondaryScoreboardTimer) { clearTimeout(secondaryScoreboardTimer); secondaryScoreboardTimer = 0; }
      secondaryScoreboardTask = null;
    }
    function flushSecondaryScoreboardRender() {
      if (secondaryScoreboardRaf) { cancelAnimationFrame(secondaryScoreboardRaf); secondaryScoreboardRaf = 0; }
      if (secondaryScoreboardTimer) { clearTimeout(secondaryScoreboardTimer); secondaryScoreboardTimer = 0; }
      if (typeof secondaryScoreboardTask === "function") {
        const fn = secondaryScoreboardTask;
        secondaryScoreboardTask = null;
        fn();
      }
    }

    // Choreographed GPU score count-up (tap-to-skip)
    let scoreRevealRaf = 0;
    let scoreRevealDelayTimer = null;
    let scoreRevealTargetEl = null;
    let scoreRevealFinalVal = 0;
    let lastLiveRevealedTotal = 0;
    let liveRoundEndedAt = 0;
    let liveBeginActiveClockFn = null;
    let lastScoreboardStandingsSig = "";
    const lastRenderedReactions = new Map();
    let offlineMyReaction = "";
    const botReactionsMap = new Map();
    let botReactionTimers = [];
    let botReactionsScheduledSig = "";
    const BOT_ONLY_REACTIONS = [
      { id: "robot", emoji: "🤖", label: "Beep boop!" }
    ];
    const LIVE_TALLY_MIN_MS = 1350;
    const LIVE_TALLY_CAP_MS = 2500;
    let liveRevealStage = "idle"; // "idle" | "tally" | "revealed"
    let liveRevealMinTimer = null;
    let liveRevealCapTimer = null;
    let liveRevealMinDone = false;
    let liveRevealBasePts = 0;
    let liveRevealJustEnteredPodium = false;
    function clearBotReactionTimers() {
      botReactionTimers.forEach(t => clearTimeout(t));
      botReactionTimers = [];
      botReactionsScheduledSig = "";
    }
    function clearLiveRevealTimers() {
      if (liveRevealMinTimer) { clearTimeout(liveRevealMinTimer); liveRevealMinTimer = null; }
      if (liveRevealCapTimer) { clearTimeout(liveRevealCapTimer); liveRevealCapTimer = null; }
      liveRevealMinDone = false;
      clearBotReactionTimers();
    }
    function getReactionListSafe() {
      return LiveRoomController.getReactionList();
    }
    function getReactionMetaSafe(id) {
      if (!id) return null;
      return LiveRoomController.getReactionMeta(id)
        || BOT_ONLY_REACTIONS.find(r => r.id === id)
        || null;
    }
    function pickBotReaction(botPlayer, rankIdx, players, seedKey, outcome = "") {
      const str = `${seedKey}|${botPlayer.id}|${rankIdx}|${botPlayer.total}`;
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      const roll = hash % 100;
      if (outcome === "no_contest") return roll < 40 ? "tired" : (roll < 75 ? "laugh" : "robot");
      const gap = players.length >= 2 ? (players[0].total - players[1].total) : 0;
      if (rankIdx === 0) return roll < 50 ? "smirk" : (roll < 75 ? "robot" : "laugh");
      if (rankIdx === 1 && players.length >= 2 && gap <= 4) return roll < 50 ? "angry" : (roll < 80 ? "tired" : "robot");
      if (rankIdx === players.length - 1 && players.length >= 3) return roll < 40 ? "tired" : (roll < 70 ? "angry" : (roll < 85 ? "laugh" : "robot"));
      if (players.length >= 2 && gap >= 15) return roll < 45 ? "tired" : (roll < 75 ? "angry" : "robot");
      return roll < 35 ? "laugh" : (roll < 60 ? "tired" : (roll < 80 ? "smirk" : "robot"));
    }
    function scheduleBotReactions(players, seedKey, baseDelayMs, outcome = "") {
      const key = `${seedKey}|${outcome}|${players.map(p => `${p.id}:${p.total}`).join(",")}`;
      if (key === botReactionsScheduledSig) return;
      clearBotReactionTimers();
      botReactionsScheduledSig = key;
      const reduceMotion = prefersReducedMotion();
      let botOrder = 0;
      players.forEach((p, rankIdx) => {
        if (!p || p.isHuman || !p.id) return;
        const myOrder = botOrder++;
        const delayMs = reduceMotion ? 0 : (baseDelayMs + myOrder * 420);
        const t = setTimeout(() => {
          if (State.screen !== "scoreboard" || State.config.mode !== "party" || liveRevealStage === "tally") return;
          const rid = pickBotReaction(p, rankIdx, players, seedKey, outcome);
          botReactionsMap.set(p.id, rid);
          updatePodiumReactionsInPlace([{ id: p.id, reaction: rid }]);
        }, delayMs);
        botReactionTimers.push(t);
      });
    }
    function spawnReactionFloat(anchorEl, emoji) {
      if (!anchorEl || !emoji) return;
      const reduceMotion = prefersReducedMotion();
      if (reduceMotion) return;
      const r = anchorEl.getBoundingClientRect();
      const el = document.createElement("span");
      el.className = "reaction-float-pop";
      el.textContent = emoji;
      el.style.left = `${(r.left + r.width / 2).toFixed(1)}px`;
      el.style.top = `${(r.top + 4).toFixed(1)}px`;
      document.body.appendChild(el);
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 680);
    }
    function renderLiveReactionBar(showBar) {
      const bar = document.getElementById("liveReactionBar");
      const wrap = document.getElementById("liveReactionButtons");
      if (!bar || !wrap) return;
      if (!showBar) {
        bar.classList.add("hidden");
        return;
      }
      const list = getReactionListSafe();
      if (!wrap.dataset.built) {
        wrap.innerHTML = list.map(r => `
          <button type="button" data-reaction-id="${escapeHtml(r.id)}" aria-label="React ${escapeHtml(r.label)}" aria-pressed="false" title="${escapeHtml(r.label)}" class="reaction-btn">
            <span>${r.emoji}</span>
          </button>
        `).join("");
        wrap.dataset.built = "1";
      }
      const myReaction = (State.isLiveRound && typeof LiveRoomController !== "undefined" && typeof LiveRoomController.getMyReaction === "function")
        ? LiveRoomController.getMyReaction(State.liveRoundNum)
        : offlineMyReaction;
      wrap.querySelectorAll("[data-reaction-id]").forEach(btn => {
        const active = btn.dataset.reactionId === myReaction;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      bar.classList.remove("hidden");
    }
    function updatePodiumReactionsInPlace(players) {
      if (!els.podiumGrid || !Array.isArray(players)) return;
      players.forEach(p => {
        if (!p || !p.id) return;
        const badge = Array.from(els.podiumGrid.querySelectorAll("[data-podium-reaction]"))
          .find(el => el.getAttribute("data-podium-reaction") === p.id);
        if (!badge) return;
        const nextId = p.reaction || "";
        const prevId = lastRenderedReactions.has(p.id) ? lastRenderedReactions.get(p.id) : "";
        const meta = getReactionMetaSafe(nextId);
        if (meta) {
          badge.textContent = meta.emoji;
          badge.setAttribute("title", meta.label);
          badge.setAttribute("aria-label", meta.label);
          badge.classList.remove("is-empty");
          if (nextId !== prevId) {
            badge.classList.remove("reaction-pop");
            void badge.offsetWidth;
            badge.classList.add("reaction-pop");
          }
        } else {
          badge.textContent = "";
          badge.removeAttribute("title");
          badge.removeAttribute("aria-label");
          badge.classList.add("is-empty");
          badge.classList.remove("reaction-pop");
        }
        lastRenderedReactions.set(p.id, nextId);
      });
    }
    function enterLiveRevealPodium() {
      if (liveRevealStage !== "tally") return;
      clearLiveRevealTimers();
      liveRevealStage = "revealed";
      liveRevealJustEnteredPodium = true;
      if (State.screen === "scoreboard" && State.config.mode === "party") {
        renderScoreboard(false);
      }
    }
    function cancelScoreReveal(snapFinal = false) {
      if (scoreRevealDelayTimer) {
        clearTimeout(scoreRevealDelayTimer);
        scoreRevealDelayTimer = null;
      }
      if (scoreRevealRaf) {
        cancelAnimationFrame(scoreRevealRaf);
        scoreRevealRaf = 0;
      }
      if (snapFinal && scoreRevealTargetEl) {
        scoreRevealTargetEl.textContent = String(scoreRevealFinalVal);
      }
      scoreRevealTargetEl = null;
    }
    function animateScoreCount(el, fromVal, toVal, durationMs = 850, delayMs = 0, onStart = null) {
      cancelScoreReveal(false);
      const target = Number(toVal) || 0;
      const startVal = Number(fromVal) || 0;
      if (!el) return;
      const reduceMotion = prefersReducedMotion();
      if (target <= startVal || reduceMotion || durationMs <= 0) {
        el.textContent = String(target);
        if (typeof onStart === "function") onStart();
        return;
      }
      scoreRevealTargetEl = el;
      scoreRevealFinalVal = target;
      const begin = () => {
        if (typeof onStart === "function") onStart();
        const startedAt = performance.now();
        let lastTickAt = 0;
        let ticksPlayed = 0;
        const step = (now) => {
          const t = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
          const eased = 1 - Math.pow(1 - t, 3);
          const cur = Math.round(startVal + (target - startVal) * eased);
          el.textContent = String(cur);
          if (t < 1 && ticksPlayed < 6 && (now - lastTickAt) >= 130) {
            lastTickAt = now;
            ticksPlayed++;
            if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(Math.min(6, ticksPlayed));
          }
          if (t < 1) {
            scoreRevealRaf = requestAnimationFrame(step);
          } else {
            scoreRevealRaf = 0;
            el.textContent = String(target);
            scoreRevealTargetEl = null;
          }
        };
        scoreRevealRaf = requestAnimationFrame(step);
      };
      if (delayMs > 0) {
        scoreRevealDelayTimer = setTimeout(() => {
          scoreRevealDelayTimer = null;
          begin();
        }, delayMs);
      } else {
        begin();
      }
    }

    // 3-Page Swipeable Results Pager (0: Results, 1: Almost Words, 2: Missed Words)
    let resultsPageIdx = 0;
    function setResultsPage(idx, playTick = true) {
      resultsPageIdx = Math.max(0, Math.min(2, Number(idx) || 0));
      if (resultsPageIdx > 0) flushSecondaryScoreboardRender();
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
      const reactionWrap = document.getElementById("liveReactionButtons");
      if (reactionWrap) {
        reactionWrap.addEventListener("click", (e) => {
          const btn = e.target && e.target.closest ? e.target.closest("[data-reaction-id]") : null;
          if (!btn) return;
          const rid = btn.dataset.reactionId || "";
          if (State.isLiveRound && typeof LiveRoomController !== "undefined") {
            const nextId = LiveRoomController.sendReaction(rid);
            if (nextId) {
              const meta = getReactionMetaSafe(nextId);
              if (meta) spawnReactionFloat(btn, meta.emoji);
            }
            renderLiveReactionBar(true);
            if (typeof LiveRoomController.getScoreboardPlayers === "function") {
              updatePodiumReactionsInPlace(LiveRoomController.getScoreboardPlayers());
            }
            return;
          }
          if (State.config.mode === "party" && State.bots.length > 0) {
            const metaClean = getReactionMetaSafe(rid);
            const cleanId = metaClean ? metaClean.id : "";
            offlineMyReaction = (cleanId && offlineMyReaction === cleanId) ? "" : cleanId;
            if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(4);
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
            if (offlineMyReaction && metaClean) spawnReactionFloat(btn, metaClean.emoji);
            renderLiveReactionBar(true);
            updatePodiumReactionsInPlace([{ id: "you", reaction: offlineMyReaction }]);
          }
        });
      }
      if (els.podiumGrid) {
        els.podiumGrid.addEventListener("click", () => {
          if (liveRevealStage === "tally") {
            if (!State.isLiveRound) {
              cancelScoreReveal(true);
              enterLiveRevealPodium();
              return;
            }
            if (scoreRevealRaf || scoreRevealDelayTimer) {
              cancelScoreReveal(true);
              if (typeof LiveRoomController !== "undefined" && !LiveRoomController.isWaitingForSubmissions()) {
                enterLiveRevealPodium();
              }
            } else {
              enterLiveRevealPodium();
            }
            return;
          }
          if (scoreRevealRaf || scoreRevealDelayTimer) cancelScoreReveal(true);
        }, true);
      }
      const newAchBannerEl = document.getElementById("newAchBanner");
      if (newAchBannerEl) {
        newAchBannerEl.addEventListener("click", () => {
          newAchBannerEl.classList.add("hidden");
          if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
        });
      }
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
      els.btnHeaderLobby.classList.toggle("hidden", name === "lobby");
      const appHdr = document.getElementById("appHeader");
      if (appHdr) appHdr.classList.toggle("hidden", name === "game");
      if (name === "lobby") {
        if (typeof HistoryStore !== "undefined") HistoryStore.renderLobbyStrip();
        if (typeof AchievementsStore !== "undefined") AchievementsStore.renderDockCount();
        const inLiveRoom = typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom();
        if (inLiveRoom) {
          State.config.mode = "party";
          if (typeof setSegmentActive === "function") setSegmentActive("modeGroup", "mode", "party");
          if (els.timerSection) els.timerSection.classList.remove("hidden");
          const gridMinEl = document.getElementById("gridMinLenSection");
          if (gridMinEl) gridMinEl.classList.remove("hidden");
          const gridColEl = document.getElementById("gridPickerCol");
          if (gridColEl) gridColEl.classList.remove("hidden");
          const minLenColEl = document.getElementById("minLenPickerCol");
          if (minLenColEl) minLenColEl.classList.remove("col-span-2");
          const dailyPanel = document.getElementById("dailySummaryPanel");
          if (dailyPanel) dailyPanel.classList.add("hidden");
          const survPanel = document.getElementById("survivalSummaryPanel");
          if (survPanel) survPanel.classList.add("hidden");
          const survDiffEl = document.getElementById("survivalDiffSection");
          if (survDiffEl) survDiffEl.classList.add("hidden");
          const dailyDot = document.getElementById("dailyUnplayedDot");
          if (dailyDot) dailyDot.classList.add("hidden");
        } else {
          if (typeof DailyStore !== "undefined") DailyStore.renderLobbyBadge();
          if (State.config.mode === "daily" && typeof DailyStore !== "undefined" && typeof DailyLeaderboardUI !== "undefined" && typeof getTodayDateKey === "function" && DailyStore.getDayRecord(getTodayDateKey())) {
            DailyLeaderboardUI.syncPast7Ranks();
          }
        }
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
        els.survivalNextEvent.textContent = `Expand ${dims.nextDir} in ${rem}s (or ${wordsRem}w)`;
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
          if (isMidRoundJoin) renderPartyRoster();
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
      if (typeof closeDailyEndConfirm === "function") closeDailyEndConfirm();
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
          LiveRoomController.onRoundFinished(State.liveRoundNum, Array.from(State.foundSet), myBasePts, skipRemoteFinish);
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
      prevTapActionsHidden = null;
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
    let prevTapActionsHidden = null;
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
      const hideTapActions = !hasPath || State.isSwiping;
      if (hideTapActions !== prevTapActionsHidden) {
        els.tapActions.classList.toggle("hidden", hideTapActions);
        prevTapActionsHidden = hideTapActions;
      }
    }

    function clearSelection() {
      cancelTrailRaf();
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

      if (isTextInput) return;
      const dailyEndEl = document.getElementById("dailyEndConfirmModal");
      if (dailyEndEl && !dailyEndEl.classList.contains("hidden")) {
        if (e.key === "Escape") closeDailyEndConfirm();
        return;
      }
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
        return;
      }
      els.partyFeedCard.classList.remove("hidden");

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
        ? "grid grid-cols-4 gap-1.5 w-full"
        : "grid grid-flow-col auto-cols-fr gap-1.5 w-full";

      els.partyRoster.innerHTML = entries.map((p, idx) => {
        const crown = idx === 0 && topPts > 0 ? "👑" : "";
        const stars = (State.isLiveRound && typeof LiveRoomController !== "undefined" && p.id)
          ? LiveRoomController.getStars(p.id)
          : 0;
        const starHtml = stars > 0 ? `<span class="shrink-0 text-[10px] font-black text-[#ffe600]">★${stars}</span>` : "";
        const style = p.isYou
          ? "border-[#32f58c]/70 bg-[#2d0854]/85 text-white"
          : "border-white/15 bg-[#2d0854]/55 text-purple-100";
        return `
          <div class="flex min-w-0 items-center justify-between gap-1 rounded-full border ${style} px-2 py-1 text-[11px] font-extrabold shadow-sm">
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

    // =========================================================================
    // 10C. HARD-BOT VICTORY CELEBRATION (OFFLINE 60FPS CONFETTI & STARBURST)
    // =========================================================================
    let celebrationRaf = null;
    let celebrationTimers = [];
    let newHighTimer = null;
    let mpResultVoiceTimer = null;
    let mpLeadInitialized = false;
    let mpWasLeading = false;
    let mpLeadEverTrailing = false;
    let mpThirtySpoken = false;
    let lastPartyRosterCount = 0;
    let lastPartyTopPts = 0;
    let lastPartyTopGap = 999;
    let boostTimer = null;

    function stopCelebration() {
      if (celebrationRaf) {
        cancelAnimationFrame(celebrationRaf);
        celebrationRaf = null;
      }
      celebrationTimers.forEach(t => clearTimeout(t));
      celebrationTimers = [];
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
      celebrationTimers.push(setTimeout(() => {
        if (!canvas.classList.contains("hidden")) addBurst(canvas.width * 0.25, canvas.height * 0.35, 45);
      }, 320));
      celebrationTimers.push(setTimeout(() => {
        if (!canvas.classList.contains("hidden")) addBurst(canvas.width * 0.75, canvas.height * 0.35, 45);
      }, 620));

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
    function scheduleSecondaryScoreboardRender() {
      cancelSecondaryScoreboardRender();
      secondaryScoreboardTask = () => {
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
      };
      secondaryScoreboardRaf = requestAnimationFrame(() => {
        secondaryScoreboardRaf = 0;
        secondaryScoreboardTimer = setTimeout(flushSecondaryScoreboardRender, 0);
      });
    }

    function renderScoreboard(isLiveRefresh = false) {
      const isLiveRound = !!(State.isLiveRound && State.config.mode === "party" && typeof LiveRoomController !== "undefined");
      if (isLiveRound && State.roundOutcome !== "no_contest"
        && typeof LiveRoomController.isCurrentRoundEndedEarly === "function"
        && LiveRoomController.isCurrentRoundEndedEarly() === true) {
        State.roundOutcome = "no_contest";
      }
      const roundOutcome = State.roundOutcome || "";
      const isForfeit = roundOutcome === "forfeit";
      const isNoContest = roundOutcome === "no_contest";
      const isPartyReveal = State.config.mode === "party" && (isLiveRound || (State.bots.length > 0 && !isForfeit));
      const botDiffLabel = formatBotSkillLabel(State.config.botSkill);
      if (isPartyReveal && liveRevealStage === "tally") {
        renderLiveTallyCard(isLiveRound, isLiveRefresh, botDiffLabel, isNoContest);
        return;
      }

      const fromTally = isPartyReveal && liveRevealJustEnteredPodium;
      if (fromTally) liveRevealJustEnteredPodium = false;

      const isPartyReactions = isLiveRound || (State.config.mode === "party" && State.bots.length > 0);
      const players = computeStandings(isLiveRound, roundOutcome);
      const isMultiplayer = players.length > 1;
      const waiting = isLiveRound && LiveRoomController.isWaitingForSubmissions();
      const standingsSig = `${roundOutcome}::` + players.map(p => `${p.id}|${p.total}|${p.words.length}|${p.isPending ? 1 : 0}|${p.isForfeit ? 1 : 0}`).join(";");
      if (isLiveRefresh && !fromTally && standingsSig === lastScoreboardStandingsSig && els.podiumGrid && els.podiumGrid.querySelector("[data-podium-player-id]")) {
        updatePodiumReactionsInPlace(players);
        renderLiveReactionBar(isPartyReactions);
        if (isPartyReactions && State.bots.length > 0 && !waiting) {
          const seedKey = isLiveRound ? `${State.liveRoomCode}|${State.liveRoundNum}` : `offline|${State.board.join("")}|${players[0].total}`;
          scheduleBotReactions(players, seedKey, 260, roundOutcome);
        }
        return;
      }

      const prevExpandedBtn = els.podiumGrid ? els.podiumGrid.querySelector('[data-podium-toggle][aria-expanded="true"]') : null;
      const prevExpandedCard = prevExpandedBtn && prevExpandedBtn.closest ? prevExpandedBtn.closest("[data-podium-player-id]") : null;
      const prevExpandedPlayerId = prevExpandedCard ? (prevExpandedCard.getAttribute("data-podium-player-id") || "") : "";
      const prevPodiumScrollTop = els.podiumGrid ? els.podiumGrid.scrollTop : 0;

      const top = players[0];
      const hasBots = State.bots.length > 0;
      const dictReady = typeof Dictionary !== "undefined" && Dictionary.isReady();
      const shouldRecord = !State.roundRecorded && (!isLiveRound || (!waiting && dictReady));
      const beatHardBots = shouldRecord && !isForfeit && !isNoContest && hasBots && isMultiplayer && top.isYou && State.config.botSkill === "pro";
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
        } else if (!isLiveRefresh) {
          hardBadgeEl.classList.add("hidden");
        }
      }
      if (beatHardBots) {
        launchHardWinCelebration();
        AudioEngine.hardWinFanfare();
        HapticsEngine.trigger("valid");
      }

      const yourPlace = players.findIndex(p => p.isYou) + 1;
      const youPlayer = players.find(p => p.isYou) || players[0];
      const uniqueBonus = fromTally && youPlayer ? Math.max(0, (Number(youPlayer.total) || 0) - liveRevealBasePts) : 0;

      let dailyMeta = null;
      if (shouldRecord && State.config.mode === "daily" && youPlayer) {
        dailyMeta = DailyStore.recordCompletion(State.dailyDateKey, youPlayer.total, youPlayer.words.length, youPlayer.longest || "");
      }

      const waitBanner = document.getElementById("liveSyncWaitBanner");
      if (waitBanner) {
        const hasPendingPeers = isLiveRound && players.some(p => p.isPending);
        if (waiting) {
          waitBanner.textContent = !dictReady
            ? "Loading dictionary…"
            : (Date.now() - liveRoundEndedAt < 1400
                ? "Tallying final scores…"
                : "Syncing final words with room…");
          waitBanner.classList.remove("hidden");
        } else if (isLiveRound && !dictReady) {
          waitBanner.textContent = "Dictionary still loading — peer words unavailable.";
          waitBanner.classList.remove("hidden");
        } else if (hasPendingPeers) {
          waitBanner.textContent = "Some players didn't finish syncing — standings reflect received words.";
          waitBanner.classList.remove("hidden");
        } else {
          waitBanner.classList.add("hidden");
        }
      }

      if (typeof LiveRoomController !== "undefined") {
        LiveRoomController.updateScoreboardButtons(isLiveRound);
      } else {
        const playAgainBtn = document.getElementById("btnPlayAgain");
        if (playAgainBtn) { playAgainBtn.textContent = "New Board"; playAgainBtn.disabled = false; }
      }

      els.winnerHeadline.textContent = isForfeit
        ? (State.bots.length === 1 ? `🏳️ Forfeited — ${top.name} Wins` : "🏳️ You Forfeited — Bots Win")
        : isNoContest
          ? "⚖️ No Contest — Round Ended Early"
          : State.config.mode === "daily"
            ? `📅 Daily Puzzle — ${youPlayer.total} pts`
            : isMultiplayer
              ? (top.isYou ? (top.name === "You" ? `🏆 You Win with ${top.total} pts!` : `🏆 ${top.name} Wins with ${top.total} pts!`) : `${youPlayer.name} Placed #${yourPlace} (${youPlayer.total} pts) · ${top.name} Wins`)
              : `🎉 Round Finished — ${top.total} pts`;

      const survDiffLabel = getSurvivalTier().label;
      const survDimsLabel = getSurvivalStageDims(State.survivalStage).label;
      const liveElapsed = (isLiveRound && typeof LiveRoomController.getFinishedRoundElapsedSec === "function")
        ? LiveRoomController.getFinishedRoundElapsedSec()
        : null;
      const earlyElapsedSec = liveElapsed !== null ? liveElapsed : clamp(State.elapsedSec, 0, State.config.timerSec);
      els.winnerSubline.textContent = isForfeit
        ? `Ended early (${formatTime(earlyElapsedSec)}/${formatTime(State.config.timerSec)}) · ${State.activeGridSize}×${State.activeGridSize} Grid · Min ${State.config.minLen} Letters · ${botDiffLabel} Bots`
        : isNoContest
          ? (isLiveRound
              ? `Room ${State.liveRoomCode} · Board #${State.liveRoundNum} · Ended early (${formatTime(earlyElapsedSec)}/${formatTime(State.config.timerSec)}) · ${State.activeGridSize}×${State.activeGridSize} · Min ${State.config.minLen} Letters`
              : `Ended early (${formatTime(earlyElapsedSec)}/${formatTime(State.config.timerSec)}) · ${State.activeGridSize}×${State.activeGridSize} Grid · Min ${State.config.minLen} Letters`)
          : State.config.mode === "daily"
            ? `${State.dailyDateKey} · ${youPlayer.words.length} word${youPlayer.words.length === 1 ? "" : "s"}${youPlayer.longest ? ` · Best: ${youPlayer.longest.toUpperCase()}` : ""} · 🔥 ${dailyMeta ? dailyMeta.streak : 1}d${dailyMeta && !dailyMeta.isFirstToday ? ` · Official 1st: ${dailyMeta.firstScore} pts` : ""}`
            : State.config.mode === "survival"
              ? `Survival Mode (${survDiffLabel}) · Survived ${formatTime(State.elapsedSec)} · Ended on ${survDimsLabel} Grid · Min ${State.config.minLen} Letters`
              : isLiveRound
                ? `Room ${State.liveRoomCode} · Board #${State.liveRoundNum} · ${State.activeGridSize}×${State.activeGridSize} · ${State.config.timerSec}s · Min ${State.config.minLen} Letters`
                : `${State.activeGridSize}×${State.activeGridSize} Grid · ${State.config.timerSec}s Party Round · Min ${State.config.minLen} Letters${isMultiplayer ? ` · ${botDiffLabel} Bots` : ""}`;

      // Record lobby round win stars immediately before rendering podium cards (never on No Contest / Forfeit)
      if (shouldRecord && isLiveRound && !isNoContest && !isForfeit && typeof LiveRoomController !== "undefined") {
        LiveRoomController.recordRoundWinners(State.liveRoomCode, State.liveRoundNum, players);
      }

      const isDailyBoard = State.config.mode === "daily";
      const reduceMotion = prefersReducedMotion();
      if (!isDailyBoard) {
        renderPodiumCards(players, {
          isLiveRound,
          isLiveRefresh,
          isPartyReveal,
          isPartyReactions,
          isMultiplayer,
          fromTally,
          waiting,
          botDiffLabel,
          uniqueBonus,
          prevExpandedPlayerId,
          prevPodiumScrollTop,
          standingsSig,
          reduceMotion,
          beatHardBots,
          youPlayer,
          roundOutcome,
          isForfeit,
          isNoContest
        });
      }

      if (shouldRecord && youPlayer) {
        recordCompletedRound(players, youPlayer, {
          isLiveRound,
          isMultiplayer,
          beatHardBots,
          dailyMeta,
          reduceMotion,
          isForfeit,
          isNoContest
        });
      }

      const dailyRankCard = document.getElementById("dailyRankCard");
      if (dailyRankCard) dailyRankCard.classList.toggle("hidden", !isDailyBoard);
      const dailyWordsBtn = document.getElementById("btnDailyToggleMyWords");
      const dailyWordsDrawer = document.getElementById("dailyMyWordsDrawer");
      if (dailyWordsBtn && dailyWordsDrawer) {
        if (isDailyBoard && youPlayer && Array.isArray(youPlayer.scored) && youPlayer.scored.length > 0) {
          dailyWordsBtn.textContent = `Words (${youPlayer.scored.length}) ▾`;
          dailyWordsBtn.setAttribute("aria-expanded", "false");
          dailyWordsBtn.classList.remove("hidden");
          dailyWordsDrawer.classList.add("hidden");
          dailyWordsDrawer.innerHTML = youPlayer.scored.map(w => `
            <span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white">
              ${escapeHtml(String(w.word || "").toUpperCase())} <span class="text-[#ffe600]">+${Number(w.pts) || 0}</span>
            </span>
          `).join("");
        } else {
          dailyWordsBtn.classList.add("hidden");
          dailyWordsBtn.setAttribute("aria-expanded", "false");
          dailyWordsDrawer.classList.add("hidden");
          dailyWordsDrawer.innerHTML = "";
        }
      }
      if (els.podiumGrid) {
        els.podiumGrid.classList.toggle("hidden", isDailyBoard);
        els.podiumGrid.classList.toggle("flex-1", !isDailyBoard);
        els.podiumGrid.classList.toggle("md:grid", !isDailyBoard);
        els.podiumGrid.classList.toggle("md:grid-cols-2", !isDailyBoard);
        els.podiumGrid.classList.remove("shrink-0", "max-h-[42%]");
      }
      if (isDailyBoard && (shouldRecord || !isLiveRefresh) && typeof DailyLeaderboardUI !== "undefined") {
        DailyLeaderboardUI.syncAndLoadForScoreboard(State.dailyDateKey);
      }

      if (isLiveRefresh || fromTally) return;
      scheduleSecondaryScoreboardRender();
    }

    function renderLiveTallyCard(isLiveRound, isLiveRefresh, botDiffLabel, isNoContest = false) {
      const waiting = isLiveRound ? LiveRoomController.isWaitingForSubmissions() : false;
      if (!waiting && liveRevealMinDone) {
        enterLiveRevealPodium();
        return;
      }
      const statusMsg = isLiveRound
        ? (isNoContest
            ? (!waiting ? "Room synced! Tap to view results" : "Syncing room words…")
            : (!waiting ? "Room synced! Tap to reveal podium" : "Checking room for 2× Unique bonuses…"))
        : "Checking 2× Unique bonuses…";
      const dotReady = isLiveRound && !waiting;
      if (isLiveRefresh) {
        const statusEl = els.podiumGrid ? els.podiumGrid.querySelector("[data-live-tally-status]") : null;
        const dotEl = els.podiumGrid ? els.podiumGrid.querySelector("[data-live-tally-dot]") : null;
        if (statusEl) statusEl.textContent = statusMsg;
        if (dotEl) dotEl.classList.toggle("is-ready", dotReady);
        return;
      }
      const hardBadgeEl = document.getElementById("hardWinBadge");
      if (hardBadgeEl) hardBadgeEl.classList.add("hidden");
      const achBanner = document.getElementById("newAchBanner");
      if (achBanner) achBanner.classList.add("hidden");
      const waitBanner = document.getElementById("liveSyncWaitBanner");
      if (waitBanner) waitBanner.classList.add("hidden");
      const dailyRankCard = document.getElementById("dailyRankCard");
      if (dailyRankCard) dailyRankCard.classList.add("hidden");
      renderLiveReactionBar(false);
      lastScoreboardStandingsSig = "";
      if (els.podiumGrid) {
        els.podiumGrid.classList.remove("hidden", "shrink-0", "max-h-[42%]");
        els.podiumGrid.classList.add("flex-1", "md:grid", "md:grid-cols-2");
      }
      els.winnerHeadline.textContent = isNoContest ? "Round Ended Early — Tallying…" : "Tallying Your Score…";
      els.winnerSubline.textContent = isLiveRound
        ? `Room ${State.liveRoomCode} · Board #${State.liveRoundNum} · ${State.activeGridSize}×${State.activeGridSize} · ${State.config.timerSec}s · Min ${State.config.minLen} Letters`
        : `${State.activeGridSize}×${State.activeGridSize} Grid · ${State.config.timerSec}s Party Round · Min ${State.config.minLen} Letters · ${botDiffLabel} Bots`;
      if (typeof LiveRoomController !== "undefined") {
        LiveRoomController.updateScoreboardButtons(isLiveRound);
      }
      if (isLiveRound) {
        const playBtn = document.getElementById("btnPlayAgain");
        const remBtn = document.getElementById("btnRematchSame");
        if (playBtn) { playBtn.textContent = "Tallying…"; playBtn.disabled = true; }
        if (remBtn) { remBtn.disabled = true; }
      }
      let myLongest = "";
      State.foundWords.forEach(item => {
        if (item && item.word && item.word.length > myLongest.length) myLongest = item.word;
      });
      els.podiumGrid.innerHTML = `
        <div data-live-tally-card="1" class="live-tally-card podium-slot-in shrink-0 rounded-2xl p-4 flex flex-col items-center text-center gap-3">
          <div class="flex items-center gap-2">
            <span class="shrink-0">${AvatarStore.getInlineBadgeHtml("h-8 w-8")}</span>
            <span class="text-base font-black text-white">${escapeHtml(AvatarStore.getNickname())}</span>
            <span class="rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">YOU</span>
          </div>
          <div>
            <div data-podium-score="you" class="font-black text-[#ffe600] tabular-nums" style="font-size:3rem;line-height:1">0</div>
            <div class="mt-1 text-xs font-bold uppercase tracking-wider text-slate-200">Base Score</div>
          </div>
          <div class="flex items-center gap-3 text-xs font-bold text-purple-200">
            <span>${State.foundSet.size} words</span>
            <span class="opacity-50">·</span>
            <span>Best: <b class="uppercase text-[#32f58c]">${escapeHtml(myLongest || "—")}</b></span>
          </div>
          <div class="live-tally-pill">
            <span data-live-tally-dot="1" class="live-tally-dot${dotReady ? " is-ready" : ""}"></span>
            <span data-live-tally-status="1">${statusMsg}</span>
          </div>
          <div class="text-[11px] font-semibold text-purple-200/80">Tap to skip</div>
        </div>
      `;
      const youScoreEl = els.podiumGrid.querySelector('[data-podium-score="you"]');
      if (youScoreEl && liveRevealBasePts > 0) {
        animateScoreCount(youScoreEl, 0, liveRevealBasePts, 1050);
      }
      scheduleSecondaryScoreboardRender();
    }

    function computeStandings(isLiveRound, outcome = "") {
      const liveHumanPlayers = isLiveRound ? LiveRoomController.getScoreboardPlayers() : [];
      const hasLiveSelf = liveHumanPlayers.some(p => p.isYou);
      const players = isLiveRound && hasLiveSelf
        ? [
            ...liveHumanPlayers,
            ...State.bots.map(b => ({ id: b.id, name: b.name, avatar: b.avatar, isYou: false, isHuman: false, reaction: botReactionsMap.get(b.id) || "", words: Array.from(b.words) }))
          ]
        : [
            { id: "you", name: AvatarStore.getNickname(), avatar: AvatarStore.getInlineBadgeHtml("h-7 w-7"), isYou: true, isHuman: true, reaction: offlineMyReaction, words: Array.from(State.foundSet) },
            ...State.bots.map(b => ({ id: b.id, name: b.name, avatar: b.avatar, isYou: false, isHuman: false, reaction: botReactionsMap.get(b.id) || "", words: Array.from(b.words) }))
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
        p.longest = longest;
        p.isForfeit = (outcome === "forfeit" && !!p.isYou);
      });

      players.sort((a, b) => {
        if (!!a.isForfeit !== !!b.isForfeit) return a.isForfeit ? 1 : -1;
        return b.total - a.total || b.words.length - a.words.length;
      });
      return players;
    }

    function renderPodiumCards(players, opts) {
      const {
        isLiveRound, isLiveRefresh, isPartyReveal, isPartyReactions, isMultiplayer,
        fromTally, waiting, botDiffLabel, uniqueBonus, prevExpandedPlayerId,
        prevPodiumScrollTop, standingsSig, reduceMotion, beatHardBots, youPlayer,
        roundOutcome = "", isForfeit = false, isNoContest = false
      } = opts;
      const getBottomUpDelayMs = (idx) => {
        const reverseIdx = (players.length - 1) - idx;
        return Math.min(reverseIdx, 6) * 130;
      };
      // Podium Cards: Highlight YOU distinctly + tap any card to expand/collapse that player's words!
      els.podiumGrid.innerHTML = players.map((p, idx) => {
        const cardStyle = p.isForfeit
          ? "bg-rose-950/50 border-2 border-rose-400/40 opacity-95"
          : p.isYou
            ? ((idx === 0 && !isNoContest)
                ? "bg-gradient-to-b from-[#ff2e93] to-[#b91168] ring-[3px] ring-[#32f58c] shadow-[0_0_24px_rgba(50,245,140,0.45)]"
                : "bg-gradient-to-b from-[#1f4d7a] to-[#1a2b6b] ring-[3px] ring-[#32f58c] shadow-[0_0_22px_rgba(50,245,140,0.4)]")
            : "bg-gradient-to-b from-[#3b1b8c] to-[#23105c] opacity-95";
        const badgeHtml = p.isForfeit
          ? '<span class="rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">YOU</span> <span class="rounded-md bg-rose-600/85 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">FORFEIT</span>'
          : p.isYou
            ? '<span class="rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">YOU</span>'
            : (p.isHuman
                ? (p.isHost
                    ? '<span class="rounded-md bg-[#ffe600]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#ffe600]">Host</span>'
                    : '<span class="rounded-md bg-cyan-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-cyan-200">Player</span>')
                : `<span class="rounded-md bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-purple-200">${botDiffLabel} Bot</span>`);
        const cardDelayMs = (fromTally || (!isLiveRefresh && isPartyReveal))
          ? getBottomUpDelayMs(idx)
          : Math.min(idx, 7) * 55;
        const bonusPopHtml = (p.isYou && fromTally && uniqueBonus > 0)
          ? `<span class="live-unique-pop" style="animation-delay:${reduceMotion ? 0 : cardDelayMs + 140}ms">+${uniqueBonus} 2× Unique!</span>`
          : "";
        const starBadge = (isLiveRound && typeof LiveRoomController !== "undefined")
          ? LiveRoomController.renderStarBadgeHtml(LiveRoomController.getStars(p.id))
          : "";
        const pendingTag = p.isPending ? ' <span class="text-amber-300 text-[10px]">(syncing…)</span>' : "";
        const rankLabelHtml = p.isForfeit
          ? `Forfeited · ${p.words.length} words`
          : isNoContest
            ? `No Contest · ${p.words.length} words${pendingTag}`
            : `#${idx + 1} · ${p.words.length} words${pendingTag}`;
        const rankColorCls = p.isForfeit ? "text-rose-200" : (p.isYou ? "text-[#32f58c]" : "text-slate-300");
        const slotCls = (fromTally || !isLiveRefresh) ? "podium-slot-in" : "";
        const slotStyle = (fromTally || !isLiveRefresh) ? `style="animation-delay:${cardDelayMs}ms"` : "";
        const displayScore = (p.isYou && fromTally) ? liveRevealBasePts : p.total;
        const reactionId = (isPartyReactions && p.reaction) ? p.reaction : "";
        const prevReactionId = lastRenderedReactions.has(p.id) ? lastRenderedReactions.get(p.id) : "";
        const rMeta = reactionId ? getReactionMetaSafe(reactionId) : null;
        const rPopCls = (rMeta && reactionId !== prevReactionId) ? " reaction-pop" : "";
        const reactionBadgeHtml = isPartyReactions
          ? `<span data-podium-reaction="${escapeHtml(p.id)}" class="reaction-card-badge${rMeta ? "" : " is-empty"}${rPopCls}"${rMeta ? ` title="${escapeHtml(rMeta.label)}" aria-label="${escapeHtml(rMeta.label)}"` : ""}>${rMeta ? rMeta.emoji : ""}</span>`
          : "";
        const isExpanded = !!(prevExpandedPlayerId && prevExpandedPlayerId === p.id);
        return `
        <div data-podium-player-id="${escapeHtml(p.id)}" ${p.isYou ? 'data-podium-card-you="1" ' : ""}class="podium-card ${slotCls} shrink-0 rounded-2xl ${cardStyle} overflow-hidden" ${slotStyle}>
          <button type="button" data-podium-toggle="${idx}" aria-expanded="${isExpanded ? "true" : "false"}" class="w-full p-2.5 sm:p-3 text-left hover:brightness-105 active:brightness-95 transition">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-xl shrink-0">${p.avatar}</span>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 text-sm font-black text-white flex-wrap">
                    <span class="truncate">${escapeHtml(p.name)}</span>
                    ${badgeHtml}
                    ${bonusPopHtml}
                    ${starBadge}
                    ${(!isNoContest && idx === 0 && !p.isForfeit) ? '<span title="1st Place">👑</span>' : ""}
                  </div>
                  <div class="text-[11px] font-bold ${rankColorCls}">${rankLabelHtml}</div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                ${reactionBadgeHtml}
                <div class="text-right shrink-0">
                  <div data-podium-score="${p.isYou ? "you" : idx}" class="text-2xl font-black leading-none tabular-nums ${p.isYou ? "text-[#ffe600]" : (idx === 0 ? "text-amber-200" : "text-white")}">${displayScore}</div>
                  <div class="text-[10px] uppercase tracking-wider text-slate-300">pts</div>
                </div>
              </div>
            </div>
            <div class="mt-2.5 flex items-center justify-between gap-2 border-t border-white/15 pt-2 text-[11px] text-slate-200">
              <span>${isMultiplayer ? `2× Unique: <b>${p.uniqueCount}</b>` : `Base Scoring`}</span>
              <span class="flex items-center gap-2">
                <span>Best: <b class="uppercase text-[#32f58c]">${escapeHtml(p.longest || "—")}</b></span>
                <span data-podium-chev="${idx}" class="inline-block text-xs text-white/75 transition-transform duration-150"${isExpanded ? ' style="transform:rotate(180deg)"' : ""}>▾</span>
              </span>
            </div>
          </button>
          <div data-podium-words="${idx}" class="${isExpanded ? "" : "hidden "}border-t border-white/15 bg-black/25 px-3.5 py-2.5 flex max-h-[220px] flex-wrap content-start gap-1.5 overflow-y-auto">
            ${p.scored.length ? p.scored.map(item => `
              <span class="inline-flex items-center gap-1 rounded-lg border ${item.unique ? "border-amber-400/45 bg-amber-400/15" : "border-white/15 bg-white/10"} px-2 py-0.5 text-xs font-bold">
                <span class="uppercase ${item.unique ? "text-amber-200" : "text-white"}">${escapeHtml(item.word)}</span>
                <span class="text-[10px] ${item.unique ? "text-amber-300 font-black" : "text-slate-300"}">+${item.pts}${item.unique ? " (2×)" : ""}</span>
              </span>
            `).join("") : `<span class="text-xs text-slate-300/75 italic">No words found</span>`}
          </div>
        </div>
      `;
      }).join("");
      lastScoreboardStandingsSig = standingsSig;
      lastRenderedReactions.clear();
      players.forEach(p => { if (p && p.id) lastRenderedReactions.set(p.id, isPartyReactions ? (p.reaction || "") : ""); });
      if (prevPodiumScrollTop > 0 && els.podiumGrid) {
        els.podiumGrid.scrollTop = prevPodiumScrollTop;
      }
      renderLiveReactionBar(isPartyReactions);
      if (isPartyReactions && State.bots.length > 0 && !waiting) {
        const seedKey = isLiveRound ? `${State.liveRoomCode}|${State.liveRoundNum}` : `offline|${State.board.join("")}|${players[0].total}`;
        const baseDelayMs = (fromTally || !isLiveRefresh) ? (Math.min(players.length - 1, 6) * 130 + 480) : 260;
        scheduleBotReactions(players, seedKey, baseDelayMs, roundOutcome);
      }

      const youScoreEl = els.podiumGrid.querySelector('[data-podium-score="you"]');
      const youCardEl = els.podiumGrid.querySelector('[data-podium-card-you="1"]');
      if (fromTally && youPlayer) {
        const nextTotal = Number(youPlayer.total) || 0;
        const yourIdx = players.findIndex(p => p.isYou);
        const yourDelayMs = reduceMotion ? 0 : getBottomUpDelayMs(yourIdx >= 0 ? yourIdx : 0);
        const playRevealCue = () => {
          if (!beatHardBots) {
            AudioEngine.wordValid(4);
            HapticsEngine.trigger("valid");
          }
        };
        if (youScoreEl && nextTotal > liveRevealBasePts) {
          animateScoreCount(youScoreEl, liveRevealBasePts, nextTotal, 600, yourDelayMs + 120, playRevealCue);
        } else {
          if (youScoreEl) youScoreEl.textContent = String(nextTotal);
          if (!beatHardBots) {
            if (yourDelayMs > 0) {
              scoreRevealDelayTimer = setTimeout(() => {
                scoreRevealDelayTimer = null;
                playRevealCue();
              }, yourDelayMs + 120);
            } else {
              playRevealCue();
            }
          }
        }
        lastLiveRevealedTotal = nextTotal;
      } else if (!isLiveRefresh && youPlayer) {
        lastLiveRevealedTotal = Number(youPlayer.total) || 0;
        if (youScoreEl && lastLiveRevealedTotal > 0) {
          youScoreEl.textContent = "0";
          animateScoreCount(youScoreEl, 0, lastLiveRevealedTotal, 850);
        }
      } else if (isLiveRefresh && youPlayer) {
        const nextTotal = Number(youPlayer.total) || 0;
        if (nextTotal > lastLiveRevealedTotal && youScoreEl) {
          youScoreEl.textContent = String(lastLiveRevealedTotal);
          animateScoreCount(youScoreEl, lastLiveRevealedTotal, nextTotal, 550);
          if (youCardEl) youCardEl.classList.add("rank-slot-pop");
        }
        lastLiveRevealedTotal = nextTotal;
      }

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
    }

    function recordCompletedRound(players, youObj, opts) {
      const { isLiveRound, isMultiplayer, beatHardBots, dailyMeta, reduceMotion, isForfeit = false, isNoContest = false } = opts;
      State.roundRecorded = true;
      const logicalGridSize = State.config.mode === "survival"
        ? (State.survivalStage >= 5 ? 6 : (State.survivalStage >= 2 ? 5 : 4))
        : State.activeGridSize;
      if (isNoContest) {
        const achBanner = document.getElementById("newAchBanner");
        if (achBanner) achBanner.classList.add("hidden");
        els.scoreboardStatsLine.textContent = `No Contest (ended early) · You found ${youObj.words.length} of ${State.solvedWords.size} possible words`;
        return;
      }
      if (isForfeit) {
        HistoryStore.record({
          ts: Date.now(),
          mode: State.config.mode,
          gridSize: logicalGridSize,
          durationSec: State.elapsedSec,
          score: youObj.total,
          wordCount: youObj.words.length,
          uniqueCount: isMultiplayer ? youObj.uniqueCount : 0,
          longest: youObj.longest || "",
          rank: players.length,
          playerCount: players.length,
          outcome: "forfeit"
        });
        const achBanner = document.getElementById("newAchBanner");
        if (achBanner) achBanner.classList.add("hidden");
        els.scoreboardStatsLine.textContent = `Forfeited after ${formatTime(State.elapsedSec)} · You found ${youObj.words.length} of ${State.solvedWords.size} possible words`;
        return;
      }
      let isNewBest = false;
      try {
        const pbKey = `poggle_pb_${State.config.mode}_${logicalGridSize}`;
        const prevPb = Number(localStorage.getItem(pbKey) || "0");
        if (youObj.total > 0 && youObj.total > prevPb) {
          localStorage.setItem(pbKey, String(youObj.total));
          if (prevPb > 0) isNewBest = true;
        }
      } catch (_) {}
      const liveWinStreakVal = (isLiveRound && typeof LiveRoomController !== "undefined")
        ? LiveRoomController.getMyWinStreak()
        : 0;
      const mpResultCue = (isMultiplayer && State.config.mode === "party")
        ? pickMultiplayerResultCue(players, youObj, isLiveRound, liveWinStreakVal)
        : "";
      if (mpResultCue) {
        if (mpResultVoiceTimer) { clearTimeout(mpResultVoiceTimer); mpResultVoiceTimer = null; }
        if (newHighTimer) { clearTimeout(newHighTimer); newHighTimer = null; }
        const cueDelayMs = reduceMotion ? 250 : (Math.min(players.length - 1, 6) * 130 + 380);
        mpResultVoiceTimer = setTimeout(() => {
          mpResultVoiceTimer = null;
          if (State.screen === "scoreboard") VoiceoverEngine.triggerCue(mpResultCue);
        }, cueDelayMs);
      } else if (isNewBest) {
        if (newHighTimer) clearTimeout(newHighTimer);
        newHighTimer = setTimeout(() => { VoiceoverEngine.triggerCue("new_high"); newHighTimer = null; }, 1600);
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
      const topTotal = players.length ? (Number(players[0].total) || 0) : 0;
      const topTiedCount = topTotal > 0 ? players.filter(p => Number(p.total) === topTotal).length : 0;
      const isLiveWin = isLiveRound && players.length >= 2 && topTotal > 0 && Number(youObj.total) === topTotal;
      const isLiveTieFirst = isLiveWin && topTiedCount >= 2;
      const liveHumanCount = isLiveRound ? players.filter(p => p.isHuman).length : 0;
      const liveBotCount = isLiveRound ? players.filter(p => !p.isHuman).length : 0;

      const [dy, dm, dd] = (State.config.mode === "daily" && State.dailyDateKey)
        ? State.dailyDateKey.split("-").map(Number)
        : [0, 0, 0];
      const dailyDow = dy ? new Date(dy, dm - 1, dd).getDay() : -1;
      const dailyIsWeekend = dailyDow === 0 || dailyDow === 6;

      const newlyUnlocked = AchievementsStore.evaluateRound({
        mode: State.config.mode,
        gridSize: logicalGridSize,
        durationSec: State.config.mode === "survival" ? State.elapsedSec : State.config.timerSec,
        minLen: State.activeMinLen,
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
        dailyTotalDays: dailyMeta ? dailyMeta.totalDays : DailyStore.getTotalDaysCompleted(),
        dailyReplayBeat: !!(dailyMeta && dailyMeta.beatFirstOnReplay),
        dailyIsWeekend,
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
        usedKeyboard: State.usedKeyboardThisRound,
        isLiveRound,
        isLiveHost: isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isHost(),
        isLiveRematch: isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isCurrentRoundRematch(),
        isLiveWin,
        isLiveTieFirst,
        liveHumanCount,
        liveBotCount,
        liveLobbyStars: isLiveRound && typeof LiveRoomController !== "undefined" ? LiveRoomController.getStars(youObj.id) : 0,
        liveWinStreak: isLiveRound && typeof LiveRoomController !== "undefined" ? LiveRoomController.getMyWinStreak() : 0
      });
      const achBanner = document.getElementById("newAchBanner");
      if (achBanner) {
        if (newlyUnlocked.length) {
          const achListText = `🏅 Achievement${newlyUnlocked.length > 1 ? "s" : ""} Unlocked: `
            + newlyUnlocked.map(a => `${a.icon} ${a.title}`).join(" · ");
          achBanner.innerHTML = `<span class="flex items-center justify-between gap-2"><span class="min-w-0">${escapeHtml(achListText)}</span><span class="shrink-0 opacity-80" aria-hidden="true">✕</span></span>`;
          achBanner.classList.remove("hidden");
        } else {
          achBanner.classList.add("hidden");
        }
      }
      els.scoreboardStatsLine.textContent = `You found ${youObj.words.length} of ${State.solvedWords.size} possible words${isNewBest ? " · 🏆 New Personal Best!" : ""}`;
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

      const isParty = State.config.mode === "party";
      const isSurvival = State.config.mode === "survival";
      const isDaily = State.config.mode === "daily";
      const inLiveRoom = typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom();
      els.timerSection.classList.toggle("hidden", !isParty);
      els.partyPlayersSection.classList.toggle("hidden", !isParty || inLiveRoom);
      const survDiffEl = document.getElementById("survivalDiffSection");
      if (survDiffEl) survDiffEl.classList.toggle("hidden", !isSurvival || inLiveRoom);
      const survPanel = document.getElementById("survivalSummaryPanel");
      if (survPanel) survPanel.classList.toggle("hidden", !isSurvival || inLiveRoom);
      els.botSkillWrap.classList.toggle("opacity-40", State.config.playerCount === 1);
      els.botSkillWrap.classList.toggle("pointer-events-none", State.config.playerCount === 1);
      const gridMinEl = document.getElementById("gridMinLenSection");
      if (gridMinEl) gridMinEl.classList.toggle("hidden", isDaily);
      const gridColEl = document.getElementById("gridPickerCol");
      if (gridColEl) gridColEl.classList.toggle("hidden", isSurvival && !inLiveRoom);
      const minLenColEl = document.getElementById("minLenPickerCol");
      if (minLenColEl) minLenColEl.classList.toggle("col-span-2", isSurvival && !inLiveRoom);
      const dailyPanel = document.getElementById("dailySummaryPanel");
      if (dailyPanel) dailyPanel.classList.toggle("hidden", !isDaily);
      const startBtn = document.getElementById("btnStartGame");
      if (startBtn && !isDaily && !inLiveRoom) {
        startBtn.textContent = isSurvival ? "START SURVIVAL" : "START ROUND";
        startBtn.disabled = false;
      }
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

    document.getElementById("btnOpenHelp").addEventListener("click", () => {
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
    function exitToLobby() {
      if (State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom() && !LiveRoomController.isHost()) {
        LiveRoomController.requestLeaveRoom();
        return;
      }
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
      if (typeof closeDailyEndConfirm === "function") closeDailyEndConfirm();
      State.inCountdown = false;
      closeGameMenu();
      if (State.isLiveRound && typeof LiveRoomController !== "undefined" && LiveRoomController.isInRoom()) {
        LiveRoomController.hostReturnToLobby();
      }
      State.isLiveRound = false;
      showScreen("lobby");
    }

    const dailyEndConfirmModal = document.getElementById("dailyEndConfirmModal");
    function closeDailyEndConfirm() {
      if (dailyEndConfirmModal) dailyEndConfirmModal.classList.add("hidden");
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
      if (isOfficialFirstDailyTry() && dailyEndConfirmModal) {
        const msg = document.getElementById("dailyEndConfirmMsg");
        if (msg) {
          const pts = State.foundWords.reduce((s, item) => s + item.pts, 0);
          const wc = State.foundSet.size;
          msg.textContent = `This locks in your official 1st-try Daily score (${pts} pts · ${wc} word${wc === 1 ? "" : "s"}) with ${formatTime(Math.ceil(State.timeLeft))} left.`;
        }
        dailyEndConfirmModal.classList.remove("hidden");
        return;
      }
      endRound(false, true);
    }

    document.getElementById("btnBackLobby").addEventListener("click", exitToLobby);
    document.getElementById("btnHeaderLobby").addEventListener("click", exitToLobby);
    document.getElementById("btnLogoHome").addEventListener("click", exitToLobby);

    document.getElementById("btnPause").addEventListener("click", () => setPaused(!State.isPaused));
    document.getElementById("btnResumeOverlay").addEventListener("click", () => setPaused(false));
    document.getElementById("btnRotate").addEventListener("click", rotateBoardClockwise);
    document.getElementById("btnHint").addEventListener("click", showHint);
    document.getElementById("btnEndNow").addEventListener("click", () => requestEndRound());
    document.getElementById("btnClearSel").addEventListener("click", clearSelection);
    document.getElementById("btnSubmitSel").addEventListener("click", submitCurrentWord);
    const btnCancelDailyEnd = document.getElementById("btnCancelDailyEnd");
    if (btnCancelDailyEnd) btnCancelDailyEnd.addEventListener("click", closeDailyEndConfirm);
    const btnConfirmDailyEnd = document.getElementById("btnConfirmDailyEnd");
    if (btnConfirmDailyEnd) {
      btnConfirmDailyEnd.addEventListener("click", () => {
        closeDailyEndConfirm();
        endRound(false, true);
      });
    }
    if (dailyEndConfirmModal) {
      dailyEndConfirmModal.addEventListener("click", (e) => {
        if (e.target === dailyEndConfirmModal) closeDailyEndConfirm();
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

    // Top mini-cluster & in-game menu wiring
    const gameMenuModal = document.getElementById("gameMenuModal");
    function closeGameMenu() { if (gameMenuModal) gameMenuModal.classList.add("hidden"); }
    document.getElementById("btnGameExit").addEventListener("click", exitToLobby);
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
      cny:          { icon: "🧧", label: "Chinese New Year", meta: "#e81c24", emojis: ["🧧", "🏮", "🐉", "🎆", "🪙", "✨"], mode: "rise",  count: 10, garland: "cny" },
      spring:       { icon: "🌸", label: "Spring",           meta: "#7ad8b9", emojis: ["🌸", "🌷", "🦋", "🌼", "✨"],       mode: "fall",  count: 9,  garland: "" },
      summer:       { icon: "☀️", label: "Summer",           meta: "#24b6f0", emojis: ["☀️", "🫧", "🌴", "🏖️", "🍦"],       mode: "rise",  count: 9,  garland: "" },
      fall:         { icon: "🍂", label: "Fall",             meta: "#ff7324", emojis: ["🍂", "🍁", "🌰", "🌾", "✨"],       mode: "fall",  count: 10, garland: "" },
      halloween:    { icon: "🎃", label: "Halloween",        meta: "#1f0a40", emojis: ["👻", "🦇", "🎃", "🌙", "✨"],       mode: "float", count: 9,  garland: "" },
      thanksgiving: { icon: "🦃", label: "Thanksgiving",     meta: "#f29d4b", emojis: ["🦃", "🥧", "🌽", "🍁", "🍂", "✨"], mode: "fall",  count: 10, garland: "" },
      christmas:    { icon: "🎄", label: "Christmas",        meta: "#6ec8ff", emojis: ["❄️", "❅", "❆", "❄️", "⛄", "❄️", "✨", "🎄", "🎁"], mode: "fall", count: 10, garland: "xmas" },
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
            const sz = (15 + (i % 4) * 5) + "px";
            const topPct = cfg.mode === "float" ? `top:${10 + ((i * 17) % 78)}vh;` : "";
            const cls = cfg.mode === "rise" ? "seasonal-particle rise" : cfg.mode === "float" ? "seasonal-particle float" : "seasonal-particle";
            const posStyle = cfg.mode === "float" ? topPct : `left:${leftPct}%;`;
            items.push(`<span class="${cls}" style="${posStyle}--dur:${dur}s;--delay:${delay}s;--sz:${sz}">${em}</span>`);
          }
          decor.innerHTML = items.join("");
        }
      }

      if (garland) {
        if (cfg.garland === "xmas") {
          const bulbColors = [
            { bg: "#ff2a3c", glow: "0 0 8px #ff2a3c" },
            { bg: "#ffd700", glow: "0 0 8px #ffd700" },
            { bg: "#29e368", glow: "0 0 8px #29e368" },
            { bg: "#4dd2ff", glow: "0 0 8px #4dd2ff" }
          ];
          const bulbs = [];
          for (let i = 0; i < 10; i++) {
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
      syncSettingsUI();
      if (next) AudioEngine.tileSelect(3);
    }
    const menuBtnSoundEl = document.getElementById("menuBtnSound");
    if (menuBtnSoundEl) menuBtnSoundEl.addEventListener("click", toggleSound);
    const menuBtnVoiceEl = document.getElementById("menuBtnVoice");
    if (menuBtnVoiceEl) menuBtnVoiceEl.addEventListener("click", toggleVoiceover);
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

    // Settings Modal & 2-Style Letter SFX Sync (Soft Keys / Creamy)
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
      settingsBtnVoiceEl.addEventListener("click", toggleVoiceover);
    }
    document.getElementById("menuBtnEnd").addEventListener("click", () => { closeGameMenu(); requestEndRound(); });
    document.getElementById("menuBtnLobby").addEventListener("click", exitToLobby);


    function toggleVoiceover() {
      const next = !VoiceoverEngine.isEnabled();
      VoiceoverEngine.setEnabled(next);
      syncSettingsUI();
      if (next) {
        AudioEngine.streakStinger(3);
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
      "./live-room.js",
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
            if (reg) await reg.update();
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
    const APP_VERSION = "v89";
    const PATCH_SEEN_KEY = "poggle_last_seen_version_v1";
    const MAX_PATCH_NOTES = 5;
    const PATCH_NOTES = [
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

    const MODAL_BACK_STACK = [
      ["dailyEndConfirmModal", () => closeDailyEndConfirm()],
      ["leaveRoomConfirmModal", () => { if (typeof LiveRoomController !== "undefined") LiveRoomController.closeLeaveConfirm(); }],
      ["avatarPickerModal", () => AvatarStore.closeModal()],
      ["dailyLeaderboardModal", () => { if (typeof DailyLeaderboardUI !== "undefined") DailyLeaderboardUI.closeModal(); }],
      ["partyRoomModal", () => LiveRoomController.closeModal()],
      ["helpModal", (el) => el.classList.add("hidden")],
      ["gameMenuModal", () => closeGameMenu()],
      ["settingsModal", () => closeSettingsModal()]
    ];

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
      HistoryStore.init();
      DailyStore.renderLobbyBadge();
      AchievementsStore.renderDockCount();
      AvatarStore.renderEverywhere();
      syncSettingsUI();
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
  