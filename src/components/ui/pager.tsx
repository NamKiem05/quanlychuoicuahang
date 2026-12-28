import Link from "next/link";

/** Previous / next page links. */
export default function Pager({ page, pages, total, unit, href }: { page: number; pages: number; total: number; unit: string; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="ui-pager" aria-label="Phân trang">
      {page > 1 ? <Link className="ui-btn ui-btn-sm" href={href(page - 1)}>Trang trước</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Trang trước</span>}
      <span>Trang {page}/{pages} · {total.toLocaleString("vi-VN")} {unit}</span>
      {page < pages ? <Link className="ui-btn ui-btn-sm" href={href(page + 1)}>Trang sau</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Trang sau</span>}
    </nav>
  );
}
