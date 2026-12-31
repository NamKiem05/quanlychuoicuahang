"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { AnnouncementTone } from "@/lib/platform-content";
import { Icon } from "./landing-icons";

const storageKey = "growdesk-announcement-dismissed";
const listeners = new Set<() => void>();
/** Closed in this page, for browsers that refuse localStorage. */
let closedHere: string | null = null;

function readDismissed() {
  if (closedHere) return closedHere;
  try { return window.localStorage.getItem(storageKey); } catch { return null; }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * The admin's announcement bar on top of the homepage. Closing it hides this version only: once the
 * admin saves a change (new `version`), visitors see the bar again.
 */
export default function LandingAnnouncement({ message, tone, linkUrl, linkLabel, version }: {
  message: string; tone: AnnouncementTone; linkUrl: string | null; linkLabel: string | null; version: string;
}) {
  // The server renders the bar; the browser then hides it if this version was closed before.
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => null) === version;
  if (dismissed) return null;

  function close() {
    closedHere = version;
    try { window.localStorage.setItem(storageKey, version); } catch { /* storage refused: hidden for this page only */ }
    listeners.forEach((listener) => listener());
  }

  const external = linkUrl?.startsWith("https://");
  return <div className="landing-announcement" data-tone={tone} role="region" aria-label="Thông báo">
    <div className="landing-container landing-announcement-inner">
      <p>
        {message}
        {linkUrl && linkLabel && (external
          ? <a href={linkUrl} target="_blank" rel="noopener noreferrer">{linkLabel}</a>
          : <Link href={linkUrl}>{linkLabel}</Link>)}
      </p>
      <button type="button" onClick={close} aria-label="Ẩn thông báo"><Icon name="close" size={18} /></button>
    </div>
  </div>;
}
