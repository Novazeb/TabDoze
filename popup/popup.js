import { getWhitelist, saveWhitelist, saveSettings } from "../lib/storage.js";
import { THEMES, applyDocumentTheme } from "../lib/theme.js";

const el = {
  loading: document.getElementById("state-loading"),
  error: document.getElementById("state-error"),
  content: document.getElementById("popup-content"),
  themeCaption: document.getElementById("theme-caption"),
  btnAutoSleep: document.getElementById("btn-autosleep"),
  statActive: document.getElementById("stat-active"),
  statSleeping: document.getElementById("stat-sleeping"),
  statProtected: document.getElementById("stat-protected"),
  statSleepable: document.getElementById("stat-sleepable"),
  proportionBar: document.getElementById("proportion-bar"),
  barActive: document.getElementById("bar-active"),
  barSleep: document.getElementById("bar-sleep"),
  btnSleepOthers: document.getElementById("btn-sleep-others"),
  btnParkOthers: document.getElementById("btn-park-others"),
  btnParkSleeping: document.getElementById("btn-park-sleeping"),
  btnParkCurrent: document.getElementById("btn-park-current"),
  siteInitial: document.getElementById("site-initial"),
  siteDomain: document.getElementById("site-domain"),
  siteHint: document.getElementById("site-hint"),
  btnWhitelist: document.getElementById("btn-whitelist-toggle"),
  feedback: document.getElementById("feedback"),
  footerSessions: document.getElementById("footer-sessions"),
  btnOpenOptions: document.getElementById("btn-open-options")
};

let currentStatus = null;
let feedbackTimer = null;

const DEFAULT_FEEDBACK = "Data 100% lokal di perangkat Anda.";

function showFeedback(text) {
  el.feedback.textContent = text;
  el.feedback.dataset.tone = "active";
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    el.feedback.textContent = DEFAULT_FEEDBACK;
    delete el.feedback.dataset.tone;
  }, 4000);
}

function renderThemeCaption() {
  const key = applyDocumentTheme((nextKey) => {
    const info = THEMES[nextKey];
    el.themeCaption.textContent = `Tema ${info.label}`;
  });
  const info = THEMES[key];
  el.themeCaption.textContent = `Tema ${info.label}`;
}

function renderStatus(status) {
  currentStatus = status;
  renderThemeCaption();

  el.btnAutoSleep.setAttribute("aria-pressed", String(status.settings.autoSleepEnabled));
  el.btnAutoSleep.textContent = status.settings.autoSleepEnabled
    ? `Auto · ${status.settings.idleMinutes}m`
    : "Auto mati";

  el.statActive.textContent = String(status.activeCount);
  el.statSleeping.textContent = String(status.sleepingCount);
  el.statProtected.textContent = `${status.protectedCount} terlindungi`;
  el.statSleepable.textContent = `${status.sleepableCount} siap ditidurkan`;

  // Window-only bar: keeps live active/sleeping proportions clear regardless of archive size.
  const windowTotal = Math.max(1, status.activeCount + status.sleepingCount);
  const wActive = Math.round((status.activeCount / windowTotal) * 100);
  const wSleep = Math.max(0, 100 - wActive);
  el.barActive.hidden = status.activeCount === 0;
  el.barSleep.hidden = status.sleepingCount === 0;
  el.barActive.style.width = `${status.activeCount > 0 ? Math.max(wActive, 4) : 0}%`;
  el.barSleep.style.width = `${status.sleepingCount > 0 ? Math.max(wSleep, 4) : 0}%`;
  el.proportionBar.setAttribute(
    "aria-label",
    `Jendela aktif: ${status.activeCount} tab aktif dan ${status.sleepingCount} tab tertidur`
  );

  el.btnSleepOthers.textContent = `Sleep Tab Lain (${status.sleepableCount})`;
  el.btnSleepOthers.disabled = status.sleepableCount === 0;
  el.btnSleepOthers.title = status.sleepableCount === 0
    ? "Tidak ada tab lain yang memenuhi syarat untuk ditidurkan"
    : "Tidurkan semua tab lain yang tidak terlindungi";

  el.btnParkOthers.disabled = status.parkableOthersCount === 0;
  el.btnParkOthers.textContent = status.parkableOthersCount > 0
    ? `Parkir Tab Lain (${status.parkableOthersCount})`
    : "Parkir Tab Lain";
  el.btnParkOthers.title = status.parkableOthersCount === 0
    ? "Tidak ada tab non-aktif di luar pin/sistem untuk diparkir"
    : "Simpan dan tutup semua tab lain (non-pinned)";

  el.btnParkSleeping.disabled = status.parkableSleepingCount === 0;
  el.btnParkSleeping.textContent = status.parkableSleepingCount > 0
    ? `Parkir Tidur (${status.parkableSleepingCount})`
    : "Parkir Tidur";
  el.btnParkSleeping.title = status.parkableSleepingCount === 0
    ? "Belum ada tab tertidur untuk diparkir"
    : "Simpan dan tutup tab yang sedang tertidur";

  el.btnParkCurrent.disabled = !status.activeIsParkable;
  el.btnParkCurrent.title = status.activeIsParkable
    ? "Simpan tab ini ke arsip lalu tutup"
    : "Tab ini adalah halaman sistem atau sedang di-pin";

  if (status.activeIsSystem || !status.activeDomain) {
    el.siteInitial.textContent = "!";
    el.siteDomain.textContent = "Halaman sistem";
    el.siteHint.textContent = "Otomatis dilindungi";
    el.btnWhitelist.setAttribute("aria-checked", "false");
    el.btnWhitelist.disabled = true;
  } else {
    el.siteInitial.textContent = status.activeDomain.charAt(0).toUpperCase();
    el.siteDomain.textContent = status.activeDomain;
    el.siteHint.textContent = status.isWhitelisted ? "Dilindungi dari auto-sleep" : "Jangan tidurkan situs ini";
    el.btnWhitelist.setAttribute("aria-checked", String(status.isWhitelisted));
    el.btnWhitelist.disabled = false;
  }

  el.footerSessions.textContent = `${status.sessionCount} sesi · ${status.parkedCount} tab diparkir`;
  el.loading.hidden = true;
  el.error.hidden = true;
  el.content.hidden = false;
}

async function send(type) {
  const res = await chrome.runtime.sendMessage({ type });
  if (res?.error) throw new Error(res.error);
  return res;
}

async function refresh() {
  try {
    const status = await send("tabdoze:getStatus");
    renderStatus(status);
  } catch (err) {
    el.loading.hidden = true;
    el.content.hidden = true;
    el.error.textContent = `Gagal membaca status tab: ${err.message}. Coba buka ulang popup.`;
    el.error.hidden = false;
  }
}

el.btnAutoSleep.addEventListener("click", async () => {
  if (!currentStatus) return;
  const next = !currentStatus.settings.autoSleepEnabled;
  await saveSettings({ autoSleepEnabled: next });
  await refresh();
  showFeedback(next ? `Auto-Sleep aktif (${currentStatus.settings.idleMinutes} menit).` : "Auto-Sleep dimatikan.");
});

el.btnSleepOthers.addEventListener("click", async () => {
  try {
    const res = await send("tabdoze:sleepOthers");
    await refresh();
    if (res.slept === 0) {
      showFeedback("Tidak ada tab lain yang memenuhi syarat untuk ditidurkan.");
    } else {
      const failNote = res.failed > 0 ? ` (${res.failed} ditolak browser)` : "";
      showFeedback(`${res.slept} tab ditidurkan di tab bar${failNote}.`);
    }
  } catch (err) {
    showFeedback(`Gagal menidurkan tab: ${err.message}`);
  }
});

el.btnParkOthers.addEventListener("click", async () => {
  try {
    const res = await send("tabdoze:parkOthers");
    await refresh();
    showFeedback(res.parked > 0 ? `${res.parked} tab diparkir ke arsip lokal.` : (res.reason || "Tidak ada tab lain."));
  } catch (err) {
    showFeedback(`Gagal memarkir tab: ${err.message}`);
  }
});

el.btnParkSleeping.addEventListener("click", async () => {
  try {
    const res = await send("tabdoze:parkSleeping");
    await refresh();
    showFeedback(res.parked > 0 ? `${res.parked} tab tertidur dipindahkan ke arsip.` : (res.reason || "Tidak ada tab tertidur."));
  } catch (err) {
    showFeedback(`Gagal memarkir tab tertidur: ${err.message}`);
  }
});

el.btnParkCurrent.addEventListener("click", async () => {
  try {
    const res = await send("tabdoze:parkCurrent");
    if (res.parked > 0) {
      window.close();
      return;
    }
    showFeedback(res.reason || "Tab ini tidak bisa diparkir.");
  } catch (err) {
    showFeedback(`Gagal memarkir tab ini: ${err.message}`);
  }
});

el.btnWhitelist.addEventListener("click", async () => {
  if (!currentStatus || currentStatus.activeIsSystem || !currentStatus.activeDomain) return;
  const domain = currentStatus.activeDomain;
  const list = await getWhitelist();
  const exists = list.includes(domain);
  const next = exists ? list.filter((d) => d !== domain) : [...list, domain];
  await saveWhitelist(next);
  await refresh();
  showFeedback(exists ? `${domain} dihapus dari whitelist.` : `${domain} ditambahkan ke whitelist.`);
});

el.btnOpenOptions.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refresh();
