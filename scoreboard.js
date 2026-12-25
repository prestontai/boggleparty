// =========================================================================
// SCOREBOARD, 2-STAGE TALLY, REACTIONS, ALMOST/MISSED & 3-PAGE CAROUSEL
// Extracted from app.js to keep core gameplay clean and modular.
// =========================================================================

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
  if (prefersReducedMotion()) return;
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
function flushUnrecordedOfflineRound() {
  if (State.screen !== "scoreboard" || State.roundRecorded || State.isLiveRound) return;
  if (liveRevealStage === "tally") {
    clearLiveRevealTimers();
    cancelScoreReveal(true);
    liveRevealStage = "revealed";
    liveRevealJustEnteredPodium = false;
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

// =========================================================================
// HARD-BOT VICTORY CELEBRATION (OFFLINE 60FPS CONFETTI & STARBURST)
// =========================================================================
let celebrationRaf = null;
let celebrationTimers = [];
let newHighTimer = null;
let mpResultVoiceTimer = null;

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
  if (prefersReducedMotion()) return;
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
      p.vy += 0.22;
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
// POGGLE PARTY SCOREBOARD (2x UNIQUE WORD SCORING & DEFERRED PAGES 2/3)
// =========================================================================
function scheduleSecondaryScoreboardRender() {
  cancelSecondaryScoreboardRender();
  secondaryScoreboardTask = () => {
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
        els.almostWordsList.innerHTML = `<p class="text-xs text-slate-300/85">No near-miss word extensions this round — swipe ← to see all Missed Words.</p>`;
      } else {
        els.almostWordsList.innerHTML = almostWords.map((m, i) => `
          <button data-almost-idx="${i}" class="almost-word-btn word-chip-near rounded-lg border px-2.5 py-1.5 text-xs font-bold text-amber-100 hover:border-amber-200 transition">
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
        <button data-miss-idx="${i}" class="missed-word-btn ${m.nearMissFrom ? "word-chip-near" : "word-chip-missed"} rounded-lg border px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-cyan-400/60 transition">
          ${m.nearMissFrom ? `<span class="mr-0.5 text-[10px]">🎯</span>` : ""}<span class="uppercase">${m.word}</span>
          <span class="ml-1 text-[10px] text-amber-300">+${m.pts}</span>
        </button>
      `).join("");
    }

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
          els.almostWordsList.querySelectorAll(".almost-word-btn").forEach(b => b.classList.remove("word-chip-selected"));
          btn.classList.add("word-chip-selected");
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
        els.missedWordsList.querySelectorAll(".missed-word-btn").forEach(b => b.classList.remove("word-chip-selected"));
        btn.classList.add("word-chip-selected");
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

function updateLiveSyncWaitBanner(isLiveRound, waiting, dictReady, players) {
  const waitBanner = document.getElementById("liveSyncWaitBanner");
  if (!waitBanner) return;
  if (!isLiveRound) {
    waitBanner.classList.add("hidden");
    return;
  }
  const hasPendingPeers = players.some(p => p.isPending);
  const pendingNames = (typeof LiveRoomController.getPendingSyncNames === "function")
    ? LiveRoomController.getPendingSyncNames()
    : [];
  const namesLabel = pendingNames.length <= 2
    ? pendingNames.join(", ")
    : `${pendingNames.slice(0, 2).join(", ")} +${pendingNames.length - 2}`;
  const canSkip = typeof LiveRoomController.canHostSkipSync === "function" && LiveRoomController.canHostSkipSync();
  const checkBtnHtml = '<button type="button" data-live-retry-sync="1" class="ml-2 inline-flex items-center rounded-md border border-cyan-200/45 bg-black/30 px-2 py-0.5 text-[10px] font-black text-white hover:bg-black/50 active:scale-95 transition">↻ Check</button>';

  if (waiting) {
    if (!dictReady) {
      waitBanner.textContent = "Loading dictionary…";
    } else if (Date.now() - liveRoundEndedAt < 1400) {
      waitBanner.textContent = "Tallying final scores…";
    } else if (canSkip) {
      waitBanner.innerHTML = `<span>Still syncing: ${escapeHtml(namesLabel || "player")} — start next round anytime</span>${checkBtnHtml}`;
    } else {
      const showCheck = Date.now() - liveRoundEndedAt >= 2000;
      const msg = `Syncing final words${namesLabel ? ` (${namesLabel})` : ""}…`;
      waitBanner.innerHTML = showCheck
        ? `<span>${escapeHtml(msg)}</span>${checkBtnHtml}`
        : escapeHtml(msg);
    }
    waitBanner.classList.remove("hidden");
  } else if (!dictReady) {
    waitBanner.textContent = "Dictionary still loading — peer words unavailable.";
    waitBanner.classList.remove("hidden");
  } else if (hasPendingPeers) {
    waitBanner.innerHTML = `<span>Didn't finish syncing: ${escapeHtml(namesLabel || "player")} — showing received words</span>${checkBtnHtml}`;
    waitBanner.classList.remove("hidden");
  } else {
    waitBanner.classList.add("hidden");
  }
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
  const dictReady = typeof Dictionary !== "undefined" && Dictionary.isReady();
  const standingsSig = `${roundOutcome}::` + players.map(p => `${p.id}|${p.total}|${p.words.length}|${p.isPending ? 1 : 0}|${p.isForfeit ? 1 : 0}`).join(";");
  if (isLiveRefresh && !fromTally && standingsSig === lastScoreboardStandingsSig && els.podiumGrid && els.podiumGrid.querySelector("[data-podium-player-id]")) {
    updateLiveSyncWaitBanner(isLiveRound, waiting, dictReady, players);
    if (isLiveRound && typeof LiveRoomController.updateScoreboardButtons === "function") {
      LiveRoomController.updateScoreboardButtons(true);
    }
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

  updateLiveSyncWaitBanner(isLiveRound, waiting, dictReady, players);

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
  const playBtn = document.getElementById("btnPlayAgain");
  const remBtn = document.getElementById("btnRematchSame");
  if (playBtn) { playBtn.textContent = "Tallying…"; playBtn.disabled = true; }
  if (remBtn) { remBtn.disabled = true; }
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
        <span class="opacity-50-compat">·</span>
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
  const autoExpandSolo = players.length === 1;
  els.podiumGrid.innerHTML = players.map((p, idx) => {
    const cardStyle = p.isForfeit
      ? "bg-rose-950/50 border-2 border-rose-400/40 opacity-95"
      : p.isYou
        ? ((idx === 0 && !isNoContest)
            ? "bg-gradient-to-b from-[#ff2e93] to-[#b91168] ring-2 ring-[#32f58c] shadow-[0_0_24px_rgba(50,245,140,0.45)]"
            : "podium-card-you-2nd ring-2 ring-[#32f58c] shadow-[0_0_22px_rgba(50,245,140,0.4)]")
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
    const isExpanded = autoExpandSolo || !!(prevExpandedPlayerId && prevExpandedPlayerId === p.id);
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
          <span>${isMultiplayer ? `2× Unique: <b>${p.uniqueCount}</b>` : `Best: <b class="uppercase text-[#32f58c]">${escapeHtml(p.longest || "—")}</b>`}</span>
          <span class="flex items-center gap-2">
            ${isMultiplayer ? `<span>Best: <b class="uppercase text-[#32f58c]">${escapeHtml(p.longest || "—")}</b></span>` : `<span class="text-[10px] font-extrabold uppercase tracking-wider text-purple-200">Words</span>`}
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
      if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("pb");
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
  const textCls = size >= 6 ? "text-[10px]" : (size === 5 ? "text-[11px]" : "text-sm");
  const stepCls = size >= 6 ? "top-0 right-0.5 text-[7px]" : "top-0.5 right-1 text-[9px]";
  targetGrid.innerHTML = State.board.map((letter, idx) => {
    if (!letter) {
      return `<div class="aspect-square rounded-lg border border-dashed border-white/15 bg-white/5"></div>`;
    }
    const order = highlightPath.indexOf(idx);
    const active = order !== -1;
    return `
      <div class="relative aspect-square flex items-center justify-center rounded-lg ${textCls} font-black ${active ? "mini-tile-active" : "mini-tile-idle"}">
        ${letter}
        ${active ? `<span class="absolute ${stepCls} font-black opacity-80">${order + 1}</span>` : ""}
      </div>
    `;
  }).join("");
}

function initResultsPager() {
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
  const waitBannerEl = document.getElementById("liveSyncWaitBanner");
  if (waitBannerEl) {
    waitBannerEl.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-live-retry-sync="1"]') : null;
      if (!btn || btn.disabled) return;
      if (typeof LiveRoomController !== "undefined" && typeof LiveRoomController.retrySyncNow === "function") {
        btn.disabled = true;
        btn.textContent = "Checking…";
        LiveRoomController.retrySyncNow().finally(() => {
          setTimeout(() => {
            if (btn.isConnected) {
              btn.disabled = false;
              btn.textContent = "↻ Check";
            }
          }, 900);
        });
      }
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
}
