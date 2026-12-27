import {
  normalizeWhitelistPattern,
  searchSessions,
  exportSessionsMarkdown,
  validateImportedSessions
} from "../lib/rules.js";
import {
  getAllState,
  saveSettings,
  saveWhitelist,
  saveStashes
} from "../lib/storage.js";
import { THEMES, applyDocumentTheme } from "../lib/theme.js";

const IDLE_PRESETS = [5, 15, 30, 60, 120];
const COLLAPSE_THRESHOLD = 5;
const THEME_SCHEDULE = [
  { key: "pagi", label: "Pagi (Hijau)", range: THEMES.pagi.rangeLabel, swatch: THEMES.pagi.accent },
  { key: "sore", label: "Sore (Oranye)", range: THEMES.sore.rangeLabel, swatch: THEMES.sore.accent },
  { key: "malam", label: "Malam (Ungu gelap)", range: THEMES.malam.rangeLabel, swatch: THEMES.malam.accent }
];

const el = {
  topbarTheme: document.getElementById("topbar-theme"),
  toast: document.getElementById("toast"),
  loading: document.getElementById("loading-box"),
  error: document.getElementById("error-box"),
  panels: {
    archive: document.getElementById("panel-archive"),
    rules: document.getElementById("panel-rules"),
    data: document.getElementById("panel-data")
  },
  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  searchInput: document.getElementById("search-input"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  chkRemoveOnOpen: document.getElementById("chk-remove-on-open"),
  sessionsList: document.getElementById("sessions-list"),
  btnAutoSleep: document.getElementById("btn-toggle-autosleep"),
  idleOptions: document.getElementById("idle-options"),
  chkPinned: document.getElementById("chk-pinned"),
  chkAudio: document.getElementById("chk-audio"),
  chkInactiveWin: document.getElementById("chk-inactive-win"),
  chkBadge: document.getElementById("chk-badge"),
  themeSchedule: document.getElementById("theme-schedule"),
  whitelistForm: document.getElementById("whitelist-form"),
  whitelistInput: document.getElementById("whitelist-input"),
  whitelistList: document.getElementById("whitelist-list"),
  btnExportJson: document.getElementById("btn-export-json"),
  btnExportMd: document.getElementById("btn-export-md"),
  btnImportJson: document.getElementById("btn-import-json"),
  importFile: document.getElementById("import-file")
};

let appState = null;
let activeTab = "archive";
let searchQuery = "";
let renamingId = null;
let confirmDeleteId = null;
const expandedSessions = new Set();
let toastTimer = null;

function updateTabCounts() {
  if (!appState) return;
  const archiveBtn = document.getElementById("tab-archive");
  const dataBtn = document.getElementById("tab-data");
  if (archiveBtn) archiveBtn.textContent = `Arsip Parkir (${appState.stashes.length})`;
  if (dataBtn) dataBtn.textContent = `Whitelist & Data (${appState.whitelist.length})`;
}

function notify(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 4500);
}

function renderThemeSchedule(activeKey) {
  el.themeSchedule.textContent = "";
  for (const item of THEME_SCHEDULE) {
    const isActive = item.key === activeKey;
    const card = document.createElement("div");
    card.className = "theme-item";
    card.dataset.active = String(isActive);

    const top = document.createElement("div");
    top.className = "theme-item-top";
    const label = document.createElement("span");
    label.textContent = item.label;
    const dot = document.createElement("span");
    dot.className = "swatch-dot";
    dot.style.background = item.swatch;
    dot.setAttribute("aria-hidden", "true");
    top.append(label, dot);

    const range = document.createElement("div");
    range.className = "theme-item-range";
    range.textContent = isActive ? `${item.range} · Aktif` : item.range;

    card.append(top, range);
    el.themeSchedule.append(card);
  }
}

function updateThemeUI() {
  const activeKey = applyDocumentTheme((nextKey) => {
    const info = THEMES[nextKey];
    el.topbarTheme.textContent = `Tema ${info.label} • ${info.rangeLabel}`;
    renderThemeSchedule(nextKey);
    chrome.runtime.sendMessage({ type: "tabdoze:updateBadge" }).catch(() => {});
  });
  const info = THEMES[activeKey];
  el.topbarTheme.textContent = `Tema ${info.label} • ${info.rangeLabel}`;
  renderThemeSchedule(activeKey);
}

function switchTab(nextTab, focusButton = false) {
  activeTab = nextTab;
  for (const btn of el.tabButtons) {
    const selected = btn.dataset.tab === nextTab;
    btn.setAttribute("aria-selected", String(selected));
    btn.setAttribute("tabindex", selected ? "0" : "-1");
    if (selected && focusButton) btn.focus();
  }
  for (const [key, panel] of Object.entries(el.panels)) {
    panel.hidden = key !== nextTab;
  }
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderSessions(focusSelector = null) {
  const container = el.sessionsList;
  container.textContent = "";
  updateTabCounts();

  el.btnClearSearch.hidden = !searchQuery.trim();
  const filtered = searchSessions(appState.stashes, searchQuery);

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "state-card";

    const title = document.createElement("h3");
    title.textContent = searchQuery.trim() ? "Tidak ada tab yang cocok" : "Arsip parkir masih kosong";

    const desc = document.createElement("p");
    desc.textContent = searchQuery.trim()
      ? "Coba kata kunci lain atau bersihkan pencarian untuk menampilkan semua sesi."
      : "Buka popup TabDoze lalu klik Parkir Tab Lain untuk menyimpan tab ke arsip lokal.";

    empty.append(title, desc);

    if (searchQuery.trim()) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn-secondary";
      clearBtn.textContent = "Tampilkan semua sesi";
      clearBtn.addEventListener("click", () => {
        searchQuery = "";
        el.searchInput.value = "";
        renderSessions();
      });
      empty.append(clearBtn);
    }

    container.append(empty);
    return;
  }

  for (const session of filtered) {
    const original = appState.stashes.find((s) => s.id === session.id) || session;
    const card = document.createElement("article");
    card.className = "session-card";
    card.dataset.sessionId = session.id;

    const head = document.createElement("div");
    head.className = "session-head";

    if (renamingId === session.id) {
      const form = document.createElement("form");
      form.className = "rename-form";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "text-input";
      input.value = original.name;
      input.setAttribute("aria-label", "Nama sesi baru");

      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "btn-primary btn-sm";
      saveBtn.textContent = "Simpan";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn-secondary btn-sm";
      cancelBtn.textContent = "Batal";
      cancelBtn.addEventListener("click", () => {
        renamingId = null;
        renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .btn-rename`);
      });

      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          renamingId = null;
          renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .btn-rename`);
        }
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const trimmed = input.value.trim();
        if (!trimmed) return;
        appState.stashes = appState.stashes.map((s) =>
          s.id === session.id ? { ...s, name: trimmed } : s
        );
        await saveStashes(appState.stashes);
        renamingId = null;
        renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .btn-rename`);
        notify("Nama sesi diperbarui.");
      });

      form.append(input, saveBtn, cancelBtn);
      head.append(form);
      setTimeout(() => input.focus(), 0);
    } else {
      const meta = document.createElement("div");
      meta.className = "session-meta";
      const nameEl = document.createElement("div");
      nameEl.className = "session-name";
      nameEl.textContent = session.name;
      const countEl = document.createElement("div");
      countEl.className = "session-count tabular";
      countEl.textContent = `${session.tabs.length} tab`;
      meta.append(nameEl, countEl);

      const actions = document.createElement("div");
      actions.className = "session-actions";

      const openAllBtn = document.createElement("button");
      openAllBtn.type = "button";
      openAllBtn.className = "btn-primary btn-sm";
      openAllBtn.textContent = "Buka sesi";
      openAllBtn.addEventListener("click", async () => {
        for (const t of session.tabs) {
          await chrome.tabs.create({ url: t.url, active: false });
        }
        if (el.chkRemoveOnOpen.checked) {
          appState.stashes = appState.stashes.filter((s) => s.id !== session.id);
          await saveStashes(appState.stashes);
          renderSessions();
        }
        notify(`${session.tabs.length} tab dari "${session.name}" dibuka.`);
      });

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn-secondary btn-sm btn-rename";
      renameBtn.textContent = "Ganti nama";
      renameBtn.addEventListener("click", () => {
        renamingId = session.id;
        confirmDeleteId = null;
        renderSessions();
      });

      actions.append(openAllBtn, renameBtn);

      if (confirmDeleteId === session.id) {
        const yesBtn = document.createElement("button");
        yesBtn.type = "button";
        yesBtn.className = "btn-danger btn-confirm-del";
        yesBtn.textContent = "Yakin hapus";
        yesBtn.addEventListener("click", async () => {
          appState.stashes = appState.stashes.filter((s) => s.id !== session.id);
          expandedSessions.delete(session.id);
          await saveStashes(appState.stashes);
          confirmDeleteId = null;
          renderSessions();
          notify(`Sesi "${session.name}" dihapus.`);
        });

        const noBtn = document.createElement("button");
        noBtn.type = "button";
        noBtn.className = "btn-secondary btn-sm";
        noBtn.textContent = "Batal";
        noBtn.addEventListener("click", () => {
          confirmDeleteId = null;
          renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .btn-del`);
        });

        actions.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            confirmDeleteId = null;
            renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .btn-del`);
          }
        });

        actions.append(yesBtn, noBtn);
        setTimeout(() => yesBtn.focus(), 0);
      } else {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-danger btn-del";
        delBtn.textContent = "Hapus";
        delBtn.addEventListener("click", () => {
          confirmDeleteId = session.id;
          renamingId = null;
          renderSessions();
        });
        actions.append(delBtn);
      }

      head.append(meta, actions);
    }

    const list = document.createElement("ul");
    list.className = "tab-list";

    const shouldCollapse = !searchQuery.trim() && session.tabs.length > COLLAPSE_THRESHOLD && !expandedSessions.has(session.id);
    const visibleTabs = shouldCollapse ? session.tabs.slice(0, COLLAPSE_THRESHOLD) : session.tabs;

    for (const tab of visibleTabs) {
      const li = document.createElement("li");
      li.className = "tab-row";

      const wrap = document.createElement("div");
      wrap.className = "tab-link-wrap";

      const badge = document.createElement("div");
      badge.className = "domain-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = (tab.domain || tab.title || "?").charAt(0).toUpperCase();

      const info = document.createElement("div");
      info.className = "tab-info";

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "tab-open";
      openBtn.textContent = tab.title || tab.url;
      openBtn.title = tab.url;
      openBtn.addEventListener("click", async () => {
        await chrome.tabs.create({ url: tab.url, active: true });
        if (el.chkRemoveOnOpen.checked) {
          removeSingleTab(session.id, tab.url);
        }
      });

      const domainEl = document.createElement("div");
      domainEl.className = "tab-domain";
      domainEl.textContent = tab.domain || tab.url;

      info.append(openBtn, domainEl);
      wrap.append(badge, info);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "whitelist-remove";
      removeBtn.textContent = "Hapus";
      removeBtn.setAttribute("aria-label", `Hapus ${tab.title || tab.url}`);
      removeBtn.addEventListener("click", () => removeSingleTab(session.id, tab.url));

      li.append(wrap, removeBtn);
      list.append(li);
    }

    card.append(head, list);

    if (!searchQuery.trim() && session.tabs.length > COLLAPSE_THRESHOLD) {
      const expandBar = document.createElement("div");
      expandBar.className = "session-expand";
      const isExpanded = expandedSessions.has(session.id);
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn-secondary btn-sm";
      toggleBtn.setAttribute("aria-expanded", String(isExpanded));
      toggleBtn.textContent = isExpanded
        ? "Ringkas daftar tab"
        : `Tampilkan ${session.tabs.length - COLLAPSE_THRESHOLD} tab lainnya`;
      toggleBtn.addEventListener("click", () => {
        if (isExpanded) expandedSessions.delete(session.id);
        else expandedSessions.add(session.id);
        renderSessions(`[data-session-id="${CSS.escape(session.id)}"] .session-expand button`);
      });
      expandBar.append(toggleBtn);
      card.append(expandBar);
    }

    container.append(card);
  }

  if (focusSelector) {
    const target = container.querySelector(focusSelector);
    if (target) target.focus();
  }
}

async function removeSingleTab(sessionId, url) {
  appState.stashes = appState.stashes
    .map((s) => (s.id === sessionId ? { ...s, tabs: s.tabs.filter((t) => t.url !== url) } : s))
    .filter((s) => s.tabs.length > 0);
  await saveStashes(appState.stashes);
  renderSessions();
}

function renderRules() {
  const s = appState.settings;
  el.btnAutoSleep.setAttribute("aria-checked", String(s.autoSleepEnabled));
  el.chkPinned.checked = Boolean(s.protectPinned);
  el.chkAudio.checked = Boolean(s.protectAudio);
  el.chkInactiveWin.checked = Boolean(s.skipInactiveWindows);
  el.chkBadge.checked = Boolean(s.showBadge);

  el.idleOptions.textContent = "";
  for (const minutes of IDLE_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn tabular";
    btn.textContent = `${minutes} menit`;
    btn.setAttribute("aria-pressed", String(s.autoSleepEnabled && s.idleMinutes === minutes));
    btn.addEventListener("click", async () => {
      appState.settings = await saveSettings({ autoSleepEnabled: true, idleMinutes: minutes });
      renderRules();
      notify(`Ambang idle diatur ke ${minutes} menit.`);
    });
    el.idleOptions.append(btn);
  }
}

function renderWhitelist() {
  el.whitelistList.textContent = "";
  updateTabCounts();
  if (appState.whitelist.length === 0) {
    const empty = document.createElement("p");
    empty.className = "setting-desc";
    empty.textContent = "Belum ada domain di whitelist.";
    el.whitelistList.append(empty);
    return;
  }

  for (const domain of appState.whitelist) {
    const chip = document.createElement("span");
    chip.className = "whitelist-chip";
    const text = document.createElement("span");
    text.textContent = domain;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "whitelist-remove";
    remove.textContent = "Hapus";
    remove.setAttribute("aria-label", `Hapus ${domain} dari whitelist`);
    remove.addEventListener("click", async () => {
      appState.whitelist = await saveWhitelist(appState.whitelist.filter((d) => d !== domain));
      renderWhitelist();
      notify(`${domain} dihapus dari whitelist.`);
    });
    chip.append(text, remove);
    el.whitelistList.append(chip);
  }
}

async function init() {
  try {
    appState = await getAllState();
    updateThemeUI();
    renderSessions();
    renderRules();
    renderWhitelist();
    el.loading.hidden = true;
    el.error.hidden = true;
    switchTab(activeTab);
  } catch (err) {
    el.loading.hidden = true;
    el.error.textContent = `Gagal memuat data lokal: ${err.message}. Muat ulang halaman ini.`;
    el.error.hidden = false;
  }
}

for (const [idx, btn] of el.tabButtons.entries()) {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  btn.addEventListener("keydown", (e) => {
    let targetIdx = null;
    if (e.key === "ArrowRight") targetIdx = (idx + 1) % el.tabButtons.length;
    else if (e.key === "ArrowLeft") targetIdx = (idx - 1 + el.tabButtons.length) % el.tabButtons.length;
    else if (e.key === "Home") targetIdx = 0;
    else if (e.key === "End") targetIdx = el.tabButtons.length - 1;
    if (targetIdx !== null) {
      e.preventDefault();
      switchTab(el.tabButtons[targetIdx].dataset.tab, true);
    }
  });
}

el.searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderSessions();
});

el.btnClearSearch.addEventListener("click", () => {
  searchQuery = "";
  el.searchInput.value = "";
  renderSessions();
});

el.btnAutoSleep.addEventListener("click", async () => {
  const next = !appState.settings.autoSleepEnabled;
  appState.settings = await saveSettings({ autoSleepEnabled: next });
  renderRules();
  notify(next ? "Auto-Sleep diaktifkan." : "Auto-Sleep dimatikan.");
});

el.chkPinned.addEventListener("change", async (e) => {
  appState.settings = await saveSettings({ protectPinned: e.target.checked });
  notify(`Proteksi tab pinned ${e.target.checked ? "aktif" : "mati"}.`);
});

el.chkAudio.addEventListener("change", async (e) => {
  appState.settings = await saveSettings({ protectAudio: e.target.checked });
  notify(`Proteksi tab audio ${e.target.checked ? "aktif" : "mati"}.`);
});

el.chkInactiveWin.addEventListener("change", async (e) => {
  appState.settings = await saveSettings({ skipInactiveWindows: e.target.checked });
  notify(`Lewati jendela non-aktif ${e.target.checked ? "aktif" : "mati"}.`);
});

el.chkBadge.addEventListener("change", async (e) => {
  appState.settings = await saveSettings({ showBadge: e.target.checked });
  chrome.runtime.sendMessage({ type: "tabdoze:updateBadge" }).catch(() => {});
  notify(`Angka ikon toolbar ${e.target.checked ? "ditampilkan" : "disembunyikan"}.`);
});

el.whitelistForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const normalized = normalizeWhitelistPattern(el.whitelistInput.value);
  if (!normalized) {
    notify("Masukkan domain yang valid, misalnya github.com atau *.google.com.");
    return;
  }
  if (appState.whitelist.includes(normalized)) {
    notify(`${normalized} sudah ada di whitelist.`);
    return;
  }
  appState.whitelist = await saveWhitelist([...appState.whitelist, normalized]);
  el.whitelistInput.value = "";
  renderWhitelist();
  notify(`${normalized} ditambahkan ke whitelist.`);
});

el.btnExportJson.addEventListener("click", () => {
  const payload = JSON.stringify({
    exportedAt: new Date().toISOString(),
    app: "TabDoze",
    sessions: appState.stashes
  }, null, 2);
  downloadFile("tabdoze-arsip.json", payload, "application/json");
  notify("Arsip diekspor ke tabdoze-arsip.json.");
});

el.btnExportMd.addEventListener("click", () => {
  const md = exportSessionsMarkdown(appState.stashes);
  downloadFile("tabdoze-arsip.md", md, "text/markdown;charset=utf-8");
  notify("Arsip diekspor ke tabdoze-arsip.md.");
});

el.btnImportJson.addEventListener("click", () => {
  el.importFile.value = "";
  el.importFile.click();
});

el.importFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const check = validateImportedSessions(parsed);
    if (!check.valid) {
      notify(check.error);
      return;
    }
    const existingIds = new Set(appState.stashes.map((s) => s.id));
    const added = check.sessions.filter((s) => !existingIds.has(s.id));
    if (added.length === 0) {
      notify("Semua sesi dalam file tersebut sudah ada di arsip lokal.");
      return;
    }
    appState.stashes = [...added, ...appState.stashes];
    await saveStashes(appState.stashes);
    renderSessions();
    notify(`${added.length} sesi berhasil diimpor.`);
  } catch {
    notify("File JSON tidak bisa dibaca atau formatnya rusak.");
  }
});

init();
