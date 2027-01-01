"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { routeSkeleton, type RouteSkeletonSpec } from "@/lib/route-skeletons";
import "./route-skeleton.css";

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

function Frame({ title, tabs, stats, body }: RouteSkeletonSpec) {
  return (
    <div className="admin-content ui-page rs" data-skeleton={body} role="status" aria-busy="true">
      <span className="sr-only">Đang tải{title ? ` ${title}` : ""}…</span>
      <header className="ui-page-head" aria-hidden="true">
        <div>
          {title ? <p className="rs-title">{title}</p> : <span className="rs-bar rs-title-bar" />}
          <span className="rs-bar rs-meta" />
        </div>
      </header>
      {tabs && <div className="rs-tabs" aria-hidden="true">{times(4).map((index) => <span className="rs-bar" key={index} />)}</div>}
      {stats && <div className="ui-stats" data-count={stats} aria-hidden="true">
        {times(stats).map((index) => <div className="ui-stat" key={index}><span className="rs-bar rs-short" /><span className="rs-bar rs-figure" /><span className="rs-bar" /></div>)}
      </div>}
      {body === "table" && <div className="ui-card rs-rows" aria-hidden="true">{times(8).map((index) => <span className="rs-bar" key={index} />)}</div>}
      {body === "form" && <div className="ui-card rs-form" aria-hidden="true">{times(6).map((index) => <div key={index}><span className="rs-bar rs-short" /><span className="rs-bar rs-input" /></div>)}</div>}
      {body === "cards" && <div className="rs-grid" data-columns="2" aria-hidden="true">{times(2).map((index) => <div className="ui-card rs-rows" key={index}>{times(6).map((row) => <span className="rs-bar" key={row} />)}</div>)}</div>}
      {body === "board" && <div className="rs-grid" data-columns="3" aria-hidden="true">{times(3).map((index) => <div className="ui-card rs-rows" key={index}>{times(6).map((row) => <span className="rs-bar" key={row} />)}</div>)}</div>}
      {body === "menu" && <div className="rs-grid rs-dishes" aria-hidden="true">{times(8).map((index) => <div className="ui-card" key={index}><span className="rs-bar rs-photo" /><span className="rs-bar" /><span className="rs-bar rs-short" /></div>)}</div>}
    </div>
  );
}

function CurrentFrame() {
  return <Frame {...routeSkeleton(usePathname())} />;
}

/** Loading frame of the page being opened. The address is unknown while a shell is built ahead: plain frame then. */
export default function RouteSkeleton() {
  return <Suspense fallback={<Frame body="cards" />}><CurrentFrame /></Suspense>;
}
