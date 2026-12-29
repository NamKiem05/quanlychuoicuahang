import { appHideReasonLength, appVisibilityLabels, type AppVisibility } from "@/lib/store-app-visibility";
import { setStoreAppHidden } from "../actions";

const tones: Record<AppVisibility, string> = { shown: " ui-badge-success", owner: " ui-badge-warning", admin: " ui-badge-danger", inactive: "" };

export function AppVisibilityBadge({ value }: { value: AppVisibility }) {
  return <span className={`ui-badge${tones[value]}`}>{appVisibilityLabels[value]}</span>;
}

/** Form of the "Ẩn khỏi app" dialog. children: hidden fields that name the store and where to return. */
export function HideFromAppForm({ children, reason }: { children: React.ReactNode; reason?: string }) {
  return <form action={setStoreAppHidden}>
    {children}
    <input type="hidden" name="hidden" value="true" />
    <div className="ui-dialog-body al-dialog-form">
      <label className="ui-field"><span className="ui-required">Lý do</span>
        <textarea className="ui-textarea" name="reason" rows={3} required minLength={appHideReasonLength.min} maxLength={appHideReasonLength.max} defaultValue={reason} placeholder="Ví dụ: Ảnh món không đúng với món quán bán" />
        <span className="ui-hint">Chủ quán đọc được lý do này trên trang Tổng quan.</span>
      </label>
    </div>
    <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-danger">{reason ? "Lưu lý do" : "Ẩn khỏi app"}</button></div>
  </form>;
}

export const hideFromAppNote = "Quán không còn trong danh sách và tìm kiếm của app. Website và mã QR tại bàn vẫn hoạt động. Chủ quán không tự bật lại được.";
