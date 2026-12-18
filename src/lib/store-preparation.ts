/** Blank clears the setting. Missing or invalid values must never clear it. */
export function parsePreparationMinutes(input: unknown): number | null | undefined {
  if (typeof input !== "string") return undefined;
  const text = input.trim();
  if (!text) return null;
  if (!/^[0-9]{1,3}$/.test(text)) return undefined;
  const minutes = Number(text);
  return minutes >= 1 && minutes <= 240 ? minutes : undefined;
}
