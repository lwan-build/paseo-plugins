import type { PluginTheme, PluginThemeContribution } from "@getpaseo/plugin";

/**
 * Warm Paper light palette:
 *   Paper (#F9F9F7) reading canvas, Warm Beige Wash (#F0EEE9) sidebar,
 *   Soft Black (#1A1A1A) ink, and Claret (#8B2C2C) structural punctuation.
 */
export const warmPaperTheme: PluginThemeContribution = {
  id: "warm-paper",
  name: "Warm Paper",
  appearance: "light",
  colors: {
    background: "#f9f9f7",
    foreground: "#1a1a1a",
    raised: "#fdfdfc",
    control: "#e7e4dc",
    border: "#dcd9d0",
    accent: "#8b2c2c",
    mutedForeground: "#666666",
    ring: "#8b2c2c",
    sidebar: "#f0eee9",
    sidebarHover: "#e6e3db",
    sidebarSelected: "#fdfdfc",
    surface3: "#ebe8e1",
    surface4: "#ddd9d0",
    foregroundExtraMuted: "#85827a",
  },
};

export interface StatusDotPalette {
  /** Blocked waiting on Allow or user input. */
  readonly needsInput: string;
  /** Turn failed with an error. */
  readonly failed: string;
  /** Completed and unread — ready for review. */
  readonly readyToReview: string;
  /** Manually marked to read later. */
  readonly readLater: string;
  /** Actively working in the background. */
  readonly running: string;
}

/**
 * Claude Monet (Water Lilies / Giverny) watercolour palette anchored by pure
 * Pantone 1837 Tiffany Blue (#0ABAB5) for Read later, tuned for Warm Paper's
 * cream canvas (#F9F9F7) and warm beige sidebar (#F0EEE9).
 */
const LIGHT_STATUS_DOTS: StatusDotPalette = {
  needsInput: "#cf7e48",
  failed: "#b8535b",
  readyToReview: "#7c7eb8",
  readLater: "#0abab5",
  running: "#6e9e6e",
};

/**
 * Softly lifted equivalents used automatically when Paseo is set to a dark theme.
 */
const DARK_STATUS_DOTS: StatusDotPalette = {
  needsInput: "#e59a67",
  failed: "#d8737b",
  readyToReview: "#a3a5db",
  readLater: "#2dd4cd",
  running: "#8ec08e",
};

function isLightHexColor(color: string): boolean {
  const hex = color.trim().replace(/^#/, "");
  if (hex.length !== 6 && hex.length !== 8) return true;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return true;
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
}

export function resolveStatusDots(theme: PluginTheme): StatusDotPalette {
  return isLightHexColor(theme.colors.surface0) ? LIGHT_STATUS_DOTS : DARK_STATUS_DOTS;
}
