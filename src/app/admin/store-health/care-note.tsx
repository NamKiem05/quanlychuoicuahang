import { addDays, careOutcomes, maxCareDays } from "@/lib/store-care";
import FormDialog from "../form-dialog";
import { addCareNote } from "./actions";

export const careMessages: Record<string, { text: string; variant: "success" | "error" }> = {
  "care-saved": { text: "Đã lưu ghi chú.", variant: "success" },
  "care-invalid": { text: "Ghi chú chưa hợp lệ. Nội dung cần từ 3 ký tự và ngày hẹn phải sau hôm nay.", variant: "error" },
  "care-failed": { text: "Chưa lưu được ghi chú. Hãy tải lại trang và thử lại.", variant: "error" },
};

/** Button and dialog that add a care note; `back` is the page to return to. */
export default function CareNoteButton({ store, back, today, primary = false }: { store: { id: string; name: string; phone: string | null }; back: string; today: string; primary?: boolean }) {
  return <FormDialog trigger="Ghi chú" triggerClassName={`ui-btn ui-btn-sm${primary ? " ui-btn-primary" : ""}`} label={`Ghi chú chăm sóc ${store.name}`}
    title={`Chăm sóc ${store.name}`} note={store.phone ? `Số điện thoại quán: ${store.phone}` : "Quán chưa có số điện thoại"}>
    <form action={addCareNote}>
      <input type="hidden" name="request_id" value={crypto.randomUUID()} /><input type="hidden" name="store_id" value={store.id} />
      <input type="hidden" name="store_name" value={store.name} /><input type="hidden" name="back" value={back} />
      <div className="ui-dialog-body al-dialog-form">
        <label className="ui-field">Kết quả<select className="ui-select" name="outcome" required defaultValue="">
          <option value="" disabled>Chọn kết quả</option>
          {Object.entries(careOutcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="ui-field">Nội dung<textarea className="ui-textarea" name="note" required minLength={3} maxLength={1000} rows={4} placeholder="Quán đang gặp khó gì, đã hỗ trợ gì" /></label>
        <label className="ui-field">Hẹn gọi lại (không bắt buộc)<input className="ui-input" type="date" name="next" min={addDays(today, 1)} max={addDays(today, maxCareDays)} /></label>
        <p className="ui-note">Quán rời danh sách cần chăm sóc tới ngày hẹn. Không hẹn ngày thì sau 7 ngày, nếu vẫn còn dấu hiệu, quán hiện lại. Chủ quán không thấy ghi chú này.</p>
      </div>
      <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu ghi chú</button></div>
    </form>
  </FormDialog>;
}
