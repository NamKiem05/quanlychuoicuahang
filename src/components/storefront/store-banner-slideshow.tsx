"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import Image from "next/image";
import "./store-banner-slideshow.css";

const motionQuery = "(prefers-reduced-motion: reduce)";
// On phones the frame takes the first banner's own shape (between 16:9 and 10:3), so the photo
// fills the frame instead of shrinking into a thin strip between blurred bands.
const TALLEST_PHONE_RATIO = 16 / 9;
const WIDEST_PHONE_RATIO = 10 / 3;

function subscribeMotionPreference(onChange: () => void) {
  const query = window.matchMedia(motionQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export default function StoreBannerSlideshow({ urls, storeName, href, onOpenMenu, linkLabel }: {
  urls: string[];
  storeName: string;
  href?: string;
  onOpenMenu?: () => void;
  linkLabel?: string;
}) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [phoneRatio, setPhoneRatio] = useState<number | null>(null);
  const touchStart = useRef<number | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeMotionPreference, () => window.matchMedia(motionQuery).matches, () => false);
  const multiple = urls.length > 1;
  const rotating = multiple && !paused && !reducedMotion;

  useEffect(() => {
    if (!rotating || hovered) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive((index) => (index + 1) % urls.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [rotating, hovered, urls.length, active]);

  function moveSlide(change: number) {
    setPaused(true);
    setActive((index) => (index + change + urls.length) % urls.length);
  }

  return (
    <div
      className="store-banner-slideshow"
      role="region"
      aria-roledescription="trình chiếu"
      aria-label={`Banner ${storeName}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setPaused(true)}
    >
      <div
        className="store-banner-frame"
        style={phoneRatio ? { "--banner-phone-ratio": phoneRatio } as CSSProperties : undefined}
        onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }}
        onTouchEnd={(event) => {
          const end = event.changedTouches[0]?.clientX;
          if (multiple && touchStart.current !== null && end !== undefined && Math.abs(end - touchStart.current) > 50) {
            moveSlide(end < touchStart.current ? 1 : -1);
          }
          touchStart.current = null;
        }}
      >
        <div className="store-banner-track" style={{ transform: `translateX(-${active * 100}%)` }} aria-live="off">
          {urls.map((url, index) => {
            const Picture = href ? "a" : "div";
            return (
              <div className="store-banner-slide" key={url} aria-hidden={index !== active} inert={index !== active}>
                <Picture className="store-banner-picture" href={href} onClick={onOpenMenu} aria-label={href ? (linkLabel ?? `Xem thực đơn của ${storeName}`) : undefined}>
                  <Image className="store-banner-backdrop" src={url} alt="" fill unoptimized />
                  <Image className="store-banner-image" src={url} alt={`Banner ${index + 1} của ${storeName}`} fill sizes="(max-width: 1400px) 100vw, 1340px" loading={index === 0 ? "eager" : "lazy"} unoptimized onLoad={index === 0 ? (event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget;
                    if (naturalWidth > 0 && naturalHeight > 0) setPhoneRatio(Math.min(WIDEST_PHONE_RATIO, Math.max(TALLEST_PHONE_RATIO, naturalWidth / naturalHeight)));
                  } : undefined} />
                </Picture>
              </div>
            );
          })}
        </div>
        {multiple && (
          <>
            <button className="store-banner-arrow is-previous" type="button" aria-label="Banner trước" onClick={() => moveSlide(-1)}>‹</button>
            <button className="store-banner-arrow is-next" type="button" aria-label="Banner tiếp theo" onClick={() => moveSlide(1)}>›</button>
          </>
        )}
      </div>
      {/* No dot row under the banner: arrows and swipe change slides; hover, focus or using them
          pauses the rotation, and reduced-motion users never get auto-rotation. */}
    </div>
  );
}
