const SYSTEM_PROTOCOLS = new Set([
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "edge:",
  "about:",
  "devtools:",
  "brave:",
  "view-source:",
  "file:"
]);

const SHORT_MONTHS_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
];

export function isSystemUrl(url) {
  if (typeof url !== "string" || !url.trim()) return true;
  try {
    const parsed = new URL(url);
    return SYSTEM_PROTOCOLS.has(parsed.protocol);
  } catch {
    return true;
  }
}

export function extractDomain(url) {
  if (isSystemUrl(url)) return "";
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

export function normalizeWhitelistPattern(raw) {
  if (typeof raw !== "string") return "";
  let s = raw.trim().toLowerCase();
  if (!s) return "";

  const isWildcard = s.startsWith("*.");
  if (isWildcard) s = s.slice(2);

  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.split(/[/?#]/)[0];
  s = s.replace(/:\d+$/, "").replace(/\.$/, "");
  if (!s) return "";

  return isWildcard ? `*.${s}` : s;
}

export function matchWhitelist(domain, whitelist = []) {
  const normalizedDomain = typeof domain === "string"
    ? domain.trim().toLowerCase().replace(/\.$/, "")
    : "";
  if (!normalizedDomain || !Array.isArray(whitelist)) return false;

  for (const entry of whitelist) {
    const pattern = normalizeWhitelistPattern(entry);
    if (!pattern) continue;
    if (pattern.startsWith("*.")) {
      const base = pattern.slice(2);
      if (normalizedDomain === base || normalizedDomain.endsWith(`.${base}`)) {
        return true;
      }
    } else if (normalizedDomain === pattern) {
      return true;
    }
  }
  return false;
}

export function shouldDiscardTab(tab, options = {}) {
  const {
    now = Date.now(),
    lastActiveAt,
    settings = {},
    whitelist = [],
    activeWindowId = null,
    manual = false
  } = options;

  if (!tab || typeof tab.id !== "number") return false;
  if (!manual && !settings.autoSleepEnabled) return false;
  if (tab.active || tab.discarded) return false;
  if (settings.protectPinned !== false && tab.pinned) return false;
  if (settings.protectAudio !== false && tab.audible) return false;
  if (!manual && settings.skipInactiveWindows && activeWindowId !== null && tab.windowId !== activeWindowId) {
    return false;
  }
  if (isSystemUrl(tab.url)) return false;
  if (matchWhitelist(extractDomain(tab.url), whitelist)) return false;
  if (manual) return true;

  // Missing timestamp means uninitialized (e.g. post-restart): never discard immediately.
  if (typeof lastActiveAt !== "number" || !Number.isFinite(lastActiveAt)) return false;
  const idleMinutes = Number(settings.idleMinutes);
  if (!Number.isFinite(idleMinutes) || idleMinutes <= 0) return false;

  return now - lastActiveAt >= idleMinutes * 60_000;
}

export function isParkableTab(tab, options = {}) {
  const { includeActive = false, onlyDiscarded = false } = options;
  if (!tab || typeof tab.id !== "number") return false;
  if (tab.pinned) return false;
  if (!includeActive && tab.active) return false;
  if (onlyDiscarded && !tab.discarded) return false;
  if (isSystemUrl(tab.url)) return false;
  return true;
}

export function dedupeTabs(tabs = []) {
  const seen = new Set();
  const out = [];
  for (const tab of tabs) {
    if (!tab || isSystemUrl(tab.url)) continue;
    const url = tab.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const domain = extractDomain(url);
    out.push({
      title: (typeof tab.title === "string" && tab.title.trim()) ? tab.title.trim() : domain || url,
      url,
      favIconUrl: typeof tab.favIconUrl === "string" ? tab.favIconUrl : "",
      domain
    });
  }
  return out;
}

export function formatSessionName(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const day = d.getDate();
  const month = SHORT_MONTHS_ID[d.getMonth()];
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year} • ${hh}.${mm}`;
}

export function buildSession(rawTabs, now = Date.now(), customName = null) {
  const tabs = dedupeTabs(rawTabs);
  if (tabs.length === 0) return null;
  const suffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `s-${now}-${suffix}`,
    name: (typeof customName === "string" && customName.trim()) ? customName.trim() : formatSessionName(now),
    createdAt: now,
    tabs
  };
}

export function searchSessions(sessions = [], query = "") {
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!q) return sessions;

  const result = [];
  for (const s of sessions) {
    if (!s || !Array.isArray(s.tabs)) continue;
    const nameMatch = typeof s.name === "string" && s.name.toLowerCase().includes(q);
    if (nameMatch) {
      result.push(s);
      continue;
    }
    const tabs = s.tabs.filter((t) => {
      const title = (t.title || "").toLowerCase();
      const url = (t.url || "").toLowerCase();
      return title.includes(q) || url.includes(q);
    });
    if (tabs.length > 0) {
      result.push({ ...s, tabs });
    }
  }
  return result;
}

export function exportSessionsMarkdown(sessions = []) {
  const lines = ["# Arsip Parkir TabDoze", ""];
  if (sessions.length === 0) {
    lines.push("Belum ada sesi terparkir.");
    return lines.join("\n");
  }
  for (const s of sessions) {
    lines.push(`## ${s.name} (${s.tabs.length} tab)`);
    for (const t of s.tabs) {
      const safeTitle = String(t.title || t.url).replace(/[[\]]/g, "");
      lines.push(`- [${safeTitle}](${t.url})`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

function isSafeWebUrl(url) {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateImportedSessions(payload) {
  const list = Array.isArray(payload) ? payload : payload?.sessions;
  if (!Array.isArray(list)) {
    return { valid: false, error: "Format JSON tidak valid: field sessions harus berupa array." };
  }

  const sessions = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || !Array.isArray(item.tabs)) {
      return { valid: false, error: "Format sesi tidak valid: setiap sesi wajib memiliki array tabs." };
    }
    const cleanTabs = dedupeTabs(item.tabs.filter((t) => t && isSafeWebUrl(t.url)));
    const createdAt = Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now();
    const id = typeof item.id === "string" && item.id.trim()
      ? item.id.trim()
      : `s-${createdAt}-${Math.random().toString(36).slice(2, 7)}`;
    const name = typeof item.name === "string" && item.name.trim()
      ? item.name.trim()
      : formatSessionName(createdAt);
    sessions.push({ id, name, createdAt, tabs: cleanTabs });
  }

  return { valid: true, sessions };
}
