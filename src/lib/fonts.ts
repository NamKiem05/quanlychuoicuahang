import { Playfair_Display } from "next/font/google";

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
