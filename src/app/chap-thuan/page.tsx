import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import { resolveLoginDestination } from "@/lib/auth/login-destination";
import { legalDate } from "@/lib/legal/admin";
import { getMyPendingLegalVersions, getPublicLegalDocument, legalAcceptanceStatement } from "@/lib/legal/documents";
import { LegalRichText } from "@/lib/legal/render";
import { requireMerchantAccount } from "@/lib/platform-account";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";
import AcceptanceForm from "./acceptance-form";
import "./chap-thuan.css";

export const metadata: Metadata = { title: "Điều khoản và chính sách", robots: { index: false } };

/*
 * Merchant users land here (requireLegalAcceptance) while a required legal version is not accepted:
 * new accounts that signed up without the form (Google/Facebook) and everyone after a change that
 * asks for re-acceptance. They read the versions and decide; nothing is assumed from using the site.
 */
export default async function LegalAcceptancePage() {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");
  await requireMerchantAccount(supabase);

  const [pending, settingsResult] = await Promise.all([getMyPendingLegalVersions(supabase), getPlatformSettings()]);
  const settings = settingsResult.settings ?? defaultPlatformSettings;
  const destination = (await resolveLoginDestination(supabase, userId, {}).catch(() => null)) ?? "/dashboard";
  if (!pending.error && !pending.data?.length) redirect(destination);

  const documents = pending.data ?? [];
  const contents = await Promise.all(documents.map((item) => getPublicLegalDocument(item.slug)));
  const updated = documents.some((item) => item.version_number > 1);

  return (
    <main className="ct-page">
      <section className="ct-card" aria-labelledby="ct-title">
        {settings.logo_url
          ? <Image className="ct-logo" src={settings.logo_url} width={160} height={64} alt={settings.platform_name} unoptimized />
          : <b className="ct-brand">{settings.platform_name}</b>}
        <small className="ct-kicker">ĐIỀU KHOẢN & CHÍNH SÁCH</small>
        <h1 id="ct-title">{updated ? "Chúng tôi đã cập nhật văn bản pháp lý" : "Xem và đồng ý trước khi tiếp tục"}</h1>
        <p className="ct-lead">
          {updated
            ? "Một số văn bản có thay đổi quan trọng. Bạn hãy đọc phiên bản mới và xác nhận đồng ý để tiếp tục sử dụng trang quản lý."
            : `Để sử dụng trang quản lý của ${settings.platform_name}, bạn cần đọc và đồng ý với các văn bản dưới đây.`}
        </p>

        {pending.error ? (
          <div className="ct-error" role="alert">
            <p>Chưa tải được danh sách văn bản. Hãy thử lại sau ít phút.</p>
            <Link className="ct-button" href="/chap-thuan">Thử lại</Link>
          </div>
        ) : (
          <>
            <ol className="ct-documents">
              {documents.map((item, index) => {
                const content = contents[index].data?.content;
                return (
                  <li key={item.version_id} className="ct-document">
                    <div className="ct-document-head">
                      <div>
                        <h2>{item.title}</h2>
                        <p>Phiên bản {item.version_number} · hiệu lực từ {legalDate(item.effective_at)}</p>
                      </div>
                      <Link href={`/phap-ly/${item.slug}`} target="_blank" rel="noopener">Mở trong tab mới ↗</Link>
                    </div>
                    {item.change_summary && <p className="ct-change"><b>Nội dung thay đổi:</b> {item.change_summary}</p>}
                    {content && (
                      <details className="ct-reader">
                        <summary>Đọc toàn văn tại đây</summary>
                        <div className="ct-reader-body" tabIndex={0} aria-label={`Toàn văn ${item.title}`}>
                          {content.intro && <LegalRichText doc={content.intro} />}
                          {content.sections.map((section, sectionIndex) => (
                            <section key={section.id}>
                              <h3>{sectionIndex + 1}. {section.title}</h3>
                              <LegalRichText doc={section.body} />
                            </section>
                          ))}
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
            </ol>
            <AcceptanceForm versionIds={documents.map((item) => item.version_id)} statement={legalAcceptanceStatement} destination={destination} />
          </>
        )}

        <div className="ct-footer">
          <form action={signOut}><button type="submit" className="ct-link">Đăng xuất</button></form>
          {settings.contact_email && <a className="ct-link" href={`mailto:${settings.contact_email}`}>Hỗ trợ: {settings.contact_email}</a>}
          {settings.support_phone && <a className="ct-link" href={`tel:${settings.support_phone}`}>{settings.support_phone}</a>}
        </div>
      </section>
    </main>
  );
}
