import {
  isSystemUrl,
  extractDomain,
  matchWhitelist,
  shouldDiscardTab,
  isParkableTab,
  buildSession
} from "./lib/rules.js";
import {
  getAllState,
  getSettings,
  getLastActive,
  saveLastActive,
  getStashes,
  saveStashes
} from "./lib/storage.js";
import { THEMES, resolveThemeByHour } from "./lib/theme.js";

const ALARM_NAME = "tabdoze-sweep";

let lastActiveQueue = Promise.resolve();

function updateLastActive(mutator) {
  lastActiveQueue = lastActiveQueue
    .then(async () => {
      const map = await getLastActive();
      const changed = mutator(map);
      if (changed) {
        await saveLastActive(map);
      }
    })
    .catch(() => {});
  return lastActiveQueue;
}

async function reconcileLastActive(tabs) {
  const now = Date.now();
  const liveIds = new Set(tabs.map((t) => String(t.id)));
  await updateLastActive((map) => {
    let changed = false;
    for (const key of Object.keys(map)) {
      if (!liveIds.has(key)) {
        delete map[key];
        changed = true;
      }
    }
    for (const tab of tabs) {
      const key = String(tab.id);
      if (typeof map[key] !== "number" || !Number.isFinite(map[key])) {
        // Initialize unknown tabs to now so restart never discards everything at once.
        map[key] = now;
        changed = true;
      }
    }
    return changed;
  });
}

let lastIconTheme = null;

async function refreshToolbarIcon(themeKey) {
  if (themeKey === lastIconTheme || typeof OffscreenCanvas === "undefined") return;
  try {
    const color = THEMES[themeKey].accent;
    const imageData = {};
    for (const size of [16, 32]) {
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext("2d");
      const r = size * 0.24;
      // Rounded accent chip matching the in-popup brand mark.
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(0.5, 0.5, size - 1, size - 1, r);
      ctx.fill();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1, size / 16);
      ctx.stroke();

      // White crescent moon carved with even-odd masking via composite.
      const moonCanvas = new OffscreenCanvas(size, size);
      const mctx = moonCanvas.getContext("2d");
      mctx.fillStyle = "#FFFFFF";
      mctx.beginPath();
      mctx.arc(size * 0.5, size * 0.5, size * 0.28, 0, Math.PI * 2);
      mctx.fill();
      mctx.globalCompositeOperation = "destination-out";
      mctx.beginPath();
      mctx.arc(size * 0.62, size * 0.4, size * 0.23, 0, Math.PI * 2);
      mctx.fill();
      ctx.drawImage(moonCanvas, 0, 0);

      imageData[size] = ctx.getImageData(0, 0, size, size);
    }
    await chrome.action.setIcon({ imageData });
    lastIconTheme = themeKey;
  } catch {
    // Fall back to static PNG icons if OffscreenCanvas is unavailable.
  }
}

async function refreshBadge() {
  try {
    const [settings, tabs] = await Promise.all([
      getSettings(),
      chrome.tabs.query({})
    ]);

    const themeKey = resolveThemeByHour(new Date().getHours());
    await refreshToolbarIcon(themeKey);

    if (!settings.showBadge) {
      await chrome.action.setBadgeText({ text: "" });
      return;
    }

    const activeNormalCount = tabs.filter((t) => !t.discarded && !isSystemUrl(t.url)).length;
    const badgeColor = THEMES[themeKey].badgeColor;

    await chrome.action.setBadgeBackgroundColor({ color: badgeColor });
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
    await chrome.action.setBadgeText({ text: activeNormalCount > 0 ? String(activeNormalCount) : "" });
  } catch {
    // Badge API errors must not break background sweep.
  }
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  }
}

async function getActiveWindowId() {
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    return win?.id ?? null;
  } catch {
    return null;
  }
}

async function sweepTabs({ manual = false, windowId = null } = {}) {
  const now = Date.now();
  const [state, tabs, activeWindowId] = await Promise.all([
    getAllState(),
    chrome.tabs.query(windowId !== null ? { windowId } : {}),
    getActiveWindowId()
  ]);

  if (!manual && !state.settings.autoSleepEnabled) {
    await refreshBadge();
    return { slept: 0, failed: 0 };
  }

  let slept = 0;
  let failed = 0;
  const newlyTouched = {};

  for (const tab of tabs) {
    const key = String(tab.id);
    if (typeof state.lastActive[key] !== "number") {
      newlyTouched[key] = now;
    }
    const eligible = shouldDiscardTab(tab, {
      now,
      lastActiveAt: state.lastActive[key],
      settings: state.settings,
      whitelist: state.whitelist,
      activeWindowId,
      manual
    });
    if (!eligible) continue;
    try {
      await chrome.tabs.discard(tab.id);
      slept++;
    } catch {
      failed++;
    }
  }

  if (Object.keys(newlyTouched).length > 0) {
    await updateLastActive((map) => {
      let changed = false;
      for (const [k, ts] of Object.entries(newlyTouched)) {
        if (typeof map[k] !== "number") {
          map[k] = ts;
          changed = true;
        }
      }
      return changed;
    });
  }

  await refreshBadge();
  return { slept, failed };
}

async function parkTabs({ mode = "others" } = {}) {
  const currentWindow = await chrome.windows.getLastFocused({ windowTypes: ["normal"], populate: true });
  const tabs = currentWindow?.tabs || [];
  if (tabs.length === 0) {
    return { parked: 0, session: null, reason: "Tidak ada tab di jendela aktif." };
  }

  let candidates = [];
  if (mode === "current") {
    candidates = tabs.filter((t) => t.active && isParkableTab(t, { includeActive: true }));
  } else if (mode === "sleeping") {
    candidates = tabs.filter((t) => isParkableTab(t, { onlyDiscarded: true }));
  } else {
    candidates = tabs.filter((t) => isParkableTab(t));
  }

  if (candidates.length === 0) {
    if (mode === "current") {
      return { parked: 0, session: null, reason: "Tab ini tidak bisa diparkir (halaman sistem atau di-pin)." };
    }
    if (mode === "sleeping") {
      return { parked: 0, session: null, reason: "Tidak ada tab tertidur yang bisa diparkir." };
    }
    return { parked: 0, session: null, reason: "Tidak ada tab lain yang bisa diparkir." };
  }

  const session = buildSession(candidates, Date.now());
  if (!session) {
    return { parked: 0, session: null, reason: "Semua tab yang dipilih adalah URL sistem." };
  }

  const stashes = await getStashes();
  await saveStashes([session, ...stashes]);

  // If removing every tab in the window, open Options first so Chrome keeps the window alive.
  if (candidates.length >= tabs.length) {
    await chrome.tabs.create({ url: chrome.runtime.getURL("options/options.html"), windowId: currentWindow.id });
  }

  const idsToRemove = candidates.map((t) => t.id).filter((id) => typeof id === "number");
  if (idsToRemove.length > 0) {
    try {
      await chrome.tabs.remove(idsToRemove);
    } catch {
      // Tab may already have been closed by the user.
    }
  }

  await refreshBadge();
  return { parked: session.tabs.length, closed: idsToRemove.length, session };
}

async function getPopupStatus() {
  const [state, currentWindow, allTabs] = await Promise.all([
    getAllState(),
    chrome.windows.getLastFocused({ windowTypes: ["normal"], populate: true }).catch(() => null),
    chrome.tabs.query({})
  ]);

  const winTabs = currentWindow?.tabs || [];
  const activeTab = winTabs.find((t) => t.active) || null;
  const activeDomain = activeTab ? extractDomain(activeTab.url) : "";
  const activeIsSystem = activeTab ? isSystemUrl(activeTab.url) : true;
  const isWhitelisted = activeDomain ? matchWhitelist(activeDomain, state.whitelist) : false;

  const activeCount = winTabs.filter((t) => !t.discarded).length;
  const sleepingCount = winTabs.filter((t) => t.discarded).length;
  const sleepableCount = winTabs.filter((t) =>
    shouldDiscardTab(t, {
      now: Date.now(),
      lastActiveAt: state.lastActive[String(t.id)],
      settings: state.settings,
      whitelist: state.whitelist,
      activeWindowId: currentWindow?.id ?? null,
      manual: true
    })
  ).length;
  const parkableOthersCount = winTabs.filter((t) => isParkableTab(t)).length;
  const parkableSleepingCount = winTabs.filter((t) => isParkableTab(t, { onlyDiscarded: true })).length;
  const protectedCount = Math.max(0, activeCount - sleepableCount);
  const parkedCount = state.stashes.reduce((sum, s) => sum + (Array.isArray(s.tabs) ? s.tabs.length : 0), 0);

  return {
    settings: state.settings,
    activeCount,
    sleepingCount,
    protectedCount,
    sleepableCount,
    parkableOthersCount,
    parkableSleepingCount,
    activeIsParkable: Boolean(activeTab && isParkableTab(activeTab, { includeActive: true })),
    totalWindowTabs: winTabs.length,
    totalAllActiveTabs: allTabs.filter((t) => !t.discarded && !isSystemUrl(t.url)).length,
    parkedCount,
    sessionCount: state.stashes.length,
    recentSessions: state.stashes.slice(0, 2),
    activeDomain,
    activeIsSystem,
    isWhitelisted
  };
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureAlarm();
  const tabs = await chrome.tabs.query({});
  await reconcileLastActive(tabs);
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  const tabs = await chrome.tabs.query({});
  await reconcileLastActive(tabs);
  await refreshBadge();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const tabs = await chrome.tabs.query({});
  await reconcileLastActive(tabs);
  await sweepTabs({ manual: false });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  updateLastActive((map) => {
    map[String(tabId)] = Date.now();
    return true;
  }).then(refreshBadge);
});

chrome.tabs.onCreated.addListener((tab) => {
  if (typeof tab.id !== "number") return;
  updateLastActive((map) => {
    map[String(tab.id)] = Date.now();
    return true;
  }).then(refreshBadge);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  // Reset idle timer on active navigation, completion, or when audio stops playing (edge case #1).
  if (
    changeInfo.url !== undefined ||
    changeInfo.status === "complete" ||
    changeInfo.audible === false ||
    changeInfo.discarded === false
  ) {
    updateLastActive((map) => {
      map[String(tabId)] = Date.now();
      return true;
    }).then(refreshBadge);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  updateLastActive((map) => {
    const key = String(tabId);
    if (!(key in map)) return false;
    delete map[key];
    return true;
  }).then(refreshBadge);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handle = async () => {
    if (msg?.type === "tabdoze:getStatus") {
      return await getPopupStatus();
    }
    if (msg?.type === "tabdoze:sleepOthers") {
      const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
      return await sweepTabs({ manual: true, windowId: win?.id ?? null });
    }
    if (msg?.type === "tabdoze:parkOthers") {
      return await parkTabs({ mode: "others" });
    }
    if (msg?.type === "tabdoze:parkCurrent") {
      return await parkTabs({ mode: "current" });
    }
    if (msg?.type === "tabdoze:parkSleeping") {
      return await parkTabs({ mode: "sleeping" });
    }
    if (msg?.type === "tabdoze:updateBadge") {
      await refreshBadge();
      return { ok: true };
    }
    return { error: "Unknown message type" };
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ error: err?.message || String(err) }));
  return true;
});

ensureAlarm().catch(() => {});
