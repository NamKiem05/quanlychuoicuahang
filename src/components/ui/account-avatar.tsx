"use client";

import Image from "next/image";
import { useState } from "react";

export default function AccountAvatar({ className, initial, url }: {
  className?: string;
  initial: string;
  url: string | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span className={className} aria-hidden="true" style={{ position: "relative", overflow: "hidden" }}>
      {url && url !== failedUrl
        ? <Image src={url} alt="" fill unoptimized referrerPolicy="no-referrer" style={{ objectFit: "cover" }} onError={() => setFailedUrl(url)} />
        : initial}
    </span>
  );
}
