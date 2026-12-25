// Shared formatting/escaping helpers + local persistence stores (Daily, History, Achievements)
function escapeHtml(raw) {
  return String(raw == null ? "" : raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function formatDateKey(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function formatBotSkillLabel(skill) {
  return skill === "casual" ? "Easy" : skill === "pro" ? "Hard" : "Med";
}

const PP_CONST = Object.freeze({
  MAX_PLAYERS: 10,
  MAX_BOTS: 3,
  MID_ROUND_MIN_LEFT_SEC: 30,
  VALID_ROOM_CODE_RX: /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/,
  VALID_WORD_RX: /^[a-z]{3,24}$/,
  VALID_GRID_SIZES: [4, 5, 6],
  VALID_MIN_LENS: [3, 4, 5],
  VALID_TIMER_SECS: [30, 60, 90, 120, 180],
  VALID_BOT_SKILLS: ["casual", "sharp", "pro"],
  LIVE_REACTIONS: [
    { id: "laugh", emoji: "😂", label: "Haha!" },
    { id: "angry", emoji: "😡", label: "Grr!" },
    { id: "smirk", emoji: "😏", label: "Smug!" },
    { id: "tired", emoji: "🫩", label: "Exhausted!" }
  ]
});
window.PP_CONST = PP_CONST;

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function bindClick(id, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener("click", fn);
  return el;
}

function shuffleInPlace(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// =========================================================================
// DAILY PUZZLE STORE (STREAKS & 7-DAY HISTORY)
// =========================================================================
const DailyStore = (() => {
  const KEY = "poggle_daily_meta_v1";

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object"
        ? {
            streak: Number(parsed.streak) || 0,
            bestStreak: Number(parsed.bestStreak) || 0,
            lastDate: String(parsed.lastDate || ""),
            days: parsed.days && typeof parsed.days === "object" ? parsed.days : {},
            syncedDates: parsed.syncedDates && typeof parsed.syncedDates === "object" ? parsed.syncedDates : {}
          }
        : { streak: 0, bestStreak: 0, lastDate: "", days: {}, syncedDates: {} };
    } catch (_) {
      return { streak: 0, bestStreak: 0, lastDate: "", days: {}, syncedDates: {} };
    }
  }

  function save(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
  }

  function prevDayKey(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - 1);
    return formatDateKey(dt);
  }

  function getYesterdayDateKey() {
    const today = typeof getTodayDateKey === "function" ? getTodayDateKey() : formatDateKey(new Date());
    return prevDayKey(today);
  }

  function getDayRecord(dateKey) {
    const data = load();
    const rec = dateKey && data.days ? data.days[dateKey] : null;
    return rec && typeof rec === "object" ? { ...rec } : null;
  }

  function getTotalDaysCompleted() {
    const data = load();
    return Object.keys(data.days || {}).length;
  }

  function isDateSynced(dateKey) {
    const data = load();
    return !!(dateKey && data.syncedDates && data.syncedDates[dateKey]);
  }

  function markDateSynced(dateKey) {
    if (!dateKey) return;
    const data = load();
    data.syncedDates = data.syncedDates && typeof data.syncedDates === "object" ? data.syncedDates : {};
    data.syncedDates[dateKey] = Date.now();
    save(data);
    if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("daily");
  }

  function getDisplayStreak(data, todayKey) {
    if (!data.streak || !data.lastDate) return 0;
    return (data.lastDate === todayKey || data.lastDate === prevDayKey(todayKey)) ? data.streak : 0;
  }

  function recordCompletion(dateKey, score, words, longest) {
    const data = load();
    const isFirstToday = !data.days[dateKey];
    let beatFirstOnReplay = false;
    if (isFirstToday) {
      data.days[dateKey] = { firstScore: Number(score) || 0, bestScore: Number(score) || 0, words: Number(words) || 0, longest: String(longest || "") };
      if (data.lastDate === prevDayKey(dateKey)) {
        data.streak = (data.streak || 0) + 1;
      } else if (data.lastDate !== dateKey) {
        data.streak = 1;
      }
      data.lastDate = dateKey;
      data.bestStreak = Math.max(data.bestStreak || 0, data.streak);
    } else {
      const prevFirst = Number(data.days[dateKey].firstScore) || 0;
      beatFirstOnReplay = (Number(score) || 0) > prevFirst;
      data.days[dateKey].bestScore = Math.max(Number(data.days[dateKey].bestScore) || 0, Number(score) || 0);
    }
    save(data);
    renderLobbyBadge();
    if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("daily");
    const dayRec = data.days[dateKey];
    return {
      isFirstToday,
      streak: data.streak,
      firstScore: Number(dayRec.firstScore) || 0,
      bestScore: Number(dayRec.bestScore) || 0,
      words: Number(dayRec.words) || 0,
      longest: String(dayRec.longest || ""),
      totalDays: Object.keys(data.days).length,
      beatFirstOnReplay
    };
  }

  function setDayRank(dateKey, rank) {
    if (!dateKey) return;
    const data = load();
    if (!data.days || !data.days[dateKey]) return;
    const cleanRank = Math.max(0, Math.floor(Number(rank) || 0));
    if (cleanRank > 0 && Number(data.days[dateKey].rank || 0) !== cleanRank) {
      data.days[dateKey].rank = cleanRank;
      save(data);
      renderLobbyBadge();
      if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("daily");
    }
  }

  function formatDayShort(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()];
    return { wd, md: `${m}/${d}` };
  }

  function formatDayLong(dateKey) {
    const [y, m, d] = String(dateKey || "").split("-").map(Number);
    if (!y || !m || !d) return { wd: "", month: "", day: 0, md: "", shortLabel: String(dateKey || "") };
    const dt = new Date(y, m - 1, d);
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()];
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][dt.getMonth()];
    return { wd, month, day: d, md: `${m}/${d}`, shortLabel: `${wd}, ${month} ${d}` };
  }

  function getPast7DateKeys() {
    const keys = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset--) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      keys.push(formatDateKey(dt));
    }
    return keys;
  }

  let lastRenderedDateKey = "";

  function renderLobbyBadge() {
    const data = load();
    const today = getTodayDateKey();
    if (lastRenderedDateKey && lastRenderedDateKey !== today) {
      if (typeof DailyLeaderboardUI !== "undefined" && typeof DailyLeaderboardUI.renderLobbyTop3Preview === "function") {
        DailyLeaderboardUI.renderLobbyTop3Preview(null);
      }
    }
    lastRenderedDateKey = today;
    const activeStreak = getDisplayStreak(data, today);

    const panelDate = document.getElementById("dailyPanelDate");
    const panelStreak = document.getElementById("dailyPanelStreak");
    const unplayedView = document.getElementById("dailyUnplayedView");
    const completedView = document.getElementById("dailyCompletedView");
    const weekGrid = document.getElementById("dailyWeekHistory");
    const weekAvg = document.getElementById("dailyWeekAvg");
    const startBtn = document.getElementById("btnStartGame");

    if (panelDate) {
      const info = formatDayShort(today);
      panelDate.textContent = `Daily · ${info.wd} ${info.md}`;
    }
    if (panelStreak) {
      panelStreak.textContent = `🔥 ${activeStreak}-Day Streak`;
      panelStreak.classList.toggle("hidden", activeStreak <= 0);
    }
    const todayRec = data.days[today];
    const unplayedDot = document.getElementById("dailyUnplayedDot");
    const inLiveRoom = typeof LiveRoomController !== "undefined" && typeof LiveRoomController.isInRoom === "function" && LiveRoomController.isInRoom();
    if (unplayedDot) {
      unplayedDot.classList.toggle("hidden", !!todayRec || inLiveRoom);
    }
    if (unplayedView) unplayedView.classList.toggle("hidden", !!todayRec);
    if (completedView) completedView.classList.toggle("hidden", !todayRec);
    if (startBtn && typeof State !== "undefined" && State.config.mode === "daily") {
      startBtn.textContent = todayRec ? "REPLAY DAILY" : "PLAY DAILY PUZZLE";
      startBtn.disabled = false;
    }

    if (weekGrid) {
      const keys = getPast7DateKeys();
      let playedCount = 0;
      let scoreSum = 0;
      weekGrid.innerHTML = keys.map(k => {
        const rec = data.days[k];
        const isToday = k === today;
        const { wd, md } = formatDayShort(k);
        const recScore = rec ? (Number(rec.firstScore) || 0) : 0;
        const recRank = rec ? (Math.floor(Number(rec.rank) || 0)) : 0;
        if (rec) {
          playedCount++;
          scoreSum += recScore;
        }
        return `
          <button type="button" data-daily-date="${k}" aria-label="View Daily Ranking for ${wd} ${md}" class="daily-week-cell flex flex-col items-center justify-center rounded-xl border text-center ${
            isToday
              ? "border-[#ffe600]/80 bg-[#ffe600]/15"
              : rec
                ? "border-[#32f58c]/50 bg-[#32f58c]/15"
                : "border-white/10 bg-white/5 opacity-80"
          }">
            <span class="daily-week-day font-extrabold uppercase ${isToday ? "text-[#ffe600]" : "text-white/75"}">${wd.slice(0, 2)}</span>
            <span class="daily-week-pts font-black tabular-nums ${rec ? "text-[#32f58c]" : "text-slate-400"}">${rec ? recScore : "—"}</span>
            <span class="daily-week-rank font-extrabold tabular-nums ${
              rec
                ? (recRank > 0 ? "text-[#ffe600]" : "text-white/60")
                : "font-semibold text-white/60"
            }">${rec ? (recRank > 0 ? `#${recRank}` : "—") : md}</span>
          </button>
        `;
      }).join("");

      if (weekAvg) {
        weekAvg.textContent = playedCount > 0
          ? `${playedCount}/7 · Avg ${Math.round(scoreSum / playedCount)} pts`
          : "";
      }
    }
  }

  function exportData() {
    return load();
  }

  return {
    recordCompletion,
    setDayRank,
    formatDayShort,
    formatDayLong,
    getPast7DateKeys,
    renderLobbyBadge,
    getDayRecord,
    getTotalDaysCompleted,
    isDateSynced,
    markDateSynced,
    getYesterdayDateKey,
    exportData
  };
})();

// =========================================================================
// SCORE HISTORY & LIFETIME STATS STORE (DUAL localStorage + IndexedDB)
// =========================================================================
const HistoryStore = (() => {
  const STORAGE_KEY = "poggle_party_history_v1";
  const LIFETIME_KEY = "poggle_party_lifetime_v1";
  const IDB_NAME = "poggle_party_offline_stats_db";
  const IDB_STORE = "kv";
  const MAX_PER_MODE = 20;
  let cache = [];
  let lifetimeCache = null;
  let filterMode = "all";
  let dbPromise = null;

  function emptyLifetime() {
    return {
      highScore: null,
      longestWord: "",
      longestMeta: "",
      mostWords: 0,
      mostWordsMeta: "",
      mpGames: 0,
      mpWins: 0,
      bestSurvivalSec: 0,
      total: 0
    };
  }

  function applyEntryToLifetime(lt, item) {
    if (!item || typeof item !== "object") return lt;
    const score = Number(item.score) || 0;
    const wordCount = Number(item.wordCount) || 0;
    const durationSec = Number(item.durationSec) || 0;
    const gridSize = Number(item.gridSize) || 4;
    const playerCount = Number(item.playerCount) || 1;
    const rank = Number(item.rank) || 1;
    const longest = String(item.longest || "");
    const isForfeit = item.outcome === "forfeit";

    lt.total = (Number(lt.total) || 0) + 1;
    if (!isForfeit) {
      if (!lt.highScore || score > (Number(lt.highScore.score) || 0)) {
        lt.highScore = { score, gridSize, mode: item.mode || "party", durationSec };
      }
      if (longest.length > (lt.longestWord || "").length) {
        lt.longestWord = longest;
        lt.longestMeta = `${longest.length} letters · ${gridSize}×${gridSize}`;
      }
      if (wordCount > (Number(lt.mostWords) || 0)) {
        lt.mostWords = wordCount;
        lt.mostWordsMeta = `${gridSize}×${gridSize} ${item.mode === "survival" ? "Survival" : durationSec + "s"}`;
      }
    }
    if (item.mode === "party" && playerCount > 1) {
      lt.mpGames = (Number(lt.mpGames) || 0) + 1;
      if (rank === 1 && !isForfeit) lt.mpWins = (Number(lt.mpWins) || 0) + 1;
    }
    if (item.mode === "survival" && durationSec > (Number(lt.bestSurvivalSec) || 0)) {
      lt.bestSurvivalSec = durationSec;
    }
    return lt;
  }

  function readLocalLifetime() {
    try {
      const raw = localStorage.getItem(LIFETIME_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === "object" ? Object.assign(emptyLifetime(), obj) : null;
    } catch (_) {
      return null;
    }
  }

  function writeLocalLifetime(lt) {
    try {
      localStorage.setItem(LIFETIME_KEY, JSON.stringify(lt));
      return true;
    } catch (_) {
      return false;
    }
  }

  function seedLifetimeFromSources(entries) {
    const lt = emptyLifetime();
    const arr = Array.isArray(entries) ? entries.slice().reverse() : [];
    arr.forEach(item => applyEntryToLifetime(lt, item));
    if (typeof AchievementsStore !== "undefined" && typeof AchievementsStore.load === "function") {
      try {
        const p = AchievementsStore.load().progress || {};
        if ((Number(p.roundsPlayed) || 0) > lt.total) lt.total = Number(p.roundsPlayed) || 0;
        if ((Number(p.bestSurvivalSec) || 0) > lt.bestSurvivalSec) lt.bestSurvivalSec = Number(p.bestSurvivalSec) || 0;
        if ((Number(p.partyWins) || 0) > lt.mpWins) lt.mpWins = Number(p.partyWins) || 0;
        if (lt.mpWins > lt.mpGames) lt.mpGames = lt.mpWins;
        if ((Number(p.bestScore) || 0) > (lt.highScore ? Number(lt.highScore.score) || 0 : 0)) {
          lt.highScore = { score: Number(p.bestScore) || 0, gridSize: 4, mode: "party", durationSec: 90 };
        }
      } catch (_) {}
    }
    return lt;
  }

  function getLifetime(entries = null) {
    if (!lifetimeCache) {
      const localLt = readLocalLifetime();
      lifetimeCache = localLt || seedLifetimeFromSources(entries !== null ? entries : cache);
    }
    return lifetimeCache;
  }

  function capEntriesPerMode(entries) {
    if (!Array.isArray(entries)) return [];
    const counts = Object.create(null);
    const out = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      if (!item || typeof item !== "object") continue;
      const mode = item.mode === "survival" || item.mode === "daily" ? item.mode : "party";
      const seen = counts[mode] || 0;
      if (seen < MAX_PER_MODE) {
        counts[mode] = seen + 1;
        out.push(item);
      }
    }
    return out;
  }

  function openStatsDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) {
          dbPromise = null;
          return resolve(null);
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => { dbPromise = null; };
          db.onversionchange = () => {
            try { db.close(); } catch (_) {}
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          resolve(null);
        };
      } catch (_) {
        dbPromise = null;
        resolve(null);
      }
    });
    return dbPromise;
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
      const raw = localStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocal(entries) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(capEntriesPerMode(entries)));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function init() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        await navigator.storage.persist();
      }
    } catch (_) {}

    const localArr = readLocal();
    const idbArr = await idbGet(STORAGE_KEY);
    const merged = Array.isArray(idbArr) && idbArr.length >= localArr.length ? idbArr : localArr;
    cache = capEntriesPerMode(merged);

    const localLt = readLocalLifetime();
    const idbLt = await idbGet(LIFETIME_KEY);
    if (idbLt && typeof idbLt === "object" && (!localLt || (Number(idbLt.total) || 0) >= (Number(localLt.total) || 0))) {
      lifetimeCache = Object.assign(emptyLifetime(), idbLt);
    } else if (localLt) {
      lifetimeCache = localLt;
    } else {
      lifetimeCache = seedLifetimeFromSources(cache);
    }

    writeLocal(cache);
    writeLocalLifetime(lifetimeCache);
    await idbSet(STORAGE_KEY, cache);
    await idbSet(LIFETIME_KEY, lifetimeCache);

    renderLobbyStrip();
  }

  function load() {
    if (!cache.length) {
      const localArr = readLocal();
      if (localArr.length) cache = capEntriesPerMode(localArr);
    }
    return cache;
  }

  function save(entries) {
    cache = capEntriesPerMode(entries);
    writeLocal(cache);
    idbSet(STORAGE_KEY, cache);
  }

  function record(entry) {
    const list = load().slice();
    list.unshift(entry);
    save(list);
    const lt = getLifetime(list);
    applyEntryToLifetime(lt, entry);
    lifetimeCache = lt;
    writeLocalLifetime(lt);
    idbSet(LIFETIME_KEY, lt);
    renderLobbyStrip();
    if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("history");
  }

  function computeSummary(list) {
    const lt = getLifetime(list);
    if (!list.length && !(Number(lt.total) > 0)) {
      return emptyLifetime();
    }
    // Always merge current visible list peaks in case a test wrote directly to localStorage
    const merged = Object.assign(emptyLifetime(), lt);
    list.forEach(item => {
      if (!item || typeof item !== "object") return;
      const score = Number(item.score) || 0;
      const wordCount = Number(item.wordCount) || 0;
      const durationSec = Number(item.durationSec) || 0;
      const gridSize = Number(item.gridSize) || 4;
      const longest = String(item.longest || "");
      const isForfeit = item.outcome === "forfeit";
      if (!isForfeit) {
        if (!merged.highScore || score > (Number(merged.highScore.score) || 0)) {
          merged.highScore = { score, gridSize, mode: item.mode || "party", durationSec };
        }
        if (longest.length > (merged.longestWord || "").length) {
          merged.longestWord = longest;
          merged.longestMeta = `${longest.length} letters · ${gridSize}×${gridSize}`;
        }
        if (wordCount > (Number(merged.mostWords) || 0)) {
          merged.mostWords = wordCount;
          merged.mostWordsMeta = `${gridSize}×${gridSize} ${item.mode === "survival" ? "Survival" : durationSec + "s"}`;
        }
      }
      if (item.mode === "survival" && durationSec > (Number(merged.bestSurvivalSec) || 0)) {
        merged.bestSurvivalSec = durationSec;
      }
    });
    if (list.length > (Number(merged.total) || 0)) merged.total = list.length;
    return merged;
  }

  function renderLobbyStrip() {
    const list = load();
    const dockBest = document.getElementById("dockBestScore");
    const survBest = document.getElementById("survivalBestBadge");
    if (!list.length) {
      if (dockBest) dockBest.textContent = "Best: —";
      if (survBest) survBest.classList.add("hidden");
      return;
    }
    const s = computeSummary(list);
    if (dockBest) dockBest.textContent = s.highScore ? `Best: ${Number(s.highScore.score) || 0}` : "Best: —";
    if (survBest) {
      if (s.bestSurvivalSec > 0) {
        survBest.textContent = `🏆 Best ${formatTime(s.bestSurvivalSec)}`;
        survBest.classList.remove("hidden");
      } else {
        survBest.classList.add("hidden");
      }
    }
  }

  function renderStatsScreen() {
    const list = load();
    const s = computeSummary(list);

    document.getElementById("statHighScore").textContent = s.highScore ? `${Number(s.highScore.score) || 0}` : "—";
    document.getElementById("statHighScoreMeta").textContent = s.highScore
      ? `${Number(s.highScore.gridSize) || 4}×${Number(s.highScore.gridSize) || 4} · ${s.highScore.mode === "survival" ? "Survival" : (Number(s.highScore.durationSec) || 0) + "s"}`
      : "No rounds yet";

    document.getElementById("statLongestWord").textContent = s.longestWord || "—";
    document.getElementById("statLongestMeta").textContent = s.longestMeta || "Play a round!";

    document.getElementById("statMostWords").textContent = s.mostWords ? String(s.mostWords) : "—";
    document.getElementById("statMostWordsMeta").textContent = s.mostWordsMeta || "Single round";

    document.getElementById("statWinSummary").textContent = s.mpGames > 0 ? `${s.mpWins}/${s.mpGames} W` : String(s.total);
    document.getElementById("statBestSurvival").textContent = s.bestSurvivalSec > 0
      ? `Best survival: ${formatTime(s.bestSurvivalSec)}`
      : `${s.total} total round${s.total === 1 ? "" : "s"}`;

    const filtered = filterMode === "all" ? list : list.filter(x => x && x.mode === filterMode);
    document.getElementById("historyCountLabel").textContent = `${filtered.length} round${filtered.length === 1 ? "" : "s"} shown`;

    const box = document.getElementById("historyListContainer");
    if (!filtered.length) {
      box.innerHTML = `<div class="rounded-2xl border border-white/10 bg-[#170b42]/70 p-6 text-center text-xs text-slate-300">No completed rounds yet in this category. Finish a game to log your scores and longest words!</div>`;
      return;
    }

    box.innerHTML = filtered.map(item => {
      const gridSize = Number(item.gridSize) || 4;
      const durationSec = Number(item.durationSec) || 0;
      const playerCount = Number(item.playerCount) || 1;
      const rank = Number(item.rank) || 1;
      const wordCount = Number(item.wordCount) || 0;
      const uniqueCount = Number(item.uniqueCount) || 0;
      const score = Number(item.score) || 0;
      const longest = escapeHtml(item.longest || "—");

      const dt = new Date(item.ts);
      const dateStr = isNaN(dt.getTime()) ? "" : dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      const modeLabel = item.mode === "daily"
        ? "Daily · 90s"
        : item.mode === "survival"
          ? `Survival · ${formatTime(durationSec)}`
          : `Party · ${durationSec}s`;
      const isForfeit = item.outcome === "forfeit";
      const badge = isForfeit
        ? `<span class="rounded-lg border border-rose-400/40 bg-rose-600/85 px-2 py-0.5 text-[10px] font-black text-white">🏳️ Forfeit</span>`
        : item.mode === "party" && playerCount > 1
          ? (rank === 1
              ? `<span class="rounded-lg border-2 border-[#170838] bg-[#ffe600] px-2 py-0.5 text-[10px] font-black text-[#170838]">🏆 #1/${playerCount}</span>`
              : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200">#${rank}/${playerCount}</span>`)
          : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">${item.mode === "daily" ? "📅 Daily" : (item.mode === "survival" ? "⏱️ Survival" : "Solo")}</span>`;

      return `
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#170838] bg-[#2a166b]/85 px-3.5 py-2.5 text-xs">
          <div class="space-y-0.5">
            <div class="flex flex-wrap items-center gap-1.5">
              ${badge}
              <span class="font-extrabold text-white">${gridSize}×${gridSize} · ${modeLabel}</span>
              <span class="text-[11px] text-slate-300">· ${escapeHtml(dateStr)}</span>
            </div>
            <div class="text-[11px] text-slate-200">
              Words: <b>${wordCount}</b>${uniqueCount ? ` (${uniqueCount} unique 2×)` : ""} · Longest: <b class="uppercase text-[#32f58c]">${longest}</b>
            </div>
          </div>
          <div class="text-right">
            <div class="font-display text-xl font-black text-[#ffe600] leading-none">${score}</div>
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

  function exportEntries() {
    return load().slice();
  }

  function getLifetimeSnapshot() {
    return Object.assign(emptyLifetime(), getLifetime());
  }

  return { init, record, capEntriesPerMode, renderLobbyStrip, renderStatsScreen, setFilter, exportEntries, getLifetimeSnapshot };
})();

// =========================================================================
// ACHIEVEMENTS & TROPHY ROOM STORE (120 MILESTONES: 20 PER CATEGORY)
// =========================================================================
const AchievementsStore = (() => {
  const STORAGE_KEY = "poggle_party_achievements_v1";
  let activeFilter = "all";

  const CAT_META = {
    easy:      { label: "Easy",      cls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30" },
    difficult: { label: "Difficult", cls: "bg-rose-500/20 text-rose-300 border-rose-400/30" },
    grindy:    { label: "Grindy",    cls: "bg-amber-500/20 text-amber-300 border-amber-400/30" },
    silly:     { label: "Silly",     cls: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/30" },
    live:      { label: "Live Play", cls: "bg-cyan-500/20 text-cyan-300 border-cyan-400/30" },
    daily:     { label: "Daily",     cls: "bg-yellow-400/20 text-yellow-200 border-yellow-300/35" }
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
    { id: "rare_letter",    cat: "silly", icon: "🔤", title: "Rare-Letter Flex",     desc: "Find a word containing X, Z, or J",                 target: 1,  metric: p => p.foundRareLetterWords },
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
    { id: "close_call",     cat: "silly", icon: "😅", title: "By a Whisker",         desc: "Win a Party round by 3 points or fewer",            target: 1,  metric: p => p.closeCallWins },

    // ---- LIVE PLAY (20) ----
    { id: "live_first",      cat: "live", icon: "🌐", title: "Online Debut",        desc: "Complete your first Live Play round",                  target: 1,  metric: p => p.liveRounds },
    { id: "live_host_1",     cat: "live", icon: "👑", title: "Party Host",          desc: "Host and complete a Live Play round",                  target: 1,  metric: p => p.liveHostRounds },
    { id: "live_guest_1",    cat: "live", icon: "🎟️", title: "Crash the Party",     desc: "Join a friend's Live Play room and finish a round",    target: 1,  metric: p => p.liveGuestRounds },
    { id: "live_win_1",      cat: "live", icon: "🏆", title: "First Live Victory",  desc: "Win a Live Play round",                                target: 1,  metric: p => p.liveWins },
    { id: "live_human_win",  cat: "live", icon: "🤝", title: "Human Touch",         desc: "Win a Live Play round with 2+ human players",          target: 1,  metric: p => p.liveHumanWins },
    { id: "live_rematch",    cat: "live", icon: "🔁", title: "Run It Back",         desc: "Play a Live Play rematch on the same board",           target: 1,  metric: p => p.liveRematchRounds },
    { id: "live_stars_3",    cat: "live", icon: "⭐", title: "Hat Trick",           desc: "Earn 3+ ★ stars in a single Live Play lobby",          target: 3,  metric: p => p.bestLiveLobbyStars },
    { id: "live_stars_5",    cat: "live", icon: "🌟", title: "Lobby Legend",        desc: "Earn 5+ ★ stars in a single Live Play lobby",          target: 5,  metric: p => p.bestLiveLobbyStars },
    { id: "live_streak_2",   cat: "live", icon: "🔥", title: "Back-to-Back",        desc: "Win 2 Live Play rounds in a row in one lobby",         target: 2,  metric: p => p.bestLiveWinStreak },
    { id: "live_streak_3",   cat: "live", icon: "⚡", title: "Unstoppable",         desc: "Win 3 Live Play rounds in a row in one lobby",         target: 3,  metric: p => p.bestLiveWinStreak },
    { id: "live_squad_4",    cat: "live", icon: "🎉", title: "Squad Up",            desc: "Finish a Live Play round with 4+ total players",       target: 4,  metric: p => p.maxLiveLobbySize },
    { id: "live_full_house", cat: "live", icon: "🏟️", title: "Packed House",        desc: "Finish a Live Play round with 6+ total players",       target: 6,  metric: p => p.maxLiveLobbySize },
    { id: "live_hybrid_win", cat: "live", icon: "🤖", title: "Humans vs. Machines", desc: "Win a Live Play round with both humans and bots",      target: 1,  metric: p => p.liveHybridWins },
    { id: "live_unique_10",  cat: "live", icon: "💎", title: "Original Thinker",    desc: "Score 10+ unique (2×) words in a Live Play round",     target: 10, metric: p => p.bestLiveUnique },
    { id: "live_blowout_25", cat: "live", icon: "💥", title: "Dominant Force",      desc: "Win a Live Play round by 25+ points over 2nd place",   target: 25, metric: p => p.bestLiveMargin },
    { id: "live_clean_win",  cat: "live", icon: "🧼", title: "Flawless Victory",    desc: "Win a Live Play round (5+ words) with 0 invalid guesses", target: 1, metric: p => p.liveCleanWins },
    { id: "live_rounds_10",  cat: "live", icon: "📡", title: "Live Regular",        desc: "Complete 10 Live Play rounds",                         target: 10, metric: p => p.liveRounds },
    { id: "live_wins_10",    cat: "live", icon: "🥇", title: "Ten-Time Live Champ", desc: "Win 10 Live Play rounds",                              target: 10, metric: p => p.liveWins },
    { id: "live_tie",        cat: "live", icon: "👯", title: "Photo Finish",        desc: "Tie for 1st place in a Live Play round",               target: 1,  metric: p => p.liveTies },
    { id: "live_close_win",  cat: "live", icon: "😅", title: "Nerves of Steel",     desc: "Win a Live Play round by 1 to 3 points",               target: 1,  metric: p => p.liveCloseWins },

    // ---- DAILY (20) ----
    { id: "daily_play_3",      cat: "daily", icon: "📅", title: "Getting Habitual",   desc: "Complete Daily Puzzles on 3 different days",                target: 3,   metric: p => p.dailyDaysCompleted },
    { id: "daily_play_10",     cat: "daily", icon: "🗓️", title: "Ten-Day Regular",    desc: "Complete Daily Puzzles on 10 different days",               target: 10,  metric: p => p.dailyDaysCompleted },
    { id: "daily_play_25",     cat: "daily", icon: "📆", title: "Daily Veteran",      desc: "Complete Daily Puzzles on 25 different days",               target: 25,  metric: p => p.dailyDaysCompleted },
    { id: "daily_play_50",     cat: "daily", icon: "🏛️", title: "Fifty Days Strong",  desc: "Complete Daily Puzzles on 50 different days",               target: 50,  metric: p => p.dailyDaysCompleted },
    { id: "daily_streak_3",    cat: "daily", icon: "🔥", title: "Three-Day Flame",    desc: "Reach a 3-day Daily Puzzle streak",                         target: 3,   metric: p => p.bestDailyStreak },
    { id: "daily_streak_14",   cat: "daily", icon: "☄️", title: "Fortnight Fire",     desc: "Reach a 14-day Daily Puzzle streak",                        target: 14,  metric: p => p.bestDailyStreak },
    { id: "daily_score_40",    cat: "daily", icon: "🥉", title: "Daily Bronze",       desc: "Score 40+ points in a Daily Puzzle",                        target: 40,  metric: p => p.bestDailyScore },
    { id: "daily_score_75",    cat: "daily", icon: "🥈", title: "Daily Silver",       desc: "Score 75+ points in a Daily Puzzle",                        target: 75,  metric: p => p.bestDailyScore },
    { id: "daily_score_120",   cat: "daily", icon: "🥇", title: "Daily Gold",         desc: "Score 120+ points in a Daily Puzzle",                       target: 120, metric: p => p.bestDailyScore },
    { id: "daily_words_20",    cat: "daily", icon: "✍️", title: "Daily Wordsmith",    desc: "Find 20+ words in a single Daily Puzzle",                   target: 20,  metric: p => p.bestDailyWords },
    { id: "daily_words_35",    cat: "daily", icon: "⚡", title: "Daily Dynamo",       desc: "Find 35+ words in a single Daily Puzzle",                   target: 35,  metric: p => p.bestDailyWords },
    { id: "daily_long_7",      cat: "daily", icon: "📏", title: "Daily Big Find",     desc: "Find a 7+ letter word in a Daily Puzzle",                   target: 7,   metric: p => p.bestDailyWordLen },
    { id: "daily_clean",       cat: "daily", icon: "🧼", title: "Daily Precision",    desc: "Finish a Daily Puzzle (10+ words) with 0 invalid guesses",  target: 1,   metric: p => p.dailyCleanRounds },
    { id: "daily_no_hint",     cat: "daily", icon: "🧠", title: "Pure Daily",         desc: "Score 50+ points in a Daily Puzzle with 0 hints",           target: 1,   metric: p => p.dailyNoHint50 },
    { id: "daily_replay_beat", cat: "daily", icon: "🔄", title: "Second Wind",        desc: "Beat your official 1st score on a Daily Puzzle replay",     target: 1,   metric: p => p.dailyReplayBeats },
    { id: "daily_weekend",     cat: "daily", icon: "🌅", title: "Weekend Warrior",    desc: "Complete a Daily Puzzle on a Saturday or Sunday",           target: 1,   metric: p => p.dailyWeekendDays },
    { id: "daily_rank_join",   cat: "daily", icon: "🌐", title: "On the Board",       desc: "Post an official score to the Daily ranking",               target: 1,   metric: p => p.dailyRankSubmits },
    { id: "daily_rank_top10",  cat: "daily", icon: "🔟", title: "Daily Top 10",       desc: "Place in the Top 10 on the Daily ranking",                  target: 1,   metric: p => p.dailyTop10Finishes },
    { id: "daily_rank_podium", cat: "daily", icon: "🏆", title: "Daily Podium",       desc: "Place in the Top 3 on the Daily ranking",                   target: 1,   metric: p => p.dailyTop3Finishes },
    { id: "daily_rank_1",      cat: "daily", icon: "👑", title: "Daily #1",           desc: "Claim the #1 spot on the Daily ranking",                    target: 1,   metric: p => p.dailyFirstPlaces }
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
        keyboardRounds: 0,
        liveRounds: 0,
        liveHostRounds: 0,
        liveGuestRounds: 0,
        liveWins: 0,
        liveHumanWins: 0,
        liveHybridWins: 0,
        liveRematchRounds: 0,
        liveCleanWins: 0,
        liveTies: 0,
        liveCloseWins: 0,
        bestLiveLobbyStars: 0,
        bestLiveWinStreak: 0,
        maxLiveLobbySize: 0,
        bestLiveUnique: 0,
        bestLiveMargin: 0,
        dailyDaysCompleted: 0,
        bestDailyScore: 0,
        bestDailyWords: 0,
        bestDailyWordLen: 0,
        dailyCleanRounds: 0,
        dailyNoHint50: 0,
        dailyReplayBeats: 0,
        dailyWeekendDays: 0,
        dailyRankSubmits: 0,
        dailyTop10Finishes: 0,
        dailyTop3Finishes: 0,
        dailyFirstPlaces: 0
      }
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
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

  function unlockAndSave(data) {
    const p = data.progress;
    const newlyUnlocked = [];
    DEFS.forEach(def => {
      if (!data.unlocked[def.id] && def.metric(p) >= def.target) {
        data.unlocked[def.id] = Date.now();
        newlyUnlocked.push(def);
      }
    });
    save(data);
    renderDockCount();
    if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("achievements");
    return newlyUnlocked;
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
    if (ctx.isLiveRound) {
      p.liveRounds++;
      if (ctx.isLiveHost) p.liveHostRounds++;
      else p.liveGuestRounds++;
      if (ctx.isLiveRematch) p.liveRematchRounds++;
      p.maxLiveLobbySize = Math.max(p.maxLiveLobbySize, Number(ctx.playerCount) || 0);
      p.bestLiveUnique = Math.max(p.bestLiveUnique, Number(ctx.uniqueCount) || 0);
      p.bestLiveLobbyStars = Math.max(p.bestLiveLobbyStars, Number(ctx.liveLobbyStars) || 0);
      p.bestLiveWinStreak = Math.max(p.bestLiveWinStreak, Number(ctx.liveWinStreak) || 0);
      if (ctx.isLiveTieFirst) p.liveTies++;
      if (ctx.isLiveWin) {
        p.liveWins++;
        if ((Number(ctx.liveHumanCount) || 0) >= 2) p.liveHumanWins++;
        if ((Number(ctx.liveHumanCount) || 0) >= 2 && (Number(ctx.liveBotCount) || 0) >= 1) p.liveHybridWins++;
        if (ctx.wordCount >= 5 && ctx.invalids === 0) p.liveCleanWins++;
        if (ctx.winMargin > 0) p.bestLiveMargin = Math.max(p.bestLiveMargin, ctx.winMargin);
        if (ctx.winMargin >= 1 && ctx.winMargin <= 3) p.liveCloseWins++;
      }
    }
    if (ctx.mode === "survival" && ctx.gridSize >= 6) p.survivalMaxGrid = true;
    if (ctx.dailyStreak) p.bestDailyStreak = Math.max(p.bestDailyStreak, ctx.dailyStreak);
    if (ctx.mode === "daily") {
      p.dailyDaysCompleted = Math.max(p.dailyDaysCompleted, Number(ctx.dailyTotalDays) || 1);
      p.bestDailyScore = Math.max(p.bestDailyScore, Number(ctx.score) || 0);
      p.bestDailyWords = Math.max(p.bestDailyWords, Number(ctx.wordCount) || 0);
      p.bestDailyWordLen = Math.max(p.bestDailyWordLen, Number(ctx.longestLen) || 0);
      if (ctx.wordCount >= 10 && ctx.invalids === 0) p.dailyCleanRounds++;
      if (ctx.score >= 50 && ctx.hints === 0) p.dailyNoHint50++;
      if (ctx.dailyReplayBeat) p.dailyReplayBeats++;
      if (ctx.dailyIsWeekend) p.dailyWeekendDays++;
    }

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

    return unlockAndSave(data);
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

    const filterGroup = document.getElementById("achFilterGroup");
    if (filterGroup) {
      const catLabels = {
        all: "All",
        easy: "🟢 Easy",
        difficult: "🔥 Difficult",
        grindy: "⛏️ Grindy",
        silly: "🤪 Silly",
        live: "👥 Live Play",
        daily: "📅 Daily"
      };
      filterGroup.querySelectorAll("[data-afilter]").forEach(btn => {
        const key = btn.dataset.afilter || "all";
        const pool = key === "all" ? DEFS : DEFS.filter(d => d.cat === key);
        const done = pool.reduce((acc, d) => acc + (data.unlocked[d.id] ? 1 : 0), 0);
        btn.textContent = `${catLabels[key] || key} (${done}/${pool.length})`;
      });
    }

    const list = activeFilter === "all" ? DEFS : DEFS.filter(d => d.cat === activeFilter);
    const sorted = list.slice().sort((a, b) => {
      const au = data.unlocked[a.id] ? 1 : 0;
      const bu = data.unlocked[b.id] ? 1 : 0;
      if (bu !== au) return bu - au;
      if (au) return 0;
      const ap = Math.min(1, defRatio(a, p));
      const bp = Math.min(1, defRatio(b, p));
      return bp - ap;
    });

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
                  <span class="rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${cm.cls}">${cm.label}</span>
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

  function defRatio(def, p) {
    const t = Number(def.target) || 1;
    return Math.max(0, Number(def.metric(p)) || 0) / t;
  }

  function evaluateDailyRank({ rank } = {}) {
    const r = Number(rank) || 0;
    if (r < 1) return [];
    const data = load();
    const p = data.progress;
    p.dailyRankSubmits = Math.max(p.dailyRankSubmits, 1);
    if (r <= 10) p.dailyTop10Finishes = Math.max(p.dailyTop10Finishes, 1);
    if (r <= 3) p.dailyTop3Finishes = Math.max(p.dailyTop3Finishes, 1);
    if (r === 1) p.dailyFirstPlaces = Math.max(p.dailyFirstPlaces, 1);
    return unlockAndSave(data);
  }

  return { load, evaluateRound, evaluateDailyRank, renderDockCount, renderScreen, setFilter };
})();

// =========================================================================
// DAILY RANKING (TOP 10) UI CONTROLLER
// =========================================================================
const DailyLeaderboardUI = (() => {
  let activeDateKey = "";
  let modalWired = false;
  let lastFetchKey = "";
  let scoreboardFetchSeq = 0;
  let lastLobbyTop3Res = null;
  const cache = new Map(); // dateKey -> { ts, res }

  function rankEntries(entries, myUid = "") {
    const list = Array.isArray(entries) ? entries.slice() : [];
    list.sort((a, b) => {
      const scoreDiff = (Number(b.score) || 0) - (Number(a.score) || 0);
      if (scoreDiff !== 0) return scoreDiff;
      const wordDiff = (Number(b.wordCount) || 0) - (Number(a.wordCount) || 0);
      if (wordDiff !== 0) return wordDiff;
      const aMs = (Number(a.createdAtMs) || 0) > 0 ? Number(a.createdAtMs) : Number.MAX_SAFE_INTEGER;
      const bMs = (Number(b.createdAtMs) || 0) > 0 ? Number(b.createdAtMs) : Number.MAX_SAFE_INTEGER;
      if (aMs !== bMs) return aMs - bMs;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    const top = list.slice(0, 100).map((e, idx) => ({ ...e, rank: idx + 1 }));
    const myEntry = myUid ? (top.find((e) => e.uid === myUid) || null) : null;
    return { entries: top, myRank: myEntry ? myEntry.rank : 0, myEntry };
  }

  function buildTop10View(entries, myRank = 0, myUid = "") {
    const list = Array.isArray(entries) ? entries : [];
    const total = list.length;
    const topEntries = list.slice(0, 10);
    let myEntry = null;
    if (myUid) {
      myEntry = list.find((e) => e && e.uid === myUid) || null;
    }
    const rawRank = Math.floor(Number(myRank) || 0);
    if (!myEntry && rawRank >= 1 && rawRank <= total) {
      myEntry = list[rawRank - 1] || null;
    }
    const effRank = rawRank > 0 ? rawRank : (myEntry ? (Math.floor(Number(myEntry.rank) || 0)) : 0);
    const isInTop10 = !!(myEntry && effRank >= 1 && effRank <= 10);
    const pinnedSelf = (myEntry && effRank > 10) ? { ...myEntry, rank: effRank } : null;
    const ptsToTop10 = (pinnedSelf && total >= 10)
      ? Math.max(0, (Number(list[9].score) || 0) - (Number(pinnedSelf.score) || 0))
      : 0;
    return { topEntries, pinnedSelf, ptsToTop10, isInTop10, myRank: effRank, total };
  }

  function renderPinnedSelfHtml(view, myUid = "") {
    if (!view || !view.pinnedSelf) return "";
    const gapLabel = view.ptsToTop10 > 0
      ? `${view.ptsToTop10} pt${view.ptsToTop10 === 1 ? "" : "s"} from Top 10`
      : "Tied pts with #10";
    return `
      <div class="daily-pinned-divider text-[10px] font-extrabold uppercase tracking-wider text-[#ffe600]">
        <span>${gapLabel}</span>
      </div>
      ${renderRowsHtml([view.pinnedSelf], myUid)}
    `;
  }

  function resolveWithProfiles(entries, profilesByUid) {
    const list = Array.isArray(entries) ? entries : [];
    return list.map((e) => {
      const uid = e && typeof e.uid === "string" ? e.uid : "";
      let prof = null;
      if (profilesByUid instanceof Map) {
        prof = uid ? (profilesByUid.get(uid) || null) : null;
      } else if (profilesByUid && typeof profilesByUid === "object" && uid) {
        prof = profilesByUid[uid] || null;
      }
      return {
        ...e,
        name: (prof && prof.name) || "Player",
        avatarId: (prof && prof.avatarId) || "shiba_pup"
      };
    });
  }

  function invalidateCache() {
    cache.clear();
  }

  function getAvatarSvg(avatarId) {
    if (typeof AvatarStore !== "undefined" && typeof AvatarStore.getSvgById === "function") {
      return AvatarStore.getSvgById(avatarId);
    }
    return "🎮";
  }

  function hasCustomName() {
    if (typeof AvatarStore !== "undefined" && typeof AvatarStore.hasCustomName === "function") {
      return AvatarStore.hasCustomName();
    }
    return true;
  }

  function getDateKeyForTab(tab) {
    if (typeof tab === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tab)) {
      return tab;
    }
    if (tab === "yesterday") {
      return DailyStore.getYesterdayDateKey();
    }
    return typeof getTodayDateKey === "function" ? getTodayDateKey() : formatDateKey(new Date());
  }

  function getBrowsableDateKeys() {
    if (typeof DailyStore !== "undefined" && typeof DailyStore.getPast7DateKeys === "function") {
      return DailyStore.getPast7DateKeys();
    }
    return [getDateKeyForTab("today")];
  }

  function getCacheTtlMs(dateKey) {
    const today = getDateKeyForTab("today");
    if (dateKey === today) return 30000;
    if (dateKey === DailyStore.getYesterdayDateKey()) return 60000;
    return 300000;
  }

  function formatModalDateHeading(dateKey) {
    const today = getDateKeyForTab("today");
    const yesterday = DailyStore.getYesterdayDateKey();
    const info = DailyStore.formatDayLong(dateKey);
    if (dateKey === today) return `Today · ${info.shortLabel}`;
    if (dateKey === yesterday) return `Yesterday · ${info.shortLabel}`;
    return info.shortLabel;
  }

  function renderNavBar(dateKey) {
    const keys = getBrowsableDateKeys();
    const idx = keys.indexOf(dateKey);
    const today = getDateKeyForTab("today");
    const labelEl = document.getElementById("dailyLbDateLabel");
    const prevBtn = document.getElementById("btnDailyLbPrev");
    const nextBtn = document.getElementById("btnDailyLbNext");
    const dotsEl = document.getElementById("dailyLbWeekDots");
    if (labelEl) {
      labelEl.textContent = formatModalDateHeading(dateKey);
      labelEl.classList.toggle("is-today", dateKey === today);
    }
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx < 0 || idx >= keys.length - 1;
    if (dotsEl) {
      dotsEl.innerHTML = keys.map((k) => {
        const isActive = k === dateKey;
        const isPlayed = !!DailyStore.getDayRecord(k);
        return `<span class="daily-lb-dot${isPlayed ? " is-played" : ""}${isActive ? " is-active" : ""}"></span>`;
      }).join("");
    }
  }

  function renderRowsHtml(entries, myUid = "") {
    if (!Array.isArray(entries) || !entries.length) return "";
    return entries.map((e, idx) => {
      const rank = Number(e.rank) || (idx + 1);
      const isMe = !!(myUid && e.uid === myUid);
      const displayName = (isMe && typeof AvatarStore !== "undefined" && typeof AvatarStore.getNickname === "function")
        ? AvatarStore.getNickname()
        : (e.name || "Player");
      const displayAvatarId = (isMe && typeof AvatarStore !== "undefined" && typeof AvatarStore.getCurrent === "function")
        ? AvatarStore.getCurrent().id
        : (e.avatarId || "shiba_pup");
      const rankLabel = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
      const rowCls = isMe
        ? "border-[#32f58c] bg-[#32f58c]/15"
        : "border-white/10 bg-[#240544]/90";
      const longestText = e.longest ? ` · ${escapeHtml(String(e.longest).toUpperCase())}` : "";
      return `
        <div ${isMe ? 'data-daily-me="1" ' : ""}class="flex items-center justify-between gap-2 rounded-xl border ${rowCls} px-2.5 py-1.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-8 shrink-0 text-center text-xs sm:text-sm font-black tabular-nums ${rank <= 3 ? "text-base leading-none" : "text-purple-200"}">${rankLabel}</span>
            <span class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-[#2d0854]">${getAvatarSvg(displayAvatarId)}</span>
            <div class="min-w-0">
              <div class="flex items-center gap-1 min-w-0">
                <span class="truncate text-xs sm:text-sm font-black ${isMe ? "text-[#32f58c]" : "text-white"}">${escapeHtml(displayName)}</span>
                ${isMe ? '<span class="shrink-0 rounded bg-[#32f58c] px-1 py-0.5 text-[8px] font-black uppercase text-[#170838]">YOU</span>' : ""}
              </div>
              <div class="truncate text-[10px] font-semibold text-purple-200/80">${Number(e.wordCount) || 0} words${longestText}</div>
            </div>
          </div>
          <div class="shrink-0 text-right">
            <div class="font-display text-base font-black leading-none tabular-nums ${isMe ? "text-[#ffe600]" : "text-white"}">${Number(e.score) || 0}</div>
            <div class="text-[9px] font-bold uppercase text-purple-200/70">pts</div>
          </div>
        </div>
      `;
    }).join("");
  }

  function appendUnlockedBanner(newlyUnlocked) {
    if (!Array.isArray(newlyUnlocked) || !newlyUnlocked.length) return;
    const achBanner = document.getElementById("newAchBanner");
    if (!achBanner) return;
    const extra = newlyUnlocked.map(a => `${a.icon} ${a.title}`).join(" · ");
    const prevSpan = achBanner.querySelector("span > span:first-child");
    const prevText = (!achBanner.classList.contains("hidden") && prevSpan) ? prevSpan.textContent : "";
    const text = prevText
      ? `${prevText} · ${extra}`
      : `🏅 Achievement${newlyUnlocked.length > 1 ? "s" : ""} Unlocked: ${extra}`;
    achBanner.innerHTML = `<span class="flex items-center justify-between gap-2"><span class="min-w-0">${escapeHtml(text)}</span><span class="shrink-0 opacity-80" aria-hidden="true">✕</span></span>`;
    achBanner.classList.remove("hidden");
  }

  function renderLobbyTop3Preview(res) {
    lastLobbyTop3Res = res || null;
    const badge = document.getElementById("dailyLobbyRankBadge");
    const subEl = document.getElementById("dailyLobbyRankSub");
    const top3El = document.getElementById("dailyLobbyTop3");
    if (badge) {
      badge.textContent = (res && res.ok && res.myRank > 0)
        ? `#${res.myRank} →`
        : "Top 10 →";
    }
    const entries = (res && res.ok && Array.isArray(res.entries)) ? res.entries.slice(0, 3) : [];
    if (top3El) {
      top3El.classList.remove("grid-cols-1", "grid-cols-2", "grid-cols-3");
      if (entries.length > 0) {
        top3El.classList.add(entries.length === 1 ? "grid-cols-1" : entries.length === 2 ? "grid-cols-2" : "grid-cols-3");
        const medals = ["🥇", "🥈", "🥉"];
        const myUid = res.myUid || "";
        top3El.innerHTML = entries.map((e, idx) => {
          const isMe = !!(myUid && e && e.uid === myUid);
          const name = (isMe && typeof AvatarStore !== "undefined" && typeof AvatarStore.getNickname === "function")
            ? AvatarStore.getNickname()
            : ((e && e.name) || "Player");
          const score = Number(e && e.score) || 0;
          return `
            <div class="daily-top3-card flex flex-col items-center rounded-xl border text-center min-w-0 ${
              isMe ? "border-[#32f58c] bg-[#32f58c]/15" : "border-white/10 bg-black/25"
            }">
              <span class="text-sm leading-none">${medals[idx] || `#${idx + 1}`}</span>
              <span class="mt-0.5 w-full truncate text-[11px] font-black ${isMe ? "text-[#32f58c]" : "text-white"}">${escapeHtml(name)}</span>
              <span class="text-[10px] font-extrabold tabular-nums text-[#ffe600]">${score} pts</span>
            </div>
          `;
        }).join("");
        top3El.classList.remove("hidden");
        if (subEl) subEl.classList.add("hidden");
      } else {
        top3El.classList.add("grid-cols-3");
        top3El.innerHTML = "";
        top3El.classList.add("hidden");
        if (subEl) subEl.classList.remove("hidden");
      }
    }
  }

  function refreshLobbySelfName() {
    if (lastLobbyTop3Res) {
      renderLobbyTop3Preview(lastLobbyTop3Res);
    }
  }

  function updateLobbyBadgeFromCache(dateKey) {
    const dk = dateKey || getDateKeyForTab("today");
    const cached = cache.get(dk);
    renderLobbyTop3Preview(cached && cached.res ? cached.res : null);
  }

  function toggleSetNameBtn(id, show) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", !show);
  }

  async function ensureTodaySubmitted(dateKey) {
    if (!window.LiveParty || typeof window.LiveParty.submitDailyScore !== "function") return;
    const rec = DailyStore.getDayRecord(dateKey);
    if (!rec || DailyStore.isDateSynced(dateKey)) return;
    const name = (typeof AvatarStore !== "undefined" && AvatarStore.getNickname) ? AvatarStore.getNickname() : "You";
    const avatarId = (typeof AvatarStore !== "undefined" && AvatarStore.getCurrent) ? AvatarStore.getCurrent().id : "shiba_pup";
    const subRes = await window.LiveParty.submitDailyScore({
      dateKey,
      score: Number(rec.firstScore) || 0,
      wordCount: Number(rec.words) || 0,
      longest: String(rec.longest || ""),
      name,
      avatarId
    });
    if (subRes && subRes.ok) {
      DailyStore.markDateSynced(dateKey);
    }
  }

  const inFlightByDate = new Map();
  const past7SyncedKeys = new Set();

  function fetchAndCache(dateKey, { submitFirst = false, forceRefresh = false } = {}) {
    const dk = dateKey || getDateKeyForTab("today");
    const ttlMs = getCacheTtlMs(dk);
    if (!forceRefresh) {
      const cached = cache.get(dk);
      if (cached && (Date.now() - cached.ts) < ttlMs && cached.res && cached.res.ok) {
        return Promise.resolve(cached.res);
      }
      if (inFlightByDate.has(dk)) {
        return inFlightByDate.get(dk);
      }
    }
    const promise = (async () => {
      try {
        if (submitFirst && dk === getDateKeyForTab("today")) {
          await ensureTodaySubmitted(dk);
        }
        const res = await window.LiveParty.fetchDailyLeaderboard(dk, 100);
        if (res && res.ok) {
          cache.set(dk, { ts: Date.now(), res });
          if (res.myRank > 0) {
            DailyStore.setDayRank(dk, res.myRank);
          }
          if (dk === getDateKeyForTab("today")) {
            updateLobbyBadgeFromCache(dk);
          }
        }
        return res;
      } finally {
        if (inFlightByDate.get(dk) === promise) {
          inFlightByDate.delete(dk);
        }
      }
    })();
    inFlightByDate.set(dk, promise);
    return promise;
  }

  function prefetchToday() {
    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") return;
    fetchAndCache(getDateKeyForTab("today"), { submitFirst: true, forceRefresh: false }).catch(() => {});
  }

  const past7InFlight = new Set();

  function syncPast7Ranks() {
    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") return;
    const today = getDateKeyForTab("today");
    const yesterday = DailyStore.getYesterdayDateKey();
    const keys = DailyStore.getPast7DateKeys();
    keys.forEach((k) => {
      if (k === today || past7SyncedKeys.has(k) || past7InFlight.has(k)) return;
      const rec = DailyStore.getDayRecord(k);
      if (!rec) return;
      if (!rec.rank || k === yesterday) {
        past7InFlight.add(k);
        fetchAndCache(k, { submitFirst: false, forceRefresh: false })
          .then((res) => {
            if (res && res.ok) past7SyncedKeys.add(k);
          })
          .catch(() => {})
          .finally(() => {
            past7InFlight.delete(k);
          });
      }
    });
  }

  function renderScoreboardWindow(res) {
    const titleEl = document.getElementById("dailyRankTitle");
    const pillEl = document.getElementById("dailyYourRankPill");
    const listEl = document.getElementById("dailyScoreboardRankList");
    const pinnedEl = document.getElementById("dailyScoreboardPinnedSelf");
    const view = buildTop10View(res && res.entries, res && res.myRank, res && res.myUid);
    const totalCount = (res && Number(res.total)) || view.total;

    if (titleEl) {
      const isReplay = typeof State !== "undefined" && State.config && State.config.mode === "daily" && typeof DailyStore !== "undefined" && !!DailyStore.getDayRecord(State.dailyDateKey) && res && Number(res.myRank) > 0 && Number((DailyStore.getDayRecord(State.dailyDateKey) || {}).firstScore || 0) !== (typeof State.foundWords !== "undefined" ? State.foundWords.reduce((s, w) => s + (w.pts || 0), 0) : 0);
      titleEl.textContent = isReplay ? "🏆 Top 10 (Official 1st Try)" : "🏆 Top 10";
    }
    if (pillEl) {
      pillEl.textContent = totalCount === 0
        ? "Be the 1st!"
        : view.myRank === 1
          ? "👑 #1 Today!"
          : view.myRank > 0
            ? `You: #${view.myRank} / ${totalCount}`
            : `${totalCount} players`;
    }
    if (listEl) {
      listEl.innerHTML = view.topEntries.length
        ? renderRowsHtml(view.topEntries, res && res.myUid)
        : '<div class="py-4 text-center text-xs font-bold text-purple-200/80">No scores posted yet today!</div>';
      listEl.scrollTop = 0;
    }
    if (pinnedEl) {
      const pinnedHtml = renderPinnedSelfHtml(view, res && res.myUid);
      pinnedEl.innerHTML = pinnedHtml;
      pinnedEl.classList.toggle("hidden", !pinnedHtml);
    }
    const myRow = (pinnedEl && !pinnedEl.classList.contains("hidden") && pinnedEl.querySelector('[data-daily-me="1"]'))
      || (listEl && listEl.querySelector('[data-daily-me="1"]'));
    if (myRow) {
      myRow.classList.add("rank-slot-pop");
      if (listEl && listEl.contains(myRow)) {
        requestAnimationFrame(() => {
          try { myRow.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
        });
      }
    }
  }

  async function syncAndLoadForScoreboard(dateKey) {
    const seq = ++scoreboardFetchSeq;
    const dk = dateKey || getDateKeyForTab("today");
    const titleEl = document.getElementById("dailyRankTitle");
    const listEl = document.getElementById("dailyScoreboardRankList");
    const pinnedEl = document.getElementById("dailyScoreboardPinnedSelf");
    const pillEl = document.getElementById("dailyYourRankPill");
    if (titleEl) titleEl.textContent = "🏆 Top 10";
    if (pillEl) pillEl.textContent = "Syncing…";
    if (pinnedEl) { pinnedEl.innerHTML = ""; pinnedEl.classList.add("hidden"); }
    if (listEl) {
      listEl.innerHTML = '<div class="py-4 text-center text-xs font-bold text-purple-200/80">Loading today\'s Top 10…</div>';
    }
    toggleSetNameBtn("btnDailyRankSetName", !hasCustomName());

    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") {
      if (pillEl) pillEl.textContent = "Offline";
      if (listEl) {
        listEl.innerHTML = '<div class="py-4 text-center text-xs font-bold text-purple-200/80">Rankings available when online.</div>';
      }
      return;
    }

    const res = await fetchAndCache(dk, { submitFirst: true, forceRefresh: true });
    if (seq !== scoreboardFetchSeq) return;
    if (typeof State !== "undefined" && (State.screen !== "scoreboard" || State.config.mode !== "daily")) return;
    if (res && res.ok) {
      renderScoreboardWindow(res);
      if (res.myRank > 0) {
        const newly = AchievementsStore.evaluateDailyRank({ dateKey: dk, rank: res.myRank, totalPlayers: res.total });
        appendUnlockedBanner(newly);
      }
    } else {
      if (titleEl) titleEl.textContent = "🏆 Top 10";
      if (pillEl) pillEl.textContent = "Offline";
      if (pinnedEl) { pinnedEl.innerHTML = ""; pinnedEl.classList.add("hidden"); }
      if (listEl) {
        listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">${escapeHtml((res && res.message) || "Rankings unavailable right now.")}</div>`;
      }
    }
  }

  function renderModalResult(summaryEl, listEl, dk, res) {
    const pinnedEl = document.getElementById("dailyLbPinnedSelf");
    const view = buildTop10View(res && res.entries, res && res.myRank, res && res.myUid);
    const totalCount = (res && Number(res.total)) || view.total;
    if (summaryEl) {
      summaryEl.textContent = totalCount === 0
        ? "No official scores recorded"
        : view.myRank === 1
          ? `👑 You ranked #1 of ${totalCount}!`
          : view.myRank > 0
            ? `You ranked #${view.myRank} of ${totalCount}`
            : totalCount <= 10
              ? `${totalCount} player${totalCount === 1 ? "" : "s"} · Official 1st try`
              : `Top 10 of ${totalCount} players · Official 1st try`;
    }
    if (listEl) {
      listEl.innerHTML = view.topEntries.length
        ? renderRowsHtml(view.topEntries, res && res.myUid)
        : '<div class="py-6 text-center text-xs font-bold text-purple-200/80">No scores recorded for this day yet.</div>';
    }
    if (pinnedEl) {
      const pinnedHtml = renderPinnedSelfHtml(view, res && res.myUid);
      pinnedEl.innerHTML = pinnedHtml;
      pinnedEl.classList.toggle("hidden", !pinnedHtml);
    }
  }

  async function loadModalDate(dateOrTab = "today", forceRefresh = false) {
    const keys = getBrowsableDateKeys();
    const today = getDateKeyForTab("today");
    const candidate = getDateKeyForTab(dateOrTab);
    const dk = keys.includes(candidate) ? candidate : today;
    activeDateKey = dk;
    lastFetchKey = dk;
    renderNavBar(dk);

    const summaryEl = document.getElementById("dailyLbSummary");
    const listEl = document.getElementById("dailyLbList");
    const pinnedEl = document.getElementById("dailyLbPinnedSelf");
    toggleSetNameBtn("btnDailyLbSetName", !hasCustomName());

    const ttlMs = getCacheTtlMs(dk);
    const cached = cache.get(dk);
    if (!forceRefresh && cached && Date.now() - cached.ts < ttlMs && cached.res && cached.res.ok) {
      renderModalResult(summaryEl, listEl, dk, cached.res);
      return;
    }

    if (summaryEl) summaryEl.textContent = "Loading Top 10…";
    if (pinnedEl) { pinnedEl.innerHTML = ""; pinnedEl.classList.add("hidden"); }
    if (listEl) {
      listEl.innerHTML = '<div class="py-6 text-center text-xs font-bold text-purple-200/80">Fetching Top 10…</div>';
    }

    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") {
      if (summaryEl) summaryEl.textContent = "Offline";
      if (listEl) {
        listEl.innerHTML = '<div class="py-6 text-center text-xs font-bold text-purple-200/80">Daily Rankings need an internet connection.</div>';
      }
      return;
    }

    const res = await fetchAndCache(dk, { submitFirst: dk === today, forceRefresh });
    if (lastFetchKey !== dk) return;
    if (res && res.ok) {
      if (dk === today && res.myRank > 0) {
        const newly = AchievementsStore.evaluateDailyRank({ dateKey: dk, rank: res.myRank, totalPlayers: res.total });
        appendUnlockedBanner(newly);
      }
      renderModalResult(summaryEl, listEl, dk, res);
    } else {
      if (summaryEl) summaryEl.textContent = "Unavailable";
      if (pinnedEl) { pinnedEl.innerHTML = ""; pinnedEl.classList.add("hidden"); }
      if (listEl) {
        listEl.innerHTML = `<div class="py-6 text-center text-xs font-bold text-purple-200/80">${escapeHtml((res && res.message) || "Could not load Daily Ranking right now.")}</div>`;
      }
    }
  }

  function stepModalDay(delta) {
    const keys = getBrowsableDateKeys();
    const current = activeDateKey || getDateKeyForTab("today");
    const idx = keys.indexOf(current);
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < keys.length) {
      loadModalDate(keys[nextIdx], false);
    }
  }

  function openModal(dateOrTab = "today") {
    const modal = document.getElementById("dailyLeaderboardModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    loadModalDate(dateOrTab, false);
  }

  function closeModal() {
    const modal = document.getElementById("dailyLeaderboardModal");
    if (modal) modal.classList.add("hidden");
  }

  function promptSetNameForRanking() {
    if (typeof AvatarStore === "undefined" || typeof AvatarStore.openModal !== "function") return;
    AvatarStore.openModal({
      requireCustomName: true,
      promptText: "Pick a display name for the Daily Ranking!",
      onComplete: () => {
        toggleSetNameBtn("btnDailyRankSetName", false);
        toggleSetNameBtn("btnDailyLbSetName", false);
        const modal = document.getElementById("dailyLeaderboardModal");
        if (modal && !modal.classList.contains("hidden")) {
          loadModalDate(activeDateKey || "today", true);
        } else if (typeof State !== "undefined" && State.screen === "scoreboard" && State.config.mode === "daily") {
          syncAndLoadForScoreboard(State.dailyDateKey);
        }
      }
    });
  }

  function bindModalEvents() {
    if (modalWired) return;
    modalWired = true;
    bindClick("btnOpenDailyLeaderboard", () => openModal("today"));
    bindClick("btnDailyRankFullModal", () => openModal((typeof State !== "undefined" && State.dailyDateKey) || "today"));
    bindClick("btnCloseDailyLb", closeModal);
    bindClick("btnDailyLbPrev", () => stepModalDay(-1));
    bindClick("btnDailyLbNext", () => stepModalDay(1));
    bindClick("btnDailyLbRefresh", () => loadModalDate(activeDateKey || "today", true));
    bindClick("btnDailyRankSetName", promptSetNameForRanking);
    bindClick("btnDailyLbSetName", promptSetNameForRanking);
    const weekGrid = document.getElementById("dailyWeekHistory");
    if (weekGrid) {
      weekGrid.addEventListener("click", (e) => {
        const btn = e.target && e.target.closest ? e.target.closest("[data-daily-date]") : null;
        if (!btn) return;
        const dk = btn.getAttribute("data-daily-date");
        if (dk) openModal(dk);
      });
    }
    const modal = document.getElementById("dailyLeaderboardModal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      const m = document.getElementById("dailyLeaderboardModal");
      if (!m || m.classList.contains("hidden")) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepModalDay(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepModalDay(1);
      }
    });
  }

  return {
    rankEntries,
    buildTop10View,
    resolveWithProfiles,
    invalidateCache,
    renderRowsHtml,
    renderLobbyTop3Preview,
    refreshLobbySelfName,
    prefetchToday,
    syncPast7Ranks,
    renderScoreboardWindow,
    syncAndLoadForScoreboard,
    openModal,
    loadModalDate,
    stepModalDay,
    getActiveDateKey: () => activeDateKey,
    closeModal,
    bindModalEvents
  };
})();
window.DailyLeaderboardUI = DailyLeaderboardUI;

// =========================================================================
// OFFLINE-FIRST FIRESTORE BACKUP (SAVE-ONLY, ASYNC, BEST-EFFORT)
// =========================================================================
const CloudBackup = (() => {
  const DIRTY_KEY = "poggle_cloud_dirty_v1";
  const HASH_KEY = "poggle_cloud_hash_v1";
  const META_KEY = "poggle_cloud_meta_v1";
  const MAX_PAYLOAD_CHARS = 60000;

  let syncInFlight = null;
  let debounceTimer = null;
  let localStoresReady = false;
  let wiredLifecycle = false;

  function readMeta() {
    try {
      const raw = localStorage.getItem(META_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      return {
        profileUpdatedAt: obj ? (Number(obj.profileUpdatedAt) || 0) : 0,
        prefsUpdatedAt: obj ? (Number(obj.prefsUpdatedAt) || 0) : 0,
        lastSyncAt: obj ? (Number(obj.lastSyncAt) || 0) : 0
      };
    } catch (_) {
      return { profileUpdatedAt: 0, prefsUpdatedAt: 0, lastSyncAt: 0 };
    }
  }

  function writeMeta(meta) {
    try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (_) {}
  }

  function isDirty() {
    try { return localStorage.getItem(DIRTY_KEY) === "1"; } catch (_) { return false; }
  }

  function setDirtyFlag(val) {
    try {
      if (val) localStorage.setItem(DIRTY_KEY, "1");
      else localStorage.removeItem(DIRTY_KEY);
    } catch (_) {}
  }

  function readLastHash() {
    try { return localStorage.getItem(HASH_KEY) || ""; } catch (_) { return ""; }
  }

  function writeLastHash(hash) {
    try {
      if (hash) localStorage.setItem(HASH_KEY, hash);
      else localStorage.removeItem(HASH_KEY);
    } catch (_) {}
  }

  function isGameplayActive() {
    return typeof State !== "undefined" && (State.screen === "game" || !!State.inCountdown);
  }

  function isOnline() {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  }

  function cancelScheduledSync() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function sortDeep(val) {
    if (Array.isArray(val)) return val.map(sortDeep);
    if (val && typeof val === "object") {
      const out = {};
      Object.keys(val).sort().forEach(k => {
        if (val[k] !== undefined) out[k] = sortDeep(val[k]);
      });
      return out;
    }
    return val;
  }

  function canonicalJson(val) {
    try {
      return JSON.stringify(sortDeep(val));
    } catch (_) {
      return "{}";
    }
  }

  function readPersonalBests() {
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("poggle_pb_")) {
          const n = Math.max(0, Math.floor(Number(localStorage.getItem(k)) || 0));
          if (n > 0) out[k] = n;
        }
      }
    } catch (_) {}
    return out;
  }

  function collectLocalPayload() {
    const meta = readMeta();
    const av = typeof AvatarStore !== "undefined" && typeof AvatarStore.getCurrent === "function"
      ? AvatarStore.getCurrent()
      : null;
    const nick = typeof AvatarStore !== "undefined" && typeof AvatarStore.getNickname === "function"
      ? AvatarStore.getNickname()
      : "You";
    const profile = {
      name: String(nick || "You"),
      avatarId: av && av.id ? String(av.id) : "shiba_pup",
      updatedAt: meta.profileUpdatedAt || 0
    };
    const prefs = {
      soundEnabled: typeof AudioEngine !== "undefined" && typeof AudioEngine.isEnabled === "function" ? !!AudioEngine.isEnabled() : true,
      sfxStyle: typeof AudioEngine !== "undefined" && typeof AudioEngine.getSfxStyle === "function" ? String(AudioEngine.getSfxStyle()) : "creamy",
      chimeMode: typeof AudioEngine !== "undefined" && typeof AudioEngine.getChimeMode === "function" ? String(AudioEngine.getChimeMode()) : "chord",
      hapticsEnabled: typeof HapticsEngine !== "undefined" && typeof HapticsEngine.isEnabled === "function" ? !!HapticsEngine.isEnabled() : true,
      voiceEnabled: typeof VoiceoverEngine !== "undefined" && typeof VoiceoverEngine.isEnabled === "function" ? !!VoiceoverEngine.isEnabled() : true,
      themeMode: typeof ThemeEngine !== "undefined" && typeof ThemeEngine.getThemeMode === "function" ? String(ThemeEngine.getThemeMode()) : "auto",
      updatedAt: meta.prefsUpdatedAt || 0
    };
    const lifetime = typeof HistoryStore !== "undefined" && typeof HistoryStore.getLifetimeSnapshot === "function"
      ? HistoryStore.getLifetimeSnapshot()
      : { highScore: null, longestWord: "", longestMeta: "", mostWords: 0, mostWordsMeta: "", mpGames: 0, mpWins: 0, bestSurvivalSec: 0, total: 0 };
    const history = typeof HistoryStore !== "undefined" && typeof HistoryStore.exportEntries === "function"
      ? HistoryStore.exportEntries()
      : [];
    const ach = typeof AchievementsStore !== "undefined" && typeof AchievementsStore.load === "function"
      ? AchievementsStore.load()
      : { unlocked: {}, progress: {} };
    const dailyMeta = typeof DailyStore !== "undefined" && typeof DailyStore.exportData === "function"
      ? DailyStore.exportData()
      : { streak: 0, bestStreak: 0, lastDate: "", days: {}, syncedDates: {} };
    return {
      profile,
      prefs,
      lifetime,
      history,
      achievements: {
        unlocked: ach.unlocked && typeof ach.unlocked === "object" ? { ...ach.unlocked } : {},
        progress: ach.progress && typeof ach.progress === "object" ? { ...ach.progress } : {}
      },
      dailyMeta,
      personalBests: readPersonalBests()
    };
  }

  function hasMeaningfulData(payload) {
    if (!payload || typeof payload !== "object") return false;
    const lt = payload.lifetime || {};
    const hist = Array.isArray(payload.history) ? payload.history : [];
    const ach = (payload.achievements && payload.achievements.unlocked) || {};
    const days = (payload.dailyMeta && payload.dailyMeta.days) || {};
    const pbs = payload.personalBests || {};
    const prof = payload.profile || {};
    const prefs = payload.prefs || {};
    return (
      (Number(lt.total) || 0) > 0 ||
      hist.length > 0 ||
      Object.keys(ach).length > 0 ||
      Object.keys(days).length > 0 ||
      Object.keys(pbs).length > 0 ||
      (typeof prof.name === "string" && prof.name.trim() !== "" && prof.name.trim().toLowerCase() !== "you") ||
      (Number(prof.updatedAt) || 0) > 0 ||
      (Number(prefs.updatedAt) || 0) > 0
    );
  }

  function serializePayloadBounded(payload) {
    let working = payload;
    let json = canonicalJson(working);
    if (json.length <= MAX_PAYLOAD_CHARS) return json;
    const hist = Array.isArray(payload.history) ? payload.history.slice() : [];
    while (hist.length > 0 && json.length > MAX_PAYLOAD_CHARS) {
      hist.pop();
      working = { ...payload, history: hist };
      json = canonicalJson(working);
    }
    return json;
  }

  function buildSummary(payload) {
    const prof = payload.profile || {};
    const lt = payload.lifetime || {};
    const unl = (payload.achievements && payload.achievements.unlocked) || {};
    const days = (payload.dailyMeta && payload.dailyMeta.days) || {};
    const hs = lt.highScore && typeof lt.highScore === "object" ? Number(lt.highScore.score) || 0 : 0;
    return {
      name: String(prof.name || "You"),
      avatarId: String(prof.avatarId || "shiba_pup"),
      roundsPlayed: Math.max(0, Math.floor(Number(lt.total) || 0)),
      achievementsUnlocked: Object.keys(unl).length,
      dailyDays: Object.keys(days).length,
      highScore: Math.max(0, Math.min(99999, Math.floor(hs)))
    };
  }

  function scheduleSync(delayMs = 2500) {
    cancelScheduledSync();
    if (isGameplayActive() || !isOnline()) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (isGameplayActive() || !isOnline()) return;
      syncNow().catch(() => {});
    }, Math.max(0, Number(delayMs) || 0));
  }

  function markDirty(kind = "") {
    if (kind === "profile" || kind === "prefs") {
      const meta = readMeta();
      const now = Date.now();
      if (kind === "profile") meta.profileUpdatedAt = now;
      if (kind === "prefs") meta.prefsUpdatedAt = now;
      writeMeta(meta);
    }
    setDirtyFlag(true);
    if (isGameplayActive()) return;
    scheduleSync(3000);
  }

  async function runSync() {
    if (isGameplayActive() || !isOnline()) return { ok: false, skipped: true };
    if (!window.LiveParty || typeof window.LiveParty.saveCloudBackup !== "function") {
      return { ok: false, skipped: true };
    }

    const local = collectLocalPayload();
    if (!hasMeaningfulData(local)) {
      setDirtyFlag(false);
      return { ok: true, skipped: true, wrote: false };
    }

    const payloadJson = serializePayloadBounded(local);
    if (readLastHash() === payloadJson) {
      setDirtyFlag(false);
      return { ok: true, wrote: false };
    }

    if (isGameplayActive()) return { ok: false, skipped: true };

    const writeRes = await window.LiveParty.saveCloudBackup({
      clientUpdatedAtMs: Date.now(),
      payloadJson,
      summary: buildSummary(local)
    });

    if (writeRes && writeRes.ok) {
      writeLastHash(payloadJson);
      setDirtyFlag(false);
      const meta = readMeta();
      meta.lastSyncAt = Date.now();
      writeMeta(meta);
      return { ok: true, wrote: true };
    }
    return { ok: false };
  }

  function syncNow() {
    if (syncInFlight) return syncInFlight;
    syncInFlight = runSync()
      .catch(() => ({ ok: false }))
      .finally(() => { syncInFlight = null; });
    return syncInFlight;
  }

  function needsBackupCheck() {
    return isDirty() || !readLastHash();
  }

  function wireLifecycle() {
    if (wiredLifecycle) return;
    wiredLifecycle = true;
    window.addEventListener("online", () => {
      if (!isGameplayActive() && needsBackupCheck()) scheduleSync(1200);
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !isGameplayActive() && needsBackupCheck()) {
        scheduleSync(1500);
      }
    });
    window.addEventListener("poggle:liveparty-ready", () => {
      if (localStoresReady && !isGameplayActive() && needsBackupCheck()) {
        scheduleSync(1500);
      }
    });
  }

  function onLocalStoresReady() {
    localStoresReady = true;
    wireLifecycle();
    if (!isGameplayActive()) scheduleSync(2500);
  }

  function onAuthReady() {
    if (localStoresReady && !isGameplayActive() && needsBackupCheck()) {
      scheduleSync(800);
    }
  }

  function onScreenChange(screenName) {
    if (screenName === "game") {
      cancelScheduledSync();
      return;
    }
    if (localStoresReady && needsBackupCheck()) {
      scheduleSync(2500);
    }
  }

  return {
    markDirty,
    isDirty,
    scheduleSync,
    syncNow,
    onLocalStoresReady,
    onAuthReady,
    onScreenChange,
    collectLocalPayload,
    canonicalJson,
    hasMeaningfulData
  };
})();
window.CloudBackup = CloudBackup;
