"use client";

import Link from "next/link";
import { useState, type DragEvent } from "react";
import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";
import { duplicateSection, moveSection, reorderSections, setSectionState } from "./actions";

/** One row of the list, with everything already worked out on the server. */
export type SectionRow = {
  id: string; title: string; code: string; typeLabel: string; kind: string; state: string; stateText: string;
  isActive: boolean; isDraft: boolean; chips: { text: string; tone?: "blue" | "amber"; icon?: SidebarIconName }[];
};

const kindIcons: Record<string, SidebarIconName> = { banner: "image", category: "layers", product: "menu", store: "store", voucher: "gift", content: "text" };

/** The sections in order: drag a row by its handle (or use ↑ ↓), then save the new order. */
export default function SectionList({ rows }: { rows: SectionRow[] }) {
  const [order, setOrder] = useState(() => rows.map((row) => row.id));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const byId = new Map(rows.map((row) => [row.id, row]));
  // The server sent a different list (saved, or changed elsewhere): start again from it.
  const sameSet = order.length === rows.length && order.every((id) => byId.has(id));
  const ids = sameSet ? order : rows.map((row) => row.id);
  const changed = ids.some((id, index) => id !== rows[index]?.id);

  function drop(target: string) {
    if (!dragging || dragging === target) return;
    const next = ids.filter((id) => id !== dragging);
    next.splice(next.indexOf(target) + (ids.indexOf(dragging) < ids.indexOf(target) ? 1 : 0), 0, dragging);
    setOrder(next);
  }
  const allow = (event: DragEvent, id: string) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOver(id); };

  return <>
    {changed && <form className="mh-orderbar" action={reorderSections} role="status">
      <input type="hidden" name="order" value={JSON.stringify(ids)} />
      <span><SidebarIcon name="swap" />Thứ tự mới chưa lưu</span>
      <button type="button" className="content-secondary" onClick={() => setOrder(rows.map((row) => row.id))}>Hoàn tác</button>
      <button type="submit" className="content-primary">Lưu thứ tự</button>
    </form>}
    <ol className="mh-list">{ids.map((id, index) => {
      const row = byId.get(id)!;
      const href = `/admin/content/mobile-home/${row.id}`;
      return <li key={row.id} id={`section-${row.id}`} className="mh-row" data-state={row.state}
        data-dragging={dragging === row.id || undefined} data-over={over === row.id && dragging !== row.id || undefined}
        onDragOver={(event) => allow(event, row.id)} onDragLeave={() => setOver((current) => current === row.id ? null : current)}
        onDrop={(event) => { event.preventDefault(); drop(row.id); setOver(null); }}>
        <span className="mh-grip" draggable title="Kéo để đổi thứ tự" aria-hidden="true"
          onDragStart={(event) => { setDragging(row.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", row.id); }}
          onDragEnd={() => { setDragging(null); setOver(null); }}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
        </span>
        <div className="mh-order">
          <form action={moveSection}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="direction" value="up" />
            <button type="submit" disabled={index === 0 || changed} aria-label={`Đưa "${row.title}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
          <span>{index + 1}</span>
          <form action={moveSection}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="direction" value="down" />
            <button type="submit" disabled={index === ids.length - 1 || changed} aria-label={`Đưa "${row.title}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
        </div>
        <span className="mh-kind" data-kind={row.kind} title={row.typeLabel}><SidebarIcon name={kindIcons[row.kind] ?? "layers"} /></span>
        <div className="mh-body">
          <div className="mh-title">
            <h3><Link href={href}>{row.title}</Link></h3>
            <span className="content-badge" data-state={row.state}>{row.stateText}</span>
          </div>
          <p className="mh-sub">{row.typeLabel} <code>{row.code}</code></p>
          <ul className="mh-chips">{row.chips.map((chip) => <li key={chip.text} data-tone={chip.tone}>{chip.icon && <SidebarIcon name={chip.icon} />}{chip.text}</li>)}</ul>
        </div>
        <div className="mh-tools">
          <Link className="mh-tool" data-main href={href}><SidebarIcon name="pencil" />Sửa</Link>
          <form action={setSectionState}><input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="change" value={row.isActive ? "off" : "on"} />
            <button type="submit" className="mh-tool" title={row.isActive ? "Tắt mục" : "Bật mục"}>
              <SidebarIcon name={row.isActive ? "eyeOff" : "eye"} />{row.isActive ? "Tắt" : "Bật"}</button></form>
          <form action={setSectionState}><input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="change" value={row.isDraft ? "publish" : "draft"} />
            <button type="submit" className="mh-tool" title={row.isDraft ? "Đưa vào lần xuất bản tới" : "Giữ mục lại, không đưa vào lần xuất bản tới"}>
              <SidebarIcon name={row.isDraft ? "megaphone" : "undo"} />{row.isDraft ? "Sẵn sàng" : "Nháp"}</button></form>
          <form action={duplicateSection}><input type="hidden" name="id" value={row.id} />
            <button type="submit" className="mh-tool" title="Nhân bản" aria-label={`Nhân bản "${row.title}"`}><SidebarIcon name="copy" /></button></form>
        </div>
      </li>;
    })}</ol>
  </>;
}
