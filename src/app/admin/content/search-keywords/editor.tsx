"use client";
import { useActionState, useState } from "react";
import Toast from "@/components/ui/toast";
type Entry = { keyword: string; phrases: string; enabled: boolean };
export default function Editor({
  row,
  action,
}: {
  row?: Entry;
  action: (state: string, data: FormData) => Promise<string>;
}) {
  const empty = { keyword: "", phrases: "", enabled: true };
  const [draft, setDraft] = useState(row ?? empty);
  const [message, setMessage] = useState("");
  const [, submit, busy] = useActionState(
    async (previous: string, form: FormData) => {
      const status = await action(previous, form);
      if (status === "ok" && !row) setDraft(empty);
      setMessage(status);
      return status;
    },
    "",
  );
  return (
    <form action={submit} onChange={() => setMessage("")}>
      {!row && <h2>Thêm nhóm từ khóa</h2>}
      <div className="keyword-fields">
        <label>
          Từ khóa
          <input
            required
            maxLength={80}
            name="keyword"
            placeholder="Đồ ăn nhanh"
            value={draft.keyword}
            onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
          />
        </label>
        <label>
          Cụm từ liên quan, cách nhau bằng dấu phẩy
          <textarea
            required
            maxLength={1000}
            rows={2}
            name="phrases"
            placeholder="Gà rán, hamburger, pizza"
            value={draft.phrases}
            onChange={(e) => setDraft({ ...draft, phrases: e.target.value })}
          />
        </label>
      </div>
      <div className="keyword-actions">
        <label>
          <input
            type="checkbox"
            name="enabled"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />{" "}
          Bật tìm kiếm
        </label>
        {message && (
          <Toast
            message={message === "ok" ? "Đã lưu từ khóa." : message}
            variant={message === "ok" ? "success" : "error"}
          />
        )}
        {row && (
          <button
            className="content-secondary"
            name="intent"
            value="delete"
            formNoValidate
            disabled={busy}
            onClick={(e) => {
              if (!window.confirm("Xóa nhóm “" + row.keyword + "”?"))
                e.preventDefault();
            }}
          >
            Xóa
          </button>
        )}
        <button className="content-primary" disabled={busy}>
          {busy ? "Đang lưu…" : row ? "Lưu thay đổi" : "Thêm nhóm"}
        </button>
      </div>
    </form>
  );
}
