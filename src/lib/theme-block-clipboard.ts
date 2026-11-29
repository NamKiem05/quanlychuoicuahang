import { readThemeBlock, type ThemeBlock } from "./theme-pages";

// Theme Studio block clipboard. localStorage lets a block be pasted on another page,
// tab or theme. Storage can be edited by hand, so every read is validated again.
const storageKey = "growdesk:theme-block-clipboard";

type Store = Pick<Storage, "getItem" | "setItem">;

export function writeBlockClipboard(block: ThemeBlock, store: Store = localStorage) {
  try {
    store.setItem(storageKey, JSON.stringify({ version: 1, block }));
    return true;
  } catch {
    return false; // Private mode or quota exceeded.
  }
}

/** The copied block with a fresh id, or null when nothing valid is stored. */
export function readBlockClipboard(newId: string, store: Store = localStorage): ThemeBlock | null {
  try {
    const raw = store.getItem(storageKey);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || (data as { version?: unknown }).version !== 1) return null;
    const block = readThemeBlock((data as { block?: unknown }).block);
    return block ? { ...block, id: newId } : null;
  } catch {
    return null;
  }
}
