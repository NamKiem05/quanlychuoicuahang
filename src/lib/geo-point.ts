export type GeoPoint = { latitude: number; longitude: number };

/**
 * Reads a PostGIS point as Supabase returns it (hex EWKB, e.g. "0101000020E6…").
 * Returns null for anything that is not a valid 2D point.
 */
export function parseGeoPoint(value: unknown): GeoPoint | null {
  if (typeof value !== "string" || !/^[0-9a-fA-F]+$/.test(value) || value.length % 2 !== 0) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  if (bytes.length < 21) return null;
  const view = new DataView(bytes.buffer);
  const little = bytes[0] === 1;
  const type = view.getUint32(1, little);
  if ((type & 0xff) !== 1) return null;
  const offset = type & 0x20000000 ? 9 : 5;
  if (bytes.length < offset + 16) return null;
  const longitude = view.getFloat64(offset, little);
  const latitude = view.getFloat64(offset + 8, little);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}
