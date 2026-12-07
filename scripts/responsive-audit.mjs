// Responsive audit: opens each page at phone, tablet and desktop widths, takes a screenshot and measures
// layout problems (wider than the screen, cut off inside a card, small targets, small text). Read only: it signs in and navigates, it never clicks a button that changes data.
//
//   1. npm run dev                (against the TEST project, see .env.development.local)
//   2. npm run audit:responsive   [-- --only=dashboard/kitchen,dashboard/menu] [-- --viewports=phone,tablet]
//
// Needs AUDIT_EMAIL and AUDIT_PASSWORD (a store owner on the test project) in .env.development.local.
// AUDIT_BASE_URL defaults to http://localhost:3000. Output: audit-output/report.md, report.json, screenshots.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { chromium } from "@playwright/test";

const envFile = ".env.development.local";
const env = existsSync(envFile)
  ? Object.fromEntries(readFileSync(envFile, "utf8").split(/\r?\n/).filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]))
  : {};
const setting = (name, fallback) => process.env[name] || env[name] || fallback;
const baseUrl = setting("AUDIT_BASE_URL", "http://localhost:3000").replace(/\/$/, "");
const email = setting("AUDIT_EMAIL");
const password = setting("AUDIT_PASSWORD");
const supabaseUrl = setting("NEXT_PUBLIC_SUPABASE_URL", "");
const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];

if (!email || !password) throw new Error(`AUDIT_EMAIL / AUDIT_PASSWORD missing in ${envFile}.`);
if (supabaseUrl.includes("skvm")) throw new Error("The dev server points at PRODUCTION (skvm). Use the test project.");

const viewports = {
  phone: { width: 375, height: 812, isMobile: true, hasTouch: true },
  tablet: { width: 768, height: 1024, isMobile: true, hasTouch: true },
  "tablet-landscape": { width: 1024, height: 768, isMobile: true, hasTouch: true },
  desktop: { width: 1440, height: 900, isMobile: false, hasTouch: false },
};

// Food-only MVP pages. Owner pages first, then the screens staff use during service, then public pages.
const signedIn = [
  "dashboard", "dashboard/online-orders", "dashboard/table-orders", "dashboard/orders", "dashboard/kitchen", "dashboard/tables",
  "dashboard/cash-shift", "dashboard/shift-management", "dashboard/end-of-day", "dashboard/menu",
  "dashboard/menu/order", "dashboard/menu/import", "dashboard/customers", "dashboard/staff", "dashboard/staff-activity",
  "dashboard/promotions", "dashboard/payment", "dashboard/store", "dashboard/notifications", "dashboard/tickets",
  "dashboard/account", "dashboard/account/profile", "merchant-plan",
];
const publicPages = ["", "login", "forgot-password", "track-order"];

const pickedViewports = (arg("viewports")?.split(",") ?? Object.keys(viewports)).filter((name) => viewports[name]);
const only = arg("only")?.split(",");

/** Runs in the page: what makes it wider than the screen, buttons too small to tap, text too small to read. */
function measure(touch) {
  const width = document.documentElement.clientWidth;
  const label = (element) => {
    const classes = [...element.classList].filter((name) => !name.startsWith("__")).slice(0, 3).join(".");
    return element.tagName.toLowerCase() + (element.id ? `#${element.id}` : "") + (classes ? `.${classes}` : "");
  };
  const path = (element) => {
    const parts = [];
    for (let node = element; node && node !== document.body && parts.length < 4; node = node.parentElement) parts.unshift(label(node));
    return parts.join(" > ");
  };
  const visible = (element) => {
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
  };
  // An element is clipped when an ancestor that hides or scrolls horizontally stays inside the screen.
  // Absolutely positioned elements escape ancestors that are not their containing block, like the
  // heatmap labels fixed on 2026-12-07, so only positioned ancestors count for them.
  const clipped = (element) => {
    const escapes = getComputedStyle(element).position === "absolute";
    let positioned = false;
    // body and html are skipped: their overflow applies to the viewport, so they never hide anything here.
    for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.position === "fixed") return true;
      if (style.position !== "static") positioned = true;
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX) && (!escapes || positioned)) {
        return node.getBoundingClientRect().right + scrollX <= width + 1;
      }
    }
    return false;
  };

  const overflowing = [];
  for (const element of document.body.querySelectorAll("*")) {
    const rect = element.getBoundingClientRect();
    if (!rect.width || rect.right + scrollX <= width + 1 || getComputedStyle(element).position === "fixed") continue;
    if (clipped(element)) continue;
    const parent = element.parentElement;
    const parentOver = parent && parent !== document.body && parent.getBoundingClientRect().right + scrollX > width + 1 && !clipped(parent);
    if (parentOver) continue; // report only the outermost element of each overflowing branch
    overflowing.push({ element: path(element), right: Math.round(rect.right + scrollX), width: Math.round(rect.width) });
  }

  // Cut off: a control or heading that runs past an ancestor hiding its overflow (a card with
  // overflow: hidden), so the page does not get wider and the overflow check above misses it.
  // Inside a horizontal scroller (tabs, chips) running past the edge is expected and skipped.
  const cutOff = [];
  for (const element of document.querySelectorAll("input:not([type=hidden]), select, textarea, button, a[href], h1, h2, h3")) {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !visible(element)) continue;
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      const overflowX = getComputedStyle(node).overflowX;
      if (/(auto|scroll)/.test(overflowX)) break;
      if (/(hidden|clip)/.test(overflowX)) {
        const edge = node.getBoundingClientRect();
        if (rect.right > edge.right + 1 || rect.left < edge.left - 1) {
          cutOff.push({ element: path(element), by: Math.round(Math.max(rect.right - edge.right, edge.left - rect.left)), clipper: label(node) });
        }
        break;
      }
    }
  }

  const smallTargets = [];
  if (touch) {
    for (const element of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button], summary, label:has(> input[type=checkbox])")) {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || !visible(element)) continue;
      if (rect.width < 32 || rect.height < 32) {
        smallTargets.push({ element: path(element), size: `${Math.round(rect.width)}x${Math.round(rect.height)}`, text: (element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 40) });
      }
    }
  }

  const tinyText = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || !visible(element) || !element.getClientRects().length) continue;
    const size = parseFloat(getComputedStyle(element).fontSize);
    if (size < 12) {
      const key = `${label(element)} ${size}px`;
      if (!tinyText.has(key)) tinyText.set(key, node.textContent.trim().slice(0, 40));
    }
  }

  return {
    clientWidth: width,
    scrollWidth: document.documentElement.scrollWidth,
    overflowing: overflowing.slice(0, 12),
    cutOff: cutOff.slice(0, 12),
    cutOffCount: cutOff.length,
    smallTargets: smallTargets.slice(0, 25),
    smallTargetCount: smallTargets.length,
    tinyText: [...tinyText].slice(0, 20).map(([key, text]) => ({ element: key, text })),
    tinyTextCount: tinyText.size,
  };
}

async function signIn(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator("input[type=email]").first().fill(email);
  await page.locator("input[type=password]").first().fill(password);
  await page.locator("button.store-auth-submit").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  const state = await context.storageState();
  // The storefront of the signed-in store, if the overview links to it.
  const storeLink = await page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" })
    .then(() => page.locator("a[href^='/'][target=_blank]").first().getAttribute("href", { timeout: 5_000 }))
    .catch(() => null);
  await context.close();
  return { state, storeSlug: storeLink && /^\/[a-z0-9-]+$/.test(storeLink) ? storeLink.slice(1) : null };
}

async function main() {
  const reachable = await fetch(baseUrl, { method: "HEAD" }).then(() => true, () => false);
  if (!reachable) throw new Error(`${baseUrl} is not running. Start "npm run dev" first.`);

  const browser = await chromium.launch();
  const { state, storeSlug } = await signIn(browser);
  const pages = [
    ...signedIn.map((route) => ({ route, auth: true })),
    ...publicPages.map((route) => ({ route, auth: false })),
    ...(storeSlug ? [{ route: storeSlug, auth: false }] : []),
  ].filter(({ route }) => !only || only.includes(route));

  mkdirSync("audit-output", { recursive: true });
  const results = [];
  for (const viewportName of pickedViewports) {
    const viewport = viewports[viewportName];
    mkdirSync(`audit-output/${viewportName}`, { recursive: true });
    for (const { route, auth } of pages) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch,
        deviceScaleFactor: 1, reducedMotion: "reduce", locale: "vi-VN", storageState: auth ? state : undefined,
      });
      // Keep the one-time help greeting out of the screenshots.
      await context.addInitScript(() => { try { sessionStorage.setItem("growdesk-help-greeting-shown", "1"); } catch {} });
      const page = await context.newPage();
      const file = `audit-output/${viewportName}/${(route || "home").replaceAll("/", "__")}.png`;
      try {
        const response = await page.goto(`${baseUrl}/${route}`, { waitUntil: "load", timeout: 60_000 });
        // The Next.js dev tools badge only exists under `next dev`; keep it out of measurements and screenshots.
        await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
        await page.waitForTimeout(1_500);
        const finalPath = new URL(page.url()).pathname;
        const metrics = await page.evaluate(measure, viewport.hasTouch);
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.screenshot({ path: file, fullPage: height <= 5_000, clip: height > 5_000 ? { x: 0, y: 0, width: viewport.width, height: 5_000 } : undefined });
        results.push({ viewport: viewportName, route: `/${route}`, status: response?.status() ?? 0, finalPath, screenshot: file, ...metrics });
        const flag = metrics.scrollWidth > metrics.clientWidth ? `OVERFLOW +${metrics.scrollWidth - metrics.clientWidth}px` : metrics.cutOffCount ? `CUT OFF ${metrics.cutOffCount}` : "ok";
        console.log(`${viewportName.padEnd(16)} /${route.padEnd(28)} ${flag.padEnd(16)} small targets ${metrics.smallTargetCount}, tiny text ${metrics.tinyTextCount}${finalPath !== `/${route}` ? `  (→ ${finalPath})` : ""}`);
      } catch (error) {
        results.push({ viewport: viewportName, route: `/${route}`, error: String(error).slice(0, 300) });
        console.log(`${viewportName.padEnd(16)} /${route.padEnd(28)} ERROR ${String(error).slice(0, 120)}`);
      }
      await context.close();
    }
  }
  await browser.close();

  writeFileSync("audit-output/report.json", JSON.stringify(results, null, 2));
  const lines = ["# Responsive audit", "", `${new Date().toISOString()} · ${baseUrl}`, ""];
  for (const result of results) {
    const over = result.scrollWidth > result.clientWidth;
    if (!result.error && !over && !result.cutOffCount && !result.smallTargetCount && !result.tinyTextCount) continue;
    lines.push(`## ${result.viewport} ${result.route}`, "");
    if (result.error) lines.push(`- ERROR: ${result.error}`);
    if (over) lines.push(`- **Overflow** ${result.scrollWidth}px on a ${result.clientWidth}px screen:`, ...result.overflowing.map((item) => `  - \`${item.element}\` right ${item.right}, width ${item.width}`));
    if (result.cutOffCount) lines.push(`- **Cut off** (runs past a box that hides overflow): ${result.cutOffCount}`, ...result.cutOff.map((item) => `  - \`${item.element}\` ${item.by}px past \`${item.clipper}\``));
    if (result.smallTargetCount) lines.push(`- Small touch targets (< 32px): ${result.smallTargetCount}`, ...result.smallTargets.slice(0, 8).map((item) => `  - \`${item.element}\` ${item.size} "${item.text}"`));
    if (result.tinyTextCount) lines.push(`- Text under 12px: ${result.tinyTextCount} styles`, ...result.tinyText.slice(0, 6).map((item) => `  - \`${item.element}\` "${item.text}"`));
    lines.push("");
  }
  writeFileSync("audit-output/report.md", lines.join("\n"));
  console.log(`\nReport: audit-output/report.md (${results.length} page views)`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
