type History<T> = { entries: T[]; index: number; group?: object };

export function recordThemeChange<T extends object>(history: History<T>, patch: Partial<T>, group?: object): History<T> {
  if (!Object.keys(patch).length) return history;
  const next = { ...history.entries[history.index], ...patch };
  const merge = Boolean(group && group === history.group && history.index === history.entries.length - 1);
  const entries = [...history.entries.slice(0, history.index + (merge ? 0 : 1)), next].slice(-100);
  return { entries, index: entries.length - 1, group };
}

export function stepThemeHistory<T>(history: History<T>, offset: -1 | 1): History<T> {
  return { ...history, index: Math.max(0, Math.min(history.entries.length - 1, history.index + offset)), group: undefined };
}
