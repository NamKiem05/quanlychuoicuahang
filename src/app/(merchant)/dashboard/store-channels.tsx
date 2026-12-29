"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { setStoreChannel } from "./actions";
import { channelNeedsPlan, type StoreChannel } from "@/lib/store-channels";
import "./order-acceptance-switch.css";

export type StoreChannelState = Record<StoreChannel, boolean>;

const channels: { key: StoreChannel; title: string; on: string; off: string }[] = [
  { key: "online", title: "Nhận đơn online", on: "Khách đặt món được trên website và app.", off: "Khách vẫn xem được thực đơn nhưng chưa đặt được món." },
  { key: "dineIn", title: "Nhận đơn tại bàn", on: "Khách quét mã QR trên bàn để gọi món.", off: "Mã QR trên bàn tạm ngưng. Nhân viên vẫn gọi món cho khách được." },
  { key: "app", title: "Hiển thị trên app", on: "Khách thấy quán khi tìm quán, tìm món trên app.", off: "Quán không có trong danh sách của app. Website vẫn mở." },
];

/**
 * The three switches at the top of the dashboard home; only the owner can change them. needsPlan: the store
 * has no running service plan, so the database refuses every order. The two order switches then show off and
 * locked; the saved choice stays and counts again once there is a plan. appHiddenReason: GrowDesk hides the
 * store from the app, so that switch is locked until GrowDesk releases it (202612290002).
 */
export default function StoreChannels({ storeId, state, owner, needsPlan, appHiddenReason }: { storeId: string; state: StoreChannelState; owner: boolean; needsPlan: boolean; appHiddenReason: string | null }) {
  const [shown, setShown] = useOptimistic(state);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function toggle(key: StoreChannel) {
    const enabled = !shown[key];
    setError("");
    startTransition(async () => {
      setShown((current) => ({ ...current, [key]: enabled }));
      try {
        const result = await setStoreChannel(storeId, key, enabled);
        if (!result.ok) setError(result.message);
      } catch {
        setError("Chưa lưu được thay đổi. Hãy kiểm tra kết nối rồi thử lại.");
      }
    });
  }

  return (
    <section className="ui-card mo-channels" id="order-channels" aria-label="Kênh nhận đơn" aria-busy={pending}>
      {channels.map(({ key, title, on, off }) => {
        const hiddenByPlatform = key === "app" && appHiddenReason !== null;
        const lacksPlan = needsPlan && channelNeedsPlan(key);
        const locked = lacksPlan || hiddenByPlatform;
        const active = shown[key] && !locked;
        return (
          <div key={key} className="mo-channel" data-on={active}>
            <div>
              <h2 id={`channel-${key}`}>{title}</h2>
              <p id={`channel-${key}-note`}>{lacksPlan ? "Cần gói dịch vụ để nhận đơn." : hiddenByPlatform ? `GrowDesk đang ẩn quán khỏi app. Lý do: ${appHiddenReason}` : active ? on : off}</p>
              {hiddenByPlatform && owner && <Link className="ui-link" href="/dashboard/tickets">Gửi yêu cầu hỗ trợ</Link>}
              {lacksPlan && owner && <Link className="ui-link" href="/merchant-plan" aria-label={`Chọn gói để bật ${title.toLowerCase()}`}>Chọn gói</Link>}
            </div>
            {owner ? (
              <button type="button" role="switch" className="merchant-order-acceptance-switch" aria-checked={active} disabled={pending || locked} data-locked={locked || undefined}
                aria-labelledby={`channel-${key}`} aria-describedby={`channel-${key}-note`} onClick={() => toggle(key)} />
            ) : <b className="mo-channel-state">{active ? "Đang bật" : "Đang tắt"}</b>}
          </div>
        );
      })}
      {error && <p className="mo-channels-error" role="alert">{error}</p>}
    </section>
  );
}
