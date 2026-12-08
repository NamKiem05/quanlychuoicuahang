// Homepage content that admins edit in /admin/content (migration 202612090003_platform_content.sql):
// the FAQ and the announcement bar.

/** Written in an FAQ answer; the homepage puts the longest trial (in days) of the plans on sale there. */
export const trialDaysToken = "{số ngày dùng thử}";

export type PlatformFaq = { id: string; question: string; answer: string; sort_order: number; is_published: boolean; updated_at: string };

export const announcementTones = {
  info: "Xanh · thông tin",
  promo: "Cam · ưu đãi",
  warning: "Vàng · lưu ý, bảo trì",
} as const;
export type AnnouncementTone = keyof typeof announcementTones;
export type PlatformAnnouncement = {
  is_enabled: boolean; message: string; tone: AnnouncementTone; link_url: string | null; link_label: string | null;
  starts_at: string | null; ends_at: string | null; updated_at: string;
};
export const announcementColumns = "is_enabled, message, tone, link_url, link_label, starts_at, ends_at, updated_at";

/**
 * Questions as shown on the homepage: the trial token filled in, and questions that use it left out
 * while no plan on sale offers a trial (their answer would say "0 ngày").
 */
export function homepageFaqs(faqs: Pick<PlatformFaq, "question" | "answer">[], trialDays: number) {
  return faqs.flatMap((faq) => {
    const usesToken = faq.question.includes(trialDaysToken) || faq.answer.includes(trialDaysToken);
    if (usesToken && trialDays <= 0) return [];
    const days = String(trialDays);
    return [{ question: faq.question.replaceAll(trialDaysToken, days), answer: faq.answer.replaceAll(trialDaysToken, days) }];
  });
}

/** A site path ("/...", not "//...") or an https address: the same rule as the database check. */
export function isSafeAnnouncementLink(value: string) {
  return value.length <= 500 && !/\s/.test(value) && /^(\/([^/\\]|$)|https:\/\/)/.test(value);
}
