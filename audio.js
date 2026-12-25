    // =========================================================================
    // 2. PROCEDURAL WEB AUDIO ENGINE (POGGLE PARTY SFX)
    // =========================================================================
    const AudioEngine = (() => {
      const SOUND_ENABLED_KEY = "poggle_sound_enabled_v1";
      let ctx = null;
      let enabled = true;
      try {
        if (localStorage.getItem(SOUND_ENABLED_KEY) === "0") enabled = false;
      } catch (_) {}
      let masterGain = null;
      const BASE_GAIN = 0.62;
      const DUCKED_GAIN = 0.34; // ~ -5 dB gentle ducking while voiceover plays

      function ensureCtx() {
        if (!enabled) return null;
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          masterGain = ctx.createGain();
          masterGain.gain.value = BASE_GAIN;
          if (ctx.createDynamicsCompressor) {
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -6;
            comp.knee.value = 12;
            comp.ratio.value = 4;
            comp.attack.value = 0.003;
            comp.release.value = 0.12;
            masterGain.connect(comp);
            comp.connect(ctx.destination);
          } else {
            masterGain.connect(ctx.destination);
          }
        }
        if (ctx.state === "suspended" || ctx.state === "interrupted") {
          ctx.resume().catch(() => {});
        }
        return ctx;
      }

      function unlock() {
        const voiceOn = typeof VoiceoverEngine !== "undefined" && typeof VoiceoverEngine.isEnabled === "function" && VoiceoverEngine.isEnabled();
        if (!enabled && !voiceOn) return;
        // iOS 17+ Safari: allow Web Audio even when hardware Silent switch is toggled (only when unmuted)
        try {
          if (navigator.audioSession && navigator.audioSession.type !== "playback") {
            navigator.audioSession.type = "playback";
          }
        } catch (_) {}
        // Prime AudioContext with a 1-sample silent buffer on first user gesture (for mobile Safari / iframe embeds)
        const c = ensureCtx();
        if (!c) return;
        try {
          const buf = c.createBuffer(1, 1, 22050);
          const src = c.createBufferSource();
          src.buffer = buf;
          src.connect(c.destination);
          src.start(0);
        } catch (_) {}
      }

      function setDucking(active) {
        if (!ctx || !masterGain) return;
        try {
          const target = active ? DUCKED_GAIN : BASE_GAIN;
          masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
        } catch (_) {}
      }

      function tone(freq, duration, type = "sine", vol = 0.4, delay = 0, slideTo = null) {
        const c = ensureCtx();
        if (!c || !masterGain) return;
        const now = c.currentTime + delay;
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (slideTo) {
          osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      }

      let keyNoiseBuf = null;
      function getKeyNoiseBuffer(c) {
        if (keyNoiseBuf && keyNoiseBuf.sampleRate === c.sampleRate) return keyNoiseBuf;
        const len = Math.floor(c.sampleRate * 0.045);
        const buf = c.createBuffer(1, len, c.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
        }
        keyNoiseBuf = buf;
        return buf;
      }

      // Addicting flow-state acoustic SFX engine (Poggle Party tactile marimba/wood balance)
      const SWIPE_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

      function playSwipePip(freq, stepIdx, vol = 0.85, isUpstroke = false, warm = false) {
        const c = ensureCtx();
        if (!c || !masterGain) return;
        const now = c.currentTime;
        const jitter = 0.992 + Math.random() * 0.016;
        const f = freq * jitter * (warm ? 0.84 : 1.0);
        const dur = isUpstroke ? 0.036 : (warm ? 0.068 : 0.062);
        const bright = 1.0 + Math.min(stepIdx || 0, 7) * 0.06;

        // 1. Tactile kalimba/marimba-wood core (fast 7ms pitch-drop attack = physical pop + clean musical ring)
        const body = c.createOscillator();
        const bGain = c.createGain();
        body.type = "sine";
        body.frequency.setValueAtTime(f * (isUpstroke ? 1.08 : 1.18), now);
        body.frequency.exponentialRampToValueAtTime(f * (isUpstroke ? 0.92 : 1.0), now + 0.007);
        const bPeak = (isUpstroke ? 0.24 : (warm ? 0.38 : 0.36)) * vol;
        bGain.gain.setValueAtTime(0.0001, now);
        bGain.gain.linearRampToValueAtTime(bPeak, now + 0.0012);
        bGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        if (warm) {
          const lp = c.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(2100, now);
          body.connect(lp);
          lp.connect(bGain);
        } else {
          body.connect(bGain);
        }
        bGain.connect(masterGain);
        body.start(now);
        body.stop(now + dur + 0.012);

        // 2. Soft harmonic shimmer (2x fundamental, fast 24ms decay -> warm musical clarity without fatigue)
        if (!isUpstroke) {
          const h2 = c.createOscillator();
          const hGain = c.createGain();
          h2.type = "sine";
          h2.frequency.setValueAtTime(f * 2, now);
          const hDur = warm ? 0.02 : 0.024;
          hGain.gain.setValueAtTime(0.0001, now);
          hGain.gain.linearRampToValueAtTime((warm ? 0.09 : 0.115) * bright * vol, now + 0.001);
          hGain.gain.exponentialRampToValueAtTime(0.0001, now + hDur);
          h2.connect(hGain);
          hGain.connect(masterGain);
          h2.start(now);
          h2.stop(now + hDur + 0.008);
        }

        // 3. Crisp woody tap transient (9ms filtered noise)
        const noise = c.createBufferSource();
        noise.buffer = getKeyNoiseBuffer(c);
        const bp = c.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime((warm ? 1500 : 1950) + Math.min(stepIdx || 0, 7) * 110, now);
        bp.Q.setValueAtTime(1.6, now);
        const nGain = c.createGain();
        const nPeak = (isUpstroke ? 0.14 : (warm ? 0.23 : 0.25)) * vol;
        nGain.gain.setValueAtTime(0.0001, now);
        nGain.gain.linearRampToValueAtTime(nPeak, now + 0.001);
        nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.010);
        noise.connect(bp);
        bp.connect(nGain);
        nGain.connect(masterGain);
        noise.start(now);
        noise.stop(now + 0.018);
      }

      function playMarimbaBell(freq, vol = 0.48, decay = 0.24, delay = 0, bright = 1.0) {
        const c = ensureCtx();
        if (!c || !masterGain) return;
        const now = c.currentTime + delay;

        // Warm singing marimba fundamental with 5ms mallet-impact pitch bend
        const f1 = c.createOscillator();
        const g1 = c.createGain();
        f1.type = "sine";
        f1.frequency.setValueAtTime(freq * 1.025, now);
        f1.frequency.exponentialRampToValueAtTime(freq, now + 0.005);
        g1.gain.setValueAtTime(0.0001, now);
        g1.gain.linearRampToValueAtTime(vol, now + 0.0014);
        g1.gain.exponentialRampToValueAtTime(0.0001, now + decay);
        f1.connect(g1);
        g1.connect(masterGain);
        f1.start(now);
        f1.stop(now + decay + 0.02);

        // 2nd harmonic warmth
        const f2 = c.createOscillator();
        const g2 = c.createGain();
        f2.type = "sine";
        f2.frequency.setValueAtTime(freq * 2, now);
        const d2 = decay * 0.45;
        g2.gain.setValueAtTime(0.0001, now);
        g2.gain.linearRampToValueAtTime(vol * 0.24 * bright, now + 0.001);
        g2.gain.exponentialRampToValueAtTime(0.0001, now + d2);
        f2.connect(g2);
        g2.connect(masterGain);
        f2.start(now);
        f2.stop(now + d2 + 0.015);

        // 3rd + 4th glassy bell sparkle (fast decay -> addicting crisp shimmer without shrillness)
        const f3 = c.createOscillator();
        const g3 = c.createGain();
        f3.type = "sine";
        f3.frequency.setValueAtTime(freq * 3, now);
        g3.gain.setValueAtTime(0.0001, now);
        g3.gain.linearRampToValueAtTime(vol * 0.11 * bright, now + 0.0008);
        g3.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
        f3.connect(g3);
        g3.connect(masterGain);
        f3.start(now);
        f3.stop(now + 0.05);

        const f4 = c.createOscillator();
        const g4 = c.createGain();
        f4.type = "sine";
        f4.frequency.setValueAtTime(freq * 4, now);
        g4.gain.setValueAtTime(0.0001, now);
        g4.gain.linearRampToValueAtTime(vol * 0.10 * bright, now + 0.0008);
        g4.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
        f4.connect(g4);
        g4.connect(masterGain);
        f4.start(now);
        f4.stop(now + 0.034);

        // Soft felt mallet knock
        const noise = c.createBufferSource();
        noise.buffer = getKeyNoiseBuffer(c);
        const bp = c.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(Math.min(3400, freq * 2.4), now);
        bp.Q.setValueAtTime(1.4, now);
        const nGain = c.createGain();
        nGain.gain.setValueAtTime(0.0001, now);
        nGain.gain.linearRampToValueAtTime(vol * 0.10, now + 0.001);
        nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.009);
        noise.connect(bp);
        bp.connect(nGain);
        nGain.connect(masterGain);
        noise.start(now);
        noise.stop(now + 0.016);
      }

      const SFX_STYLE_KEY = "poggle_sfx_style_v1";
      let sfxStyle = "classic"; // classic (default: crisp kalimba-wood pip) | creamy (warmer silk marimba pip)
      try {
        const savedStyle = localStorage.getItem(SFX_STYLE_KEY);
        if (savedStyle === "creamy" || savedStyle === "classic") {
          sfxStyle = savedStyle;
        }
      } catch (_) {}

      function setSfxStyle(style) {
        if (style !== "creamy" && style !== "classic") return;
        sfxStyle = style;
        try { localStorage.setItem(SFX_STYLE_KEY, style); } catch (_) {}
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
      }

      function getSfxStyle() {
        return sfxStyle;
      }

      const CHIME_MODE_KEY = "poggle_chime_mode_v1";
      let chimeMode = "chord"; // chord (default: steady C-major chord) | minimal (monotone key taps + monotone pop)
      try {
        if (localStorage.getItem(CHIME_MODE_KEY) === "minimal") {
          chimeMode = "minimal";
        }
      } catch (_) {}

      function setChimeMode(mode) {
        const normalized = mode === "minimal" ? "minimal" : "chord";
        chimeMode = normalized;
        try { localStorage.setItem(CHIME_MODE_KEY, normalized); } catch (_) {}
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
      }

      function getChimeMode() {
        return chimeMode;
      }

      function tileSelect(stepIdx) {
        const idx = chimeMode === "minimal" ? 0 : Math.max(0, Math.min(stepIdx || 0, SWIPE_SCALE.length - 1));
        playSwipePip(SWIPE_SCALE[idx], idx, 1.12, false, sfxStyle === "creamy");
      }

      function tileBacktrack(stepIdx = 0) {
        const idx = chimeMode === "minimal" ? 0 : Math.max(0, Math.min(stepIdx || 0, SWIPE_SCALE.length - 1));
        playSwipePip(SWIPE_SCALE[idx] * 0.88, idx, 0.88, true, sfxStyle === "creamy");
      }

      function wordValid(len) {
        if (chimeMode === "minimal") {
          // Minimal: pure monotone single note (fixed 880 Hz, zero chordal overtones)
          const c = ensureCtx();
          if (!c || !masterGain) return;
          const now = c.currentTime;
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(880.0 * 1.02, now);
          osc.frequency.exponentialRampToValueAtTime(880.0, now + 0.005);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(0.46, now + 0.0015);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now);
          osc.stop(now + 0.14);
          return;
        }

        // Chord mode: steady C-Major chime locked to SWIPE_SCALE
        if (len >= 6) {
          // 6+ letter jackpot: lush 4-note C-major cascade (E5 -> G5 -> C6 -> E6)
          playMarimbaBell(659.25, 0.42, 0.16, 0, 1.12);
          playMarimbaBell(783.99, 0.44, 0.18, 0.042, 1.14);
          playMarimbaBell(1046.50, 0.48, 0.24, 0.084, 1.16);
          playMarimbaBell(1318.51, 0.42, 0.34, 0.128, 1.20);
        } else if (len === 5) {
          // 5-letter word: bright 3-note C-major triad landing on tonic (E5 -> G5 -> C6)
          playMarimbaBell(659.25, 0.42, 0.15, 0, 1.08);
          playMarimbaBell(783.99, 0.44, 0.18, 0.045, 1.10);
          playMarimbaBell(1046.50, 0.50, 0.28, 0.092, 1.14);
        } else {
          // 3-4 letter word: resolved V->I 2-note chime (G5 -> C6)
          playMarimbaBell(783.99, 0.42, 0.14, 0, 1.0);
          playMarimbaBell(1046.50, 0.50, 0.24, 0.048, 1.10);
        }
      }

      function wordDuplicate() {
        // Ultra-soft neutral muted wood tap (paired with ZERO haptics)
        playSwipePip(310.0, 0, 0.55, true, true);
      }

      function wordInvalid() {
        // Soft, forgiving hollow wooden double-knock ("tok-duk", keeps flow unbroken)
        const c = ensureCtx();
        if (!c || !masterGain) return;
        const triggerKnock = (fStart, fEnd, dur, vol, delay) => {
          const now = c.currentTime + delay;
          const lp = c.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(580, now);
          lp.connect(masterGain);

          const o1 = c.createOscillator();
          const g1 = c.createGain();
          o1.type = "sine";
          o1.frequency.setValueAtTime(fStart, now);
          o1.frequency.exponentialRampToValueAtTime(fEnd, now + dur);
          g1.gain.setValueAtTime(0.0001, now);
          g1.gain.linearRampToValueAtTime(vol, now + 0.002);
          g1.gain.exponentialRampToValueAtTime(0.0001, now + dur);
          o1.connect(g1);
          g1.connect(lp);
          o1.start(now);
          o1.stop(now + dur + 0.015);

          const o2 = c.createOscillator();
          const g2 = c.createGain();
          o2.type = "sine";
          o2.frequency.setValueAtTime(fStart * 2, now);
          o2.frequency.exponentialRampToValueAtTime(fEnd * 2, now + dur * 0.4);
          g2.gain.setValueAtTime(0.0001, now);
          g2.gain.linearRampToValueAtTime(vol * 0.18, now + 0.0012);
          g2.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.35);
          o2.connect(g2);
          g2.connect(lp);
          o2.start(now);
          o2.stop(now + dur * 0.4 + 0.01);
        };
        triggerKnock(225, 195, 0.068, 0.44, 0);
        triggerKnock(178, 145, 0.095, 0.46, 0.068);
      }

      function boardShuffle() {
        for (let i = 0; i < 6; i++) {
          tone(220 + Math.random() * 280, 0.045, "triangle", 0.18, i * 0.038);
        }
      }

      function tickUrgent(secLeft) {
        const freq = secLeft <= 3 ? 1180 : 880;
        tone(freq, 0.07, "sine", 0.32, 0);
      }

      function countdownTick(secLeft) {
        const freq = secLeft <= 1 ? 880 : 660;
        tone(freq, 0.06, "sine", 0.22, 0);
      }

      function roundStart() {
        // Warm Netflix-style low cinematic swell + bright start chime
        tone(110, 0.38, "sawtooth", 0.16, 0, 146.83);
        tone(440, 0.16, "triangle", 0.32, 0.12);
        tone(554.37, 0.18, "triangle", 0.34, 0.22);
        tone(659.25, 0.32, "sine", 0.4, 0.32);
      }

      function roundEnd() {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, idx) => {
          tone(n, 0.35, "triangle", 0.36, idx * 0.09);
        });
      }

      function hardWinFanfare() {
        // Triumphant brass + marimba-bell victory fanfare (C5-E5-G5-C6 -> G5-B5-D6 -> grand C6 resolution)
        const melody = [
          { f: 523.25, t: 0.06, d: 0.14, v: 0.36 },
          { f: 659.25, t: 0.20, d: 0.14, v: 0.38 },
          { f: 783.99, t: 0.34, d: 0.16, v: 0.40 },
          { f: 1046.50, t: 0.50, d: 0.36, v: 0.48 },
          { f: 783.99, t: 0.84, d: 0.15, v: 0.38 },
          { f: 987.77, t: 0.99, d: 0.15, v: 0.40 },
          { f: 1046.50, t: 1.15, d: 0.65, v: 0.52 }
        ];
        melody.forEach(m => {
          playMarimbaBell(m.f, m.v, m.d, m.t, 1.18);
          tone(m.f * 0.5, m.d * 0.95, "triangle", m.v * 0.48, m.t);
        });
        // Warm heroic bass + final shimmering major chord
        tone(261.63, 0.45, "triangle", 0.26, 0.06);
        tone(392.00, 0.32, "triangle", 0.24, 0.84);
        [523.25, 659.25, 783.99, 1318.51, 1567.98].forEach((f, i) => {
          playMarimbaBell(f, 0.30, 0.72, 1.15 + i * 0.03, 1.2);
        });
      }

      function hintPing() {
        tone(987.77, 0.18, "sine", 0.28, 0);
        tone(1318.51, 0.24, "sine", 0.24, 0.09);
      }

      function boardExpand() {
        tone(392.0, 0.14, "triangle", 0.35, 0);
        tone(523.25, 0.16, "triangle", 0.38, 0.08);
        tone(659.25, 0.2, "triangle", 0.4, 0.16);
        tone(783.99, 0.28, "sine", 0.42, 0.24);
      }

      function tileSwap() {
        tone(440, 0.07, "triangle", 0.24, 0, 587.33);
        tone(587.33, 0.09, "sine", 0.22, 0.06, 783.99);
      }

      function streakStinger(streak) {
        // Distinct game-show fanfare stingers played after the standard word chime (no score effect)
        const d = 0.15;
        if (streak === 3) {
          // Crisp 2-note brassy "ta-da!"
          tone(587.33, 0.12, "triangle", 0.34, d);
          tone(880.0, 0.26, "triangle", 0.42, d + 0.09);
          tone(1174.66, 0.22, "sine", 0.22, d + 0.09);
        } else if (streak === 4) {
          // Upbeat 3-note game-show flourish
          [659.25, 830.61, 987.77, 1318.51].forEach((f, i) => {
            tone(f, 0.22, i < 2 ? "triangle" : "sine", 0.36, d + i * 0.065);
          });
        } else if (streak === 5) {
          // Energetic rising brass + bell arpeggio
          [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
            tone(f, 0.24, "sawtooth", 0.16, d + i * 0.055);
            tone(f, 0.24, "triangle", 0.32, d + i * 0.055);
          });
        } else {
          // 6+ rapid streak: full stadium fanfare chord + shimmer
          tone(261.63, 0.36, "sawtooth", 0.14, d);
          [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
            tone(f, 0.34, "triangle", 0.34, d + i * 0.048);
            tone(f * 1.5, 0.16, "sine", 0.14, d + i * 0.048 + 0.03);
          });
        }
      }

      function bigWordStinger() {
        // Golden harp-like sparkle after a 6+ letter word
        const d = 0.16;
        [659.25, 783.99, 987.77, 1318.51].forEach((f, i) => {
          tone(f, 0.24, "sine", 0.26, d + i * 0.045);
        });
      }

      function setEnabled(val) {
        enabled = !!val;
        try { localStorage.setItem(SOUND_ENABLED_KEY, enabled ? "1" : "0"); } catch (_) {}
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
      }

      function isEnabled() {
        return enabled;
      }

      return {
        tileSelect, tileBacktrack, wordValid, wordDuplicate, wordInvalid,
        boardShuffle, tickUrgent, countdownTick, roundStart, roundEnd, hardWinFanfare, hintPing,
        boardExpand, tileSwap, streakStinger, bigWordStinger, unlock, setDucking, setEnabled, isEnabled, setSfxStyle, getSfxStyle, setChimeMode, getChimeMode
      };
    })();

    // =========================================================================
    // 3. HAPTICS ENGINE (WEB VIBRATION API + VISUAL PULSE FALLBACK)
    // =========================================================================
    const HapticsEngine = (() => {
      const HAPTICS_ENABLED_KEY = "poggle_haptics_enabled_v1";
      let enabled = true;
      try {
        if (localStorage.getItem(HAPTICS_ENABLED_KEY) === "0") enabled = false;
      } catch (_) {}

      const PATTERNS = {
        select: 8,
        backtrack: 6,
        realWordPreview: [22],
        valid: [18, 28, 42],           // Green (correct): crisp rising double-pop
        validBig: [16, 24, 18, 24, 52],// Green (6+ letters): celebratory triple-pop
        invalid: [55, 30, 55],         // Red (wrong): heavier double-thud error buzz
        tick: 10,
        roundEnd: [40, 40, 80]
      };

      const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent || "") ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const hasVibrate = typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

      let iosLabel = null;
      let lastIosTickAt = 0;

      function ensureIosSwitch() {
        if (iosLabel || !document.body) return iosLabel;
        const wrap = document.createElement("div");
        wrap.setAttribute("aria-hidden", "true");
        wrap.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0.01;pointer-events:none;";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.id = "poggleIosHapticSwitch";
        input.setAttribute("switch", "");
        input.tabIndex = -1;
        input.setAttribute("aria-hidden", "true");
        const label = document.createElement("label");
        label.htmlFor = "poggleIosHapticSwitch";
        label.setAttribute("aria-hidden", "true");
        wrap.appendChild(input);
        wrap.appendChild(label);
        document.body.appendChild(wrap);
        iosLabel = label;
        return iosLabel;
      }

      function triggerIosTaptic(kind) {
        // Timer ticks aren't user-gesture driven on iOS; skip to avoid wasted DOM clicks
        if (kind === "tick") return;
        const now = performance.now();
        if (now - lastIosTickAt < 45) return;
        lastIosTickAt = now;
        try {
          const lbl = ensureIosSwitch();
          if (lbl) {
            lbl.click();
            if (kind === "invalid") {
              setTimeout(() => { try { lbl.click(); } catch (_) {} }, 70);
            }
          }
        } catch (_) {}
      }

      function trigger(kind) {
        if (!enabled) return;
        if (hasVibrate) {
          const pattern = PATTERNS[kind] || 12;
          try {
            navigator.vibrate(pattern);
          } catch (_) {}
          return;
        }
        if (isIOS) {
          triggerIosTaptic(kind);
        }
      }

      function setEnabled(val) {
        enabled = !!val;
        try { localStorage.setItem(HAPTICS_ENABLED_KEY, enabled ? "1" : "0"); } catch (_) {}
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
      }

      function isEnabled() {
        return enabled;
      }

      return {
        trigger,
        setEnabled,
        isEnabled
      };
    })();

    // =========================================================================
    // 3B. 23-CLIP BRITISH VOICEOVER ENGINE (LAZY MP3 + SINGLE-CHANNEL QUEUE + DUCKING)
    // =========================================================================
    const VoiceoverEngine = (() => {
      const VOICE_ENABLED_KEY = "poggle_voice_enabled_v1";
      let enabled = true;
      try {
        if (localStorage.getItem(VOICE_ENABLED_KEY) === "0") enabled = false;
      } catch (_) {}
      let clipAudioCtx = null;
      const clipBuffers = new Map();
      const clipFetchPromises = new Map();
      let activeSource = null;
      let activePriority = 0;
      let lastCooldownAt = Object.create(null);
      let roundFiredOnce = new Set();
      let corePreloadPromise = null;
      let mpPreloadPromise = null;

      const AUDIO_CLIP_BASE = "./audio/";
      const CORE_CLIP_KEYS = [
        "round_start", "thirty_sec", "ten_sec", "times_up",
        "streak_3", "streak_4", "streak_5", "streak_6", "streak_7",
        "big_word", "huge_word", "new_high"
      ];
      const MP_CLIP_KEYS = [
        "mp_round_start", "mp_rematch_start", "mp_take_lead", "mp_lost_lead",
        "mp_thirty_close", "mp_win", "mp_win_close", "mp_tie",
        "mp_close_second", "mp_win_uniques", "mp_win_streak"
      ];

      // 23-clip cue sheet (12 core + 11 multiplayer cues) with strict 0.75s rapid-streak tiers & long-word callouts
      const CUE_SHEET = {
        round_start:      { text: "Eyes on the board—go!", priority: 4, cooldownMs: 0, once: false },
        streak_3:         { text: "Brilliant! Three in a row!", priority: 2, cooldownMs: 0, once: false },
        streak_4:         { text: "Smashing! Four on the trot!", priority: 3, cooldownMs: 0, once: false },
        streak_5:         { text: "Blimey! Five in a row!", priority: 4, cooldownMs: 0, once: false },
        streak_6:         { text: "Six in a row—positively marvellous!", priority: 5, cooldownMs: 0, once: false },
        streak_7:         { text: "Seven plus! You're unstoppable!", priority: 5, cooldownMs: 0, once: false },
        big_word:         { text: "Ooh, lovely word!", priority: 3, cooldownMs: 3000, once: false },
        huge_word:        { text: "Phenomenal!", priority: 4, cooldownMs: 2000, once: false },
        thirty_sec:       { text: "Thirty seconds left.", priority: 4, cooldownMs: 0, once: true },
        ten_sec:          { text: "Ten seconds—hurry!", priority: 5, cooldownMs: 0, once: true },
        times_up:         { text: "Time's up! Hands off.", priority: 6, cooldownMs: 0, once: true },
        new_high:         { text: "New high score—well played!", priority: 5, cooldownMs: 0, once: true },
        mp_round_start:   { text: "All players ready—eyes on the board, go!", priority: 4, cooldownMs: 0, once: false },
        mp_rematch_start: { text: "Rematch! Settling the score—go!", priority: 4, cooldownMs: 0, once: false },
        mp_take_lead:     { text: "Ooh—you've just taken the lead!", priority: 3, cooldownMs: 0, once: true },
        mp_lost_lead:     { text: "Watch out—someone's pinched the lead!", priority: 3, cooldownMs: 0, once: true },
        mp_thirty_close:  { text: "Neck and neck—thirty seconds left!", priority: 4, cooldownMs: 0, once: true },
        mp_win:           { text: "Crown's yours—brilliantly played!", priority: 5, cooldownMs: 0, once: true },
        mp_win_close:     { text: "By a whisker! What a finish!", priority: 5, cooldownMs: 0, once: true },
        mp_tie:           { text: "Dead heat! You'll have to share the crown!", priority: 5, cooldownMs: 0, once: true },
        mp_close_second:  { text: "So close—better call a rematch!", priority: 5, cooldownMs: 0, once: true },
        mp_win_uniques:   { text: "Uniques stole the show—clever stuff!", priority: 5, cooldownMs: 0, once: true },
        mp_win_streak:    { text: "Back-to-back champion—any challengers?", priority: 5, cooldownMs: 0, once: true }
      };

      function getAudioCtx() {
        if (!clipAudioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) clipAudioCtx = new AC();
        }
        if (clipAudioCtx && (clipAudioCtx.state === "suspended" || clipAudioCtx.state === "interrupted")) {
          clipAudioCtx.resume().catch(() => {});
        }
        return clipAudioCtx;
      }

      function unlock() {
        const ctx = getAudioCtx();
        if (!ctx) return;
        try {
          const buf = ctx.createBuffer(1, 1, 22050);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.start(0);
        } catch (_) {}
        if (enabled) preloadPack("core");
      }

      function loadClip(key) {
        if (!CUE_SHEET[key]) return Promise.resolve(null);
        if (clipBuffers.has(key)) return Promise.resolve(clipBuffers.get(key));
        if (clipFetchPromises.has(key)) return clipFetchPromises.get(key);
        const ctx = getAudioCtx();
        if (!ctx) return Promise.resolve(null);
        const p = (async () => {
          try {
            const resp = await fetch(`${AUDIO_CLIP_BASE}${key}.mp3`);
            if (!resp || !resp.ok) return null;
            const arr = await resp.arrayBuffer();
            const buf = await ctx.decodeAudioData(arr);
            if (!clipBuffers.has(key)) clipBuffers.set(key, buf);
            return clipBuffers.get(key) || buf;
          } catch (_) {
            return null;
          } finally {
            clipFetchPromises.delete(key);
          }
        })();
        clipFetchPromises.set(key, p);
        return p;
      }

      function preloadKeys(keys) {
        return (async () => {
          for (let i = 0; i < keys.length; i++) {
            await loadClip(keys[i]);
            if (i < keys.length - 1) await new Promise((r) => setTimeout(r, 0));
          }
        })();
      }

      function preloadPack(pack = "core") {
        if (pack === "all") {
          return Promise.all([preloadPack("core"), preloadPack("multiplayer")]).then(() => undefined);
        }
        if (pack === "multiplayer") {
          if (mpPreloadPromise) return mpPreloadPromise;
          mpPreloadPromise = preloadKeys(MP_CLIP_KEYS).finally(() => {
            if (!MP_CLIP_KEYS.every(k => clipBuffers.has(k))) mpPreloadPromise = null;
          });
          return mpPreloadPromise;
        }
        if (corePreloadPromise) return corePreloadPromise;
        corePreloadPromise = preloadKeys(CORE_CLIP_KEYS).finally(() => {
          if (!CORE_CLIP_KEYS.every(k => clipBuffers.has(k))) corePreloadPromise = null;
        });
        return corePreloadPromise;
      }

      function stopActive() {
        if (activeSource) {
          try { activeSource.onended = null; activeSource.stop(); } catch (_) {}
          activeSource = null;
        }
        activePriority = 0;
        AudioEngine.setDucking(false);
      }

      function playBuffer(buf, priority) {
        const ctx = getAudioCtx();
        if (!ctx || !buf) return false;
        if (activeSource && priority < activePriority) return true;
        stopActive();
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const gain = ctx.createGain();
          gain.gain.value = 0.46;
          src.connect(gain);
          gain.connect(ctx.destination);
          AudioEngine.setDucking(true);
          activeSource = src;
          activePriority = priority;
          src.onended = () => {
            if (activeSource === src) {
              activeSource = null;
              activePriority = 0;
              AudioEngine.setDucking(false);
            }
          };
          src.start(ctx.currentTime);
          return true;
        } catch (_) {
          AudioEngine.setDucking(false);
          return false;
        }
      }

      function resetRound() {
        roundFiredOnce.clear();
        lastCooldownAt = Object.create(null);
        stopActive();
      }

      function triggerCue(cueKey, sfxFallbackFn = null) {
        if (!enabled) return;
        const spec = CUE_SHEET[cueKey];
        if (!spec) return;
        if (spec.once && roundFiredOnce.has(cueKey)) return;

        const now = Date.now();
        if (spec.cooldownMs > 0 && lastCooldownAt[cueKey] && (now - lastCooldownAt[cueKey] < spec.cooldownMs)) {
          return;
        }

        if (spec.once) roundFiredOnce.add(cueKey);
        lastCooldownAt[cueKey] = now;

        const buf = clipBuffers.get(cueKey);
        if (buf) {
          playBuffer(buf, spec.priority);
          return;
        }
        const reqAt = Date.now();
        loadClip(cueKey).then((loadedBuf) => {
          if (loadedBuf && enabled && (Date.now() - reqAt) <= 450) {
            playBuffer(loadedBuf, spec.priority);
          } else if (sfxFallbackFn && enabled) {
            sfxFallbackFn();
          }
        });
      }

      function onWordFound(word, streak) {
        if (!enabled) return;
        if (word.length >= 7) {
          triggerCue("huge_word", () => AudioEngine.streakStinger(5));
        } else if (streak >= 7) {
          triggerCue("streak_7", () => AudioEngine.streakStinger(6));
        } else if (streak === 6) {
          triggerCue("streak_6", () => AudioEngine.streakStinger(6));
        } else if (streak === 5) {
          triggerCue("streak_5", () => AudioEngine.streakStinger(5));
        } else if (streak === 4) {
          triggerCue("streak_4", () => AudioEngine.streakStinger(4));
        } else if (streak === 3) {
          triggerCue("streak_3", () => AudioEngine.streakStinger(3));
        } else if (word.length >= 6) {
          triggerCue("big_word", () => AudioEngine.bigWordStinger());
        }
      }

      return {
        unlock,
        resetRound,
        triggerCue,
        onWordFound,
        loadClip,
        preloadPack,
        getCueKeys: () => Object.keys(CUE_SHEET),
        getLoadedCount: () => clipBuffers.size,
        setEnabled: (v) => {
          enabled = !!v;
          try { localStorage.setItem(VOICE_ENABLED_KEY, enabled ? "1" : "0"); } catch (_) {}
          if (!enabled) stopActive(); else unlock();
          if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
        },
        isEnabled: () => enabled
      };
    })();
