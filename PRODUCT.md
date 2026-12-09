# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Ưu tiên hiện tại: chủ quán ăn.** Chủ quán cần tạo website bán hàng riêng, đưa thực đơn lên mạng, chia sẻ link với khách và quản lý đơn tại quán.
- **Nhân viên cửa hàng** dùng khu vực quản trị theo vai trò được giao: quản lý, thu ngân, phục vụ, bếp hoặc giao hàng. Mỗi vai trò có bộ quyền cố định.
- **Khách mua hàng** mở website của quán để xem thực đơn, đặt món và theo dõi đơn.
- **Quản trị viên GrowDesk** quản lý cửa hàng và vận hành nền tảng.
- **Cửa hàng bán lẻ** vẫn thuộc định hướng sản phẩm dài hạn nhưng nằm ngoài phạm vi hiện tại. Catalog, biến thể, tồn kho và giao nhận có thể cần quy trình riêng.

## Product Purpose

GrowDesk giúp chủ cửa hàng tự vận hành website bán hàng của mình. Với quán ăn, luồng chính bắt đầu khi chủ quán đăng thực đơn và chia sẻ link. Khách đặt món trên website của quán, sau đó cửa hàng tiếp nhận và xử lý đơn trên khu vực quản trị.

## Positioning

GrowDesk cung cấp website bán hàng và khu vực quản trị riêng cho từng cửa hàng trên một nền tảng dùng chung. Khác với các ứng dụng giao đồ ăn, mỗi quán có website và thương hiệu riêng: khách đặt trực tiếp với quán, và khách hàng cùng dữ liệu đơn thuộc về quán. Trải nghiệm ưu tiên quán ăn đi từ thực đơn có tùy chọn món đến đặt hàng, giao hoặc nhận món và theo dõi đơn.

## Operating Context

- Chủ quán thiết lập cửa hàng, quản lý thực đơn và chia sẻ địa chỉ website cho khách. Khách đặt từ một cửa hàng trong mỗi đơn.
- Chủ quán và nhân viên sử dụng khu vực quản trị để theo dõi và xử lý đơn. Khách có thể tra cứu đơn bằng mã đơn và số điện thoại.
- Tại quán, khách quét mã QR của bàn để gọi món; bếp nhận món trên màn hình bếp; thu ngân và giao hàng thu tiền trong ca làm của mình và đối soát khi đóng ca; chủ quán xem báo cáo cuối ngày.
- Khu quản trị cửa hàng được dùng trên cả điện thoại và máy tính, nhưng điện thoại nhiều hơn: nhân viên xử lý đơn trên điện thoại trong giờ bán, chủ quán thường thiết lập trên máy tính. Khu quản trị nền tảng (/admin) chỉ dùng trên máy tính.

## Capabilities and Constraints

- Dữ liệu phải được cô lập theo cửa hàng. Máy chủ xác minh quyền truy cập và phạm vi cửa hàng trước khi đọc hoặc thay đổi dữ liệu.
- Quyền quản trị nền tảng, chủ cửa hàng, nhân viên và khách mua hàng có phạm vi riêng.
- Phạm vi hiện tại (từ 30/11/2026) chỉ dành cho quán ăn. Bán lẻ, tên miền riêng, kho giao diện (theme), đánh giá và giao hàng qua GHN đã có một phần nhưng đang ẩn; mã giảm giá vẫn bật.
- Luồng quán ăn hỗ trợ thực đơn, tùy chọn món, đánh dấu hết món, giỏ hàng, đặt món online, gọi món tại bàn qua QR, màn hình bếp, ca thu ngân, báo cáo cuối ngày, danh sách khách hàng theo số điện thoại và quản lý đơn.
- Nhân viên có năm vai trò cố định (quản lý, thu ngân, phục vụ, bếp, giao hàng); quyền đi theo vai trò, không cấu hình từng người.
- Mức độ ưu tiên và thời điểm mở lại quy trình bán lẻ còn để ngỏ.

## Brand Commitments

- Tên sản phẩm là **GrowDesk**, dùng tên miền **growdesk.vn**.
- Tiếng Việt là ngôn ngữ hiện có của trang giới thiệu và các luồng chính.

## Evidence on Hand

- `src/app/page.tsx` chứa nội dung giới thiệu hướng đến quán ăn.
- `src/app/(storefront)/[storeSlug]/` chứa trang bán hàng và luồng tra cứu đơn.
- `src/app/(merchant)/dashboard/` chứa khu vực quản trị cửa hàng.
- `PROJECT_CONTEXT.md` ghi nhận phạm vi sản phẩm và các quyết định nghiệp vụ.

## Product Principles

1. Ưu tiên luồng mà chủ quán dùng để bán hàng hằng ngày, từ cập nhật thực đơn đến xử lý đơn.
2. Giữ hành trình của khách liền mạch trên website của cửa hàng, từ chọn món đến tra cứu đơn.
3. Giữ quyền truy cập và dữ liệu trong đúng phạm vi cửa hàng và vai trò.
4. Dùng chung các khả năng nền tảng khi phù hợp với nghiệp vụ quán ăn và bán lẻ.
