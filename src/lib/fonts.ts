import { Inter, Playfair_Display } from "next/font/google";

/**
 * Text font of the store dashboard (ui-foundation.css applies it), self-hosted by next/font. Preload
 * is off because the root layout also serves storefronts, which keep the system font and never load it.
 */
export const inter = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
  display: "swap",
  preload: false,
});

/**
 * Serif heading font of the "Ấm cúng" (cozy) storefront style, self-hosted by next/font.
 * Exposed as the CSS variable --font-playfair on <html>; preload is off, so the browser only
 * downloads the font on pages that actually render a cozy heading (storefront and its preview).
 */
export const playfair = Playfair_Display({
  subsets: ["latin", "vietnamese"],
  variable: "--font-playfair",
  display: "swap",
  preload: false,
});
