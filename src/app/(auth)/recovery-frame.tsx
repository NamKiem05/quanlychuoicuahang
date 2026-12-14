import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { AuthIcon } from "./auth-icon";
import "./login/login.css";
import "./password-recovery.css";

/** Auth side page (password recovery, two-step sign-in): brand panel on the left, one card on the right. */
export async function RecoveryFrame({ children, lead = "Khôi phục quyền truy cập an toàn.", detail = "Chỉ người có quyền truy cập email đăng ký mới có thể tạo mật khẩu mới cho tài khoản.", label = "Khôi phục tài khoản" }: {
  children: ReactNode; lead?: string; detail?: string; label?: string;
}) {
  const { settings } = await getPlatformSettings({ anonymous: true });
  const branding = settings ?? defaultPlatformSettings;

  return <main className="store-auth">
    <div className="store-auth-panel">
      <aside className="store-auth-brand-panel">
        <Link className="store-auth-brand" href="/" aria-label={`Trở về trang giới thiệu ${branding.platform_name}`}>
          {branding.logo_url
            ? <Image src={branding.logo_url} width={104} height={36} alt="" unoptimized />
            : <span className="store-auth-brand-mark"><AuthIcon name="box" /></span>}
          <span>{branding.platform_name}</span>
        </Link>
        <div className="store-auth-brand-copy">
          <p>{lead}</p>
          <span>{detail}</span>
        </div>
      </aside>
      <section className="store-auth-content" aria-label={label}>
        <div className="store-auth-card">{children}</div>
      </section>
    </div>
  </main>;
}

