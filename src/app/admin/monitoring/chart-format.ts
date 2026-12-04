// Value formatting shared by the monitoring overview (server) and its charts (client).

export type ValueFormat = "count" | "percent" | "ms" | "bytesPerSecond";
export type Granularity = "minute" | "hour" | "day";

export function formatValue(value: number | null, format: ValueFormat) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (format === "percent") return `${value.toLocaleString("vi-VN", { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;
  if (format === "bytesPerSecond") return formatBytes(value) + "/s";
  if (format === "ms") return value >= 1000 ? `${(value / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} s` : `${Math.round(value).toLocaleString("vi-VN")} ms`;
  return Math.round(value).toLocaleString("vi-VN");
}

/** Bytes in binary units: 512 B, 3,4 KB, 12 MB, 1,2 GB. */
export function formatBytes(value: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, value), i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toLocaleString("vi-VN", { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
}

/** Seconds as the two largest units: "12 ngày 4 giờ", "3 giờ 20 phút", "45 giây". */
export function formatDuration(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const parts: [number, string][] = [[Math.floor(seconds / 86400), "ngày"], [Math.floor(seconds / 3600) % 24, "giờ"], [Math.floor(seconds / 60) % 60, "phút"], [Math.floor(seconds) % 60, "giây"]];
  const first = parts.findIndex(([n]) => n > 0);
  if (first < 0) return "0 giây";
  return parts.slice(first, first + 2).filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`).join(" ");
}
