/** Why a store reports a review (report_store_review, migration 202612090009). */
export const reviewReportReasons: Record<string, string> = {
  offensive: "Ngôn từ xúc phạm, thô tục",
  spam: "Quảng cáo hoặc spam",
  personal_info: "Lộ thông tin cá nhân",
  not_customer: "Không phải khách của quán",
  other: "Lý do khác",
};
