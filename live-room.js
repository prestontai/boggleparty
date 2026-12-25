// Live Party Rooms UI controller (QR hosting/scanning, invite links, auth gate, room sync)
const LiveRoomController = (() => {
  const { MAX_PLAYERS, MAX_BOTS, VALID_ROOM_CODE_RX, VALID_WORD_RX, LIVE_REACTIONS } = PP_CONST;
  const ACTIVE_ROOM_SESSION_KEY = "poggle_active_live_room_v1";
  const LIVE_REACTION_MAP = new Map(LIVE_REACTIONS.map(r => [r.id, r]));

  function saveActiveRoomSession(code) {
    try {
      const clean = String(code || "").toUpperCase().trim();
      if (VALID_ROOM_CODE_RX.test(clean)) {
        sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, clean);
      }
    } catch (_) {}
  }

  function clearActiveRoomSession() {
    try { sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY); } catch (_) {}
  }

  function readActiveRoomSession() {
    try {
      const raw = String(sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY) || "").toUpperCase().trim();
      return VALID_ROOM_CODE_RX.test(raw) ? raw : "";
    } catch (_) {
      return "";
    }
  }

  let lpState = {
    ready: false,
    initError: null,
    user: null,
    roomCode: "",
    room: null,
    players: [],
    isHost: false
  };
  let activeTab = "join";
  let selectedRoomPublic = true;
  let isCreatingRoom = false;
  let isStartingRound = false;
  const CREATE_ROOM_IDLE_LABEL = "🎉 Create Live Play Room";
  function setButtonLoading(btn, loading, loadingText, idleText) {
    if (!btn) return;
    if (loading) {
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      btn.innerHTML = `<span class="inline-flex items-center justify-center gap-2"><span class="btn-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span></span>`;
    } else {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      if (typeof idleText === "string") btn.textContent = idleText;
    }
  }
  let openRoomsFetchSeq = 0;
  let pendingRoomCode = "";
  let pendingJoinAttempted = false;
  let pendingRejoinCode = "";
  let pendingRejoinAttempted = false;
  let activeRoundKey = "";
  let localReactionState = { roundKey: "", reaction: "" };
  let waitingGraceTimer = null;
  let hostSkipSyncTimer = null;
  let syncPollTimers = [];
  let postWindowTimer = null;
  let pendingStartAtTimer = null;
  let roomWatchdogTimer = null;
  let lastForegroundSyncAt = 0;
  let waitingGraceExpired = false;
  let hostCanSkipSync = false;
  let mySubmitInFlight = false;
  let pendingOwnSubmit = null; // { roundKey, roundNum, words, score }
  let submittedRoundWords = { roundKey: "", words: [] };
  let starsRoomCode = "";
  let myWinStreak = 0;
  let lastRoundRoom = "";
  let lastRoundSeed = "";
  let lastRoundBoardNum = 0;
  let currentRoundIsRematch = false;
  const roomStars = new Map(); // playerId -> winCount
  const recordedStarRounds = new Set(); // "roomCode|boardNum"
  const peerWordsCache = new Map();
  let shareFeedbackTimer = null;
  let lastQrPayload = "";
  let mediaStream = null;
  let scanning = false;
  let scannerSessionId = 0;
  let scanTimer = null;
  let wired = false;
  let subscribed = false;
  let subscribeAttempts = 0;

  function clearSyncTimers() {
    if (waitingGraceTimer) { clearTimeout(waitingGraceTimer); waitingGraceTimer = null; }
    if (hostSkipSyncTimer) { clearTimeout(hostSkipSyncTimer); hostSkipSyncTimer = null; }
    if (postWindowTimer) { clearTimeout(postWindowTimer); postWindowTimer = null; }
    if (pendingStartAtTimer) { clearTimeout(pendingStartAtTimer); pendingStartAtTimer = null; }
    if (syncPollTimers.length) {
      syncPollTimers.forEach(t => clearTimeout(t));
      syncPollTimers = [];
    }
  }

  function stopRoomSyncWatchdog() {
    if (roomWatchdogTimer) {
      clearInterval(roomWatchdogTimer);
      roomWatchdogTimer = null;
    }
  }

  function startRoomSyncWatchdog() {
    if (roomWatchdogTimer) return;
    roomWatchdogTimer = setInterval(() => {
      if (document.hidden || !isInRoom() || !window.LiveParty || typeof window.LiveParty.refreshRoomState !== "function") {
        return;
      }
      const playingLocally = State.screen === "game"
        && State.isLiveRound
        && State.timeLeft > 0
        && !State.inCountdown
        && lpState.room
        && lpState.room.status === "playing";
      if (playingLocally) return;
      const lastAt = typeof window.LiveParty.getLastRoomSnapAt === "function" ? window.LiveParty.getLastRoomSnapAt() : 0;
      if (lastAt > 0 && Date.now() - lastAt < 3500) return;
      window.LiveParty.refreshRoomState({
        includeSubmissions: State.screen === "scoreboard" && State.isLiveRound,
        reattachIfStale: true
      }).catch(() => {});
    }, 4000);
  }

  function getReactionList() {
    return LIVE_REACTIONS.slice();
  }

  function getReactionMeta(id) {
    return id ? (LIVE_REACTION_MAP.get(id) || null) : null;
  }

  function getMyReaction(roundNum) {
    if (!isInRoom()) return "";
    const rn = Number(roundNum || State.liveRoundNum) || 0;
    if (rn < 1) return "";
    if (activeRoundKey && localReactionState.roundKey === activeRoundKey) {
      return localReactionState.reaction || "";
    }
    const myUid = lpState.user ? lpState.user.uid : "";
    const me = myUid ? lpState.players.find(p => p.uid === myUid) : null;
    if (!me || Number(me.reactionRound) !== rn) return "";
    return LIVE_REACTION_MAP.has(me.reaction) ? me.reaction : "";
  }

  function sendReaction(reactionId) {
    if (!isInRoom() || !window.LiveParty || typeof window.LiveParty.sendReaction !== "function") return "";
    const rn = Number(State.liveRoundNum) || (lpState.room ? Number(lpState.room.boardNum) || 0 : 0);
    if (rn < 1) return "";
    const current = getMyReaction(rn);
    const cleanId = LIVE_REACTION_MAP.has(reactionId) ? reactionId : "";
    const nextId = (cleanId && cleanId === current) ? "" : cleanId;
    if (activeRoundKey) {
      localReactionState = { roundKey: activeRoundKey, reaction: nextId };
    }
    if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(4);
    if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
    try { window.LiveParty.sendReaction(nextId); } catch (_) {}
    return nextId;
  }

  function resetRematchTracking() {
    lastRoundRoom = "";
    lastRoundSeed = "";
    lastRoundBoardNum = 0;
    currentRoundIsRematch = false;
  }

  function resetLiveRoundState({ clearCountdown = true, clearRoomCode = false, clearRoundNum = false, resetRematch = true } = {}) {
    if (clearCountdown) {
      const cdOv = document.getElementById("roundCountdownOverlay");
      if (cdOv) cdOv.classList.add("hidden");
      State.inCountdown = false;
    }
    State.isLiveRound = false;
    if (clearRoomCode) State.liveRoomCode = "";
    if (clearRoundNum) State.liveRoundNum = 0;
    activeRoundKey = "";
    localReactionState = { roundKey: "", reaction: "" };
    waitingGraceExpired = false;
    hostCanSkipSync = false;
    mySubmitInFlight = false;
    pendingOwnSubmit = null;
    submittedRoundWords = { roundKey: "", words: [] };
    peerWordsCache.clear();
    if (resetRematch) resetRematchTracking();
    clearSyncTimers();
    if (clearRoomCode) stopRoomSyncWatchdog();
  }

  function syncStarsStorageForRoom(roomCode) {
    if (!roomCode) {
      starsRoomCode = "";
      myWinStreak = 0;
      roomStars.clear();
      recordedStarRounds.clear();
      return;
    }
    if (roomCode === starsRoomCode) return;
    starsRoomCode = roomCode;
    myWinStreak = 0;
    roomStars.clear();
    recordedStarRounds.clear();
    try {
      const raw = sessionStorage.getItem("poggle_room_stars_" + roomCode);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.counts && typeof parsed.counts === "object") {
        Object.keys(parsed.counts).forEach(k => {
          const v = Number(parsed.counts[k]) || 0;
          if (v > 0) roomStars.set(k, v);
        });
      }
      if (parsed && Array.isArray(parsed.rounds)) {
        parsed.rounds.forEach(r => { if (typeof r === "string") recordedStarRounds.add(r); });
      }
      if (parsed && Number.isFinite(Number(parsed.streak)) && Number(parsed.streak) > 0) {
        myWinStreak = Math.floor(Number(parsed.streak));
      }
    } catch (_) {}
  }

  function persistStars() {
    if (!starsRoomCode) return;
    try {
      const counts = {};
      roomStars.forEach((v, k) => { if (v > 0) counts[k] = v; });
      sessionStorage.setItem(
        "poggle_room_stars_" + starsRoomCode,
        JSON.stringify({ counts, rounds: Array.from(recordedStarRounds), streak: myWinStreak })
      );
    } catch (_) {}
  }

  function getStars(playerId) {
    return (playerId && roomStars.get(playerId)) || 0;
  }

  function renderStarBadgeHtml(count) {
    const n = Number(count) || 0;
    if (n <= 0) return "";
    return `<span class="inline-flex items-center gap-0.5 rounded-full border border-[#ffe600]/55 bg-[#ffe600]/20 px-1.5 py-0.5 text-[10px] font-black text-[#ffe600] tabular-nums leading-none" title="${n} round win${n === 1 ? "" : "s"} in this lobby">★${n}</span>`;
  }

  function recordRoundWinners(roomCode, boardNum, rankedPlayers) {
    if (!roomCode || !boardNum || !Array.isArray(rankedPlayers) || rankedPlayers.length < 2) return;
    syncStarsStorageForRoom(roomCode);
    const roundKey = `${roomCode}|${boardNum}`;
    if (recordedStarRounds.has(roundKey)) return;
    const topTotal = Number(rankedPlayers[0].total) || 0;
    if (topTotal <= 0) return;
    recordedStarRounds.add(roundKey);
    rankedPlayers.forEach(p => {
      if (p && p.id && Number(p.total) === topTotal) {
        roomStars.set(p.id, (roomStars.get(p.id) || 0) + 1);
      }
    });
    const me = rankedPlayers.find(p => p && p.isYou);
    if (me && Number(me.total) === topTotal) {
      myWinStreak++;
    } else if (me) {
      myWinStreak = 0;
    }
    persistStars();
    renderUI();
  }

  function requireNameThen(promptText, onReady, onCancel = null) {
    if (typeof AvatarStore !== "undefined" && typeof AvatarStore.hasCustomName === "function" && !AvatarStore.hasCustomName()) {
      AvatarStore.openModal({
        requireCustomName: true,
        promptText,
        onComplete: onReady,
        onCancel
      });
      return false;
    }
    return true;
  }

  function renderBotStarPillsHtml(botCount, botSkill = "", includeUnstarred = false) {
    if (botCount <= 0 || typeof BOT_PROFILES === "undefined") return "";
    const skillTag = botSkill ? ` <span class="opacity-75 text-[10px]">(${escapeHtml(formatBotSkillLabel(botSkill))})</span>` : "";
    return BOT_PROFILES.slice(0, botCount)
      .filter(b => includeUnstarred || getStars(b.id) > 0)
      .map(b => `
        <span class="inline-flex items-center gap-1 rounded-full border border-purple-300/30 bg-purple-900/50 px-2 py-0.5 text-[11px] font-bold text-purple-100">
          <span>${b.avatar}</span>
          <span>${escapeHtml(b.name)}${skillTag}</span>
          ${renderStarBadgeHtml(getStars(b.id))}
        </span>
      `).join("");
  }

  function isInRoom() {
    return !!(lpState.user && lpState.roomCode && lpState.room);
  }

  function isHost() {
    return !!(isInRoom() && lpState.room.hostUid === lpState.user.uid);
  }

  function getCurrentProfile() {
    const name = (typeof AvatarStore !== "undefined" && AvatarStore.getNickname)
      ? AvatarStore.getNickname()
      : "You";
    const avatarId = (typeof AvatarStore !== "undefined" && AvatarStore.getCurrent)
      ? AvatarStore.getCurrent().id
      : "shiba_pup";
    return { name, avatarId };
  }

  function getAvatarSvg(avatarId) {
    if (typeof AvatarStore !== "undefined" && AvatarStore.getSvgById) {
      return AvatarStore.getSvgById(avatarId);
    }
    return "🎮";
  }

  function renderRosterPillsHtml(players, room, highlightUid = "") {
    return players.map(p => `
      <span class="inline-flex items-center gap-1 rounded-full border ${
        highlightUid && p.uid === highlightUid ? "hud-roster-pill is-you" : "border-white/15 bg-black/30"
      } px-2 py-0.5 text-[11px] font-bold text-white">
        <span class="inline-flex h-4 w-4 items-center justify-center overflow-hidden rounded-full">${getAvatarSvg(p.avatarId)}</span>
        <span>${escapeHtml(p.name || "Player")}</span>
        ${room && p.uid === room.hostUid ? '<span class="text-[#ffe600]">👑</span>' : ""}
        ${renderStarBadgeHtml(getStars(p.uid))}
      </span>
    `).join("");
  }

  function showStatus(id, msg, isError = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.className = isError
      ? "text-center text-[11px] font-bold text-rose-300"
      : "text-center text-[11px] font-bold text-[#32f58c]";
    el.classList.remove("hidden");
  }

  function showShareFeedback(msg, isError = false) {
    showStatus("partyShareFeedback", msg, isError);
    if (shareFeedbackTimer) clearTimeout(shareFeedbackTimer);
    shareFeedbackTimer = setTimeout(() => {
      const el = document.getElementById("partyShareFeedback");
      if (el) el.classList.add("hidden");
    }, 2800);
  }

  function renderOpenRooms(rooms, message = "") {
    const listEl = document.getElementById("openRoomsList");
    const countEl = document.getElementById("openRoomsCount");
    if (!listEl) return;
    if (countEl) {
      const hasRooms = Array.isArray(rooms) && rooms.length > 0;
      countEl.textContent = hasRooms ? String(rooms.length) : "";
      countEl.classList.toggle("hidden", !hasRooms);
    }
    if (message) {
      listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">${escapeHtml(message)}</div>`;
      return;
    }
    if (!Array.isArray(rooms) || !rooms.length) {
      listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">No open rooms right now — create one on Host!</div>`;
      return;
    }
    listEl.innerHTML = rooms.map(r => {
      const ruleText = `${Number(r.gridSize) || 4}×${Number(r.gridSize) || 4} · ${Number(r.timerSec) || 90}s · ${Number(r.minLen) || 3}+`;
      const isLive = r.status === "playing" && Number(r.roundLeftSec) > 0;
      const livePill = isLive
        ? `<span data-live-left="${escapeHtml(r.roomCode)}" class="shrink-0 rounded bg-[#32f58c]/20 px-1.5 py-0.5 text-[9px] font-black text-[#32f58c] tabular-nums">LIVE · ${formatTime(Number(r.roundLeftSec))}</span>`
        : "";
      return `
        <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#170b42]/80 px-2.5 py-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-[#2d0854]">${getAvatarSvg(r.hostAvatarId)}</span>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="truncate text-xs font-black text-white">${escapeHtml(r.hostName || "Host")}</span>
                <span class="shrink-0 rounded bg-white/10 px-1 py-0.5 text-[9px] font-bold text-[#ffe600] tabular-nums">${Number(r.humanCount) || 1}/${MAX_PLAYERS}</span>
              </div>
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="truncate text-[10px] font-semibold text-purple-200/80">${ruleText}</span>
                ${livePill}
              </div>
            </div>
          </div>
          <button type="button" data-join-room-code="${escapeHtml(r.roomCode)}" class="bp-cta font-display min-h-[34px] shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-bold">${isLive ? "Join Live" : "Join"}</button>
        </div>
      `;
    }).join("");
    latestOpenRoomsStructSig = getOpenRoomsStructSig(rooms);
  }

  function getOpenRoomsStructSig(rooms) {
    if (!Array.isArray(rooms)) return "";
    return rooms.map(r => `${r.roomCode}:${r.status || "lobby"}:${Number(r.humanCount) || 1}:${Number(r.botCount) || 0}:${Number(r.gridSize) || 4}:${Number(r.timerSec) || 90}:${Number(r.minLen) || 3}:${r.hostName || ""}:${r.hostAvatarId || ""}`).join("|");
  }

  const OPEN_ROOMS_CACHE_TTL_MS = 15 * 1000;
  const OPEN_ROOMS_MIN_DISPLAY_LEFT_MS = (PP_CONST.MID_ROUND_MIN_LEFT_SEC + 3) * 1000;
  let openRoomsCache = null; // { ts, rooms }
  let unsubOpenRooms = null;
  let openRoomsAgeTimer = null;
  let latestOpenRooms = null;
  let latestOpenRoomsStructSig = "";

  function isJoinModalOpen() {
    const modal = document.getElementById("partyRoomModal");
    return !!(modal && !modal.classList.contains("hidden") && activeTab === "join" && !isInRoom());
  }

  function detachOpenRoomsListener() {
    if (unsubOpenRooms) {
      try { unsubOpenRooms(); } catch (_) {}
      unsubOpenRooms = null;
    }
    if (openRoomsAgeTimer) {
      clearInterval(openRoomsAgeTimer);
      openRoomsAgeTimer = null;
    }
  }

  function filterRoomsNow(rooms) {
    if (!Array.isArray(rooms) || !window.LiveParty || typeof window.LiveParty.sortAndFilterOpenRooms !== "function") {
      return Array.isArray(rooms) ? rooms : [];
    }
    const nowMs = typeof window.LiveParty.getServerNowMs === "function" ? window.LiveParty.getServerNowMs() : Date.now();
    const myUid = lpState.user && lpState.user.uid ? lpState.user.uid : "";
    return window.LiveParty.sortAndFilterOpenRooms(rooms, {
      nowMs,
      myTzOffsetMin: new Date().getTimezoneOffset(),
      myUid,
      minPlayingLeftMs: OPEN_ROOMS_MIN_DISPLAY_LEFT_MS
    });
  }

  function updateOpenRoomCountdownsInPlace(rooms) {
    const listEl = document.getElementById("openRoomsList");
    if (!listEl || !Array.isArray(rooms)) return;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (!r || r.status !== "playing") continue;
      const pill = listEl.querySelector(`[data-live-left="${r.roomCode}"]`);
      if (pill) {
        pill.textContent = `LIVE · ${formatTime(Number(r.roundLeftSec) || 0)}`;
      }
    }
  }

  function startOpenRoomsAgeTimer() {
    if (openRoomsAgeTimer) clearInterval(openRoomsAgeTimer);
    openRoomsAgeTimer = setInterval(() => {
      if (!isJoinModalOpen() || !latestOpenRooms || !window.LiveParty || typeof window.LiveParty.sortAndFilterOpenRooms !== "function") {
        return;
      }
      const fresh = filterRoomsNow(latestOpenRooms);
      const nextStructSig = getOpenRoomsStructSig(fresh);
      latestOpenRooms = fresh;
      openRoomsCache = { ts: Date.now(), rooms: fresh };
      if (nextStructSig !== latestOpenRoomsStructSig) {
        renderOpenRooms(fresh);
      } else {
        updateOpenRoomCountdownsInPlace(fresh);
      }
    }, 1000);
  }

  async function loadOpenRooms(forceRefresh = false) {
    if (isInRoom()) {
      detachOpenRoomsListener();
      return;
    }
    const seq = ++openRoomsFetchSeq;
    const listEl = document.getElementById("openRoomsList");
    if (forceRefresh) {
      openRoomsCache = null;
      latestOpenRooms = null;
      latestOpenRoomsStructSig = "";
      detachOpenRoomsListener();
      if (listEl) {
        listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">Refreshing open rooms…</div>`;
      }
    }
    if (!window.LiveParty || typeof window.LiveParty.fetchOpenRooms !== "function") {
      renderOpenRooms([], "Connecting to Live Play…");
      return;
    }
    const hasFreshCache = !forceRefresh && !!(openRoomsCache && (Date.now() - openRoomsCache.ts) < OPEN_ROOMS_CACHE_TTL_MS);
    if (!forceRefresh) {
      if (hasFreshCache) {
        const filteredCached = filterRoomsNow(openRoomsCache.rooms);
        latestOpenRooms = filteredCached;
        openRoomsCache = { ts: openRoomsCache.ts, rooms: filteredCached };
        renderOpenRooms(filteredCached);
      } else if (listEl) {
        listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">Checking open rooms…</div>`;
      }
    }

    if (typeof window.LiveParty.subscribeOpenRooms === "function" && !unsubOpenRooms) {
      unsubOpenRooms = window.LiveParty.subscribeOpenRooms((res) => {
        if (!isJoinModalOpen()) return;
        if (res && res.ok) {
          latestOpenRooms = res.rooms || [];
          openRoomsCache = { ts: Date.now(), rooms: latestOpenRooms };
          const nextStructSig = getOpenRoomsStructSig(latestOpenRooms);
          if (nextStructSig !== latestOpenRoomsStructSig || !listEl || !listEl.querySelector("[data-join-room-code]")) {
            renderOpenRooms(latestOpenRooms);
          } else {
            updateOpenRoomCountdownsInPlace(latestOpenRooms);
          }
        } else if (!openRoomsCache || forceRefresh) {
          renderOpenRooms([], (res && res.message) || "Could not load open rooms right now.");
        }
      }, 30);
      startOpenRoomsAgeTimer();
    }

    if (forceRefresh || typeof window.LiveParty.subscribeOpenRooms !== "function") {
      const res = await window.LiveParty.fetchOpenRooms(30);
      if (seq !== openRoomsFetchSeq) return;
      if (res && res.ok) {
        latestOpenRooms = res.rooms || [];
        openRoomsCache = { ts: Date.now(), rooms: latestOpenRooms };
        renderOpenRooms(latestOpenRooms);
      } else if (!hasFreshCache) {
        renderOpenRooms([], (res && res.message) || "Could not load open rooms right now.");
      }
    }
  }

  function setTab(tab) {
    if (isInRoom()) {
      activeTab = "host";
      stopScanner();
    } else {
      activeTab = tab === "host" ? "host" : "join";
      if (activeTab !== "join") stopScanner();
    }
    const tHost = document.getElementById("partyTabHost");
    const tJoin = document.getElementById("partyTabJoin");
    const pHost = document.getElementById("partyPanelHost");
    const pJoin = document.getElementById("partyPanelJoin");
    if (tHost) tHost.classList.toggle("active", activeTab === "host");
    if (tJoin) tJoin.classList.toggle("active", activeTab === "join");
    if (pHost) pHost.classList.toggle("hidden", activeTab !== "host");
    if (pJoin) pJoin.classList.toggle("hidden", activeTab !== "join");
    if (activeTab === "host") {
      detachOpenRoomsListener();
      renderUI();
    } else if (!pendingRoomCode) {
      loadOpenRooms(false);
    }
  }

  function setRuleButtonsDisabled(disabled) {
    ["gridGroup", "minLenGroup", "timerGroup", "modeGroup"].forEach(groupId => {
      const grp = document.getElementById(groupId);
      if (!grp) return;
      grp.classList.toggle("opacity-60", disabled);
      grp.querySelectorAll("button").forEach(btn => {
        btn.disabled = disabled;
      });
    });
  }

  function updateActionButtonsForRole() {
    const host = isHost();
    const endBtn = document.getElementById("btnEndNow");
    if (endBtn) endBtn.classList.toggle("hidden", State.isLiveRound && !host);
    const pauseBtn = document.getElementById("btnPause");
    if (pauseBtn) pauseBtn.classList.toggle("hidden", State.isLiveRound);
    const menuEnd = document.getElementById("menuBtnEnd");
    if (menuEnd) menuEnd.classList.toggle("hidden", State.isLiveRound && !host);
    const menuPause = document.getElementById("menuBtnPause");
    if (menuPause) menuPause.classList.toggle("hidden", State.isLiveRound);

    const bar = document.getElementById("gameActionBar");
    if (bar) {
      bar.classList.remove("grid-cols-2", "grid-cols-3", "grid-cols-4");
      const visibleCols = State.isLiveRound ? (host ? 3 : 2) : 4;
      bar.classList.add(`grid-cols-${visibleCols}`);
    }
  }

  function updateScoreboardButtons(isLiveRound) {
    const actionBar = document.getElementById("scoreboardActionBar");
    const playBtn = document.getElementById("btnPlayAgain");
    const remBtn = document.getElementById("btnRematchSame");
    const backBtn = document.getElementById("btnBackLobby");
    const isDaily = !isLiveRound && typeof State !== "undefined" && State.config && State.config.mode === "daily";
    const isSurvival = !isLiveRound && typeof State !== "undefined" && State.config && State.config.mode === "survival";
    if (isDaily || isSurvival) {
      if (playBtn) { playBtn.textContent = isDaily ? "Replay Daily" : "Play Again"; playBtn.disabled = false; }
      if (remBtn) remBtn.classList.add("hidden");
      if (actionBar) {
        actionBar.classList.remove("grid-cols-3");
        actionBar.classList.add("grid-cols-2");
      }
      if (backBtn) { backBtn.textContent = "Lobby"; }
      return;
    }
    if (remBtn) remBtn.classList.remove("hidden");
    if (actionBar) {
      actionBar.classList.remove("grid-cols-2");
      actionBar.classList.add("grid-cols-3");
    }
    if (!isLiveRound || !isInRoom()) {
      const isSolo = typeof State !== "undefined" && State.config && State.config.playerCount === 1;
      if (playBtn) { playBtn.textContent = "New Board"; playBtn.disabled = false; }
      if (remBtn) { remBtn.textContent = isSolo ? "Same Board" : "Rematch"; remBtn.disabled = false; }
      if (backBtn) { backBtn.textContent = "Lobby"; }
      return;
    }
    const room = lpState.room;
    const humanCount = Math.max(lpState.players.length, (room.memberIds || []).length);
    const botCount = clamp(Number(room.botCount) || 0, 0, MAX_BOTS);
    const totalSlots = humanCount + botCount;
    const nextNum = (Number(room.boardNum) || 1) + 1;

    if (isHost()) {
      if (Number(room.boardNum) >= 999) {
        if (playBtn) { playBtn.textContent = "Room Limit Reached"; playBtn.disabled = true; }
        if (remBtn) { remBtn.textContent = "New Room Needed"; remBtn.disabled = true; }
      } else if (totalSlots < 2) {
        if (playBtn) { playBtn.textContent = "Need 2+ Players"; playBtn.disabled = true; }
        if (remBtn) { remBtn.textContent = "Rematch"; remBtn.disabled = true; }
      } else if (isWaitingForSubmissions()) {
        if (hostCanSkipSync) {
          if (playBtn) { playBtn.textContent = `Start Next (#${nextNum})`; playBtn.disabled = false; }
          if (remBtn) { remBtn.textContent = "Rematch"; remBtn.disabled = false; }
        } else {
          if (playBtn) { playBtn.textContent = "Syncing Players…"; playBtn.disabled = true; }
          if (remBtn) { remBtn.textContent = "Rematch"; remBtn.disabled = true; }
        }
      } else {
        if (playBtn) { playBtn.textContent = `Next Board (#${nextNum})`; playBtn.disabled = false; }
        if (remBtn) { remBtn.textContent = "Rematch"; remBtn.disabled = false; }
      }
      if (backBtn) { backBtn.textContent = "Room Lobby"; }
    } else {
      if (playBtn) { playBtn.textContent = "Waiting for Host…"; playBtn.disabled = true; }
      if (remBtn) { remBtn.textContent = "Host Controls"; remBtn.disabled = true; }
      if (backBtn) { backBtn.textContent = "Leave Room"; }
    }
  }

  function renderUI() {
    const inRoom = isInRoom();
    const host = isHost();
    const room = lpState.room;
    const players = lpState.players || [];
    const humanCount = inRoom ? Math.max(players.length, (room.memberIds || []).length) : 0;
    const botCount = inRoom ? clamp(Number(room.botCount) || 0, 0, MAX_BOTS) : 0;
    const totalSlots = humanCount + botCount;

    const modeWrap = document.getElementById("modeGroupWrap");
    if (modeWrap) modeWrap.classList.toggle("hidden", inRoom);

    const statusErr = lpState.initError
      ? `Multiplayer unavailable: ${lpState.initError}`
      : (lpState.authError || "");
    const statusEl = document.getElementById("partyAuthStatus");
    if (statusEl) {
      if (statusErr) {
        showStatus("partyAuthStatus", statusErr, true);
      } else {
        statusEl.classList.add("hidden");
      }
    }

    const tabBar = document.getElementById("partyTabBar");
    if (tabBar) tabBar.classList.toggle("hidden", inRoom);
    const goLobbyBtn = document.getElementById("btnPartyGoLobby");
    if (goLobbyBtn) {
      const onResults = typeof State !== "undefined" && State.screen === "scoreboard";
      goLobbyBtn.textContent = onResults ? "Back to Results →" : "Continue to Room Lobby →";
    }
    const pHost = document.getElementById("partyPanelHost");
    const pJoin = document.getElementById("partyPanelJoin");
    if (inRoom) {
      activeTab = "host";
      if (pHost) pHost.classList.remove("hidden");
      if (pJoin) pJoin.classList.add("hidden");
    } else {
      if (pHost) pHost.classList.toggle("hidden", activeTab !== "host");
      if (pJoin) pJoin.classList.toggle("hidden", activeTab !== "join");
    }

    const hostIntro = document.getElementById("partyHostIntro");
    const activeRoomBox = document.getElementById("partyActiveRoom");
    if (hostIntro) hostIntro.classList.toggle("hidden", inRoom);
    if (activeRoomBox) activeRoomBox.classList.toggle("hidden", !inRoom);

    if (inRoom) {
      const codeEl = document.getElementById("roomCodeDisplay");
      if (codeEl) codeEl.textContent = lpState.roomCode;
      const modalRoster = document.getElementById("roomModalRoster");
      if (modalRoster) {
        modalRoster.innerHTML = renderRosterPillsHtml(players, room)
          + renderBotStarPillsHtml(botCount, room.botSkill, true);
      }
      const rulesEl = document.getElementById("roomRulesSummary");
      if (rulesEl) {
        const sk = formatBotSkillLabel(room.botSkill);
        const visLabel = room.isPublic === false ? "🔒 Private" : "🌐 Public";
        rulesEl.textContent = `${visLabel} · ${room.gridSize}×${room.gridSize} · ${room.timerSec}s · ${room.minLen}+ · ${humanCount}P${botCount ? ` + ${botCount} ${sk} Bot${botCount > 1 ? "s" : ""}` : ""}`;
      }
      const shareBtn = document.getElementById("btnNativeShareRoom");
      const copyBtn = document.getElementById("btnCopyRoomLink");
      const canShare = typeof navigator.share === "function";
      if (shareBtn) shareBtn.classList.toggle("hidden", !canShare);
      if (copyBtn) copyBtn.classList.toggle("col-span-2", !canShare);

      const url = window.LiveParty ? window.LiveParty.getShareUrl() : "";
      const qrBox = document.getElementById("roomQrContainer");
      if (qrBox && typeof QRCode !== "undefined" && url && url !== lastQrPayload) {
        try {
          qrBox.innerHTML = QRCode.toSvg(url, { pixelSize: 210, margin: 4, darkColor: "#000000", lightColor: "#ffffff" });
          lastQrPayload = url;
        } catch (_) {
          qrBox.innerHTML = `<div class="p-3 text-xs font-bold text-rose-700">Could not render QR</div>`;
        }
      }
    } else {
      lastQrPayload = "";
    }

    const banner = document.getElementById("partyRoomBanner");
    if (banner) banner.classList.toggle("hidden", !inRoom);
    const bCode = document.getElementById("partyBannerCode");
    if (bCode) bCode.textContent = inRoom ? lpState.roomCode : "------";
    const bCount = document.getElementById("partyBannerCount");
    if (bCount) bCount.textContent = `${humanCount}/${MAX_PLAYERS}`;

    const isSoloParty = State.config.mode === "party" && !inRoom;
    const middleSlot = document.getElementById("lobbyMiddleSlot");
    if (middleSlot) {
      middleSlot.classList.toggle("mode-party", isSoloParty);
      middleSlot.classList.toggle("mode-live-room", inRoom);
    }
    const lobbyLiveBtn = document.getElementById("btnLobbyLivePlay");
    if (lobbyLiveBtn) lobbyLiveBtn.classList.toggle("hidden", !isSoloParty);
    const livePanel = document.getElementById("liveRoomPanel");
    if (livePanel) livePanel.classList.toggle("hidden", !inRoom);
    if (els.partyPlayersSection) {
      els.partyPlayersSection.classList.toggle("hidden", !isSoloParty);
    }

    if (inRoom) {
      const noteEl = document.getElementById("liveRoomStatusNote");
      if (noteEl) {
        noteEl.textContent = host
          ? `${humanCount}/${MAX_PLAYERS} players`
          : `Host sets rules · ${humanCount}/${MAX_PLAYERS}`;
      }

      const rosterEl = document.getElementById("liveRoomRoster");
      if (rosterEl) {
        rosterEl.innerHTML = renderRosterPillsHtml(players, room, lpState.user ? lpState.user.uid : "")
          + renderBotStarPillsHtml(botCount, room.botSkill, true);
      }

      const botControls = document.getElementById("liveRoomBotControls");
      if (botControls) botControls.classList.toggle("hidden", !host);
      if (host) {
        const botGroup = document.getElementById("liveBotCountGroup");
        if (botGroup) {
          botGroup.querySelectorAll("button").forEach(btn => {
            const v = Number(btn.dataset.liveBots);
            btn.classList.toggle("active", v === botCount);
            const overCap = v > MAX_BOTS || room.status !== "lobby";
            btn.disabled = overCap;
            btn.classList.toggle("opacity-35", overCap);
          });
        }
        const skillWrap = document.getElementById("liveBotSkillWrap");
        if (skillWrap) {
          const lockSkill = botCount === 0 || room.status !== "lobby";
          skillWrap.classList.toggle("opacity-40", lockSkill);
          skillWrap.classList.toggle("pointer-events-none", lockSkill);
        }
        setSegmentActive("liveBotSkillGroup", "liveSkill", room.botSkill || "sharp");
      }

      setRuleButtonsDisabled(!host || room.status !== "lobby");
      const modeGrp = document.getElementById("modeGroup");
      if (modeGrp) {
        modeGrp.classList.add("opacity-60");
        modeGrp.querySelectorAll("button").forEach(b => { b.disabled = true; });
      }

      const startBtn = document.getElementById("btnStartGame");
      if (startBtn) {
        const nextNum = (Number(room.boardNum) || 0) + 1;
        if (host) {
          if (isStartingRound) {
            setButtonLoading(startBtn, true, "Starting…");
          } else if (Number(room.boardNum) >= 999) {
            startBtn.removeAttribute("aria-busy");
            startBtn.textContent = "Room Limit — New Room";
            startBtn.disabled = true;
          } else if (totalSlots < 2) {
            startBtn.removeAttribute("aria-busy");
            startBtn.textContent = "Add a Bot or Invite a Friend";
            startBtn.disabled = true;
          } else {
            startBtn.removeAttribute("aria-busy");
            startBtn.textContent = `START BOARD #${nextNum}`;
            startBtn.disabled = false;
          }
        } else {
          startBtn.textContent = "Waiting for Host…";
          startBtn.disabled = true;
        }
      }
      const dailyDot = document.getElementById("dailyUnplayedDot");
      if (dailyDot) dailyDot.classList.add("hidden");
    } else {
      setRuleButtonsDisabled(false);
      const startBtn = document.getElementById("btnStartGame");
      if (startBtn && State.config.mode !== "daily") {
        startBtn.textContent = State.config.mode === "survival" ? "START SURVIVAL" : "START ROUND";
        startBtn.disabled = false;
      }
      if (typeof DailyStore !== "undefined" && typeof DailyStore.renderLobbyBadge === "function") {
        DailyStore.renderLobbyBadge();
      }
    }

    const menuInfo = document.getElementById("menuLiveRoomInfo");
    const menuLbl = document.getElementById("menuLiveRoomLabel");
    if (menuInfo) menuInfo.classList.toggle("hidden", !State.isLiveRound);
    if (menuLbl && State.isLiveRound) {
      menuLbl.textContent = `👥 Room ${State.liveRoomCode} · Board #${State.liveRoundNum}`;
    }
    updateActionButtonsForRole();
  }

  function handleRemoteUpdate(nextState) {
    lpState = nextState;
    if (lpState.lastError && !isInRoom() && State.isLiveRound) {
      clearTimers();
      clearActiveRoomSession();
      resetLiveRoundState({ clearRoomCode: true });
      showScreen("lobby");
      if (typeof showUpdateToast === "function") showUpdateToast(lpState.lastError, true);
    }

    if (isInRoom() && lpState.room) {
      startRoomSyncWatchdog();
      const r = lpState.room;
      saveActiveRoomSession(r.roomCode);
      pendingRejoinCode = "";
      syncStarsStorageForRoom(r.roomCode);
      if (typeof VoiceoverEngine !== "undefined" && VoiceoverEngine.isEnabled()) {
        VoiceoverEngine.preloadPack("multiplayer");
      }
      State.config.mode = "party";
      State.config.gridSize = r.gridSize;
      State.config.minLen = r.minLen;
      State.config.timerSec = r.timerSec;
      State.config.botSkill = r.botSkill;
      setSegmentActive("modeGroup", "mode", "party");
      setSegmentActive("gridGroup", "grid", r.gridSize);
      setSegmentActive("minLenGroup", "minlen", r.minLen);
      setSegmentActive("timerGroup", "time", r.timerSec);
      if (typeof syncLobbyModeVisibility === "function") syncLobbyModeVisibility();

      if (r.status === "playing" && r.roundSeed) {
        // Wait until Firestore commits the server roundStartAt Timestamp (avoids double-starting on host)
        const startMs = (r.roundStartAt && typeof r.roundStartAt.toMillis === "function")
          ? r.roundStartAt.toMillis()
          : 0;
        if (startMs > 0) {
          if (pendingStartAtTimer) { clearTimeout(pendingStartAtTimer); pendingStartAtTimer = null; }
          const key = `${r.roomCode}|${r.boardNum}|${r.roundSeed}`;
          const myUid = lpState.user ? lpState.user.uid : "";
          const myDoc = myUid ? lpState.players.find(p => p.uid === myUid) : null;
          const alreadySubmittedThisRound = !!(myDoc && (myDoc.hasSubmissionDoc || Number(myDoc.submittedRound) === Number(r.boardNum)));
          const remMs = (window.LiveParty && typeof window.LiveParty.getPlayingRoomRemainingMs === "function")
            ? window.LiveParty.getPlayingRoomRemainingMs(r)
            : 99999;
          const shouldEnterRound = key !== activeRoundKey
            || (State.screen !== "game" && State.screen !== "scoreboard" && !alreadySubmittedThisRound && remMs > 1500);
          if (shouldEnterRound) {
            currentRoundIsRematch = !!(
              r.roomCode === lastRoundRoom
              && r.roundSeed === lastRoundSeed
              && (Number(r.boardNum) || 0) > lastRoundBoardNum
            );
            lastRoundRoom = r.roomCode;
            lastRoundSeed = r.roundSeed;
            lastRoundBoardNum = Number(r.boardNum) || 0;
            activeRoundKey = key;
            localReactionState = { roundKey: key, reaction: "" };
            peerWordsCache.clear();
            waitingGraceExpired = false;
            hostCanSkipSync = false;
            mySubmitInFlight = false;
            pendingOwnSubmit = null;
            submittedRoundWords = { roundKey: "", words: [] };
            clearSyncTimers();
            if (typeof closeAllModals === "function") closeAllModals();
            else closeModal();
            if (!alreadySubmittedThisRound) {
              window.LiveParty.resetMyRoundDoc(r.boardNum).catch(() => {});
            }
            startRound(false, {
              roomCode: r.roomCode,
              boardNum: r.boardNum,
              roundSeed: r.roundSeed,
              gridSize: r.gridSize,
              minLen: r.minLen,
              timerSec: r.timerSec,
              botCount: r.botCount,
              botSkill: r.botSkill,
              isHost: isHost(),
              revealAtMs: startMs + 3000
            });
          } else if (State.screen === "game" && State.isLiveRound) {
            if (typeof syncLiveRoundClock === "function") syncLiveRoundClock();
            renderPartyRoster();
          } else if (State.screen === "scoreboard" && State.isLiveRound) {
            renderScoreboard(true);
          }
        } else if (!pendingStartAtTimer && window.LiveParty && typeof window.LiveParty.refreshRoomState === "function") {
          pendingStartAtTimer = setTimeout(() => {
            pendingStartAtTimer = null;
            if (isInRoom() && window.LiveParty && typeof window.LiveParty.refreshRoomState === "function") {
              window.LiveParty.refreshRoomState({ reattachIfStale: true }).catch(() => {});
            }
          }, 1500);
        }
      } else if (r.status === "finished") {
        if (pendingStartAtTimer) { clearTimeout(pendingStartAtTimer); pendingStartAtTimer = null; }
        if (State.screen === "game" && State.isLiveRound) {
          const serverEarly = isCurrentRoundEndedEarly();
          endRound(true, serverEarly !== null ? serverEarly : State.timeLeft > 1);
        } else if (State.screen === "scoreboard" && State.isLiveRound) {
          renderScoreboard(true);
        }
      } else if (r.status === "lobby") {
        if (pendingStartAtTimer) { clearTimeout(pendingStartAtTimer); pendingStartAtTimer = null; }
        if ((State.screen === "game" || State.screen === "scoreboard") && State.isLiveRound && !isHost()) {
          clearTimers();
          resetLiveRoundState();
          showScreen("lobby");
          if (typeof showUpdateToast === "function") showUpdateToast("Host returned the room to Lobby.");
        }
      }
    } else {
      stopRoomSyncWatchdog();
      clearSyncTimers();
    }

    if (isInRoom()) {
      detachOpenRoomsListener();
    } else if (isJoinModalOpen() && !unsubOpenRooms && window.LiveParty && nextState.ready) {
      loadOpenRooms(false);
    }

    if (pendingRoomCode && nextState.ready && !isInRoom() && (nextState.user || !pendingJoinAttempted)) {
      const code = pendingRoomCode;
      pendingRoomCode = "";
      pendingJoinAttempted = true;
      attemptJoin(code);
    } else if (pendingRejoinCode && nextState.ready && !isInRoom() && !pendingRejoinAttempted) {
      const code = pendingRejoinCode;
      pendingRejoinCode = "";
      pendingRejoinAttempted = true;
      attemptSilentRejoin(code);
    }

    renderUI();
  }

  async function attemptSilentRejoin(code) {
    if (!window.LiveParty || !VALID_ROOM_CODE_RX.test(code)) {
      clearActiveRoomSession();
      return;
    }
    try {
      const res = await window.LiveParty.joinRoom(code, getCurrentProfile(), { silent: true });
      if (res && res.ok) {
        if (typeof showUpdateToast === "function") showUpdateToast(`Reconnected to Room ${code}`);
      } else {
        clearActiveRoomSession();
      }
    } catch (_) {
      clearActiveRoomSession();
    }
  }

  function warmLiveAudio() {
    if (typeof AudioEngine !== "undefined") AudioEngine.unlock();
    if (typeof VoiceoverEngine !== "undefined") {
      VoiceoverEngine.unlock();
      if (VoiceoverEngine.isEnabled()) VoiceoverEngine.preloadPack("multiplayer");
    }
  }

  async function attemptJoin(raw) {
    if (!window.LiveParty) return;
    const code = window.LiveParty.parseRoomInput(raw);
    if (!code) {
      showStatus("roomJoinStatus", "Enter a valid 6-character room code or invite link.", true);
      return;
    }
    if (!requireNameThen(
      `Pick your name & avatar to join room ${code}`,
      () => attemptJoin(code),
      () => {
        pendingRoomCode = "";
        showStatus("roomJoinStatus", `Pick a name to join room ${code}.`, false);
      }
    )) {
      return;
    }
    const joinBtn = document.getElementById("btnJoinLiveRoom");
    if (joinBtn) joinBtn.disabled = true;
    warmLiveAudio();
    try {
      const res = await window.LiveParty.joinRoom(code, getCurrentProfile());
      if (!res.ok) {
        showStatus("roomJoinStatus", res.message || "Could not join room.", true);
        return;
      }
      const inp = document.getElementById("roomJoinInput");
      if (inp) inp.value = "";
      closeModal();
      if (!isInRoom() || !lpState.room || lpState.room.status === "lobby") {
        showScreen("lobby");
      }
    } catch (_) {
      showStatus("roomJoinStatus", "Could not join room right now. Please retry.", true);
    } finally {
      if (joinBtn) joinBtn.disabled = false;
    }
  }

  function onValidWord(roundNum, score, wordCount) {
    if (window.LiveParty && isInRoom()) {
      window.LiveParty.pushLiveScore(roundNum, score, wordCount);
    }
  }

  function getPendingSyncNames() {
    if (!isInRoom()) return [];
    const myUid = lpState.user ? lpState.user.uid : "";
    return lpState.players
      .filter(p => p.uid !== myUid && !p.hasSubmissionDoc)
      .map(p => p.name || "Player");
  }

  function canHostSkipSync() {
    return !!(isHost() && hostCanSkipSync && isWaitingForSubmissions());
  }

  async function retrySyncNow() {
    if (!isInRoom() || !window.LiveParty) return;
    if (
      pendingOwnSubmit
      && pendingOwnSubmit.roundKey === activeRoundKey
      && typeof window.LiveParty.isSubmitWindowClosed === "function"
      && !window.LiveParty.isSubmitWindowClosed()
    ) {
      const sub = pendingOwnSubmit;
      mySubmitInFlight = true;
      try {
        const ok = await window.LiveParty.submitFinalWords(sub.roundNum, sub.words, sub.score);
        if (ok && pendingOwnSubmit === sub) {
          pendingOwnSubmit = null;
        }
      } catch (_) {
      } finally {
        if (activeRoundKey === sub.roundKey) mySubmitInFlight = false;
      }
    }
    try {
      if (typeof window.LiveParty.refreshRoomState === "function") {
        await window.LiveParty.refreshRoomState({ includeSubmissions: true, reattachIfStale: true });
      } else if (typeof window.LiveParty.ensureSubmissionsLoaded === "function") {
        await window.LiveParty.ensureSubmissionsLoaded();
      }
    } catch (_) {}
    if (State.screen === "scoreboard" && State.isLiveRound) {
      renderScoreboard(true);
      updateScoreboardButtons(true);
    }
  }

  async function onRoundFinished(roundNum, words, score, skipRemoteFinish = false, endedEarly = false) {
    if (!window.LiveParty || !isInRoom()) return;
    const myRoundKey = activeRoundKey;
    const frozenWords = Array.isArray(words) ? words.slice() : [];
    submittedRoundWords = { roundKey: myRoundKey, words: frozenWords };
    waitingGraceExpired = false;
    hostCanSkipSync = false;
    mySubmitInFlight = true;
    pendingOwnSubmit = null;
    clearSyncTimers();

    // Start polling, host skip-sync override, and grace timers immediately (don't wait on slow uploads)
    [2000, 5000].forEach((ms) => {
      const t = setTimeout(() => {
        if (activeRoundKey !== myRoundKey || !isInRoom() || !isWaitingForSubmissions()) return;
        if (window.LiveParty && typeof window.LiveParty.ensureSubmissionsLoaded === "function") {
          window.LiveParty.ensureSubmissionsLoaded();
        }
      }, ms);
      syncPollTimers.push(t);
    });
    hostSkipSyncTimer = setTimeout(() => {
      hostSkipSyncTimer = null;
      if (activeRoundKey !== myRoundKey || !isInRoom()) return;
      hostCanSkipSync = true;
      if (State.screen === "scoreboard" && State.isLiveRound) {
        renderScoreboard(true);
        updateScoreboardButtons(true);
      }
    }, 3500);
    waitingGraceTimer = setTimeout(() => {
      waitingGraceTimer = null;
      if (activeRoundKey !== myRoundKey) return;
      waitingGraceExpired = true;
      hostCanSkipSync = true;
      if (window.LiveParty && typeof window.LiveParty.ensureSubmissionsLoaded === "function") {
        window.LiveParty.ensureSubmissionsLoaded();
      }
      if (State.screen === "scoreboard" && State.isLiveRound) {
        renderScoreboard(true);
        updateScoreboardButtons(true);
      }
    }, 8000);

    let submitted = false;
    try {
      if (!skipRemoteFinish && isHost() && endedEarly) {
        // When host ends early, commit status -> 'finished' before submitting so the anti-sniping rule passes immediately
        try { await window.LiveParty.finishRoomRound(); } catch (_) {}
        submitted = await window.LiveParty.submitFinalWords(roundNum, frozenWords, score);
      } else if (!skipRemoteFinish && isHost()) {
        const [, subRes] = await Promise.all([
          window.LiveParty.finishRoomRound().catch(() => false),
          window.LiveParty.submitFinalWords(roundNum, frozenWords, score).catch(() => false)
        ]);
        submitted = !!subRes;
      } else {
        submitted = await window.LiveParty.submitFinalWords(roundNum, frozenWords, score);
      }
    } catch (_) {
      submitted = false;
    } finally {
      if (activeRoundKey === myRoundKey) {
        mySubmitInFlight = false;
      }
    }
    if (activeRoundKey !== myRoundKey || !isInRoom()) return;

    if (!submitted) {
      pendingOwnSubmit = { roundKey: myRoundKey, roundNum, words: frozenWords, score };
      if (typeof showUpdateToast === "function") {
        showUpdateToast("Could not sync your final words — tap Check or check connection.", true);
      }
      if (
        window.LiveParty
        && typeof window.LiveParty.isSubmitWindowClosed === "function"
        && !window.LiveParty.isSubmitWindowClosed()
      ) {
        const remMs = typeof window.LiveParty.getSubmitWindowRemainingMs === "function"
          ? window.LiveParty.getSubmitWindowRemainingMs()
          : 12000;
        const waitMs = Math.max(1500, Math.min(22000, remMs + 1200));
        postWindowTimer = setTimeout(() => {
          postWindowTimer = null;
          if (activeRoundKey !== myRoundKey || !isInRoom()) return;
          if (typeof window.LiveParty.ensureSubmissionsLoaded === "function") {
            window.LiveParty.ensureSubmissionsLoaded();
          }
          if (State.screen === "scoreboard" && State.isLiveRound) {
            renderScoreboard(true);
            updateScoreboardButtons(true);
          }
        }, waitMs);
      }
    }
    if (State.screen === "scoreboard" && State.isLiveRound) {
      renderScoreboard(true);
      updateScoreboardButtons(true);
    }
  }

  function isWaitingForSubmissions() {
    if (!isInRoom() || waitingGraceExpired) return false;
    if (typeof Dictionary !== "undefined" && !Dictionary.isReady()) return true;
    if (mySubmitInFlight) return true;
    const myUid = lpState.user ? lpState.user.uid : "";
    return lpState.players.some(p => p.uid !== myUid && !p.hasSubmissionDoc);
  }

  function isRoomEndedEarly(room) {
    if (!room || room.status !== "finished") return null;
    const startMs = (room.roundStartAt && typeof room.roundStartAt.toMillis === "function") ? room.roundStartAt.toMillis() : 0;
    const finMs = (room.finishedAt && typeof room.finishedAt.toMillis === "function") ? room.finishedAt.toMillis() : 0;
    if (startMs <= 0 || finMs <= 0) return null;
    const expectedEndMs = startMs + ((Number(room.timerSec) || 90) + 3) * 1000;
    return finMs < expectedEndMs - 4000;
  }

  function isCurrentRoundEndedEarly() {
    return isRoomEndedEarly(lpState.room);
  }

  function getFinishedRoundElapsedSec() {
    const room = lpState.room;
    if (!room || room.status !== "finished") return null;
    const startMs = (room.roundStartAt && typeof room.roundStartAt.toMillis === "function") ? room.roundStartAt.toMillis() : 0;
    const finMs = (room.finishedAt && typeof room.finishedAt.toMillis === "function") ? room.finishedAt.toMillis() : 0;
    if (startMs <= 0 || finMs <= 0) return null;
    return clamp(Math.round((finMs - (startMs + 3000)) / 1000), 0, Number(room.timerSec) || 90);
  }

  function getLiveRosterEntries() {
    if (!isInRoom()) return [];
    const myUid = lpState.user ? lpState.user.uid : "";
    return lpState.players.map(p => ({
      uid: p.uid,
      name: p.name || "Player",
      avatar: `<span class="inline-flex h-4 w-4 items-center justify-center overflow-hidden rounded-full align-middle">${getAvatarSvg(p.avatarId)}</span>`,
      pts: Number(p.roundNum) === State.liveRoundNum ? (Number(p.liveScore) || 0) : 0,
      isYou: p.uid === myUid
    }));
  }

  function getScoreboardPlayers() {
    if (!isInRoom()) return [];
    const myUid = lpState.user ? lpState.user.uid : "";
    const roundNum = State.liveRoundNum;
    const minLen = State.activeMinLen || 3;
    const dictReady = typeof Dictionary !== "undefined" && Dictionary.isReady();
    return lpState.players.map(p => {
      const isYou = p.uid === myUid;
      let words = [];
      let isPending = false;
      if (isYou) {
        words = (activeRoundKey && submittedRoundWords.roundKey === activeRoundKey)
          ? submittedRoundWords.words.slice()
          : Array.from(State.foundSet);
      } else if (!dictReady || !p.hasSubmissionDoc) {
        isPending = true;
      } else {
        const cacheKey = `${p.uid}|${roundNum}|${minLen}|${p.wordsCsv || ""}`;
        if (peerWordsCache.has(cacheKey)) {
          words = peerWordsCache.get(cacheKey);
        } else {
          if (peerWordsCache.size > 32) peerWordsCache.clear();
          words = Array.isArray(p.words)
            ? p.words.filter(w =>
                typeof w === "string"
                && w.length >= minLen
                && VALID_WORD_RX.test(w)
                && Dictionary.has(w)
                && (State.solvedWords.has(w) || (w.length > 10 && typeof findPathForPrefix === "function" && !!findPathForPrefix(w, 4000)))
              ).slice(0, 400)
            : [];
          peerWordsCache.set(cacheKey, words);
        }
      }
      const remoteReaction = (Number(p.reactionRound) === roundNum && LIVE_REACTION_MAP.has(p.reaction))
        ? p.reaction
        : "";
      const effectiveReaction = (isYou && activeRoundKey && localReactionState.roundKey === activeRoundKey)
        ? (localReactionState.reaction || "")
        : remoteReaction;
      return {
        id: p.uid,
        name: isYou ? AvatarStore.getNickname() : (p.name || "Player"),
        avatar: isYou
          ? AvatarStore.getInlineBadgeHtml("h-7 w-7")
          : `<span class="inline-flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-white/25">${getAvatarSvg(p.avatarId)}</span>`,
        isYou,
        isHuman: true,
        isHost: !!(lpState.room && p.uid === lpState.room.hostUid),
        isPending,
        reaction: effectiveReaction,
        words
      };
    });
  }

  function pushHostSettings(patch) {
    if (!window.LiveParty || !isHost()) return;
    if (lpState.room && lpState.room.status !== "lobby") return;
    window.LiveParty.updateRoomSettings(patch).catch(() => {});
  }

  async function hostStartRound(isRematch) {
    if (isStartingRound || !window.LiveParty || !isHost()) return;
    if (lpState.room && Number(lpState.room.boardNum) >= 999) {
      if (typeof showUpdateToast === "function") {
        showUpdateToast("Room round limit reached — create a new room.", true);
      }
      return;
    }
    if (isWaitingForSubmissions()) {
      waitingGraceExpired = true;
      hostCanSkipSync = false;
      clearSyncTimers();
    }
    const totalSlots = lpState.room
      ? ((Array.isArray(lpState.room.memberIds) ? lpState.room.memberIds.length : 0) + clamp(Number(lpState.room.botCount) || 0, 0, MAX_BOTS))
      : 0;
    const startBtn = document.getElementById("btnStartGame");
    const playBtn = document.getElementById("btnPlayAgain");
    const remBtn = document.getElementById("btnRematchSame");
    isStartingRound = true;
    if (State.screen === "scoreboard") {
      const activeBtn = isRematch ? remBtn : playBtn;
      const siblingBtn = isRematch ? playBtn : remBtn;
      setButtonLoading(activeBtn, true, "Starting…");
      if (siblingBtn) siblingBtn.disabled = true;
    } else {
      setButtonLoading(startBtn, true, "Starting…");
    }
    try {
      const ok = await window.LiveParty.startRound(isRematch);
      if (!ok && typeof showUpdateToast === "function") {
        showUpdateToast(
          totalSlots < 2
            ? "Need at least 2 players (or add a bot) to start."
            : "Could not start next round — please try again.",
          true
        );
      }
    } catch (_) {
      if (typeof showUpdateToast === "function") showUpdateToast("Could not start round — check connection.", true);
    } finally {
      isStartingRound = false;
      [startBtn, playBtn, remBtn].forEach(b => { if (b) b.removeAttribute("aria-busy"); });
      renderUI();
      updateScoreboardButtons(State.isLiveRound);
    }
  }

  async function hostReturnToLobby() {
    if (!window.LiveParty || !isHost()) return;
    resetLiveRoundState({ clearCountdown: false, resetRematch: false });
    try { await window.LiveParty.returnToRoomLobby(); } catch (_) {}
  }

  async function leaveCurrentRoom() {
    stopScanner();
    clearTimers();
    clearActiveRoomSession();
    const wasInGameOrBoard = State.screen === "game" || State.screen === "scoreboard";
    resetLiveRoundState({ clearCountdown: true, clearRoomCode: true, clearRoundNum: true, resetRematch: true });
    syncStarsStorageForRoom("");
    if (window.LiveParty) {
      try { await window.LiveParty.leaveRoom(); } catch (_) {}
    }
    applyLobbyConfig({});
    renderUI();
    const menuEl = document.getElementById("gameMenuModal");
    if (menuEl && !menuEl.classList.contains("hidden")) closeGameMenu();
    if (wasInGameOrBoard) showScreen("lobby");
  }

  let pendingLeaveOpts = null;

  function closeLeaveConfirm() {
    pendingLeaveOpts = null;
    const modal = document.getElementById("leaveRoomConfirmModal");
    if (modal) modal.classList.add("hidden");
  }

  function requestLeaveRoom(opts = {}) {
    if (!isInRoom()) {
      leaveCurrentRoom();
      if (opts && opts.closePartyModal) closeModal();
      return;
    }
    pendingLeaveOpts = opts || {};
    const code = lpState.roomCode || "";
    const humanCount = Math.max(
      (lpState.players || []).length,
      (lpState.room && Array.isArray(lpState.room.memberIds) ? lpState.room.memberIds.length : 1)
    );
    const msgEl = document.getElementById("leaveRoomConfirmMsg");
    if (msgEl) {
      if (isHost() && humanCount > 1) {
        msgEl.textContent = `You're hosting Room ${code}. Leaving will pass host to the next player.`;
      } else if (isHost()) {
        msgEl.textContent = `Leaving will close Room ${code}.`;
      } else {
        msgEl.textContent = `Leave Room ${code} and return to solo lobby?`;
      }
    }
    const modal = document.getElementById("leaveRoomConfirmModal");
    if (modal) modal.classList.remove("hidden");
  }

  function copyShareLink() {
    if (!window.LiveParty) return;
    const url = window.LiveParty.getShareUrl();
    const fail = () => showShareFeedback("Copy failed — share the 6-char room code instead.", true);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(url).then(() => showShareFeedback("Room link copied!")).catch(fail);
    } else {
      fail();
    }
  }

  function nativeShare() {
    if (!window.LiveParty || typeof navigator.share !== "function") return;
    navigator.share({
      title: `Poggle Party Room ${lpState.roomCode}`,
      text: `Join my live Poggle Party room (Code: ${lpState.roomCode}):`,
      url: window.LiveParty.getShareUrl()
    }).catch(() => {});
  }

  function stopScanner() {
    scannerSessionId++;
    scanning = false;
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    if (mediaStream) {
      mediaStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      mediaStream = null;
    }
    const video = document.getElementById("qrVideo");
    if (video) video.srcObject = null;
    const box = document.getElementById("qrScannerBox");
    if (box) box.classList.add("hidden");
  }

  function handleDecodedText(raw) {
    const code = window.LiveParty ? window.LiveParty.parseRoomInput(raw) : null;
    if (!code) {
      showStatus("roomJoinStatus", "QR found, but it's not a Poggle Party room link.", true);
      return false;
    }
    stopScanner();
    attemptJoin(code);
    return true;
  }

  async function startScanner() {
    stopScanner();
    const mySession = scannerSessionId;
    const box = document.getElementById("qrScannerBox");
    const video = document.getElementById("qrVideo");
    const statusEl = document.getElementById("qrScanStatus");
    if (!box || !video) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showStatus("roomJoinStatus", "Camera unavailable here — enter the room code or link instead.", true);
      return;
    }
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      if (mySession !== scannerSessionId) {
        stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        return;
      }
      mediaStream = stream;
      video.srcObject = stream;
      await video.play();
      if (mySession !== scannerSessionId) {
        stopScanner();
        return;
      }
      box.classList.remove("hidden");
      if (statusEl) statusEl.textContent = "Point camera at a Room QR…";
      scanning = true;
    } catch (_) {
      if (stream) stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      stopScanner();
      showStatus("roomJoinStatus", "Camera permission denied — enter the room code or link instead.", true);
      return;
    }

    let detector = null;
    if (typeof BarcodeDetector !== "undefined") {
      try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch (_) { detector = null; }
    }
    const offCanvas = document.createElement("canvas");
    const offCtx = offCanvas.getContext("2d", { willReadFrequently: true });

    const tick = async () => {
      if (!scanning || mySession !== scannerSessionId) return;
      try {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          if (detector) {
            const hits = await detector.detect(video);
            if (hits && hits.length > 0 && hits[0].rawValue) {
              if (handleDecodedText(hits[0].rawValue)) return;
            }
          }
          if (typeof QRCode !== "undefined") {
            const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
            const cw = Math.max(1, Math.round(video.videoWidth * scale));
            const ch = Math.max(1, Math.round(video.videoHeight * scale));
            offCanvas.width = cw;
            offCanvas.height = ch;
            offCtx.drawImage(video, 0, 0, cw, ch);
            const imgData = offCtx.getImageData(0, 0, cw, ch);
            const decoded = QRCode.decodeImageData(imgData.data, cw, ch);
            if (decoded && handleDecodedText(decoded)) return;
          }
        }
      } catch (_) {}
      if (scanning && mySession === scannerSessionId) scanTimer = setTimeout(tick, 180);
    };
    scanTimer = setTimeout(tick, 200);
  }

  function openModal(tab) {
    wireEvents();
    const modal = document.getElementById("partyRoomModal");
    if (!modal) return;
    const jStatus = document.getElementById("roomJoinStatus");
    if (jStatus) jStatus.classList.add("hidden");
    const aStatus = document.getElementById("partyAuthStatus");
    if (aStatus && !lpState.initError && !lpState.authError) aStatus.classList.add("hidden");
    const targetTab = tab || (isInRoom() ? "host" : "join");
    modal.classList.remove("hidden");
    setTab(targetTab);
    renderUI();
    if (window.LiveParty && !lpState.user && typeof window.LiveParty.ensureSession === "function") {
      window.LiveParty.ensureSession().catch(() => {});
    }
  }

  function closeModal() {
    stopScanner();
    detachOpenRoomsListener();
    const modal = document.getElementById("partyRoomModal");
    if (modal) modal.classList.add("hidden");
  }

  let subscribeTimer = null;
  let subscribeEventBound = false;
  function subscribeWhenReady() {
    if (subscribed) return;
    if (window.LiveParty) {
      if (subscribeTimer) { clearTimeout(subscribeTimer); subscribeTimer = null; }
      subscribed = true;
      window.LiveParty.subscribe(handleRemoteUpdate);
      return;
    }
    if (!subscribeEventBound) {
      subscribeEventBound = true;
      window.addEventListener("poggle:liveparty-ready", subscribeWhenReady, { once: true });
    }
    subscribeAttempts++;
    if (subscribeAttempts > 150) {
      lpState.initError = "Unable to connect to live rooms right now.";
      renderUI();
      return;
    }
    if (subscribeTimer) clearTimeout(subscribeTimer);
    subscribeTimer = setTimeout(subscribeWhenReady, 80);
  }

  function consumeUrlParamsOnBoot() {
    wireEvents();
    subscribeWhenReady();
    let handledRoomParam = false;
    try {
      if (window.location.search && window.location.search.includes("room=")) {
        const params = new URLSearchParams(window.location.search);
        const raw = params.get("room") || "";
        const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (VALID_ROOM_CODE_RX.test(code)) {
          handledRoomParam = true;
          pendingRejoinCode = "";
          pendingRoomCode = code;
          pendingJoinAttempted = false;
          openModal("join");
          const inp = document.getElementById("roomJoinInput");
          if (inp) inp.value = code;
          showStatus("roomJoinStatus", "Connecting to room " + code + "…", false);
        }
        if (window.location.protocol === "http:" || window.location.protocol === "https:") {
          window.history.replaceState(null, "", window.location.pathname);
        }
      }
    } catch (_) {}
    if (!handledRoomParam) {
      const savedCode = readActiveRoomSession();
      const hasName = typeof AvatarStore === "undefined"
        || typeof AvatarStore.hasCustomName !== "function"
        || AvatarStore.hasCustomName();
      if (savedCode && hasName) {
        pendingRejoinCode = savedCode;
        pendingRejoinAttempted = false;
      }
    }
    renderUI();
  }

  function wireEvents() {
    if (wired) return;
    wired = true;

    bindClick("btnLobbyLivePlay", () => openModal());
    bindClick("btnPartyOpenQr", () => openModal("host"));
    bindClick("btnPartyGoLobby", closeModal);
    bindClick("btnClosePartyRoom", closeModal);
    const modal = document.getElementById("partyRoomModal");
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

    bindClick("partyTabHost", () => setTab("host"));
    bindClick("partyTabJoin", () => setTab("join"));

    const visGroup = document.getElementById("roomVisibilityGroup");
    const visHint = document.getElementById("roomVisibilityHint");
    if (visGroup) {
      visGroup.querySelectorAll("[data-room-vis]").forEach(btn => {
        btn.addEventListener("click", () => {
          selectedRoomPublic = btn.dataset.roomVis !== "private";
          visGroup.querySelectorAll("[data-room-vis]").forEach(b => {
            b.classList.toggle("active", (b.dataset.roomVis !== "private") === selectedRoomPublic);
          });
          if (visHint) {
            visHint.textContent = selectedRoomPublic
              ? "Shows in Open Rooms · also joinable by QR, link, or code"
              : "Hidden from Open Rooms · join by QR, link, or code only";
          }
        });
      });
    }

    const createLiveRoomNow = async () => {
      if (isCreatingRoom) return;
      if (!window.LiveParty) {
        showStatus("partyAuthStatus", "Still connecting — please try again in a moment.", true);
        return;
      }
      const createBtn = document.getElementById("btnCreateLiveRoom");
      const visButtons = document.querySelectorAll("#roomVisibilityGroup button");
      const aStatus = document.getElementById("partyAuthStatus");
      if (aStatus) aStatus.classList.add("hidden");
      isCreatingRoom = true;
      setButtonLoading(createBtn, true, "Creating room…", CREATE_ROOM_IDLE_LABEL);
      visButtons.forEach(b => { b.disabled = true; });
      warmLiveAudio();
      try {
        const profile = getCurrentProfile();
        const res = await window.LiveParty.createRoom({
          gridSize: State.config.gridSize,
          minLen: State.config.minLen,
          timerSec: State.config.timerSec,
          botCount: 0,
          botSkill: State.config.botSkill,
          isPublic: selectedRoomPublic,
          name: profile.name,
          avatarId: profile.avatarId
        });
        if (!res.ok) {
          showStatus("partyAuthStatus", res.message || "Could not create room.", true);
        } else {
          if (aStatus) aStatus.classList.add("hidden");
          showShareFeedback(`Room ${res.roomCode} ready! Show QR or share link.`);
        }
      } catch (_) {
        showStatus("partyAuthStatus", "Could not create room right now. Please retry.", true);
      } finally {
        isCreatingRoom = false;
        setButtonLoading(createBtn, false, "", CREATE_ROOM_IDLE_LABEL);
        visButtons.forEach(b => { b.disabled = false; });
      }
    };

    bindClick("btnCreateLiveRoom", () => {
      if (requireNameThen("Pick your name & avatar to host a Live Play room", createLiveRoomNow)) {
        createLiveRoomNow();
      }
    });

    bindClick("btnCopyRoomLink", copyShareLink);
    bindClick("btnNativeShareRoom", nativeShare);
    bindClick("btnLeaveLiveRoom", () => requestLeaveRoom({ closePartyModal: true }));
    bindClick("btnPartyLeaveBanner", () => requestLeaveRoom());
    bindClick("menuBtnLeaveRoom", () => requestLeaveRoom());
    bindClick("btnCancelLeaveRoom", closeLeaveConfirm);
    bindClick("btnConfirmLeaveRoom", async () => {
      const opts = pendingLeaveOpts || {};
      closeLeaveConfirm();
      await leaveCurrentRoom();
      if (opts.closePartyModal) closeModal();
    });
    const leaveConfirmModal = document.getElementById("leaveRoomConfirmModal");
    if (leaveConfirmModal) {
      leaveConfirmModal.addEventListener("click", (e) => {
        if (e.target === leaveConfirmModal) closeLeaveConfirm();
      });
    }

    bindClick("btnStartQrScan", () => {
      if (scanning) stopScanner();
      else startScanner();
    });
    bindClick("btnStopQrScan", stopScanner);
    bindClick("btnRefreshOpenRooms", () => loadOpenRooms(true));

    const openRoomsList = document.getElementById("openRoomsList");
    if (openRoomsList) {
      openRoomsList.addEventListener("click", (e) => {
        const btn = e.target && e.target.closest ? e.target.closest("[data-join-room-code]") : null;
        if (!btn) return;
        const code = btn.getAttribute("data-join-room-code") || "";
        if (code) attemptJoin(code);
      });
    }

    const joinInput = document.getElementById("roomJoinInput");
    if (joinInput) {
      joinInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          attemptJoin(joinInput.value);
        }
      });
    }
    bindClick("btnJoinLiveRoom", () => {
      attemptJoin(joinInput ? joinInput.value : "");
    });

    bindSegmentGroup("liveBotCountGroup", "liveBots", (val) => {
      if (!isHost()) return;
      pushHostSettings({ botCount: Number(val) });
    });
    bindSegmentGroup("liveBotSkillGroup", "liveSkill", (val) => {
      if (!isHost()) return;
      pushHostSettings({ botSkill: val });
    });

    const syncOnResumeOrReconnect = () => {
      if (document.hidden || !isInRoom() || !window.LiveParty) return;
      const now = Date.now();
      if (now - lastForegroundSyncAt < 1500) return;
      lastForegroundSyncAt = now;
      if (
        pendingOwnSubmit
        && pendingOwnSubmit.roundKey === activeRoundKey
        && typeof window.LiveParty.isSubmitWindowClosed === "function"
        && !window.LiveParty.isSubmitWindowClosed()
      ) {
        retrySyncNow().catch(() => {});
        return;
      }
      if (typeof window.LiveParty.refreshRoomState === "function") {
        window.LiveParty.refreshRoomState({
          includeSubmissions: State.screen === "scoreboard" && State.isLiveRound,
          reattachIfStale: true
        }).catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) syncOnResumeOrReconnect();
    });
    window.addEventListener("focus", syncOnResumeOrReconnect);
    window.addEventListener("pageshow", syncOnResumeOrReconnect);
    window.addEventListener("online", syncOnResumeOrReconnect);
  }

  return {
    isInRoom,
    isHost,
    closeModal,
    stopScanner,
    renderUI,
    updateScoreboardButtons,
    getLiveRosterEntries,
    getScoreboardPlayers,
    isWaitingForSubmissions,
    canHostSkipSync,
    getPendingSyncNames,
    retrySyncNow,
    onValidWord,
    onRoundFinished,
    pushHostSettings,
    hostStartRound,
    hostReturnToLobby,
    leaveCurrentRoom,
    requestLeaveRoom,
    closeLeaveConfirm,
    consumeUrlParamsOnBoot,
    recordRoundWinners,
    getStars,
    renderStarBadgeHtml,
    getReactionList,
    getReactionMeta,
    getMyReaction,
    sendReaction,
    readActiveRoomSession,
    clearActiveRoomSession,
    isCurrentRoundRematch: () => currentRoundIsRematch,
    getMyWinStreak: () => myWinStreak,
    isRoomEndedEarly,
    isCurrentRoundEndedEarly,
    getFinishedRoundElapsedSec
  };
})();
