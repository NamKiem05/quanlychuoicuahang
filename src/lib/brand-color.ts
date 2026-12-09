import type { CSSProperties } from "react";

/**
 * A store's own brand colour (stores.brand_color, migration 202612090005). The storefront CSS reads
 * three variables per colour (globals.css, `[data-theme=...]`): --accent for buttons and highlights,
 * --green for the darker headings, --theme-soft for tinted backgrounds. For a free colour the other
 * two are derived here, then set inline so they win over the preset's rule.
 */

/** "#AbC123" or "abc123" → "#abc123"; anything else → null. */
export function normalizeBrandColor(value: unknown) {
  if (typeof value !== "string") return null;
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return match ? `#${match[1].toLowerCase()}` : null;
}

function channels(hex: string) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

function toHex(values: number[]) {
  return `#${values.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0")).join("")}`;
}

/** Mixes `hex` with `target` (0–255 per channel); `amount` 0 keeps hex, 1 gives the target. */
function mix(hex: string, target: number, amount: number) {
  return toHex(channels(hex).map((value) => value + (target - value) * amount));
}

/** WCAG contrast ratio of white text on `hex` (1–21). */
export function whiteTextContrast(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05);
}

/**
 * Text colour for a brand-colour header: white while it keeps 3:1 (the header text is bold and
 * saturated mid-tones such as orange look cleaner with white), near-black on light colours.
 */
export function brandInkColor(hex: string) {
  return whiteTextContrast(hex) >= 3 ? "#ffffff" : "#111827";
}

/** Inline CSS variables for a brand colour, or nothing when the store uses a preset. */
export function brandColorStyle(value: string | null | undefined): CSSProperties {
  const hex = normalizeBrandColor(value);
  if (!hex) return {};
  return {
    "--accent": hex,
    "--green": mix(hex, 0, 0.55),
    "--theme-soft": mix(hex, 255, 0.9),
    "--accent-ink": brandInkColor(hex),
  } as CSSProperties;
}
