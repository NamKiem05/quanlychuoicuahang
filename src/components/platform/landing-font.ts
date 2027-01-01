import { Mona_Sans, Patrick_Hand } from "next/font/google";

/** Font of the public GrowDesk pages (/, /tinh-nang, /bang-gia); headings use its wider cut. Self-hosted by next/font. */
export const landingFont = Mona_Sans({
  subsets: ["latin", "vietnamese"],
  axes: ["wdth"],
  variable: "--font-landing",
  display: "swap",
});

/** Handwriting in the shop's notebook (order-story.tsx) and nowhere else, so it is not preloaded. */
export const noteFont = Patrick_Hand({
  subsets: ["latin", "vietnamese"],
  weight: "400",
  variable: "--font-note",
  display: "swap",
  preload: false,
});
