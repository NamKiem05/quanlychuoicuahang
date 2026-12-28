import type { ReactNode } from "react";

/** Top of a .ui-dialog: title, one line under it, close button (left out when the dialog must be answered). */
export default function DialogHead({ id, title, note, onClose, children }: { id: string; title: ReactNode; note?: ReactNode; onClose?: () => void; children?: ReactNode }) {
  return (
    <header className="ui-dialog-head">
      <div>{children}<h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div>
      {onClose && <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-dialog-close" aria-label="Đóng" onClick={onClose}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>}
    </header>
  );
}
