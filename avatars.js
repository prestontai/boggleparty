    // =========================================================================
    // 2C. CUTE CARTOON PROFILE AVATAR STORE
    // =========================================================================
    const AvatarStore = (() => {
      const STORAGE_KEY = "poggle_avatar_v1";
      const NICKNAME_KEY = "poggle_nickname_v1";
      const AVATARS = [
        {
          id: "shiba_pup",
          name: "Shiba",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#fef3c7"/>
            <path d="M13 28 L15 11 L28 20 Z" fill="#f59e0b" stroke="#451a03" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M51 28 L49 11 L36 20 Z" fill="#f59e0b" stroke="#451a03" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M16.5 25 L17.5 16 L24.5 21 Z" fill="#fde68a"/>
            <path d="M47.5 25 L46.5 16 L39.5 21 Z" fill="#fde68a"/>
            <ellipse cx="32" cy="39" rx="22" ry="18" fill="#f59e0b" stroke="#451a03" stroke-width="2.4"/>
            <path d="M13 41 C14 33 23 32 32 37 C41 32 50 33 51 41 C50 51 42 56 32 56 C22 56 14 51 13 41 Z" fill="#fffbeb"/>
            <ellipse cx="24" cy="28" rx="3.2" ry="2.2" fill="#fffbeb"/>
            <ellipse cx="40" cy="28" rx="3.2" ry="2.2" fill="#fffbeb"/>
            <circle cx="23" cy="35" r="3" fill="#291202"/>
            <circle cx="41" cy="35" r="3" fill="#291202"/>
            <circle cx="24" cy="34" r="1.1" fill="#ffffff"/>
            <circle cx="42" cy="34" r="1.1" fill="#ffffff"/>
            <ellipse cx="17.5" cy="40" rx="3.4" ry="2" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="46.5" cy="40" rx="3.4" ry="2" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="32" cy="39.5" rx="3.2" ry="2.3" fill="#291202"/>
            <path d="M27 44 Q29.5 47 32 43.5 Q34.5 47 37 44" stroke="#291202" stroke-width="2.1" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "mochi_cat",
          name: "Mochi Cat",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#fce7f3"/>
            <path d="M14 28 L15 12 L28 21 Z" fill="#fff7ed" stroke="#4a2511" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M50 28 L49 12 L36 21 Z" fill="#fff7ed" stroke="#4a2511" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M17.5 25 L18 16.5 L24.5 21 Z" fill="#fbcfe8"/>
            <path d="M46.5 25 L46 16.5 L39.5 21 Z" fill="#fbcfe8"/>
            <ellipse cx="32" cy="39" rx="22" ry="18" fill="#fff7ed" stroke="#4a2511" stroke-width="2.4"/>
            <ellipse cx="22" cy="24" rx="7" ry="4" transform="rotate(-15 22 24)" fill="#fdba74" opacity="0.85"/>
            <circle cx="23.5" cy="36" r="3" fill="#3b1d0c"/>
            <circle cx="40.5" cy="36" r="3" fill="#3b1d0c"/>
            <circle cx="24.5" cy="34.8" r="1.1" fill="#ffffff"/>
            <circle cx="41.5" cy="34.8" r="1.1" fill="#ffffff"/>
            <ellipse cx="17" cy="40.5" rx="3.5" ry="2" fill="#f9a8d4" opacity="0.85"/>
            <ellipse cx="47" cy="40.5" rx="3.5" ry="2" fill="#f9a8d4" opacity="0.85"/>
            <polygon points="32,38.5 29.8,41 34.2,41" fill="#fb7185"/>
            <path d="M27.5 43.5 Q29.8 46.2 32 43 Q34.2 46.2 36.5 43.5" stroke="#3b1d0c" stroke-width="2" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "baby_frog",
          name: "Sprout Frog",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#dcfce7"/>
            <path d="M32 18 C32 12 37 9 41 11 C40 16 36 18 32 18 Z" fill="#22c55e" stroke="#14532d" stroke-width="2"/>
            <circle cx="20" cy="25" r="8" fill="#86efac" stroke="#14532d" stroke-width="2.4"/>
            <circle cx="44" cy="25" r="8" fill="#86efac" stroke="#14532d" stroke-width="2.4"/>
            <ellipse cx="32" cy="41" rx="22" ry="16" fill="#86efac" stroke="#14532d" stroke-width="2.4"/>
            <ellipse cx="32" cy="46" rx="15" ry="9" fill="#ecfdf5"/>
            <circle cx="20" cy="25" r="4.2" fill="#14532d"/>
            <circle cx="44" cy="25" r="4.2" fill="#14532d"/>
            <circle cx="21.5" cy="23.5" r="1.5" fill="#ffffff"/>
            <circle cx="45.5" cy="23.5" r="1.5" fill="#ffffff"/>
            <ellipse cx="16.5" cy="39" rx="3.8" ry="2.2" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="47.5" cy="39" rx="3.8" ry="2.2" fill="#fda4af" opacity="0.85"/>
            <path d="M25 40 Q32 45.5 39 40" stroke="#14532d" stroke-width="2.4" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "panda_cub",
          name: "Panda",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#e0f2fe"/>
            <circle cx="16" cy="20" r="8" fill="#1e293b"/>
            <circle cx="48" cy="20" r="8" fill="#1e293b"/>
            <ellipse cx="32" cy="38" rx="22" ry="19" fill="#ffffff" stroke="#1e293b" stroke-width="2.4"/>
            <ellipse cx="22" cy="35" rx="6.5" ry="5.2" transform="rotate(-18 22 35)" fill="#1e293b"/>
            <ellipse cx="42" cy="35" rx="6.5" ry="5.2" transform="rotate(18 42 35)" fill="#1e293b"/>
            <circle cx="22.8" cy="34.2" r="2.2" fill="#ffffff"/>
            <circle cx="41.2" cy="34.2" r="2.2" fill="#ffffff"/>
            <ellipse cx="16.5" cy="43" rx="3.4" ry="2" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="47.5" cy="43" rx="3.4" ry="2" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="32" cy="40.5" rx="3.2" ry="2.2" fill="#1e293b"/>
            <path d="M27.5 44.5 Q32 48 36.5 44.5" stroke="#1e293b" stroke-width="2.1" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "honey_bear",
          name: "Teddy",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#ffedd5"/>
            <circle cx="16" cy="20" r="8" fill="#b45309" stroke="#451a03" stroke-width="2.4"/>
            <circle cx="48" cy="20" r="8" fill="#b45309" stroke="#451a03" stroke-width="2.4"/>
            <circle cx="16" cy="20" r="4" fill="#fde68a"/>
            <circle cx="48" cy="20" r="4" fill="#fde68a"/>
            <ellipse cx="32" cy="38" rx="22" ry="19" fill="#d97706" stroke="#451a03" stroke-width="2.4"/>
            <ellipse cx="32" cy="43" rx="10" ry="7.5" fill="#fef3c7"/>
            <circle cx="23" cy="34" r="3" fill="#291202"/>
            <circle cx="41" cy="34" r="3" fill="#291202"/>
            <circle cx="24" cy="33" r="1.1" fill="#ffffff"/>
            <circle cx="42" cy="33" r="1.1" fill="#ffffff"/>
            <ellipse cx="17" cy="40" rx="3.4" ry="2" fill="#fca5a5" opacity="0.8"/>
            <ellipse cx="47" cy="40" rx="3.4" ry="2" fill="#fca5a5" opacity="0.8"/>
            <ellipse cx="32" cy="40" rx="3.4" ry="2.4" fill="#451a03"/>
            <path d="M28 45 Q32 48.2 36 45" stroke="#451a03" stroke-width="2.1" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "bunny",
          name: "Bunny",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#ede9fe"/>
            <ellipse cx="22" cy="18" rx="6" ry="14" transform="rotate(-10 22 18)" fill="#ffffff" stroke="#4c1d95" stroke-width="2.3"/>
            <ellipse cx="42" cy="18" rx="6" ry="14" transform="rotate(10 42 18)" fill="#ffffff" stroke="#4c1d95" stroke-width="2.3"/>
            <ellipse cx="22" cy="18" rx="3" ry="9" transform="rotate(-10 22 18)" fill="#fbcfe8"/>
            <ellipse cx="42" cy="18" rx="3" ry="9" transform="rotate(10 42 18)" fill="#fbcfe8"/>
            <ellipse cx="32" cy="42" rx="20" ry="16" fill="#ffffff" stroke="#4c1d95" stroke-width="2.3"/>
            <circle cx="24" cy="39" r="2.8" fill="#2e1065"/>
            <circle cx="40" cy="39" r="2.8" fill="#2e1065"/>
            <circle cx="25" cy="38" r="1.1" fill="#ffffff"/>
            <circle cx="41" cy="38" r="1.1" fill="#ffffff"/>
            <ellipse cx="18" cy="43" rx="3.2" ry="1.9" fill="#f9a8d4" opacity="0.85"/>
            <ellipse cx="46" cy="43" rx="3.2" ry="1.9" fill="#f9a8d4" opacity="0.85"/>
            <ellipse cx="32" cy="42" rx="2.4" ry="1.7" fill="#fb7185"/>
            <path d="M28.5 45.5 Q32 48.2 35.5 45.5" stroke="#2e1065" stroke-width="2" stroke-linecap="round" fill="none"/>
          </svg>`
        },
        {
          id: "penguin",
          name: "Penguin",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#cffafe"/>
            <ellipse cx="32" cy="38" rx="21" ry="21" fill="#334155" stroke="#0f172a" stroke-width="2.4"/>
            <path d="M16 40 C16 28 24 24 32 30 C40 24 48 28 48 40 C48 51 41 57 32 57 C23 57 16 51 16 40 Z" fill="#ffffff"/>
            <circle cx="23.5" cy="36" r="3" fill="#0f172a"/>
            <circle cx="40.5" cy="36" r="3" fill="#0f172a"/>
            <circle cx="24.5" cy="34.8" r="1.1" fill="#ffffff"/>
            <circle cx="41.5" cy="34.8" r="1.1" fill="#ffffff"/>
            <ellipse cx="18.5" cy="41.5" rx="3.2" ry="1.9" fill="#fda4af" opacity="0.85"/>
            <ellipse cx="45.5" cy="41.5" rx="3.2" ry="1.9" fill="#fda4af" opacity="0.85"/>
            <path d="M27.5 39.5 Q32 37 36.5 39.5 Q32 45.5 27.5 39.5 Z" fill="#fbbf24" stroke="#92400e" stroke-width="1.8" stroke-linejoin="round"/>
          </svg>`
        },
        {
          id: "red_panda",
          name: "Red Panda",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#fef9c3"/>
            <circle cx="15" cy="21" r="8" fill="#ffffff" stroke="#431407" stroke-width="2.3"/>
            <circle cx="49" cy="21" r="8" fill="#ffffff" stroke="#431407" stroke-width="2.3"/>
            <circle cx="15.5" cy="21.5" r="4.5" fill="#c2410c"/>
            <circle cx="48.5" cy="21.5" r="4.5" fill="#c2410c"/>
            <ellipse cx="32" cy="39" rx="22" ry="18" fill="#ea580c" stroke="#431407" stroke-width="2.4"/>
            <ellipse cx="22" cy="43" rx="8" ry="6" fill="#fff7ed"/>
            <ellipse cx="42" cy="43" rx="8" ry="6" fill="#fff7ed"/>
            <ellipse cx="32" cy="44" rx="8" ry="6.5" fill="#fff7ed"/>
            <ellipse cx="24" cy="28" rx="3.5" ry="2.2" fill="#fff7ed"/>
            <ellipse cx="40" cy="28" rx="3.5" ry="2.2" fill="#fff7ed"/>
            <circle cx="23.5" cy="35.5" r="3" fill="#291202"/>
            <circle cx="40.5" cy="35.5" r="3" fill="#291202"/>
            <circle cx="24.5" cy="34.5" r="1.1" fill="#ffffff"/>
            <circle cx="41.5" cy="34.5" r="1.1" fill="#ffffff"/>
            <ellipse cx="32" cy="40.5" rx="3" ry="2.2" fill="#291202"/>
            <path d="M27.5 44.5 Q32 48 36.5 44.5" stroke="#291202" stroke-width="2.1" stroke-linecap="round" fill="none"/>
          </svg>`
        }
      ];

      let currentId = "shiba_pup";
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved && AVATARS.some(a => a.id === saved)) currentId = saved;
      } catch (_) {}

      function getCurrent() {
        return AVATARS.find(a => a.id === currentId) || AVATARS[0];
      }

      function cleanRawNickname(raw) {
        return String(raw || "")
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^ !#$%()*+,./0-9:;=?@_a-zA-Z{|}~-]/g, "")
          .trim()
          .slice(0, 10);
      }

      function sanitizeNickname(raw) {
        const cleaned = cleanRawNickname(raw);
        return cleaned.length >= 1 ? cleaned : "You";
      }

      let currentNickname = "You";
      let pendingPrompt = null;
      try {
        const savedNick = localStorage.getItem(NICKNAME_KEY);
        if (savedNick) currentNickname = sanitizeNickname(savedNick);
      } catch (_) {}

      function getNickname() {
        return currentNickname;
      }

      function hasCustomName() {
        return !!(currentNickname && currentNickname.toLowerCase() !== "you");
      }

      function showPromptHint(msg) {
        const hintEl = document.getElementById("avatarPromptHint");
        if (!hintEl) return;
        if (msg) {
          hintEl.textContent = msg;
          hintEl.classList.remove("hidden");
        } else {
          hintEl.textContent = "";
          hintEl.classList.add("hidden");
        }
      }

      function syncLiveProfile() {
        if (window.LiveParty && typeof window.LiveParty.updateMyProfile === "function") {
          try { window.LiveParty.updateMyProfile({ name: currentNickname, avatarId: currentId }); } catch (_) {}
        }
        if (
          window.LiveParty
          && typeof window.LiveParty.updateDailyProfile === "function"
          && typeof getTodayDateKey === "function"
          && typeof DailyStore !== "undefined"
          && typeof DailyStore.getDayRecord === "function"
        ) {
          try {
            const today = getTodayDateKey();
            if (DailyStore.getDayRecord(today)) {
              window.LiveParty.updateDailyProfile({ dateKey: today, name: currentNickname, avatarId: currentId });
            }
          } catch (_) {}
        }
      }

      function setNickname(raw) {
        currentNickname = sanitizeNickname(raw);
        try { localStorage.setItem(NICKNAME_KEY, currentNickname); } catch (_) {}
        renderEverywhere();
        syncLiveProfile();
        return currentNickname;
      }

      function renderEverywhere() {
        const av = getCurrent();
        const lobbyEl = document.getElementById("lobbyAvatarPreview");
        const lobbyLabel = document.getElementById("lobbyAvatarLabel");
        const gameEl = document.getElementById("gameAvatarBadge");
        if (lobbyEl) lobbyEl.innerHTML = av.svg;
        if (lobbyLabel) lobbyLabel.textContent = currentNickname;
        if (gameEl) gameEl.innerHTML = av.svg;
      }

      let nickWired = false;
      function syncNicknameInput() {
        const input = document.getElementById("nicknameInput");
        const countEl = document.getElementById("nicknameCharCount");
        const saveBtn = document.getElementById("btnSaveNickname");
        if (!input) return;
        if (pendingPrompt && pendingPrompt.requireCustomName && !hasCustomName()) {
          input.value = "";
          input.placeholder = "Enter your name…";
        } else {
          input.value = currentNickname;
          input.placeholder = "You";
        }
        if (countEl) countEl.textContent = `${input.value.length}/10`;
        if (!nickWired) {
          nickWired = true;
          input.addEventListener("input", () => {
            if (input.value.length > 10) input.value = input.value.slice(0, 10);
            if (countEl) countEl.textContent = `${input.value.length}/10`;
          });
          const commitNick = () => {
            if (pendingPrompt && pendingPrompt.requireCustomName) {
              const cleaned = cleanRawNickname(input.value);
              if (!cleaned || cleaned.toLowerCase() === "you") {
                showPromptHint("Enter a custom name (not 'You') to continue.");
                try { input.focus(); } catch (_) {}
                return;
              }
            }
            setNickname(input.value);
            input.value = currentNickname;
            if (countEl) countEl.textContent = `${input.value.length}/10`;
            if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(4);
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
            closeModal(true);
          };
          if (saveBtn) saveBtn.addEventListener("click", commitNick);
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitNick();
            }
          });
        }
      }

      function renderModal() {
        syncNicknameInput();
        const grid = document.getElementById("avatarPickerGrid");
        if (!grid) return;
        grid.innerHTML = AVATARS.map(a => {
          const active = a.id === currentId;
          return `
            <button data-avatar-id="${a.id}" class="flex flex-col items-center gap-1 rounded-2xl border-2 p-1.5 transition active:scale-95 ${
              active
                ? "border-[#32f58c] bg-[#32f58c]/20 ring-2 ring-[#32f58c]/60"
                : "border-white/15 bg-white/5 hover:bg-white/10"
            }">
              <span class="block h-12 w-12 overflow-hidden rounded-full border-2 border-[#1e0338] shadow">${a.svg}</span>
              <span class="text-[10px] font-extrabold leading-tight truncate max-w-full ${active ? "text-[#32f58c]" : "text-white"}">${a.name}</span>
            </button>
          `;
        }).join("");

        grid.querySelectorAll("[data-avatar-id]").forEach(btn => {
          btn.addEventListener("click", () => {
            currentId = btn.dataset.avatarId;
            try { localStorage.setItem(STORAGE_KEY, currentId); } catch (_) {}
            const input = document.getElementById("nicknameInput");
            if (pendingPrompt && pendingPrompt.requireCustomName) {
              const cleaned = input ? cleanRawNickname(input.value) : "";
              if (!cleaned || cleaned.toLowerCase() === "you") {
                renderEverywhere();
                grid.querySelectorAll("[data-avatar-id]").forEach(b => {
                  const isSel = b.dataset.avatarId === currentId;
                  b.classList.toggle("border-[#32f58c]", isSel);
                  b.classList.toggle("bg-[#32f58c]/20", isSel);
                  b.classList.toggle("ring-2", isSel);
                  b.classList.toggle("ring-[#32f58c]/60", isSel);
                  b.classList.toggle("border-white/15", !isSel);
                  b.classList.toggle("bg-white/5", !isSel);
                  const lbl = b.querySelector("span:last-child");
                  if (lbl) {
                    lbl.classList.toggle("text-[#32f58c]", isSel);
                    lbl.classList.toggle("text-white", !isSel);
                  }
                });
                if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
                if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
                showPromptHint("Avatar picked! Now enter your name above and tap Save.");
                if (input) try { input.focus(); } catch (_) {}
                return;
              }
              setNickname(input.value);
              renderEverywhere();
              if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
              if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
              closeModal(true);
              return;
            }
            if (input) {
              setNickname(input.value);
            } else {
              syncLiveProfile();
            }
            renderEverywhere();
            if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
            closeModal(false);
          });
        });
      }

      function getSvgById(id) {
        const av = AVATARS.find(a => a.id === id) || AVATARS[0];
        return av ? av.svg : "";
      }

      function openModal(opts = {}) {
        pendingPrompt = (opts && opts.requireCustomName)
          ? {
              requireCustomName: true,
              promptText: opts.promptText || "Pick your name & avatar to join Live Play",
              onComplete: typeof opts.onComplete === "function" ? opts.onComplete : null,
              onCancel: typeof opts.onCancel === "function" ? opts.onCancel : null
            }
          : null;
        const banner = document.getElementById("avatarPromptBanner");
        if (banner) {
          if (pendingPrompt) {
            banner.textContent = pendingPrompt.promptText;
            banner.classList.remove("hidden");
          } else {
            banner.textContent = "";
            banner.classList.add("hidden");
          }
        }
        showPromptHint("");
        renderModal();
        const m = document.getElementById("avatarPickerModal");
        if (m) m.classList.remove("hidden");
        if (pendingPrompt && !hasCustomName()) {
          const input = document.getElementById("nicknameInput");
          if (input) {
            setTimeout(() => { try { input.focus(); } catch (_) {} }, 30);
          }
        }
      }

      function closeModal(completed = false) {
        const m = document.getElementById("avatarPickerModal");
        if (m) m.classList.add("hidden");
        const banner = document.getElementById("avatarPromptBanner");
        if (banner) {
          banner.textContent = "";
          banner.classList.add("hidden");
        }
        showPromptHint("");
        const cb = pendingPrompt;
        pendingPrompt = null;
        if (completed && cb && cb.onComplete) {
          cb.onComplete();
        } else if (!completed && cb && cb.onCancel) {
          cb.onCancel();
        }
      }

      function getInlineBadgeHtml(sizeClass = "h-7 w-7") {
        const av = getCurrent();
        return `<span class="inline-flex ${sizeClass} shrink-0 overflow-hidden rounded-full border-2 border-[#1e0338] align-middle">${av.svg}</span>`;
      }

      return { getCurrent, getSvgById, getNickname, hasCustomName, setNickname, renderEverywhere, openModal, closeModal, getInlineBadgeHtml };
    })();


    // =========================================================================
    // 2D. RESULTS SCREEN FAKE ADS EASTER EGG (50/50 ON ALMOST WORDS PAGE)
    // =========================================================================
    const FakeAds = (() => {
      const ADS = [
        {
          id: "bloopers_therapy",
          badge: "SPONSORED · NOT ACTUALLY",
          title: "Bloopers Cat Therapy",
          tagline: "Staring silently at your problems since 2024. Licensed in naps, slow blinks & unsolicited judgment.",
          cta: "Book a Nap Session",
          toast: "Bloopers knocked your appointment off the table.",
          gradient: "from-[#1e1b2e] via-[#2b1f42] to-[#171226]",
          accent: "text-[#fde047]",
          btnBg: "bg-[#fde047] text-[#1e0338]",
          svg: `<svg viewBox="0 0 72 72" class="h-16 w-16 shrink-0 rounded-2xl border-2 border-[#fde047]/60 shadow" fill="none">
            <rect width="72" height="72" fill="#312e81"/>
            <path d="M16 32 L18 12 L33 23 Z" fill="#18181b" stroke="#09090b" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M56 32 L54 12 L39 23 Z" fill="#18181b" stroke="#09090b" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M20 28 L21 18 L28 23 Z" fill="#52525b"/>
            <path d="M52 28 L51 18 L44 23 Z" fill="#52525b"/>
            <ellipse cx="36" cy="43" rx="23" ry="19" fill="#18181b" stroke="#09090b" stroke-width="2.2"/>
            <circle cx="27" cy="40" r="5.2" fill="#fde047"/>
            <circle cx="45" cy="40" r="5.2" fill="#fde047"/>
            <ellipse cx="27" cy="40" rx="1.7" ry="4" fill="#09090b"/>
            <ellipse cx="45" cy="40" rx="1.7" ry="4" fill="#09090b"/>
            <circle cx="28.3" cy="38.2" r="1.2" fill="#ffffff"/>
            <circle cx="46.3" cy="38.2" r="1.2" fill="#ffffff"/>
            <circle cx="27" cy="40" r="7.2" stroke="#e2e8f0" stroke-width="1.6"/>
            <circle cx="45" cy="40" r="7.2" stroke="#e2e8f0" stroke-width="1.6"/>
            <line x1="34.2" y1="40" x2="37.8" y2="40" stroke="#e2e8f0" stroke-width="1.6"/>
            <polygon points="36,46 33.6,48.8 38.4,48.8" fill="#f472b6"/>
            <path d="M31.5 51 Q33.8 53.5 36 50.5 Q38.2 53.5 40.5 51" stroke="#a1a1aa" stroke-width="1.8" stroke-linecap="round" fill="none"/>
            <path d="M12 45 L20 46 M12 50 L20 49 M60 45 L52 46 M60 50 L52 49" stroke="#71717a" stroke-width="1.5" stroke-linecap="round"/>
          </svg>`
        },
        {
          id: "jons_mahjong",
          badge: "SPONSORED · PROBABLY LEGIT",
          title: "Jon's Mahjong Tutoring",
          tagline: "Don't know what tile to drop? Ask Jon. Hong Kong mahjong tutoring for sharper discards & winning hands.",
          cta: "Claim Free Tile Lesson",
          toast: "Jon says: 'Just draw the winning tile.'",
          gradient: "from-[#064e3b] via-[#065f46] to-[#022c22]",
          accent: "text-[#6ee7b7]",
          btnBg: "bg-[#34d399] text-[#052e16]",
          svg: `<svg viewBox="0 0 72 72" class="h-16 w-16 shrink-0 rounded-2xl border-2 border-[#6ee7b7]/60 shadow" fill="none">
            <rect width="72" height="72" fill="#065f46"/>
            <rect x="10" y="15" width="24" height="36" rx="5" fill="#fefce8" stroke="#14532d" stroke-width="2.2"/>
            <rect x="10" y="47" width="24" height="5" rx="2" fill="#10b981"/>
            <circle cx="22" cy="26" r="4.5" fill="#dc2626"/>
            <circle cx="22" cy="26" r="2" fill="#fefce8"/>
            <circle cx="17" cy="37" r="3.2" fill="#16a34a"/>
            <circle cx="27" cy="37" r="3.2" fill="#2563eb"/>
            <rect x="38" y="19" width="24" height="36" rx="5" fill="#fefce8" stroke="#14532d" stroke-width="2.2"/>
            <rect x="38" y="51" width="24" height="5" rx="2" fill="#10b981"/>
            <rect x="44" y="25" width="3.5" height="10" rx="1.5" fill="#16a34a"/>
            <rect x="52.5" y="25" width="3.5" height="10" rx="1.5" fill="#16a34a"/>
            <rect x="48.2" y="34" width="3.5" height="11" rx="1.5" fill="#dc2626"/>
          </svg>`
        }
      ];

      function maybeRender() {
        const slot = document.getElementById("resultsPromoCard");
        if (!slot) return;
        // Always show on Almost Words page: 50/50 Bloopers Cat Therapy vs. Jon's Mahjong Tutoring
        const ad = ADS[Math.random() < 0.5 ? 0 : 1];
        slot.classList.remove("hidden");
        slot.innerHTML = `
          <div class="bp-card rounded-2xl bg-gradient-to-r ${ad.gradient} p-2.5 sm:p-3">
            <div class="flex items-center gap-2.5 sm:gap-3">
              <div class="shrink-0 [&>svg]:h-12 [&>svg]:w-12 sm:[&>svg]:h-14 sm:[&>svg]:w-14">${ad.svg}</div>
              <div class="min-w-0 flex-1">
                <div class="text-[9px] font-black uppercase tracking-widest opacity-70 text-white">${ad.badge}</div>
                <div class="font-display text-sm sm:text-base font-black ${ad.accent} leading-tight truncate">${ad.title}</div>
                <p class="mt-0.5 text-[11px] text-white/85 leading-snug line-clamp-2">${ad.tagline}</p>
                <button type="button" data-promo-cta class="mt-1.5 inline-flex items-center rounded-xl ${ad.btnBg} px-2.5 py-1 text-[10px] sm:text-[11px] font-black shadow active:scale-95 transition">
                  ${ad.cta}
                </button>
              </div>
            </div>
          </div>
        `;
        const ctaBtn = slot.querySelector("[data-promo-cta]");
        if (ctaBtn) {
          ctaBtn.addEventListener("click", () => {
            if (typeof showUpdateToast === "function") {
              showUpdateToast(ad.toast, false);
            }
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
          });
        }
      }

      return { maybeRender };
    })();
