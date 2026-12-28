"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import SidebarIcon from "@/components/ui/sidebar-icon";

export function Slots() {
  const [ids, setIds] = useState([0]);
  return (
    <>
      {ids.map((id, index) => (
        <div key={id} className="fs-slot-row">
          <span className="fs-slot-no">{index + 1}</span>
          <label className="ui-field">
            Bắt đầu
            <input className="ui-input" required type="datetime-local" name="start" />
          </label>
          <label className="ui-field">
            Kết thúc
            <input className="ui-input" required type="datetime-local" name="end" />
          </label>
          {ids.length > 1 && (
            <button
              type="button"
              className="ui-btn ui-btn-icon ui-btn-danger-quiet"
              aria-label={"Bỏ khung giờ " + (index + 1)}
              title="Bỏ khung giờ"
              onClick={() => setIds(ids.filter((v) => v !== id))}
            >
              <SidebarIcon name="close" />
            </button>
          )}
        </div>
      ))}
      {ids.length < 30 && (
        <button
          type="button"
          className="ui-btn ui-btn-sm fs-add"
          onClick={() => setIds([...ids, Math.max(...ids) + 1])}
        >
          <SidebarIcon name="plus" />
          Thêm khung giờ
        </button>
      )}
    </>
  );
}
export function Submit({
  label,
  secondary = false,
}: {
  label: string;
  secondary?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={pending}
      aria-busy={pending}
      className={secondary ? "ui-btn" : "ui-btn ui-btn-primary"}
    >
      {pending ? "Đang lưu…" : label}
    </button>
  );
}
