export const DEFAULT_SETTINGS = {
  autoSleepEnabled: true,
  idleMinutes: 30,
  protectPinned: true,
  protectAudio: true,
  skipInactiveWindows: false,
  showBadge: true
};

const STORAGE_KEYS = ["settings", "whitelist", "lastActive", "stashes"];

export async function getAllState() {
  const data = await chrome.storage.local.get(STORAGE_KEYS);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    whitelist: Array.isArray(data.whitelist) ? data.whitelist : [],
    lastActive: data.lastActive && typeof data.lastActive === "object" ? data.lastActive : {},
    stashes: Array.isArray(data.stashes) ? data.stashes : []
  };
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getWhitelist() {
  const { whitelist } = await chrome.storage.local.get("whitelist");
  return Array.isArray(whitelist) ? whitelist : [];
}

export async function saveWhitelist(list) {
  const next = Array.isArray(list) ? list : [];
  await chrome.storage.local.set({ whitelist: next });
  return next;
}

export async function getLastActive() {
  const { lastActive } = await chrome.storage.local.get("lastActive");
  return lastActive && typeof lastActive === "object" ? lastActive : {};
}

export async function saveLastActive(map) {
  await chrome.storage.local.set({ lastActive: map });
}

export async function getStashes() {
  const { stashes } = await chrome.storage.local.get("stashes");
  return Array.isArray(stashes) ? stashes : [];
}

export async function saveStashes(list) {
  const next = Array.isArray(list) ? list : [];
  await chrome.storage.local.set({ stashes: next });
  return next;
}
