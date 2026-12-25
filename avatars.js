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
          id: "hamster",
          name: "Hamster",
          svg: `<svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
            <rect width="64" height="64" fill="#fce7f3"/>
            <circle cx="17" cy="21" r="6.5" fill="#f59e0b" stroke="#4a2511" stroke-width="2.4"/>
            <circle cx="47" cy="21" r="6.5" fill="#f59e0b" stroke="#4a2511" stroke-width="2.4"/>
            <circle cx="17.2" cy="21.2" r="3.4" fill="#fbcfe8"/>
            <circle cx="46.8" cy="21.2" r="3.4" fill="#fbcfe8"/>
            <path d="M14 35 C14 23 22 18 32 18 C42 18 50 23 50 35 C54 39 54 48 48 53 C43 57 38 57 32 57 C26 57 21 57 16 53 C10 48 10 39 14 35 Z" fill="#f5b064" stroke="#4a2511" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M29 19.3 Q32 18.8 35 19.3 L34.2 31.2 Q32 33 29.8 31.2 Z" fill="#fffbeb"/>
            <path d="M13 42 C13 36 21 35 32 38 C43 35 51 36 51 42 C52 50 45 55.6 32 55.6 C19 55.6 12 50 13 42 Z" fill="#fffbeb"/>
            <circle cx="23.5" cy="34.5" r="3.1" fill="#291202"/>
            <circle cx="40.5" cy="34.5" r="3.1" fill="#291202"/>
            <circle cx="24.5" cy="33.4" r="1.15" fill="#ffffff"/>
            <circle cx="41.5" cy="33.4" r="1.15" fill="#ffffff"/>
            <ellipse cx="18" cy="43.5" rx="4.6" ry="3.1" fill="#fda4af" opacity="0.82"/>
            <ellipse cx="46" cy="43.5" rx="4.6" ry="3.1" fill="#fda4af" opacity="0.82"/>
            <path d="M10.5 41.2 L15.5 42 M10.5 45 L15.5 44.4 M53.5 41.2 L48.5 42 M53.5 45 L48.5 44.4" stroke="#78350f" stroke-width="1.4" stroke-linecap="round" opacity="0.65"/>
            <rect x="30.6" y="42.5" width="2.8" height="2.7" rx="0.8" fill="#ffffff" stroke="#4a2511" stroke-width="1.2"/>
            <path d="M27.8 42.6 Q29.9 45.2 32 42.2 Q34.1 45.2 36.2 42.6" stroke="#4a2511" stroke-width="2" stroke-linecap="round" fill="none"/>
            <ellipse cx="32" cy="39" rx="2.5" ry="1.8" fill="#fb7185"/>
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
        },
        {
          id: "blooper",
          name: "Blooper",
          svg: `<img src="data:image/jpeg;base64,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" alt="Blooper" class="h-full w-full object-cover" style="object-fit:cover;width:100%;height:100%;display:block;" />`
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
        if (typeof DailyLeaderboardUI !== "undefined" && typeof DailyLeaderboardUI.invalidateCache === "function") {
          try { DailyLeaderboardUI.invalidateCache(); } catch (_) {}
          if (typeof DailyLeaderboardUI.refreshLobbySelfName === "function") {
            try { DailyLeaderboardUI.refreshLobbySelfName(); } catch (_) {}
          }
        }
      }

      function setNickname(raw) {
        currentNickname = sanitizeNickname(raw);
        try { localStorage.setItem(NICKNAME_KEY, currentNickname); } catch (_) {}
        renderEverywhere();
        syncLiveProfile();
        if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("profile");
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
          input.value = currentNickname === "You" ? "" : currentNickname;
          input.placeholder = "Your name";
        }
        if (countEl) countEl.textContent = `${input.value.length}/10`;
        if (!nickWired) {
          nickWired = true;
          input.addEventListener("input", () => {
            if (input.value.length > 10) input.value = input.value.slice(0, 10);
            if (countEl) countEl.textContent = `${input.value.length}/10`;
            const raw = input.value;
            if (raw && cleanRawNickname(raw) !== raw.trim().replace(/\s+/g, " ")) {
              showPromptHint("Letters, numbers & basic symbols only (1–10 chars).");
            } else {
              showPromptHint("");
            }
          });
          const commitNick = () => {
            const raw = input.value;
            const cleaned = cleanRawNickname(raw);
            if (pendingPrompt && pendingPrompt.requireCustomName) {
              if (!cleaned || cleaned.toLowerCase() === "you") {
                showPromptHint(raw.trim() && !cleaned
                  ? "Letters, numbers & basic symbols only (1–10 chars)."
                  : "Enter a custom name (not 'You') to continue.");
                try { input.focus(); } catch (_) {}
                return;
              }
            }
            setNickname(raw.trim() ? raw : "You");
            input.value = currentNickname === "You" ? "" : currentNickname;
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
                ? "avatar-opt-active"
                : "border-white/15 bg-white/5 hover:bg-white/10"
            }">
              <span class="block h-12 w-12 overflow-hidden rounded-full border-2 border-[#1e0338] shadow">${a.svg}</span>
              <span class="text-[10px] font-extrabold leading-tight truncate max-w-full ${active ? "avatar-opt-active-lbl" : "text-white"}">${a.name}</span>
            </button>
          `;
        }).join("");

        const applyAvatarSelectionStyles = (selectedId) => {
          grid.querySelectorAll("[data-avatar-id]").forEach(b => {
            const isSel = b.dataset.avatarId === selectedId;
            b.classList.toggle("avatar-opt-active", isSel);
            b.classList.toggle("border-white/15", !isSel);
            b.classList.toggle("bg-white/5", !isSel);
            const lbl = b.querySelector("span:last-child");
            if (lbl) {
              lbl.classList.toggle("avatar-opt-active-lbl", isSel);
              lbl.classList.toggle("text-white", !isSel);
            }
          });
        };

        grid.querySelectorAll("[data-avatar-id]").forEach(btn => {
          btn.addEventListener("click", () => {
            currentId = btn.dataset.avatarId;
            try { localStorage.setItem(STORAGE_KEY, currentId); } catch (_) {}
            if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("profile");
            applyAvatarSelectionStyles(currentId);
            const input = document.getElementById("nicknameInput");
            if (pendingPrompt && pendingPrompt.requireCustomName) {
              const cleaned = input ? cleanRawNickname(input.value) : "";
              renderEverywhere();
              if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
              if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
              if (!cleaned || cleaned.toLowerCase() === "you") {
                showPromptHint("Avatar picked! Now enter your name above and tap Done.");
                if (input) try { input.focus(); } catch (_) {}
              } else {
                showPromptHint("Tap Done when ready!");
              }
              return;
            }
            if (input && input.value.trim()) {
              setNickname(input.value);
            } else {
              syncLiveProfile();
              renderEverywhere();
            }
            if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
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
          gradient: "promo-card-cat",
          accent: "promo-accent-cat",
          btnBg: "promo-btn-cat",
          svg: `<svg viewBox="0 0 72 72" class="h-12 w-12 shrink-0 rounded-2xl border-2 border-[#fde047]/60 shadow" fill="none">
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
          gradient: "promo-card-mahjong",
          accent: "promo-accent-mahjong",
          btnBg: "promo-btn-mahjong",
          svg: `<svg viewBox="0 0 72 72" class="h-12 w-12 shrink-0 rounded-2xl border-2 border-[#6ee7b7]/60 shadow" fill="none">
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
          <div class="bp-card relative rounded-2xl ${ad.gradient} p-2.5 pr-8">
            <button type="button" data-promo-dismiss aria-label="Dismiss" class="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-xs font-extrabold text-white/80 hover:bg-white/20">✕</button>
            <div class="flex items-center gap-2.5">
              <div class="shrink-0">${ad.svg}</div>
              <div class="min-w-0 flex-1">
                <div class="text-[9px] font-black uppercase tracking-widest opacity-70 text-white">${ad.badge}</div>
                <div class="font-display text-sm font-black ${ad.accent} leading-tight truncate">${ad.title}</div>
                <p class="mt-0.5 text-[11px] text-white/85 leading-snug line-clamp-2">${ad.tagline}</p>
                <button type="button" data-promo-cta class="mt-1.5 inline-flex items-center rounded-xl ${ad.btnBg} px-2.5 py-1 text-[10px] font-black shadow active:scale-95 transition">
                  ${ad.cta}
                </button>
              </div>
            </div>
          </div>
        `;
        const dismiss = () => {
          slot.classList.add("hidden");
          slot.innerHTML = "";
        };
        const dismissBtn = slot.querySelector("[data-promo-dismiss]");
        if (dismissBtn) dismissBtn.addEventListener("click", dismiss);
        const ctaBtn = slot.querySelector("[data-promo-cta]");
        if (ctaBtn) {
          ctaBtn.addEventListener("click", () => {
            if (typeof showUpdateToast === "function") {
              showUpdateToast(ad.toast, false);
            }
            if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
            dismiss();
          });
        }
      }

      return { maybeRender };
    })();
