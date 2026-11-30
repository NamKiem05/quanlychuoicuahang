/**
 * Splits an order item name snapshot into the dish name and its chosen options.
 *
 * create_guest_order stores options inside the name, e.g.
 * "Trà sữa (Kích cỡ: Lớn, Topping: Trân châu)". Only a trailing "(Group: Choice, …)" part is
 * treated as options, so a dish named "Cơm (đặc biệt)" keeps its parentheses.
 */
export function splitItemOptions(snapshot: string): { name: string; options: string[] } {
  const match = /^(.*\S)\s\(([^()]+: [^()]+)\)$/.exec(snapshot.trim());
  if (!match) return { name: snapshot.trim(), options: [] };
  // Split before each "Group: " so a choice containing ", " stays whole.
  const options = match[2].split(/, (?=[^,:]+: )/).map((option) => option.trim()).filter(Boolean);
  return { name: match[1], options };
}
