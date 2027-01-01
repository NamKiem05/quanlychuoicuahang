/** Amounts a guest is likely to hand over: the exact sum, then the next round notes above it. */
export function cashSuggestions(due: number) {
  const rounded = [10_000, 20_000, 50_000, 100_000, 200_000, 500_000].map((note) => Math.ceil(due / note) * note);
  return [...new Set([due, ...rounded])].sort((a, b) => a - b).slice(0, 5);
}

/** Digits typed in a money field, as an amount; null while it is empty. At most 9 digits. */
export function readCash(text: string) {
  const digits = text.replace(/\D/g, "").slice(0, 9);
  return digits ? Number(digits) : null;
}
