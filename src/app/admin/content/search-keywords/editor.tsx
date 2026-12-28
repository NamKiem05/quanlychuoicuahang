"use client";

import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { ResultToast } from "@/components/ui/toast";

export type Keyword = { id: string; keyword: string; phrases: string; enabled: boolean };
/** Saves, or deletes with intent=delete. Returns "ok" or what went wrong. */
type Save = (id: string | null, form: FormData) => Promise<string>;
type Result = { text: string; error: boolean };

/** Add or edit one group. Stays open with the reason when saving fails. */
function KeywordDialog({ row, save, onSaved }: { row?: Keyword; save: Save; onSaved: (result: Result) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const id = useId();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    start(async () => {
      const status = await save(row?.id ?? null, new FormData(form)).catch(() => "Không lưu được. Kiểm tra kết nối rồi thử lại.");
      if (status !== "ok") return setError(status);
      setError("");
      if (!row) form.reset();
      dialog.current?.close();
      onSaved({ text: row ? "Đã lưu nhóm từ khóa." : "Đã thêm nhóm từ khóa.", error: false });
    });
  }

  return <>
    <button type="button" className={row ? "ui-btn ui-btn-sm" : "ui-btn ui-btn-primary"} aria-label={row && `Sửa nhóm ${row.keyword}`} onClick={() => dialog.current?.showModal()}>{row ? "Sửa" : <><SidebarIcon name="plus" />Thêm nhóm</>}</button>
    <dialog ref={dialog} className="ui-dialog kw-dialog" aria-labelledby={id} onMouseDown={closeOnBackdrop}>
      <DialogHead id={id} title={row ? "Sửa nhóm từ khóa" : "Thêm nhóm từ khóa"} onClose={() => dialog.current?.close()} />
      <form onSubmit={submit} onChange={() => setError("")}>
        <div className="ui-dialog-body al-dialog-form">
          {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
          <label className="ui-field"><span className="ui-required">Từ khóa</span><input className="ui-input" name="keyword" required maxLength={80} defaultValue={row?.keyword} placeholder="Đồ ăn nhanh" /></label>
          <label className="ui-field"><span className="ui-required">Cụm từ liên quan</span><textarea className="ui-textarea" name="phrases" required maxLength={1000} rows={3} defaultValue={row?.phrases} placeholder="Gà rán, hamburger, pizza" /><span className="ui-hint">Cách nhau bằng dấu phẩy</span></label>
          <label className="al-check"><input type="checkbox" name="enabled" defaultChecked={row?.enabled ?? true} /><span>Dùng nhóm này khi khách tìm món</span></label>
        </div>
        <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit" disabled={busy}>{busy ? "Đang lưu…" : row ? "Lưu thay đổi" : "Thêm nhóm"}</button></div>
      </form>
    </dialog>
  </>;
}

export default function KeywordBoard({ rows, save, view }: { rows: Keyword[]; save: Save; view: "add" | "list" }) {
  const [result, setResult] = useState<Result | null>(null);
  const toast = <ResultToast result={result} message={result?.text} error={result?.error} />;
  if (view === "add") return <><KeywordDialog save={save} onSaved={setResult} />{toast}</>;

  async function remove(id: string, form: FormData) {
    const status = await save(id, form).catch(() => "Không xóa được. Kiểm tra kết nối rồi thử lại.");
    setResult(status === "ok" ? { text: "Đã xóa nhóm từ khóa.", error: false } : { text: status, error: true });
  }

  return <>
    {toast}
    <div className="ui-table-wrap al-wrap"><table className="ui-table">
      <thead><tr><th scope="col">Từ khóa</th><th scope="col">Cụm từ liên quan</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id}>
        <td><b>{row.keyword}</b></td>
        <td>{row.phrases}</td>
        <td><span className={`ui-badge${row.enabled ? " ui-badge-success" : ""}`}>{row.enabled ? "Đang bật" : "Đang tắt"}</span></td>
        <td className="al-end">
          <KeywordDialog key={JSON.stringify(row)} row={row} save={save} onSaved={setResult} />
          <form action={remove.bind(null, row.id)}><ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" name="intent" value="delete" danger label={`Xóa nhóm ${row.keyword}`} message={`Xóa nhóm “${row.keyword}”? Khách tìm từ này sẽ chỉ thấy món có tên trùng từ khóa.`}>Xóa</ConfirmSubmit></form>
        </td>
      </tr>)}</tbody>
    </table></div>
  </>;
}
