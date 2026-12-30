/**
 * LifeOS Mobile Design Tokens — Calm Obsidian & Indigo System
 * Pure styling constants; zero logic or network dependencies.
 */
export const colors = {
  bg: "#07070c",
  surface: "#101018",
  surfaceElevated: "#161622",
  surfaceMuted: "#1b1b29",
  border: "#232336",
  borderStrong: "#32324c",

  textPrimary: "#f8fafc",
  textSecondary: "#a1a1b5",
  textMuted: "#6c6c84",

  primary: "#6366f1",
  primaryBright: "#818cf8",
  primarySoft: "#1d1b46",
  primaryBorder: "#3f3b96",

  success: "#34d399",
  successSoft: "#062e23",
  successBorder: "#0f5b46",

  warning: "#fbbf24",
  warningSoft: "#2d1d06",
  warningBorder: "#6b430b",

  danger: "#f87171",
  dangerSoft: "#2f0b0f",
  dangerBorder: "#7f1d1d",

  recurring: "#c4b5fd",
  recurringSoft: "#23124a",
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 28,
} as const;
