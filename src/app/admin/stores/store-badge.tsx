export const storeStatusLabels: Record<string, string> = {
  draft: "Chờ duyệt",
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  suspended: "Đã khóa",
};
const tones: Record<string, string> = { draft: " ui-badge-warning", active: " ui-badge-success", suspended: " ui-badge-danger" };

/** Status of a store, with one colour per status on every admin page. */
export default function StoreBadge({ status }: { status: string }) {
  return <span className={`ui-badge${tones[status] ?? ""}`}>{storeStatusLabels[status] ?? status}</span>;
}
