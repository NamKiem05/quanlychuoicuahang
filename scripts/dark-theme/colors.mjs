// Colour mapping of the dashboard dark theme, by the role a colour plays in a declaration.
// Hue is kept; only lightness (and a little saturation) changes, so a green badge stays green.

export function parseColor(text) {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text.trim());
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(text.trim());
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: alpha };
  }
  if (/^white$/i.test(text.trim())) return { r: 255, g: 255, b: 255, a: 1 };
  if (/^black$/i.test(text.trim())) return { r: 0, g: 0, b: 0, a: 1 };
  return null;
}

function toHsl({ r, g, b }) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: h * 60, s, l };
}

function fromHsl({ h, s, l }) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return { r: f(0), g: f(8), b: f(4) };
}

/** Hue and saturation of the dark theme's navy surfaces (#111a2b). */
const navy = { h: 218, s: 0.43 };

function format({ r, g, b }, alpha) {
  const hex = "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
  return alpha >= 1 ? hex : `rgb(${r} ${g} ${b} / ${Math.round(alpha * 100)}%)`;
}

/**
 * role: "background" (surfaces, fills, tints), "text" (color, svg text fill), "border" (lines).
 * Returns the dark-theme colour, or null when the colour is kept as it is (saturated brand colours,
 * white text on coloured buttons, transparent shadows...).
 */
export function darkColor(text, role) {
  const color = parseColor(text);
  if (!color) return null;
  const hsl = toHsl(color);
  // Greys and near-whites take the navy of the dark theme (dashboard-theme.css --dk-*), so a
  // converted page matches the hand-tuned shell instead of turning neutral grey.
  const neutral = hsl.s <= 0.3;
  if (role === "background") {
    // Light surfaces and tints become dark; mid and dark colours (buttons, bars) are kept.
    // White (a card) maps to the dark surface; slightly darker fills (rows, hovers) get lighter.
    if (hsl.l < 0.8) return null;
    if (neutral) return format(fromHsl({ h: navy.h, s: navy.s, l: 0.12 + (1 - hsl.l) * 0.6 }), color.a);
    return format(fromHsl({ h: hsl.h, s: Math.min(0.55, hsl.s * 0.6), l: 0.15 + (1 - hsl.l) * 0.45 }), color.a);
  }
  if (role === "border") {
    if (hsl.l < 0.72) return null;
    const l = 0.2 + (1 - hsl.l) * 0.5;
    return format(fromHsl(neutral ? { h: navy.h, s: 0.32, l } : { h: hsl.h, s: Math.min(hsl.s, 0.4) * 0.8, l }), color.a);
  }
  // Text: dark and mid text becomes light; light text (white on a button) is kept.
  if (hsl.l >= 0.62) return null;
  const l = 0.93 - hsl.l * 0.42;
  return format(fromHsl(neutral ? { h: navy.h, s: 0.3, l } : { h: hsl.h, s: Math.min(0.85, hsl.s), l }), color.a);
}

const colorToken = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b/gi;

/** Rewrites every colour of a declaration value for a role; null when nothing changed. */
export function darkValue(value, role) {
  let changed = false;
  const next = value.replace(colorToken, (match) => {
    const mapped = darkColor(match, role);
    if (mapped === null) return match;
    changed = true;
    return mapped;
  });
  return changed ? next : null;
}

/**
 * Role of a custom property holding a colour (e.g. --tables-ink: #172b22). `usage` is the set of
 * roles of the declarations that read it (var(--name)) in the sources: a token read in one role only
 * takes that role; one read as both a surface and a text colour (a brand colour) is kept. Tokens not
 * read in the sources fall back to their name.
 */
export function customPropertyRole(name, usage = new Set()) {
  if (usage.size === 1) return [...usage][0];
  if (usage.size > 1) return null;
  const n = name.toLowerCase();
  if (/(ink|text|muted|fg|foreground|heading|title)/.test(n)) return "text";
  if (/(line|border|rule|divider|stroke|outline)/.test(n)) return "border";
  if (/(bg|background|surface|soft|plane|panel|card|fill|tint|wash)/.test(n)) return "background";
  return null;
}

/** The role of a CSS property, or null for properties the theme does not touch. */
export function roleOf(property) {
  const p = property.toLowerCase();
  if (p.startsWith("--")) return null; // Custom properties: see customPropertyRole.
  if (p === "color" || p === "caret-color" || p === "-webkit-text-fill-color") return "text";
  if (p === "background" || p === "background-color" || p === "background-image") return "background";
  if (p === "fill") return "text";
  if (p === "stroke") return "border";
  if (p === "border" || p.startsWith("border-") && (p.endsWith("color") || /^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$/.test(p))) return "border";
  if (p === "outline" || p === "outline-color" || p === "column-rule-color" || p === "text-decoration-color") return "border";
  if (p === "box-shadow") return "border";
  return null;
}
