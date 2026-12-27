import test from "node:test";
import assert from "node:assert/strict";
import {
  isSystemUrl,
  extractDomain,
  normalizeWhitelistPattern,
  matchWhitelist,
  shouldDiscardTab,
  isParkableTab,
  dedupeTabs,
  formatSessionName,
  buildSession,
  searchSessions,
  exportSessionsMarkdown,
  validateImportedSessions
} from "../lib/rules.js";

const DEFAULT_SETTINGS = {
  autoSleepEnabled: true,
  idleMinutes: 30,
  protectPinned: true,
  protectAudio: true,
  skipInactiveWindows: false
};

const BASE_NOW = Date.parse("2026-12-27T10:35:00+07:00");
const THIRTY_ONE_MIN_AGO = BASE_NOW - 31 * 60 * 1000;
const TEN_MIN_AGO = BASE_NOW - 10 * 60 * 1000;

function makeTab(overrides = {}) {
  return {
    id: 10,
    windowId: 1,
    active: false,
    pinned: false,
    audible: false,
    discarded: false,
    title: "Example Page",
    url: "https://example.com/article",
    favIconUrl: "",
    ...overrides
  };
}

test("isSystemUrl detects internal and non-web protocols", () => {
  for (const url of [
    "chrome://extensions",
    "chrome-extension://abcdef/popup.html",
    "chrome-search://local-ntp",
    "edge://settings",
    "about:blank",
    "devtools://devtools/bundled/inspector.html",
    "brave://settings",
    "view-source:https://example.com",
    "file:///D:/notes.txt",
    "",
    null,
    "not-a-valid-url"
  ]) {
    assert.equal(isSystemUrl(url), true, `expected system URL: ${String(url)}`);
  }

  assert.equal(isSystemUrl("https://github.com/openai"), false);
  assert.equal(isSystemUrl("http://localhost:3000/dashboard"), false);
});

test("extractDomain returns normalized hostname or empty string", () => {
  assert.equal(extractDomain("https://Docs.Google.com/document/d/123"), "docs.google.com");
  assert.equal(extractDomain("https://example.com.:8443/path"), "example.com");
  assert.equal(extractDomain("chrome://settings"), "");
  assert.equal(extractDomain(""), "");
});

test("normalizeWhitelistPattern cleans URLs and preserves wildcard prefix", () => {
  assert.equal(normalizeWhitelistPattern(" https://Meet.Google.com/abc-def "), "meet.google.com");
  assert.equal(normalizeWhitelistPattern("*.Google.com/path"), "*.google.com");
  assert.equal(normalizeWhitelistPattern("http://localhost:5173/app"), "localhost");
  assert.equal(normalizeWhitelistPattern("   "), "");
});

test("matchWhitelist handles exact domains and wildcard subdomains without partial collisions", () => {
  const list = ["github.com", "*.google.com"];
  assert.equal(matchWhitelist("github.com", list), true);
  assert.equal(matchWhitelist("gist.github.com", list), false);
  assert.equal(matchWhitelist("docs.google.com", list), true);
  assert.equal(matchWhitelist("a.b.google.com", list), true);
  assert.equal(matchWhitelist("google.com", list), true);
  assert.equal(matchWhitelist("notgoogle.com", list), false);
  assert.equal(matchWhitelist("", list), false);
});

test("shouldDiscardTab protects active, discarded, pinned, audible, system, and whitelisted tabs", () => {
  const opts = {
    now: BASE_NOW,
    lastActiveAt: THIRTY_ONE_MIN_AGO,
    settings: DEFAULT_SETTINGS,
    whitelist: ["*.google.com", "github.com"],
    activeWindowId: 1
  };

  assert.equal(shouldDiscardTab(makeTab(), opts), true);
  assert.equal(shouldDiscardTab(makeTab({ active: true }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ discarded: true }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ pinned: true }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ audible: true }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ url: "chrome://settings" }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ url: "https://docs.google.com/doc" }), opts), false);
  assert.equal(shouldDiscardTab(makeTab({ url: "https://github.com/repo" }), opts), false);

  assert.equal(
    shouldDiscardTab(makeTab({ pinned: true }), {
      ...opts,
      settings: { ...DEFAULT_SETTINGS, protectPinned: false }
    }),
    true
  );
  assert.equal(
    shouldDiscardTab(makeTab({ audible: true }), {
      ...opts,
      settings: { ...DEFAULT_SETTINGS, protectAudio: false }
    }),
    true
  );
});

test("shouldDiscardTab enforces idle threshold, missing timestamp safety, autoSleepEnabled, and skipInactiveWindows", () => {
  const baseOpts = {
    now: BASE_NOW,
    settings: DEFAULT_SETTINGS,
    whitelist: [],
    activeWindowId: 1
  };

  assert.equal(shouldDiscardTab(makeTab(), { ...baseOpts, lastActiveAt: TEN_MIN_AGO }), false);
  assert.equal(shouldDiscardTab(makeTab(), { ...baseOpts, lastActiveAt: undefined }), false);
  assert.equal(shouldDiscardTab(makeTab(), { ...baseOpts, lastActiveAt: THIRTY_ONE_MIN_AGO, settings: { ...DEFAULT_SETTINGS, autoSleepEnabled: false } }), false);

  // Manual sleep ignores autoSleepEnabled and idle threshold, but keeps safety protections
  assert.equal(
    shouldDiscardTab(makeTab(), { ...baseOpts, lastActiveAt: TEN_MIN_AGO, settings: { ...DEFAULT_SETTINGS, autoSleepEnabled: false }, manual: true }),
    true
  );
  assert.equal(
    shouldDiscardTab(makeTab({ pinned: true }), { ...baseOpts, lastActiveAt: TEN_MIN_AGO, manual: true }),
    false
  );

  // Inactive window option
  assert.equal(
    shouldDiscardTab(makeTab({ windowId: 2 }), {
      ...baseOpts,
      lastActiveAt: THIRTY_ONE_MIN_AGO,
      settings: { ...DEFAULT_SETTINGS, skipInactiveWindows: true }
    }),
    false
  );
  assert.equal(
    shouldDiscardTab(makeTab({ windowId: 2 }), {
      ...baseOpts,
      lastActiveAt: THIRTY_ONE_MIN_AGO,
      settings: { ...DEFAULT_SETTINGS, skipInactiveWindows: false }
    }),
    true
  );
});

test("isParkableTab respects active, pinned, system, and onlyDiscarded flags", () => {
  assert.equal(isParkableTab(makeTab()), true);
  assert.equal(isParkableTab(makeTab({ active: true })), false);
  assert.equal(isParkableTab(makeTab({ active: true }), { includeActive: true }), true);
  assert.equal(isParkableTab(makeTab({ pinned: true })), false);
  assert.equal(isParkableTab(makeTab({ url: "chrome://newtab" })), false);
  assert.equal(isParkableTab(makeTab({ url: "file:///C:/a.pdf" })), false);
  assert.equal(isParkableTab(makeTab({ discarded: false }), { onlyDiscarded: true }), false);
  assert.equal(isParkableTab(makeTab({ discarded: true }), { onlyDiscarded: true }), true);
});

test("dedupeTabs skips system URLs and duplicate URLs in the same session", () => {
  const result = dedupeTabs([
    makeTab({ title: "One", url: "https://example.com/a" }),
    makeTab({ title: "Duplicate", url: "https://example.com/a" }),
    makeTab({ title: "Chrome", url: "chrome://extensions" }),
    makeTab({ title: "Two", url: "https://github.com/org/repo" })
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, "One");
  assert.equal(result[0].domain, "example.com");
  assert.equal(result[1].domain, "github.com");
});

test("formatSessionName and buildSession format Indonesian timestamps without em dashes", () => {
  const date = new Date(2026, 11, 27, 10, 5);
  const formatted = formatSessionName(date);
  assert.equal(formatted, "27 Des 2026 • 10.05");
  assert.equal(formatted.includes("—"), false);

  const session = buildSession([makeTab({ url: "https://example.com/1", title: "Satu" })], date.getTime());
  assert.ok(session);
  assert.equal(session.name, "27 Des 2026 • 10.05");
  assert.equal(session.tabs.length, 1);

  assert.equal(buildSession([makeTab({ url: "chrome://settings" })], date.getTime()), null);
});

test("searchSessions filters across session name, tab title, and URL", () => {
  const sessions = [
    {
      id: "s1",
      name: "27 Des 2026 • 09.15",
      createdAt: 1,
      tabs: [
        { title: "Chrome Tabs API", url: "https://developer.chrome.com/tabs", favIconUrl: "", domain: "developer.chrome.com" },
        { title: "MDN Storage", url: "https://developer.mozilla.org/storage", favIconUrl: "", domain: "developer.mozilla.org" }
      ]
    },
    {
      id: "s2",
      name: "Riset Kuliah",
      createdAt: 2,
      tabs: [
        { title: "Catatan Algoritma", url: "https://example.edu/algo", favIconUrl: "", domain: "example.edu" }
      ]
    }
  ];

  assert.equal(searchSessions(sessions, "").length, 2);
  const byTitle = searchSessions(sessions, "chrome tabs");
  assert.equal(byTitle.length, 1);
  assert.equal(byTitle[0].tabs.length, 1);

  const byName = searchSessions(sessions, "kuliah");
  assert.equal(byName.length, 1);
  assert.equal(byName[0].id, "s2");
});

test("exportSessionsMarkdown creates readable markdown with no em dashes", () => {
  const md = exportSessionsMarkdown([
    {
      id: "s1",
      name: "27 Des 2026 • 10.05",
      createdAt: 1,
      tabs: [{ title: "Docs", url: "https://example.com/docs", favIconUrl: "", domain: "example.com" }]
    }
  ]);
  assert.match(md, /# Arsip Parkir TabDoze/);
  assert.match(md, /\[Docs\]\(https:\/\/example\.com\/docs\)/);
  assert.equal(md.includes("—"), false);
});

test("validateImportedSessions accepts valid web URLs and rejects malformed or unsafe payloads", () => {
  const ok = validateImportedSessions({
    sessions: [
      {
        id: "s1",
        name: "Backup",
        createdAt: 123,
        tabs: [
          { title: "Good", url: "https://example.com", favIconUrl: "", domain: "example.com" },
          { title: "Evil", url: "javascript:alert(1)", favIconUrl: "", domain: "" }
        ]
      }
    ]
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sessions.length, 1);
  assert.equal(ok.sessions[0].tabs.length, 1);
  assert.equal(ok.sessions[0].tabs[0].url, "https://example.com");

  assert.equal(validateImportedSessions("nope").valid, false);
  assert.equal(validateImportedSessions({ sessions: [{ name: "Empty", tabs: [] }] }).valid, true);
  assert.equal(validateImportedSessions({ foo: 1 }).valid, false);
});
