export const THEMES = {
  pagi: {
    key: "pagi",
    label: "Pagi",
    rangeLabel: "03:00-12:59",
    bg: "#FFFFFF",
    panel: "#FFFFFF",
    subtle: "#F3F4F6",
    border: "#D4D4D8",
    ink: "#111827",
    muted: "#4B5563",
    accent: "#15803D",
    accentHover: "#166534",
    accentInk: "#FFFFFF",
    accentSoft: "#DCFCE7",
    danger: "#B91C1C",
    badgeColor: "#15803D"
  },
  sore: {
    key: "sore",
    label: "Sore",
    rangeLabel: "13:00-19:59",
    bg: "#FFFFFF",
    panel: "#FFFFFF",
    subtle: "#F3F4F6",
    border: "#D4D4D8",
    ink: "#111827",
    muted: "#4B5563",
    accent: "#BA4E00",
    accentHover: "#9A3412",
    accentInk: "#FFFFFF",
    accentSoft: "#FFEDD5",
    danger: "#B91C1C",
    badgeColor: "#BA4E00"
  },
  malam: {
    key: "malam",
    label: "Malam",
    rangeLabel: "20:00-02:59",
    bg: "#FFFFFF",
    panel: "#FFFFFF",
    subtle: "#F3F4F6",
    border: "#D4D4D8",
    ink: "#111827",
    muted: "#4B5563",
    accent: "#4C1D95",
    accentHover: "#3B0764",
    accentInk: "#FFFFFF",
    accentSoft: "#EDE9FE",
    danger: "#B91C1C",
    badgeColor: "#4C1D95"
  }
};

export function resolveThemeByHour(hour) {
  const h = ((Math.floor(Number(hour)) % 24) + 24) % 24;
  if (h >= 3 && h <= 12) return "pagi";
  if (h >= 13 && h <= 19) return "sore";
  return "malam";
}

export function msUntilNextThemeBoundary(date = new Date()) {
  const h = date.getHours();
  const next = new Date(date.getTime());
  next.setMinutes(0, 0, 0);

  if (h < 3) {
    next.setHours(3);
  } else if (h < 13) {
    next.setHours(13);
  } else if (h < 20) {
    next.setHours(20);
  } else {
    next.setDate(next.getDate() + 1);
    next.setHours(3);
  }

  return Math.max(1000, next.getTime() - date.getTime() + 50);
}

function relativeLuminance(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

let boundaryTimer = null;

export function applyDocumentTheme(onChange) {
  if (typeof document === "undefined") return "pagi";
  const key = resolveThemeByHour(new Date().getHours());
  document.documentElement.dataset.theme = key;

  if (boundaryTimer) {
    clearTimeout(boundaryTimer);
    boundaryTimer = null;
  }

  boundaryTimer = setTimeout(() => {
    const updated = applyDocumentTheme(onChange);
    if (typeof onChange === "function") onChange(updated);
  }, msUntilNextThemeBoundary(new Date()));

  return key;
}
