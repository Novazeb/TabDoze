import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  THEMES,
  resolveThemeByHour,
  msUntilNextThemeBoundary,
  contrastRatio
} from "../lib/theme.js";

test("resolveThemeByHour maps every hour of the day cleanly with no gaps", () => {
  // Pagi: 03:00 - 12:59 (user: 03:00 - 12:00)
  for (let h = 3; h <= 12; h++) {
    assert.equal(resolveThemeByHour(h), "pagi", `hour ${h} should be pagi`);
  }
  // Sore: 13:00 - 19:59 (user: 13:00 - 19:00)
  for (let h = 13; h <= 19; h++) {
    assert.equal(resolveThemeByHour(h), "sore", `hour ${h} should be sore`);
  }
  // Malam: 20:00 - 02:59 (user: 20:00 - 02:00)
  for (const h of [20, 21, 22, 23, 0, 1, 2]) {
    assert.equal(resolveThemeByHour(h), "malam", `hour ${h} should be malam`);
  }
});

test("resolveThemeByHour wraps out-of-range hours cleanly", () => {
  assert.equal(resolveThemeByHour(24), "malam");
  assert.equal(resolveThemeByHour(27), "pagi");
  assert.equal(resolveThemeByHour(-1), "malam");
  assert.equal(resolveThemeByHour(13.9), "sore");
});

test("msUntilNextThemeBoundary returns exact positive delay to next 03:00 / 13:00 / 20:00", () => {
  const at1259 = new Date(2026, 11, 27, 12, 59, 0, 0);
  const delayToSore = msUntilNextThemeBoundary(at1259);
  assert.ok(delayToSore >= 60_000 && delayToSore <= 61_000);

  const at1950 = new Date(2026, 11, 27, 19, 50, 0, 0);
  const delayToMalam = msUntilNextThemeBoundary(at1950);
  assert.ok(delayToMalam >= 10 * 60_000 && delayToMalam <= 10 * 60_000 + 1_000);

  const at2300 = new Date(2026, 11, 27, 23, 0, 0, 0);
  const delayToPagi = msUntilNextThemeBoundary(at2300);
  assert.ok(delayToPagi >= 4 * 60 * 60_000 && delayToPagi <= 4 * 60 * 60_000 + 1_000);

  const at0200 = new Date(2026, 11, 27, 2, 0, 0, 0);
  const delayFrom02 = msUntilNextThemeBoundary(at0200);
  assert.ok(delayFrom02 >= 60 * 60_000 && delayFrom02 <= 60 * 60_000 + 1_000);
});

test("all three themes keep pure white background and meet WCAG AA contrast", () => {
  for (const key of ["pagi", "sore", "malam"]) {
    const t = THEMES[key];
    assert.ok(t, `missing theme ${key}`);
    assert.equal(t.bg, "#FFFFFF", `${key}: bg must stay pure white`);
    assert.equal(t.panel, "#FFFFFF", `${key}: panel must stay pure white`);
    assert.ok(contrastRatio(t.ink, t.bg) >= 4.5, `${key}: ink on bg`);
    assert.ok(contrastRatio(t.ink, t.panel) >= 4.5, `${key}: ink on panel`);
    assert.ok(contrastRatio(t.muted, t.bg) >= 4.5, `${key}: muted on bg`);
    assert.ok(contrastRatio(t.muted, t.panel) >= 4.5, `${key}: muted on panel`);
    assert.ok(contrastRatio(t.accentInk, t.accent) >= 4.5, `${key}: accentInk on accent`);
    assert.ok(contrastRatio(t.danger, t.panel) >= 4.5, `${key}: danger on panel`);
    assert.ok(contrastRatio(t.ink, t.accentSoft) >= 4.5, `${key}: ink on accentSoft`);
    assert.ok(contrastRatio("#FFFFFF", t.badgeColor) >= 4.5, `${key}: white badge text on badgeColor`);
  }
});

test("theme.css matches palette tokens defined in lib/theme.js and keeps [hidden] rule", () => {
  const css = fs.readFileSync(new URL("../lib/theme.css", import.meta.url), "utf8");
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  for (const key of ["pagi", "sore", "malam"]) {
    const t = THEMES[key];
    for (const hex of [t.bg, t.panel, t.subtle, t.border, t.ink, t.muted, t.accent, t.accentInk, t.accentSoft, t.danger]) {
      assert.ok(css.toLowerCase().includes(hex.toLowerCase()), `${key}: missing ${hex} in theme.css`);
    }
  }
});
