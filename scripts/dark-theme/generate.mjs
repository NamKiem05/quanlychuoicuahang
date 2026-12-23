// Generates src/app/dashboard-theme.generated.css: the dark variant of the listed dashboard CSS.
//
//   node scripts/dark-theme/generate.mjs        (npm run theme:dark)
//
// For every rule of the sources, colour declarations are re-mapped by role (scripts/dark-theme/
// colors.mjs) and emitted under html[data-theme="dark"] inside the dashboard shell. Hand-tuned
// exceptions live in src/app/dashboard-theme.css, which loads after this file and wins.
// Re-run after changing one of the sources; add a page's CSS to `sources` to convert that page.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import postcss from "postcss";
import { customPropertyRole, darkValue, roleOf } from "./colors.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const output = join(root, "src/app/dashboard-theme.generated.css");

/** Converted pages, in batches. A source is a path, or { path, only } to keep the rules whose selector matches `only`. */
export const sources = [
  // Dashboard rules of globals.css (forms, tables, order rows, pagination...). The rest of that file
  // also styles the storefronts, so only the rules anchored on the dashboard shell are converted.
  { path: "src/app/globals.css", only: /admin-platform-shell|merchant-dashboard-shell/ },
  // Batch 3: orders and menu (merchant)
  "src/app/(merchant)/dashboard/orders/order-list.css",
  "src/app/(merchant)/dashboard/online-orders/online-orders.css",
  "src/app/(merchant)/dashboard/table-orders/table-orders.css",
  "src/app/(merchant)/dashboard/kitchen/kitchen.css",
  "src/app/(merchant)/dashboard/menu/products-page.css",
  "src/app/(merchant)/dashboard/menu/create-catalog-dialogs.css",
  "src/app/(merchant)/dashboard/menu/manage-product-modal.css",
  "src/app/(merchant)/dashboard/menu/option-group-fields.css",
  "src/app/(merchant)/dashboard/menu/product-variants-link.css",
  "src/app/(merchant)/dashboard/menu/variant-builder.css",
  // Batch 4: the other admin and merchant pages
  "src/app/admin/stores/store-stats.css",
  "src/app/admin/stores/store-actions.css",
  "src/app/admin/stores/[storeId]/store-detail.css",
  "src/app/admin/overview-metrics.css",
  "src/app/(merchant)/dashboard/overview-page.css",
  "src/app/(merchant)/dashboard/notifications/notifications.css",
  "src/app/(merchant)/dashboard/end-of-day/end-of-day.css",
  "src/app/admin/accounts/accounts.css",
  "src/app/admin/accounts/account-detail.css",
  "src/app/admin/admins/admin-staff.css",
  "src/app/admin/plans/plans.css",
  "src/app/admin/subscriptions/subscriptions.css",
  "src/app/admin/reviews/reviews.css",
  "src/app/(merchant)/dashboard/reviews/reviews.css",
  "src/app/(merchant)/dashboard/pwa-setup.css",
  "src/app/admin/plan-payments/plan-payments.css",
  "src/app/admin/invoices/invoices.css",
  "src/app/admin/reports/reports.css",
  "src/app/admin/roles/roles.css",
  "src/app/admin/security/security.css",
  "src/app/admin/settings/settings.css",
  "src/app/admin/backups/backups.css",
  "src/app/admin/business-categories/business-categories.css",
  "src/app/admin/legal/legal-admin.css",
  "src/app/admin/messages/admin-messages.css",
  "src/app/admin/domains/admin-domains.css",
  "src/app/admin/shipping/shipping-admin.css",
  "src/app/(merchant)/support-tickets/tickets.css",
  "src/app/(merchant)/dashboard/store-setup.css",
  "src/app/(merchant)/dashboard/store/store-settings.css",
  "src/app/(merchant)/dashboard/store/order-hours.css",
  "src/app/(merchant)/dashboard/order-acceptance-switch.css",
  "src/app/(merchant)/dashboard/payment/payment.css",
  "src/app/(merchant)/dashboard/staff/staff.css",
  "src/app/(merchant)/dashboard/staff-activity/staff-activity.css",
  "src/app/(merchant)/dashboard/cash-shift/cash-shift.css",
  "src/app/(merchant)/dashboard/cash-shift/shift-gate.css",
  "src/app/(merchant)/dashboard/shift-management/shift-management.css",
  "src/app/(merchant)/dashboard/customers/customers.css",
  "src/app/(merchant)/dashboard/finance/finance.css",
  "src/app/(merchant)/dashboard/stock/stock.css",
  "src/app/(merchant)/dashboard/menu/import/menu-import.css",
  "src/app/(merchant)/dashboard/menu/order/menu-order.css",
  "src/app/(merchant)/dashboard/tables/tables.css",
  "src/app/(merchant)/dashboard/shipping/shipping.css",
  // Appearance page: its own CSS plus the older .appearance-* rules of globals.css. The storefront
  // preview keeps its light look in dark mode (it shows the website as customers see it).
  { path: "src/app/(merchant)/dashboard/appearance/appearance-v2.css", only: /^(?!.*(appearance-preview|apv|store-banner))/ },
  { path: "src/app/(merchant)/dashboard/appearance/banner-images.css", only: /^(?!.*(appearance-preview|apv|store-banner))/ },
  { path: "src/app/globals.css", only: /^(?!.*(appearance-preview|apv|store-banner|admin-platform-shell|merchant-dashboard-shell))[^{]*\.(appearance-|mini-section)/ },
  "src/components/admin/platform-notifications.css",
  "src/components/chat/store-admin-chat.css",
  "src/components/chat/chat-attachment.css",
];

const shell = ".admin-platform-shell";
const prefix = 'html[data-theme="dark"]';

/** Scopes a selector to the dashboard shell in dark mode. */
export function scopeSelector(selector) {
  const s = selector.trim();
  if (/^(html|:root|body)\b/.test(s)) return null; // Page-level rules are handled by hand.
  // Already anchored on the shell (".admin-platform-shell .x", ".merchant-dashboard-shell.admin-platform-shell .x").
  if (/^\.(admin-platform-shell|merchant-dashboard-shell|admin-app-shell)\b/.test(s)) return `${prefix} ${s}`;
  // Native dialogs render in the top layer but stay inside the shell in the DOM.
  return `${prefix} ${shell} ${s}`;
}

/**
 * Things that must stay light in the dark theme: QR codes (scanners need dark modules on white)
 * and printable sheets (tables-print-*, order print views).
 */
const keepLight = /print|(^|[^a-z])qr($|[^a-z])|-qr/i;

/** Roles in which each custom property is read across the sources: --name -> Set of roles. */
const tokenUsage = new Map();

function recordUsage(tree) {
  tree.walkDecls((decl) => {
    const role = decl.prop.startsWith("--") ? null : decl.prop === "fill" ? "text" : roleOf(decl.prop);
    if (!role) return;
    for (const [, name] of decl.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!tokenUsage.has(name)) tokenUsage.set(name, new Set());
      tokenUsage.get(name).add(role);
    }
  });
}

function declarationFor(decl) {
  // Page colour tokens (--tables-ink, --plan-line...): rules using var() follow them.
  if (decl.prop.startsWith("--")) {
    const tokenRole = customPropertyRole(decl.prop, tokenUsage.get(decl.prop));
    const value = tokenRole && darkValue(decl.value, tokenRole);
    return value ? `${decl.prop}: ${value}` : null;
  }
  const role = roleOf(decl.prop);
  if (!role) return null;
  // Light svg fills (tracks, plates) behave like surfaces; dark ones like text.
  const value = decl.prop === "fill" ? darkValue(decl.value, "background") ?? darkValue(decl.value, "text") : darkValue(decl.value, role);
  return value === null ? null : `${decl.prop}: ${value}${decl.important ? " !important" : ""}`;
}

function convert(tree, only) {
  const out = [];
  const walk = (container, wrap) => {
    container.each((node) => {
      if (node.type === "atrule") {
        if (/keyframes$/i.test(node.name) || node.name === "font-face" || node.name === "import") return;
        if (node.name === "media" && /print/i.test(node.params)) return; // Printing stays light.
        if (node.name === "media" || node.name === "supports" || node.name === "container" || node.name === "layer") {
          walk(node, [...wrap, `@${node.name} ${node.params}`]);
        }
        return;
      }
      if (node.type !== "rule" || node.parent?.type === "atrule" && /keyframes$/i.test(node.parent.name)) return;
      if (only && !only.test(node.selector)) return;
      if (keepLight.test(node.selector)) return;
      const declarations = [];
      node.each((child) => { if (child.type === "decl") { const d = declarationFor(child); if (d) declarations.push(d); } });
      if (!declarations.length) return;
      const selectors = node.selectors.map(scopeSelector).filter(Boolean);
      if (!selectors.length) return;
      const rule = `${selectors.join(",\n")} { ${declarations.join("; ")}; }`;
      out.push(wrap.reduceRight((inner, at) => `${at} { ${inner} }`, rule));
    });
  };
  walk(tree, []);
  return out;
}

export function generate() {
  const parts = [
    "/* GENERATED by scripts/dark-theme/generate.mjs (npm run theme:dark): do not edit by hand.",
    "   Dark variant of the dashboard CSS listed in the script; hand-tuned exceptions are in dashboard-theme.css. */",
  ];
  let rules = 0;
  const parsed = sources.map((source) => {
    const { path: file, only } = typeof source === "string" ? { path: source, only: undefined } : source;
    const path = join(root, file);
    return { path, only, tree: postcss.parse(readFileSync(path, "utf8"), { from: path }) };
  });
  tokenUsage.clear();
  for (const { tree } of parsed) recordUsage(tree);
  for (const { path, only, tree } of parsed) {
    const converted = convert(tree, only);
    rules += converted.length;
    parts.push("", `/* ${relative(root, path).replaceAll("\\", "/")} */`, ...converted);
  }
  writeFileSync(output, parts.join("\n") + "\n");
  return { rules, files: sources.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { rules, files } = generate();
  console.log(`dashboard-theme.generated.css: ${rules} rules from ${files} files`);
}
