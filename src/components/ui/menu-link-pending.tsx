"use client";

import { useLinkStatus } from "next/link";
import "./route-skeleton.css";

/** Inside a menu <Link>: answers the click while the page is still on its way (slow network, page not prefetched yet). */
export default function MenuLinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-pending" data-link-pending aria-hidden="true" /> : null;
}
