import type { ThemeBlock, ThemePage } from "./theme-pages";
import type { ComponentPropertySchema, PropertyChange, PropertyContext, PropertyField, PropertyValue, SelectionPath } from "./theme-property-schema";

export function resolvePropertySelection(
  pages: readonly ThemePage[], path: SelectionPath, schemaFor: (block: ThemeBlock) => ComponentPropertySchema | undefined,
) {
  const page = pages.find(item => item.id === path.pageId);
  const block = page?.blocks.find(item => item.id === path.blockId);
  if (!page || !block) return;
  const schema = schemaFor(block);
  if (!schema) return;
  let node = schema.root;
  let readOnly = node.access === "read";
  for (const id of path.trail) {
    const child = node.children?.find(item => item.id === id);
    if (!child) return;
    node = child;
    readOnly ||= node.access === "read";
  }
  return { page, block, node, readOnly };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function replaceAtPath(root: unknown, path: readonly string[], value: PropertyValue | undefined): unknown {
  const [key, ...rest] = path;
  const current = record(root);
  const child = rest.length ? replaceAtPath(current[key], rest, value) : value;
  const nextValue = value === undefined && rest.length && child !== current[key]
    && Object.keys(record(child)).length === 0 ? undefined : child;
  if (current[key] === nextValue) return root;
  const next = { ...current };
  if (nextValue === undefined) delete next[key];
  else next[key] = nextValue;
  return next;
}

export function readProperty(field: PropertyField, context: PropertyContext) {
  const { storage } = field;
  const stored = ("path" in storage
    ? storage.path.reduce<unknown>((value, key) => record(value)[key], context.block)
    : storage.read(context)) as PropertyValue | undefined;
  const defaultValue = typeof field.defaultValue === "function" ? field.defaultValue(context) : field.defaultValue;
  return {
    stored, defaultValue, effective: stored ?? defaultValue,
    source: stored === undefined ? "default" : "stored",
    canReset: field.reset === "remove" ? stored !== undefined
      : field.reset === "default" && stored !== undefined && stored !== defaultValue,
  } as const;
}

export function replaceSelectedBlock(pages: ThemePage[], path: SelectionPath, replace: (block: ThemeBlock) => ThemeBlock) {
  const page = pages.find(item => item.id === path.pageId);
  const block = page?.blocks.find(item => item.id === path.blockId);
  if (!page || !block) return pages;
  const next = replace(block);
  if (next === block) return pages;
  return pages.map(item => item === page ? { ...page, blocks: page.blocks.map(candidate => candidate === block ? next : candidate) } : item);
}

export function writeProperty(pages: ThemePage[], path: SelectionPath, fieldId: string, change: PropertyChange,
  options: Pick<PropertyContext, "device" | "canEdit">, schemaFor: (block: ThemeBlock) => ComponentPropertySchema | undefined,
) {
  const selection = resolvePropertySelection(pages, path, schemaFor);
  if (!selection || selection.readOnly || !options.canEdit) return pages;
  const context = { ...options, block: selection.block };
  const field = selection.node.groups.flatMap(group => group.fields).find(item => item.id === fieldId);
  if (!field || field.access === "read" || field.available?.(context) === false) return pages;
  const current = readProperty(field, context);
  if (change.kind === "reset" && !current.canReset) return pages;
  const value = change.kind === "set" ? change.value : field.reset === "default" ? current.defaultValue : undefined;
  if ((change.kind === "set" || value !== undefined) && !field.validate(value)) return pages;
  if (value === current.stored) return pages;
  const { storage } = field;
  return replaceSelectedBlock(pages, path, block => "path" in storage
    ? replaceAtPath(block, storage.path, value as PropertyValue | undefined) as ThemeBlock
    : storage.write(context, value as PropertyValue | undefined));
}
