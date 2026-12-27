"use client";

import { useLinkStatus } from "next/link";

/**
 * Put inside a <Link>: a bar along its bottom edge that runs while the page it opens is loading
 * (dynamic pages such as /dashboard?period=… wait for the server). Always rendered, shown by opacity,
 * so nothing moves. Pages can also dim their content while it is on:
 * :has(.ui-link-pending[data-pending]) (ui-foundation.css).
 */
export default function LinkPending() {
  const { pending } = useLinkStatus();
  return <span className="ui-link-pending" data-pending={pending || undefined} aria-hidden="true" />;
}
