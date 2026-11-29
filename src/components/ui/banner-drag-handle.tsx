"use client";

import { useRef } from "react";
import { bannerPartLabels, clampBannerCoordinate, type BannerPart, type BannerPoint } from "@/lib/theme-pages";

export default function BannerDragHandle({ part, point, selected, onSelect, onMove }: {
  part: BannerPart; point?: BannerPoint; selected: boolean; onSelect: () => void;
  onMove: (point: BannerPoint) => void;
}) {
  const gesture = useRef<{ pointer: number; startX: number; startY: number; dx: number; dy: number; from: BannerPoint;
    part: HTMLElement; next?: BannerPoint } | null>(null);

  function finish(commit: boolean) {
    const drag = gesture.current;
    if (!drag) return;
    drag.part.style.removeProperty("--banner-drag-x");
    drag.part.style.removeProperty("--banner-drag-y");
    gesture.current = null;
    if (commit && drag.next && (drag.next.x !== drag.from.x || drag.next.y !== drag.from.y)) onMove(drag.next);
  }

  return <button type="button" className="builder-banner-select" data-positionable={Boolean(point) || undefined}
    aria-label={`Chỉnh ${bannerPartLabels[part]} Banner`} aria-pressed={selected}
    onClick={event => { event.stopPropagation(); onSelect(); }}
    onPointerDown={event => {
      if (!point || !event.isPrimary || event.button !== 0) return;
      const target = event.currentTarget.closest<HTMLElement>("[data-banner-part]");
      const frame = target?.closest<HTMLElement>("[data-banner-free]");
      if (!target || !frame) return;
      const partRect = target.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      gesture.current = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        dx: Math.max(1, frameRect.width - partRect.width), dy: Math.max(1, frameRect.height - partRect.height), from: point, part: target };
      event.currentTarget.setPointerCapture(event.pointerId);
      onSelect();
    }}
    onPointerMove={event => {
      const drag = gesture.current;
      if (!drag || event.pointerId !== drag.pointer) return;
      const x = clampBannerCoordinate(drag.from.x + (event.clientX - drag.startX) / drag.dx * 100);
      const y = clampBannerCoordinate(drag.from.y + (event.clientY - drag.startY) / drag.dy * 100);
      drag.next = { x, y };
      drag.part.style.setProperty("--banner-drag-x", `${x}%`);
      drag.part.style.setProperty("--banner-drag-y", `${y}%`);
    }}
    onPointerUp={event => { if (gesture.current?.pointer === event.pointerId) finish(true); }}
    onPointerCancel={() => finish(false)} onLostPointerCapture={() => finish(false)}
    onKeyDown={event => {
      if (!point || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const x = clampBannerCoordinate(point.x + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0));
      const y = clampBannerCoordinate(point.y + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0));
      onSelect();
      onMove({ x, y });
    }}>{point && <span aria-hidden="true" className="builder-banner-grip">✥</span>}</button>;
}
