"use client";

import Link from "next/link";
import { useState, type DragEvent } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { sectionState } from "@/lib/mobile-home";
import RowMenu from "../../row-menu";
import { duplicateSection, moveSection, reorderSections, setSectionState } from "./actions";
import GripIcon from "./grip";
import KindIcon from "./kind-icon";
import StateBadge from "./state-badge";

/** One row of the list, with everything already worked out on the server. */
export type SectionRow = {
  id: string; title: string; code: string; typeLabel: string; kind: string; state: ReturnType<typeof sectionState>;
  isActive: boolean; isDraft: boolean;
  /** How it is drawn and filled. */
  facts: string;
  /** Who sees it and when, if not everyone all the time. */
  limits: string;
};

/** The sections in order: drag a row by its handle (or use the arrows), then save the new order. */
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
      <span>Thứ tự mới chưa lưu</span>
      <button type="button" className="ui-btn ui-btn-sm" onClick={() => setOrder(rows.map((row) => row.id))}>Hoàn tác</button>
      <button type="submit" className="ui-btn ui-btn-sm ui-btn-primary">Lưu thứ tự</button>
    </form>}
    <ol className="mh-list">{ids.map((id, index) => {
      const row = byId.get(id)!;
      const href = `/admin/content/mobile-home/${row.id}`;
      return <li key={row.id} id={`section-${row.id}`} className="mh-row" data-muted={row.state.state === "off" || row.state.state === "draft" || undefined}
        data-dragging={dragging === row.id || undefined} data-over={over === row.id && dragging !== row.id || undefined}
        onDragOver={(event) => allow(event, row.id)} onDragLeave={() => setOver((current) => current === row.id ? null : current)}
        onDrop={(event) => { event.preventDefault(); drop(row.id); setOver(null); }}>
        <span className="mh-grip" draggable title="Kéo để đổi thứ tự" aria-hidden="true"
          onDragStart={(event) => { setDragging(row.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", row.id); }}
          onDragEnd={() => { setDragging(null); setOver(null); }}><GripIcon /></span>
        <div className="mh-order">
          <form action={moveSection}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="direction" value="up" />
            <button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" disabled={index === 0 || changed} aria-label={`Đưa "${row.title}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
          <span>{index + 1}</span>
          <form action={moveSection}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="direction" value="down" />
            <button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" disabled={index === ids.length - 1 || changed} aria-label={`Đưa "${row.title}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
        </div>
        <span className="mh-kind" title={row.typeLabel}><KindIcon kind={row.kind} /></span>
        <div className="mh-body">
          <div className="mh-title"><h3><Link href={href}>{row.title}</Link></h3><StateBadge {...row.state} /></div>
          <p>{row.typeLabel}, mã {row.code}</p>
          <p>{row.facts}</p>
          {row.limits && <p className="mh-limits">{row.limits}</p>}
        </div>
        <div className="mh-tools">
          <form action={setSectionState}><input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="change" value={row.isActive ? "off" : "on"} />
            <button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm" aria-label={`${row.isActive ? "Tắt" : "Bật"} "${row.title}"`}>{row.isActive ? "Tắt" : "Bật"}</button></form>
          <Link className="ui-btn ui-btn-sm" href={href}>Sửa</Link>
          <RowMenu label={`Thao tác khác với ${row.title}`}>
            <form action={setSectionState}><input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="change" value={row.isDraft ? "publish" : "draft"} />
              <button type="submit">{row.isDraft ? "Đánh dấu sẵn sàng" : "Chuyển về nháp"}</button></form>
            <form action={duplicateSection}><input type="hidden" name="id" value={row.id} />
              <button type="submit">Nhân bản</button></form>
          </RowMenu>
        </div>
      </li>;
    })}</ol>
  </>;
}
