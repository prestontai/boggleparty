// Live Party Rooms client module (Firestore + Google Sign-In)
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  onSnapshot,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write"
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const VALID_CODE_RX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const VALID_WORD_RX = /^[a-z]{3,24}$/;
const MAX_PLAYERS = 8;
const MAX_BOTS = 3;
const MAX_CLOCK_SYNC_RTT_MS = 8000;
const MAX_CLOCK_OFFSET_MS = 24 * 60 * 60 * 1000;
const FALLBACK_BASE_URL = "https://prestontai.github.io/boggleparty/";

const state = {
  ready: false,
  initError: null,
  user: null, // { uid, displayName, isAnonymous }
  roomCode: "",
  room: null,
  players: [], // sorted player docs filtered to active memberIds, merged with sealed submissions
  clockOffsetMs: 0, // serverNow - Date.now()
  lastError: ""
};

let app = null;
let auth = null;
let db = null;
let unsubRoom = null;
let unsubPlayers = null;
let unsubSubmissions = null;
let submissionsRoomCode = "";
let submissionsBoardNum = -1;
let rawPlayers = [];
let rawSubmissions = [];
const cleanedOrphans = new Set();
const seenMemberIds = new Set();
let clockSyncReq = null; // { startedAtMs, prevUpdatedMs }
let pendingReset = null; // { roundNum, promise }
let lastScorePushAt = 0;
let pendingScoreTimer = null;
let pendingScorePayload = null;
const listeners = new Set();

function emit() {
  const snap = getState();
  listeners.forEach((fn) => {
    try { fn(snap); } catch (_) {}
  });
}

function getState() {
  return {
    ready: state.ready,
    initError: state.initError,
    user: state.user ? { ...state.user } : null,
    roomCode: state.roomCode,
    room: state.room ? { ...state.room, memberIds: (state.room.memberIds || []).slice() } : null,
    players: state.players.map((p) => ({
      ...p,
      words: Array.isArray(p.words) ? p.words.slice() : [],
      wordsCsv: typeof p.wordsCsv === "string" ? p.wordsCsv : "",
      hasSubmissionDoc: !!p.hasSubmissionDoc
    })),
    clockOffsetMs: state.clockOffsetMs,
    lastError: state.lastError,
    isHost: !!(state.user && state.room && state.room.hostUid === state.user.uid)
  };
}

function logFirestoreError(error, operationType, path) {
  const u = auth ? auth.currentUser : null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    userId: u ? u.uid : null
  };
  console.error("LiveParty Error:", JSON.stringify(errInfo));
  return errInfo.error;
}

function handleFirestoreError(error, operationType, path) {
  const msg = logFirestoreError(error, operationType, path);
  throw new Error(msg);
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeName(name) {
  const ascii = String(name || "You")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^ !#$%()*+,./0-9:;=?@_a-zA-Z{|}~-]/g, "")
    .trim()
    .slice(0, 10);
  return ascii || "You";
}

function sanitizeAvatarId(id) {
  const cleaned = String(id || "shiba_pup").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return cleaned || "shiba_pup";
}

function parseWordsCsv(csv) {
  if (typeof csv !== "string" || !csv) return [];
  const seen = new Set();
  const out = [];
  const parts = csv.split(",");
  for (let i = 0; i < parts.length && out.length < 400; i++) {
    const w = parts[i].toLowerCase().trim();
    if (VALID_WORD_RX.test(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}

function encodeWordsCsv(words, minLen = 3) {
  const minL = [3, 4, 5].includes(Number(minLen)) ? Number(minLen) : 3;
  const seen = new Set();
  const out = [];
  const arr = Array.isArray(words) ? words : [];
  for (let i = 0; i < arr.length && out.length < 400; i++) {
    const w = String(arr[i] || "").toLowerCase().trim();
    if (w.length >= minL && VALID_WORD_RX.test(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  let csv = out.join(",");
  while (csv.length > 10000 && out.length > 0) {
    out.pop();
    csv = out.join(",");
  }
  return { csv, count: out.length };
}

function isLocalSubmitWindowClosed(room) {
  if (!room || room.status === "lobby") return true;
  const nowMs = getServerNowMs();
  const startMs = (room.roundStartAt && typeof room.roundStartAt.toMillis === "function")
    ? room.roundStartAt.toMillis()
    : 0;
  const finMs = (room.finishedAt && typeof room.finishedAt.toMillis === "function")
    ? room.finishedAt.toMillis()
    : 0;
  const timerSec = Number(room.timerSec) || 90;
  const maxRoundMs = startMs > 0 ? startMs + (timerSec + 25) * 1000 + 1000 : 0;
  if (room.status === "finished") {
    const maxFinMs = finMs > 0 ? finMs + 15000 + 1000 : 0;
    return (maxFinMs > 0 && nowMs > maxFinMs) || (maxRoundMs > 0 && nowMs > maxRoundMs);
  }
  if (room.status === "playing") {
    return maxRoundMs > 0 && nowMs > maxRoundMs;
  }
  return false;
}

function getSubmitWindowRemainingMs(room) {
  if (!room || room.status === "lobby") return 0;
  const nowMs = getServerNowMs();
  const startMs = (room.roundStartAt && typeof room.roundStartAt.toMillis === "function")
    ? room.roundStartAt.toMillis()
    : 0;
  const finMs = (room.finishedAt && typeof room.finishedAt.toMillis === "function")
    ? room.finishedAt.toMillis()
    : 0;
  const timerSec = Number(room.timerSec) || 90;
  const maxRoundMs = startMs > 0 ? startMs + (timerSec + 25) * 1000 : 0;
  let cutoffMs = maxRoundMs;
  if (room.status === "finished" && finMs > 0) {
    const maxFinMs = finMs + 15000;
    cutoffMs = maxRoundMs > 0 ? Math.min(maxRoundMs, maxFinMs) : maxFinMs;
  }
  return cutoffMs > 0 ? Math.max(0, cutoffMs - nowMs) : 0;
}

function beginSelfClockSync() {
  const myUid = auth && auth.currentUser ? auth.currentUser.uid : "";
  const myDoc = myUid ? rawPlayers.find((p) => p && p.uid === myUid) : null;
  const prevUpdatedMs = (myDoc && myDoc.updatedAt && typeof myDoc.updatedAt.toMillis === "function")
    ? myDoc.updatedAt.toMillis()
    : 0;
  clockSyncReq = { startedAtMs: Date.now(), prevUpdatedMs };
}

function rebuildActivePlayers() {
  const memberSet = state.room && Array.isArray(state.room.memberIds)
    ? new Set(state.room.memberIds)
    : null;
  const curBoard = state.room ? (Number(state.room.boardNum) || 0) : 0;
  const subMap = new Map();
  for (let i = 0; i < rawSubmissions.length; i++) {
    const s = rawSubmissions[i];
    if (s && typeof s.uid === "string" && curBoard >= 1 && Number(s.boardNum) === curBoard) {
      subMap.set(s.uid, s);
    }
  }
  const filtered = (memberSet
    ? rawPlayers.filter((p) => p && typeof p.uid === "string" && memberSet.has(p.uid))
    : rawPlayers.slice()
  ).map((p) => {
    const sub = subMap.get(p.uid);
    const hasSubmissionDoc = !!sub;
    return {
      ...p,
      wordsCsv: hasSubmissionDoc ? (sub.wordsCsv || "") : "",
      words: hasSubmissionDoc ? parseWordsCsv(sub.wordsCsv) : [],
      hasSubmissionDoc
    };
  });
  filtered.sort((a, b) => {
    if (state.room && a.uid === state.room.hostUid) return -1;
    if (state.room && b.uid === state.room.hostUid) return 1;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  state.players = filtered;
}

function generateRoomCode(len = 6) {
  let out = "";
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint8Array(len);
    crypto.getRandomValues(buf);
    for (let i = 0; i < len; i++) out += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
    return out;
  }
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return out;
}

function randomHex(len = 8) {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(buf);
    return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, len);
  }
  return Math.random().toString(16).slice(2, 2 + len).padEnd(len, "0");
}

function parseRoomInput(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (text.includes("room=")) {
    let search = "";
    try {
      if (/^https?:\/\//i.test(text)) {
        search = new URL(text).search;
      } else {
        const qIdx = text.indexOf("?");
        search = qIdx >= 0 ? text.slice(qIdx) : ("?" + text.slice(text.indexOf("room=")));
      }
    } catch (_) {
      search = "?" + text.slice(text.indexOf("room="));
    }
    const params = new URLSearchParams(search);
    const code = String(params.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return VALID_CODE_RX.test(code) ? code : null;
  }
  const bare = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return VALID_CODE_RX.test(bare) ? bare : null;
}

function getBaseShareUrl() {
  try {
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      return window.location.origin + window.location.pathname;
    }
  } catch (_) {}
  return FALLBACK_BASE_URL;
}

function getShareUrl() {
  if (!state.roomCode) return getBaseShareUrl();
  const params = new URLSearchParams();
  params.set("room", state.roomCode);
  return `${getBaseShareUrl()}?${params.toString()}`;
}

function getServerNowMs() {
  return Date.now() + state.clockOffsetMs;
}

function detachSubmissionsListener() {
  if (unsubSubmissions) {
    try { unsubSubmissions(); } catch (_) {}
    unsubSubmissions = null;
  }
  submissionsRoomCode = "";
  submissionsBoardNum = -1;
  rawSubmissions = [];
}

function attachSubmissionsListener(roomCode) {
  if (!auth || !auth.currentUser || !state.room || state.room.roomCode !== roomCode) return;
  const curBoard = Number(state.room.boardNum) || 0;
  if (curBoard < 1) return;
  if (unsubSubmissions && submissionsRoomCode === roomCode && submissionsBoardNum === curBoard) return;
  detachSubmissionsListener();
  submissionsRoomCode = roomCode;
  submissionsBoardNum = curBoard;
  const subsCol = collection(db, "rooms", roomCode, "submissions");
  unsubSubmissions = onSnapshot(
    subsCol,
    (snap) => {
      if (state.roomCode !== roomCode) return;
      const list = [];
      snap.forEach((d) => {
        const sd = d.data() || {};
        list.push({ ...sd, uid: sd.uid || d.id });
      });
      rawSubmissions = list;
      rebuildActivePlayers();
      emit();
    },
    (err) => {
      if (err && err.code === "permission-denied") {
        detachSubmissionsListener();
        return;
      }
      logFirestoreError(err, OperationType.LIST, `rooms/${roomCode}/submissions`);
    }
  );
}

function maybeAttachSubmissions(roomCode) {
  if (!auth || !auth.currentUser || !state.room || state.room.roomCode !== roomCode) return;
  const curBoard = Number(state.room.boardNum) || 0;
  if (curBoard < 1 || state.room.status === "lobby") {
    if (unsubSubmissions) detachSubmissionsListener();
    return;
  }
  if (submissionsBoardNum !== -1 && submissionsBoardNum !== curBoard) {
    detachSubmissionsListener();
  }
  const myUid = auth.currentUser.uid;
  const myDoc = rawPlayers.find((p) => p && p.uid === myUid);
  const iSubmitted = !!(myDoc && Number(myDoc.submittedRound) === curBoard);
  if (iSubmitted || isLocalSubmitWindowClosed(state.room)) {
    attachSubmissionsListener(roomCode);
  }
}

function detachRoomListeners(preserveClockSync = false) {
  if (pendingScoreTimer) {
    clearTimeout(pendingScoreTimer);
    pendingScoreTimer = null;
  }
  pendingScorePayload = null;
  pendingReset = null;
  if (!preserveClockSync) clockSyncReq = null;
  if (unsubRoom) {
    try { unsubRoom(); } catch (_) {}
    unsubRoom = null;
  }
  if (unsubPlayers) {
    try { unsubPlayers(); } catch (_) {}
    unsubPlayers = null;
  }
  detachSubmissionsListener();
  rawPlayers = [];
  cleanedOrphans.clear();
  seenMemberIds.clear();
}

function attachRoomListeners(roomCode, { preserveClockSync = false } = {}) {
  detachRoomListeners(preserveClockSync);
  if (!auth || !auth.currentUser) return;

  const roomRef = doc(db, "rooms", roomCode);
  const playersCol = collection(db, "rooms", roomCode, "players");

  unsubRoom = onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        detachRoomListeners();
        state.roomCode = "";
        state.room = null;
        state.players = [];
        state.lastError = "Room was closed.";
        emit();
        return;
      }
      const data = snap.data();
      if (auth.currentUser && Array.isArray(data.memberIds) && !data.memberIds.includes(auth.currentUser.uid)) {
        detachRoomListeners();
        state.roomCode = "";
        state.room = null;
        state.players = [];
        emit();
        return;
      }
      state.roomCode = roomCode;
      state.room = data;
      state.lastError = "";

      if (Array.isArray(data.memberIds)) {
        const memberSet = new Set(data.memberIds);
        data.memberIds.forEach((m) => { if (typeof m === "string" && m) seenMemberIds.add(m); });
        if (auth.currentUser && data.hostUid === auth.currentUser.uid && data.status === "lobby") {
          seenMemberIds.forEach((pid) => {
            if (!memberSet.has(pid) && !cleanedOrphans.has(pid)) {
              cleanedOrphans.add(pid);
              deleteDoc(doc(db, "rooms", roomCode, "players", pid)).catch(() => {
                cleanedOrphans.delete(pid);
              });
              deleteDoc(doc(db, "rooms", roomCode, "submissions", pid)).catch(() => {});
            }
          });
        }
      }

      maybeAttachSubmissions(roomCode);
      rebuildActivePlayers();
      emit();
    },
    (err) => {
      const msg = logFirestoreError(err, OperationType.GET, `rooms/${roomCode}`);
      detachRoomListeners();
      state.roomCode = "";
      state.room = null;
      state.players = [];
      state.lastError = msg || "Lost connection to room.";
      emit();
    }
  );

  unsubPlayers = onSnapshot(
    playersCol,
    (snap) => {
      const list = [];
      const myUid = auth && auth.currentUser ? auth.currentUser.uid : "";
      const isHostNow = !!(
        state.room
        && state.room.roomCode === roomCode
        && myUid
        && state.room.hostUid === myUid
        && Array.isArray(state.room.memberIds)
      );
      const memberSet = isHostNow ? new Set(state.room.memberIds) : null;
      const inLobby = !!(state.room && state.room.status === "lobby");
      const nowMs = getServerNowMs();

      snap.forEach((d) => {
        const pd = d.data() || {};
        list.push(pd);
        const pid = typeof pd.uid === "string" && pd.uid ? pd.uid : d.id;
        if (pid) seenMemberIds.add(pid);

        // Calibrate clockOffsetMs strictly from a fresh server-confirmed write made by this client
        if (
          clockSyncReq
          && d.id === myUid
          && !snap.metadata.hasPendingWrites
          && !snap.metadata.fromCache
          && pd.updatedAt
          && typeof pd.updatedAt.toMillis === "function"
        ) {
          const updatedMs = pd.updatedAt.toMillis();
          const rttMs = Date.now() - clockSyncReq.startedAtMs;
          if (updatedMs > 0 && updatedMs !== clockSyncReq.prevUpdatedMs) {
            if (rttMs >= 0 && rttMs <= MAX_CLOCK_SYNC_RTT_MS) {
              const sampleOffset = updatedMs - (clockSyncReq.startedAtMs + Math.round(rttMs / 2));
              if (Number.isFinite(sampleOffset) && Math.abs(sampleOffset) <= MAX_CLOCK_OFFSET_MS) {
                state.clockOffsetMs = sampleOffset;
              }
            }
            clockSyncReq = null;
          }
        }

        if (isHostNow) {
          const updatedMs = (pd.updatedAt && typeof pd.updatedAt.toMillis === "function")
            ? pd.updatedAt.toMillis()
            : 0;
          if (pid && !memberSet.has(pid) && !cleanedOrphans.has(pid) && (updatedMs === 0 || nowMs - updatedMs > 10000)) {
            cleanedOrphans.add(pid);
            deleteDoc(doc(db, "rooms", roomCode, "players", pid)).catch(() => {
              cleanedOrphans.delete(pid);
            });
            if (inLobby) {
              deleteDoc(doc(db, "rooms", roomCode, "submissions", pid)).catch(() => {});
            }
          }
        }
      });
      rawPlayers = list;
      maybeAttachSubmissions(roomCode);
      rebuildActivePlayers();
      emit();
    },
    (err) => {
      // Ignore expected permission denial right after leaving/removal
      if (err && err.code === "permission-denied" && !state.roomCode) return;
      logFirestoreError(err, OperationType.LIST, `rooms/${roomCode}/players`);
    }
  );
}

async function signInWithGoogle() {
  if (!auth) return { ok: false, message: "Multiplayer is still loading. Please try again." };

  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === "127.0.0.1") {
    standaloneUrl.hostname = "localhost";
    window.location.replace(standaloneUrl.toString());
    return { ok: false, redirecting: true, message: "Opening localhost for sign-in…" };
  }

  const inIframe = (() => {
    try { return window.self !== window.top; } catch (_) { return true; }
  })();
  if (inIframe) {
    return {
      ok: false,
      needsBrowserOpen: true,
      standaloneUrl: standaloneUrl.toString(),
      message: "Sign-in popups are blocked inside embedded previews."
    };
  }

  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    state.lastError = "";
    emit();
    return { ok: true };
  } catch (err) {
    const code = err && err.code ? err.code : "";
    if (
      code === "auth/popup-blocked" ||
      code === "auth/popup-closed-by-user" ||
      code === "auth/cancelled-popup-request" ||
      code === "auth/unauthorized-domain"
    ) {
      const msg = code === "auth/unauthorized-domain"
        ? "This domain is not authorized for Google Sign-In yet."
        : "Sign-in popup was closed or blocked. Try again or open in a standalone browser tab.";
      return {
        ok: false,
        needsBrowserOpen: true,
        standaloneUrl: standaloneUrl.toString(),
        message: msg
      };
    }
    if (code === "auth/operation-not-allowed") {
      return {
        ok: false,
        message: "Google Sign-In is not enabled yet for this project."
      };
    }
    return { ok: false, message: (err && err.message) ? err.message : "Sign-in failed." };
  }
}

async function signOut() {
  if (state.roomCode) {
    try { await leaveRoom(); } catch (_) {}
  }
  detachRoomListeners();
  if (auth) await fbSignOut(auth);
  state.user = null;
  state.roomCode = "";
  state.room = null;
  state.players = [];
  emit();
}

async function createRoom(opts = {}) {
  if (!auth || !auth.currentUser) {
    return { ok: false, message: "Please sign in first." };
  }
  if (state.roomCode) {
    try { await leaveRoom(); } catch (_) {}
  }

  const uid = auth.currentUser.uid;
  const gridSize = [4, 5, 6].includes(Number(opts.gridSize)) ? Number(opts.gridSize) : 4;
  const minLen = [3, 4, 5].includes(Number(opts.minLen)) ? Number(opts.minLen) : 3;
  const timerSec = [30, 60, 90, 120, 180].includes(Number(opts.timerSec)) ? Number(opts.timerSec) : 90;
  const botCount = clampInt(opts.botCount, 0, MAX_BOTS, 0);
  const botSkill = ["casual", "sharp", "pro"].includes(opts.botSkill) ? opts.botSkill : "sharp";
  const name = sanitizeName(opts.name);
  const avatarId = sanitizeAvatarId(opts.avatarId);

  let code = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateRoomCode(6);
    const ref = doc(db, "rooms", candidate);
    try {
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        code = candidate;
        break;
      }
    } catch (err) {
      if (err && err.code === "permission-denied") {
        // Room already exists and is currently playing/finished (non-member get denied)
        continue;
      }
      handleFirestoreError(err, OperationType.GET, `rooms/${candidate}`);
    }
  }
  if (!code) return { ok: false, message: "Could not allocate a room code. Please retry." };

  const roomRef = doc(db, "rooms", code);
  const roomDoc = {
    roomCode: code,
    hostUid: uid,
    memberIds: [uid],
    status: "lobby",
    boardNum: 0,
    roundSeed: "",
    roundStartAt: Timestamp.fromMillis(0),
    finishedAt: Timestamp.fromMillis(0),
    gridSize,
    minLen,
    timerSec,
    botCount,
    botSkill,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(roomRef, roomDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${code}`);
  }

  const playerRef = doc(db, "rooms", code, "players", uid);
  const playerDoc = {
    uid,
    name,
    avatarId,
    roundNum: 0,
    liveScore: 0,
    liveWordCount: 0,
    submittedRound: 0,
    updatedAt: serverTimestamp()
  };

  beginSelfClockSync();
  try {
    await setDoc(playerRef, playerDoc);
  } catch (err) {
    clockSyncReq = null;
    try { await deleteDoc(roomRef); } catch (_) {}
    handleFirestoreError(err, OperationType.CREATE, `rooms/${code}/players/${uid}`);
  }

  state.roomCode = code;
  state.room = { ...roomDoc, createdAt: Timestamp.now(), updatedAt: Timestamp.now() };
  rawPlayers = [{ ...playerDoc, updatedAt: Timestamp.now() }];
  rebuildActivePlayers();
  attachRoomListeners(code, { preserveClockSync: true });
  emit();
  return { ok: true, roomCode: code };
}

async function joinRoom(rawCodeOrUrl, profile = {}) {
  if (!auth || !auth.currentUser) {
    return { ok: false, message: "Please sign in first." };
  }
  const code = parseRoomInput(rawCodeOrUrl);
  if (!code) {
    return { ok: false, message: "Enter a valid 6-character room code or invite link." };
  }

  if (state.roomCode && state.roomCode !== code) {
    try { await leaveRoom(); } catch (_) {}
  }

  const uid = auth.currentUser.uid;
  const roomRef = doc(db, "rooms", code);
  let joinOutcome;
  try {
    joinOutcome = await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        return { ok: false, message: `Room ${code} was not found.` };
      }
      const data = snap.data();
      const members = Array.isArray(data.memberIds) ? data.memberIds : [];
      const alreadyMember = members.includes(uid);
      const botCount = clampInt(data.botCount, 0, MAX_BOTS, 0);

      if (!alreadyMember) {
        if (data.status !== "lobby") {
          return { ok: false, message: `Room ${code} is currently mid-round. Ask the host to return to Lobby first.` };
        }
        if (members.length + botCount >= MAX_PLAYERS) {
          return { ok: false, message: `Room ${code} is full (${members.length} players + ${botCount} bots = ${MAX_PLAYERS} max).` };
        }
        const nextMembers = members.concat([uid]);
        tx.update(roomRef, {
          memberIds: nextMembers,
          updatedAt: serverTimestamp()
        });
        return { ok: true, alreadyMember: false, room: { ...data, memberIds: nextMembers } };
      }
      return { ok: true, alreadyMember: true, room: data };
    });
  } catch (err) {
    if (err && err.code === "permission-denied") {
      return { ok: false, message: `Room ${code} is currently mid-round. Ask the host to return to Lobby first.` };
    }
    return { ok: false, message: logFirestoreError(err, OperationType.UPDATE, `rooms/${code}`) };
  }

  if (!joinOutcome || !joinOutcome.ok) {
    return joinOutcome || { ok: false, message: `Could not join room ${code}.` };
  }

  const playerRef = doc(db, "rooms", code, "players", uid);
  const playerDoc = {
    uid,
    name: sanitizeName(profile.name),
    avatarId: sanitizeAvatarId(profile.avatarId),
    roundNum: 0,
    liveScore: 0,
    liveWordCount: 0,
    submittedRound: 0,
    updatedAt: serverTimestamp()
  };
  try {
    // Always inspect existing doc so a stale orphan doc (e.g. submittedRound == boardNum) never fails update rules
    const existingPlayer = await getDoc(playerRef);
    beginSelfClockSync();
    if (existingPlayer.exists()) {
      await updateDoc(playerRef, {
        name: playerDoc.name,
        avatarId: playerDoc.avatarId,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(playerRef, playerDoc);
    }
  } catch (err) {
    clockSyncReq = null;
    // Roll back membership if player doc creation fails for a new joiner
    if (!joinOutcome.alreadyMember) {
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;
          const fresh = snap.data();
          const remaining = (Array.isArray(fresh.memberIds) ? fresh.memberIds : []).filter((m) => m !== uid);
          if (remaining.length === 0) {
            tx.delete(roomRef);
          } else if (fresh.hostUid === uid) {
            tx.update(roomRef, { hostUid: remaining[0], memberIds: remaining, updatedAt: serverTimestamp() });
          } else {
            tx.update(roomRef, { memberIds: remaining, updatedAt: serverTimestamp() });
          }
        });
      } catch (_) {}
    }
    return { ok: false, message: logFirestoreError(err, OperationType.WRITE, `rooms/${code}/players/${uid}`) };
  }

  state.roomCode = code;
  state.room = joinOutcome.room;
  attachRoomListeners(code, { preserveClockSync: true });
  emit();
  return { ok: true, roomCode: code };
}

async function leaveRoom() {
  const code = state.roomCode;
  const uid = auth && auth.currentUser ? auth.currentUser.uid : "";
  const prevRoom = state.room;
  const prevRawPlayers = rawPlayers.slice();
  const prevSeen = Array.from(seenMemberIds);
  detachRoomListeners();
  state.roomCode = "";
  state.room = null;
  state.players = [];
  emit();

  if (!code || !uid) return;

  // If sole host is closing the room, clear any known non-member orphan docs before deleting the room
  if (
    prevRoom
    && prevRoom.hostUid === uid
    && Array.isArray(prevRoom.memberIds)
    && prevRoom.memberIds.length === 1
    && prevRoom.memberIds[0] === uid
  ) {
    const memberSet = new Set(prevRoom.memberIds);
    const candidateOrphans = new Set(prevSeen);
    for (let i = 0; i < prevRawPlayers.length; i++) {
      const pid = prevRawPlayers[i] && typeof prevRawPlayers[i].uid === "string" ? prevRawPlayers[i].uid : "";
      if (pid) candidateOrphans.add(pid);
    }
    for (const pid of candidateOrphans) {
      if (pid && !memberSet.has(pid)) {
        try { await deleteDoc(doc(db, "rooms", code, "players", pid)); } catch (_) {}
        try { await deleteDoc(doc(db, "rooms", code, "submissions", pid)); } catch (_) {}
      }
    }
  }

  const roomRef = doc(db, "rooms", code);
  const playerRef = doc(db, "rooms", code, "players", uid);
  const subRef = doc(db, "rooms", code, "submissions", uid);
  try {
    const leaveOutcome = await runTransaction(db, async (tx) => {
      const freshSnap = await tx.get(roomRef);
      if (!freshSnap.exists()) return "gone";
      const fresh = freshSnap.data();
      const members = Array.isArray(fresh.memberIds) ? fresh.memberIds : [];
      if (!members.includes(uid)) return "not_member";
      const remaining = members.filter((m) => m !== uid);
      if (remaining.length === 0) {
        tx.delete(playerRef);
        tx.delete(subRef);
        tx.delete(roomRef);
        return "deleted_room";
      }
      if (fresh.hostUid === uid) {
        tx.update(roomRef, {
          hostUid: remaining[0],
          memberIds: remaining,
          updatedAt: serverTimestamp()
        });
      } else {
        tx.update(roomRef, {
          memberIds: remaining,
          updatedAt: serverTimestamp()
        });
      }
      return "left";
    });

    if (leaveOutcome === "left" || leaveOutcome === "gone" || leaveOutcome === "not_member") {
      try { await deleteDoc(playerRef); } catch (_) {}
      if (leaveOutcome === "gone") {
        try { await deleteDoc(subRef); } catch (_) {}
      }
    }
  } catch (err) {
    logFirestoreError(err, OperationType.UPDATE, `rooms/${code}`);
  }
}

async function updateRoomSettings(patch = {}) {
  if (!state.roomCode || !state.room || !auth || !auth.currentUser) return;
  if (state.room.hostUid !== auth.currentUser.uid) return;
  if (state.room.status !== "lobby") return;

  const membersCount = Array.isArray(state.room.memberIds) ? state.room.memberIds.length : 1;
  const maxAllowedBots = Math.max(0, Math.min(MAX_BOTS, MAX_PLAYERS - membersCount));
  const next = { updatedAt: serverTimestamp() };
  if ([4, 5, 6].includes(Number(patch.gridSize))) next.gridSize = Number(patch.gridSize);
  if ([3, 4, 5].includes(Number(patch.minLen))) next.minLen = Number(patch.minLen);
  if ([30, 60, 90, 120, 180].includes(Number(patch.timerSec))) next.timerSec = Number(patch.timerSec);
  if (patch.botCount !== undefined) next.botCount = clampInt(patch.botCount, 0, maxAllowedBots, 0);
  if (["casual", "sharp", "pro"].includes(patch.botSkill)) next.botSkill = patch.botSkill;

  const roomRef = doc(db, "rooms", state.roomCode);
  try {
    await updateDoc(roomRef, next);
  } catch (err) {
    logFirestoreError(err, OperationType.UPDATE, `rooms/${state.roomCode}`);
  }
}

async function updateMyProfile(profile = {}) {
  if (!state.roomCode || !auth || !auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const playerRef = doc(db, "rooms", state.roomCode, "players", uid);
  beginSelfClockSync();
  try {
    await updateDoc(playerRef, {
      name: sanitizeName(profile.name),
      avatarId: sanitizeAvatarId(profile.avatarId),
      updatedAt: serverTimestamp()
    });
  } catch (_) {
    clockSyncReq = null;
  }
}

async function startRound(isRematch = false) {
  if (!state.roomCode || !state.room || !auth || !auth.currentUser) return false;
  if (state.room.hostUid !== auth.currentUser.uid) return false;
  if (state.room.status === "playing") return false;

  const totalSlots = (Array.isArray(state.room.memberIds) ? state.room.memberIds.length : 0)
    + clampInt(state.room.botCount, 0, MAX_BOTS, 0);
  if (totalSlots < 2) return false;

  // Always increment boardNum monotonically (even on rematch) so write-once submits stay tamper-proof
  const curNum = Number(state.room.boardNum) || 0;
  const nextBoardNum = Math.min(999, curNum + 1);
  if (nextBoardNum === curNum) return false;
  const nextSeed = (isRematch && state.room.roundSeed)
    ? state.room.roundSeed
    : `${state.roomCode}|${nextBoardNum}|${randomHex(8)}`;

  const roomRef = doc(db, "rooms", state.roomCode);
  try {
    await updateDoc(roomRef, {
      status: "playing",
      boardNum: nextBoardNum,
      roundSeed: nextSeed,
      roundStartAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return true;
  } catch (err) {
    logFirestoreError(err, OperationType.UPDATE, `rooms/${state.roomCode}`);
    return false;
  }
}

async function resetMyRoundDoc(roundNum) {
  if (!state.roomCode || !auth || !auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const safeRound = clampInt(roundNum, 0, 999, 0);
  const playerRef = doc(db, "rooms", state.roomCode, "players", uid);
  beginSelfClockSync();
  const promise = updateDoc(playerRef, {
    roundNum: safeRound,
    liveScore: 0,
    liveWordCount: 0,
    submittedRound: 0,
    updatedAt: serverTimestamp()
  }).catch(() => {
    clockSyncReq = null;
  });
  pendingReset = { roundNum: safeRound, promise };
  try {
    await promise;
  } finally {
    if (pendingReset && pendingReset.promise === promise) pendingReset = null;
  }
}

function pushLiveScore(roundNum, score, wordCount) {
  if (!state.roomCode || !auth || !auth.currentUser) return;
  const safeCount = clampInt(wordCount, 0, 400, 0);
  pendingScorePayload = {
    roundNum: clampInt(roundNum, 0, 999, 0),
    liveScore: clampInt(score, 0, safeCount * 24, 0),
    liveWordCount: safeCount
  };
  const now = Date.now();
  const elapsed = now - lastScorePushAt;
  const flush = async () => {
    if (pendingScoreTimer) {
      clearTimeout(pendingScoreTimer);
      pendingScoreTimer = null;
    }
    const payload = pendingScorePayload;
    pendingScorePayload = null;
    if (!payload || !state.roomCode || !auth || !auth.currentUser) return;
    if (pendingReset && pendingReset.roundNum === payload.roundNum) {
      await pendingReset.promise.catch(() => {});
    }
    if (!state.roomCode || !auth || !auth.currentUser) return;
    lastScorePushAt = Date.now();
    const uid = auth.currentUser.uid;
    const playerRef = doc(db, "rooms", state.roomCode, "players", uid);
    try {
      await updateDoc(playerRef, {
        ...payload,
        updatedAt: serverTimestamp()
      });
    } catch (_) {}
  };

  if (elapsed >= 2500) {
    flush();
  } else if (!pendingScoreTimer) {
    pendingScoreTimer = setTimeout(flush, 2500 - elapsed);
  }
}

async function submitFinalWords(roundNum, words, score) {
  if (pendingScoreTimer) {
    clearTimeout(pendingScoreTimer);
    pendingScoreTimer = null;
  }
  pendingScorePayload = null;
  if (!state.roomCode || !auth || !auth.currentUser) return false;
  const code = state.roomCode;
  const uid = auth.currentUser.uid;
  const safeRound = clampInt(roundNum, 0, 999, 0);
  if (pendingReset && pendingReset.roundNum === safeRound) {
    await pendingReset.promise.catch(() => {});
  }
  if (!state.roomCode || state.roomCode !== code || !auth || !auth.currentUser || auth.currentUser.uid !== uid) {
    return false;
  }
  const minLen = state.room && [3, 4, 5].includes(Number(state.room.minLen)) ? Number(state.room.minLen) : 3;
  const { csv, count } = encodeWordsCsv(words, minLen);
  const safeScore = count === 0 ? 0 : clampInt(score, 0, count * 24, 0);
  const playerRef = doc(db, "rooms", code, "players", uid);
  const subRef = doc(db, "rooms", code, "submissions", uid);

  for (let attempt = 0; attempt < 4; attempt++) {
    if (!auth || !auth.currentUser || auth.currentUser.uid !== uid || state.roomCode !== code) {
      return false;
    }
    try {
      const batch = writeBatch(db);
      batch.set(subRef, {
        uid,
        boardNum: safeRound,
        wordsCsv: csv,
        wordCount: count,
        score: safeScore,
        updatedAt: serverTimestamp()
      });
      batch.update(playerRef, {
        roundNum: safeRound,
        liveScore: safeScore,
        liveWordCount: count,
        submittedRound: safeRound,
        updatedAt: serverTimestamp()
      });
      await batch.commit();
      attachSubmissionsListener(code);
      return true;
    } catch (err) {
      const errCode = err && err.code ? err.code : "";
      const isRetryable = [
        "permission-denied",
        "unavailable",
        "aborted",
        "deadline-exceeded",
        "resource-exhausted",
        "internal"
      ].includes(errCode);
      if (isRetryable) {
        // Abort immediately on non-transient denials or closed rooms
        if (!state.room || state.room.roomCode !== code || Number(state.room.boardNum) !== safeRound || state.room.status === "lobby") {
          return false;
        }
        const myDoc = rawPlayers.find((p) => p && p.uid === uid);
        if (myDoc && Number(myDoc.submittedRound) === safeRound) {
          attachSubmissionsListener(code);
          return true;
        }
        if (isLocalSubmitWindowClosed(state.room)) {
          attachSubmissionsListener(code);
          return false;
        }
        if (attempt < 3) {
          // If host ended early and finishRoomRound hasn't committed yet, retry transitioning room status too
          if (errCode === "permission-denied" && state.room.hostUid === uid && state.room.status === "playing") {
            await finishRoomRound().catch(() => {});
          }
          const delayMs = 600 * (attempt + 1);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
      }
      logFirestoreError(err, OperationType.WRITE, `rooms/${code}/submissions/${uid}`);
      return false;
    }
  }
  return false;
}

async function finishRoomRound() {
  if (!state.roomCode || !state.room || !auth || !auth.currentUser) return false;
  if (state.room.hostUid !== auth.currentUser.uid) return false;
  if (state.room.status !== "playing") return false;
  const roomRef = doc(db, "rooms", state.roomCode);
  try {
    await updateDoc(roomRef, {
      status: "finished",
      finishedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return true;
  } catch (err) {
    logFirestoreError(err, OperationType.UPDATE, `rooms/${state.roomCode}`);
    return false;
  }
}

async function returnToRoomLobby() {
  if (!state.roomCode || !state.room || !auth || !auth.currentUser) return;
  if (state.room.hostUid !== auth.currentUser.uid) return;
  if (state.room.status === "lobby") return;
  const roomRef = doc(db, "rooms", state.roomCode);
  try {
    await updateDoc(roomRef, {
      status: "lobby",
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    logFirestoreError(err, OperationType.UPDATE, `rooms/${state.roomCode}`);
  }
}

function subscribe(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  try { fn(getState()); } catch (_) {}
  return () => listeners.delete(fn);
}

window.LiveParty = {
  subscribe,
  getState,
  parseRoomInput,
  getShareUrl,
  getServerNowMs,
  signInWithGoogle,
  signOut,
  createRoom,
  joinRoom,
  leaveRoom,
  updateRoomSettings,
  updateMyProfile,
  startRound,
  resetMyRoundDoc,
  pushLiveScore,
  submitFinalWords,
  ensureSubmissionsLoaded: () => maybeAttachSubmissions(state.roomCode),
  isSubmitWindowClosed: () => isLocalSubmitWindowClosed(state.room),
  getSubmitWindowRemainingMs: () => getSubmitWindowRemainingMs(state.room),
  finishRoomRound,
  returnToRoomLobby
};

async function init() {
  try {
    const resp = await fetch("./firebase-applet-config.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`Config HTTP ${resp.status}`);
    const cfg = await resp.json();
    app = initializeApp(cfg);
    db = getFirestore(app, cfg.firestoreDatabaseId || "(default)");
    auth = getAuth(app);

    onAuthStateChanged(auth, (user) => {
      if (user) {
        state.user = {
          uid: user.uid,
          displayName: user.displayName || "Player",
          isAnonymous: !!user.isAnonymous
        };
      } else {
        detachRoomListeners();
        state.user = null;
        state.roomCode = "";
        state.room = null;
        state.players = [];
      }
      state.ready = true;
      emit();
    });
  } catch (err) {
    state.initError = err instanceof Error ? err.message : String(err);
    state.ready = true;
    emit();
  }
}

init();
