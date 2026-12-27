import type { InputHTMLAttributes, Ref } from "react";

type FileInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & { ref?: Ref<HTMLInputElement> };

/**
 * The photo picker of the dashboard forms: a tile (square by default) that is itself the button.
 * Empty it says "Thêm ảnh"; with a photo it shows it, with "Đổi ảnh" on hover. The caller owns the
 * file input's behaviour (`input`) and what is shown (`image`, or `doc` for a file without a preview).
 * Styles: .ui-photo-* in ui-foundation.css.
 */
export default function PhotoTile({ image, doc, alt, emptyLabel = "Thêm ảnh", shape = "square", fit = "cover", busy = false, busyLabel = "Đang xử lý…", input }: {
  image?: string | null;
  doc?: { label: string; name?: string } | null;
  alt: string;
  emptyLabel?: string;
  /** square: dishes, logos, receipts; wide: a banner (10:3). */
  shape?: "square" | "wide";
  /** contain keeps a whole logo in view. */
  fit?: "cover" | "contain";
  busy?: boolean;
  busyLabel?: string;
  input: FileInputProps;
}) {
  const filled = Boolean(image || doc);
  return (
    <label className="ui-photo-tile" data-shape={shape} data-fit={fit} data-filled={filled || undefined} data-busy={busy || undefined}>
      <input type="file" className="ui-photo-input" {...input} />
      {image
        // eslint-disable-next-line @next/next/no-img-element -- a local preview or a short-lived signed/public link
        ? <img src={image} alt={alt} />
        : doc
          ? <span className="ui-photo-doc"><b>{doc.label}</b>{doc.name && <small>{doc.name}</small>}</span>
          : <span className="ui-photo-empty">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h1.6l1.2-1.6h5.4L15.9 5h1.6A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12" r="3.4" /></svg>
              <b>{emptyLabel}</b>
            </span>}
      {filled && !busy && <span className="ui-photo-change" aria-hidden="true">Đổi ảnh</span>}
      {busy && <span className="ui-photo-busy" role="status">{busyLabel}</span>}
    </label>
  );
}
