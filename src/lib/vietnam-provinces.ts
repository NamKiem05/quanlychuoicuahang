import addresses from "./vietnam-checkout-addresses.json" with { type: "json" };

/**
 * A store's "Tỉnh/Thành phố" and "Phường/Xã": the two levels in force since 1 July 2025 (34 provinces,
 * no districts), from the same data as checkout addresses. The whole file (every ward) goes to the
 * browser where a client component imports this, as it already does for checkout.
 * The codes must match the checks on stores.province_code / ward_code (migration 202612090004).
 */
export type Ward = { code: number; name: string };
export type Province = { code: number; name: string; label: string; wards: Ward[] };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");

export const vietnamProvinces: Province[] = (addresses as { code: number; name: string; wards: Ward[] }[])
  .map(({ code, name, wards }) => ({ code, name, label: name.replace(/^(Thành phố|Tỉnh)\s+/, ""), wards: [...wards].sort(byName) }))
  .sort((a, b) => a.label.localeCompare(b.label, "vi"));

const byCode = new Map(vietnamProvinces.map((province) => [province.code, province]));

function toCode(value: unknown) {
  if (typeof value === "number") return value;
  return typeof value === "string" && /^\d{1,5}$/.test(value) ? Number(value) : null;
}

/** The province for a submitted or stored code, or null when it is not one of the 34. */
export function findProvince(code: unknown) {
  const value = toCode(code);
  return value === null ? null : byCode.get(value) ?? null;
}

/** The ward for a submitted or stored code, only when it belongs to that province. */
export function findWard(province: Province | null, code: unknown) {
  const value = toCode(code);
  return province && value !== null ? province.wards.find((ward) => ward.code === value) ?? null : null;
}
