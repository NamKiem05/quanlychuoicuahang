import type { CSSProperties } from "react";
import type { SeasonalConfig, SeasonalEffectKey } from "@/lib/seasonal-themes";
import "./season-effects.css";

/** Particles per effect for each intensity: few, light, CSS-only (transform and opacity). */
const COUNTS = { 1: 6, 2: 10, 3: 16 } as const;

/** A fixed pseudo-random spread, the same on server and client (no hydration mismatch). */
const spread = (index: number, salt: number) => {
  const x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

function Particle({ effect }: { effect: SeasonalEffectKey }) {
  switch (effect) {
    case "snow": return <span className="season-snow" />;
    case "hearts": return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.1C.9 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.2C13.8 6.2 15.3 5 17.4 5 21 5 23.1 8.6 21.6 11.9 19.5 16.4 12 21 12 21z" fill="currentColor" /></svg>;
    case "sparkle": return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l1.8 7.2L21 12l-7.2 1.8L12 21l-1.8-7.2L3 12l7.2-1.8z" fill="currentColor" /></svg>;
    case "fireworks": return <span className="season-burst" />;
    default: return <svg viewBox="0 0 24 24" aria-hidden="true">{[0, 72, 144, 216, 288].map((turn) =>
      <ellipse key={turn} cx="12" cy="6.5" rx="3.4" ry="5.2" fill="currentColor" transform={`rotate(${turn} 12 12)`} />)}<circle cx="12" cy="12" r="2.2" fill="#fff7c2" /></svg>;
  }
}

/**
 * The seasonal effects over a surface (position: relative). Decoration only: hidden from screen
 * readers, ignores the pointer, and stays off when the visitor asks for reduced motion.
 * `loop` keeps it running (previews); otherwise it plays for about 12 seconds and stops.
 */
export default function SeasonEffects({ effects, loop = false }: { effects: SeasonalConfig["effects"]; loop?: boolean }) {
  const active = Object.entries(effects ?? {}).filter(([, value]) => value?.enabled) as [SeasonalEffectKey, { intensity: 1 | 2 | 3 }][];
  if (!active.length) return null;
  return <div className="season-effects" data-loop={loop || undefined} aria-hidden="true">
    {active.flatMap(([effect, { intensity }], group) => Array.from({ length: COUNTS[intensity] ?? COUNTS[2] }, (_, index) => {
      const style = {
        "--x": `${Math.round(spread(index, group + 1) * 100)}%`,
        "--y": `${Math.round(spread(index, group + 7) * 70)}%`,
        "--size": `${Math.round(8 + spread(index, group + 3) * 10)}px`,
        "--delay": `${(spread(index, group + 5) * 6).toFixed(2)}s`,
        "--duration": `${(7 + spread(index, group + 9) * 6).toFixed(2)}s`,
        "--drift": `${Math.round((spread(index, group + 11) - 0.5) * 80)}px`,
      } as CSSProperties;
      return <i key={`${effect}-${index}`} className="season-particle" data-effect={effect} style={style}><Particle effect={effect} /></i>;
    }))}
  </div>;
}
