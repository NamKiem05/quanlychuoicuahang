export const sections = {
 overview: 'Tổng quan', infrastructure: 'Hạ tầng', database: 'Database', api: 'API Monitoring',
 services: 'Service Monitoring', errors: 'Error Monitoring', jobs: 'Background Jobs',
 security: 'Security Monitoring', platform: 'Platform Monitoring', alerts: 'Cấu hình cảnh báo'
} as const;
export type Section = keyof typeof sections;
export const descriptions:Record<Section,string>={
 overview:'Theo dõi lưu lượng, độ trễ, lỗi và sự cố trên toàn nền tảng.',
 infrastructure:'Mức sử dụng tài nguyên từ các chuỗi Prometheus của deployment.',
 database:'Thời gian truy vấn qua Supabase và thống kê trực tiếp từ PostgreSQL.',
 api:'Tổng hợp từng route và phương thức HTTP theo khoảng thời gian đã chọn.',
 services:'Kiểm tra kết nối chỉ đọc và tra cứu kết quả các lần kiểm tra trước.',
 errors:'Các lỗi đã được nhóm theo nguồn và mã kết quả. Chọn ID để xem lịch sử xử lý.',
 jobs:'Các lần chạy theo lịch do PostgreSQL pg_cron ghi nhận.',
 security:'Tra cứu thay đổi quyền và yêu cầu API bị từ chối.',
 platform:'Thống kê cửa hàng, đơn hàng, giao diện và giấy phép trong GrowDesk.',
 alerts:'Cấu hình ngưỡng, tiếp nhận và đóng sự cố đã ghi nhận.'
};
export const monitoringMenu = Object.entries(sections).map(([key,label]) => ({
 label, href: key === 'overview' ? '/admin/monitoring' : '/admin/monitoring/' + key
}));
