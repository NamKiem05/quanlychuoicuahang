/** Pages of Giám sát hệ thống. The labels are used in the menu and match the page titles. */
export const sections = {
 overview: 'Tổng quan giám sát', infrastructure: 'Hạ tầng', database: 'Cơ sở dữ liệu', api: 'Yêu cầu API',
 services: 'Dịch vụ kết nối', errors: 'Lỗi hệ thống', jobs: 'Tác vụ nền',
 security: 'Từ chối truy cập', platform: 'Hoạt động nền tảng', alerts: 'Cấu hình cảnh báo'
} as const;
export type Section = keyof typeof sections;
/** Sections only full platform admins may open; the rest is also open to accounts with a read grant. */
export const adminOnlySections: readonly Section[] = ['overview', 'security', 'platform', 'alerts'];
const href = (key: string) => key === 'overview' ? '/admin/monitoring' : '/admin/monitoring/' + key;
export const monitoringMenu = Object.entries(sections).map(([key,label]) => ({ label, href: href(key) }));
export const monitoringReaderMenu = Object.entries(sections).filter(([key]) => !adminOnlySections.includes(key as Section))
 .map(([key,label]) => ({ label, href: href(key) }));
