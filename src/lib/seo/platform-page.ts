import type { Metadata } from "next";
import { getAppOrigin } from "@/lib/app-origin";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";

export const shareImage = { url: "/landing/share.png", width: 1200, height: 630, alt: "GrowDesk, phần mềm quản lý quán ăn và website đặt món" };

/** Title, description, canonical address and share card of a public GrowDesk page. */
export async function platformPageMetadata(path: string, title: string, description: string): Promise<Metadata> {
  const [{ settings }, origin] = await Promise.all([getPlatformSettings(), getAppOrigin()]);
  const name = (settings ?? defaultPlatformSettings).platform_name;
  const url = origin ? `${origin}${path}` : undefined;
  const fullTitle = path === "/" ? `${name} | ${title}` : `${title} | ${name}`;
  const images = origin ? [{ ...shareImage, url: `${origin}${shareImage.url}` }] : undefined;
  return {
    title: fullTitle,
    description,
    alternates: { canonical: url },
    openGraph: { title: fullTitle, description, url, siteName: name, type: "website", locale: "vi_VN", images },
    twitter: { card: "summary_large_image", title: fullTitle, description, images },
  };
}
