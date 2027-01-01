---
name: GrowDesk
description: Bảng điều khiển gọn gàng cho chủ quán và nhân viên vận hành cửa hàng hằng ngày
colors:
  primary: "#1b66d3"
  primary-deep: "#1458bd"
  signal-blue: "#3b82f6"
  link-blue: "#2563eb"
  harbour-navy: "#132c4c"
  midnight-slate: "#0f172a"
  slate-text: "#334155"
  slate-soft: "#475569"
  slate-muted: "#64748b"
  slate-faint: "#94a3b8"
  mist-line: "#e2e8f0"
  hairline: "#eef2f7"
  cool-paper: "#f3f6fb"
  frost: "#f1f5f9"
  surface: "#ffffff"
  sky-tint: "#eff6ff"
  alert-rose: "#e11d48"
  danger-red: "#dc2626"
  success-green: "#15803d"
  sf-ink: "#202221"
  sf-muted: "#565f5a"
  sf-preset-dark: "#0b3d1d"
  sf-preset-accent: "#16863f"
  sf-preset-soft: "#e9fbf0"
  sf-sale-red: "#dc2626"
  sf-new-green: "#16a34a"
  sf-sold-out: "#374151"
  sf-cart-count: "#e11d2a"
  sf-strike: "#646962"
  sf-rating: "#825217"
  sf-cozy-paper: "#fbf4e9"
  sf-classic-paper: "#fffaf0"
  sf-bold-ink: "#111111"
typography:
  headline:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "32px"
    fontWeight: 750
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.35
  topbar-store:
    fontFamily: "Inter, system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
  body:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.08em"
  caption:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 500
  sf-hero:
    fontFamily: "var(--store-style-heading, system-ui)"
    fontSize: "56px"
    fontWeight: 750
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  sf-section:
    fontFamily: "var(--store-style-heading, system-ui)"
    fontSize: "32px"
    fontWeight: 750
    letterSpacing: "-0.02em"
  sf-dish-name:
    fontFamily: "var(--store-style-heading, system-ui)"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.3
  sf-price:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "23px"
    fontWeight: 800
  sf-body:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  sf-badge:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 700
rounded:
  badge: "4px"
  control: "6px"
  card: "8px"
  modal: "10px"
  popover: "12px"
  pill: "999px"
  sf-card: "16px"
  sf-hero: "24px"
  sf-dialog: "22px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  card: "22px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.surface}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.link-blue}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.slate-soft}"
    rounded: "{rounded.control}"
    size: "40px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.midnight-slate}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: "40px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "{spacing.card}"
  sidebar:
    backgroundColor: "{colors.midnight-slate}"
    textColor: "#cbd5e1"
    width: "252px"
  sidebar-link:
    textColor: "#cbd5e1"
    rounded: "{rounded.control}"
    padding: "8px 10px"
    height: "36px"
  sidebar-link-active:
    backgroundColor: "rgba(255, 255, 255, 0.09)"
    textColor: "{colors.surface}"
  count-badge:
    backgroundColor: "{colors.alert-rose}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    height: "18px"
  sf-add-button:
    backgroundColor: "var(--accent)"
    textColor: "#ffffff"
    rounded: "50%"
    size: "42px"
  sf-dish-card:
    backgroundColor: "var(--store-style-card, #ffffff)"
    rounded: "{rounded.sf-card}"
  sf-dish-badge:
    backgroundColor: "var(--accent)"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    padding: "4px 9px"
  sf-sale-badge:
    backgroundColor: "{colors.sf-sale-red}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    padding: "4px 9px"
  sf-cart-count:
    backgroundColor: "{colors.sf-cart-count}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    height: "20px"
  sf-dialog:
    backgroundColor: "#ffffff"
    rounded: "{rounded.sf-dialog}"
  sf-search:
    backgroundColor: "color-mix(in srgb, var(--green) 6%, white)"
    rounded: "{rounded.pill}"
    height: "42px"
---

# Design System: GrowDesk

## Overview

**Creative North Star: "The Tidy Control Panel" (Bảng điều khiển gọn gàng)**

Các khu vận hành của GrowDesk, gồm khu quản trị cửa hàng (`/dashboard`) và khu quản trị nền tảng (`/admin`), hoạt động như một bảng điều khiển ngăn nắp: phẳng, gọn và yên tĩnh. Nhờ vậy, việc cần chú ý (đơn mới, bàn chưa thanh toán, gói sắp hết hạn) là thứ duy nhất nổi bật. Màu dành cho thao tác và tín hiệu, không dùng để trang trí. Thanh menu xanh navy đậm neo mép trái; vùng làm việc có nền trắng ngà lạnh với các thẻ trắng; một màu xanh dương tự tin dùng cho mọi nút chính.

Khu quản trị cửa hàng được dùng trên điện thoại nhiều hơn máy tính: nhân viên xử lý đơn trên điện thoại trong giờ bán, chủ quán thiết lập trên máy tính. Vì vậy mỗi màn hình có hai dạng:
- **Điện thoại:** thanh menu thành thanh nổi dưới đáy (Dashboard, Online, Món ăn, Tại bàn, Tài khoản) kèm ngăn kéo ☰; trang thành một cột, vùng bấm lớn.
- **Máy tính:** ẩn được thanh menu bằng nút ☰; trang dùng hết chiều ngang vùng làm việc.

Khu quản trị nền tảng chỉ dùng trên máy tính, trải hết chiều ngang. Khu này dùng chung phông Inter, menu, thanh trên và các lớp `.ui-*` với khu cửa hàng. Trang danh sách và trang hồ sơ dùng thêm `admin/admin-list.css` (tiền tố `al-`); thao tác của một dòng nằm trong `admin/row-menu.tsx`. Form mở từ một nút (tạo, sửa, ghi nhận) dùng `admin/form-dialog.tsx`; form dài thêm `wide` để nút lưu luôn hiện ở đáy.

**Creative North Star cho website cửa hàng: "The Shop's Own Menu" (Thực đơn của chính quán)**

Website khách (`/[slug]`, trang chủ của từng quán) là thực đơn của quán, không phải của GrowDesk. Ảnh món ăn và màu thương hiệu của quán dẫn dắt; GrowDesk lùi hẳn ra sau. Khách phần lớn mở trang trên điện thoại từ link Zalo, Facebook hoặc mã QR, xem món, thêm vào giỏ và đặt trong vài phút. Mỗi màn hình phục vụ đúng việc đó: ảnh món to, giá rõ, nút thêm món luôn trong tầm ngón cái.

Quán tự chọn hai thứ ở `/dashboard/appearance`, và mọi quy tắc của website khách phải đúng với mọi tổ hợp:
- **Màu thương hiệu:** một trong 10 màu có sẵn hoặc màu tự chọn. Từ đó suy ra ba biến `--accent`, `--green`, `--theme-soft`.
- **Phong cách** (`data-style`): Nguyên bản, Hiện đại, Ấm cúng, Tối giản, Năng động, Tươi mát, Truyền thống. Phong cách đổi hình khối, bóng và font tiêu đề, không đổi màu.

Mỗi phần bên dưới có mục **Website cửa hàng** riêng. Các khu còn lại giữ thế giới giao diện riêng, ở đây chỉ ghi ràng buộc:
- **Trang gọi món tại bàn** (`/ban/[token]`): tông kem và cam ấm, bộ token `--di-*` riêng (nền #fbf7f2, cam #e4572e), font Be Vietnam Pro.
- **Trang tài khoản và đơn hàng của khách** (`/customer/*`): nền #f6f8fc, chữ navy, font hệ thống như website cửa hàng.
- **Trang giới thiệu** (`/`, `/tinh-nang`, `/bang-gia`): nền không gian xanh đen, chỉ dành cho ba trang này; trang quản lý vẫn nền sáng. Font Mona Sans (tiêu đề dùng nét rộng), bộ token `--gd-*` trong `platform-home.css`. Ánh sáng đến từ xanh thương hiệu và từ chính màn hình sản phẩm; kim loại và quầng sáng chỉ dùng cho viền thiết bị (máy tính bảng, màn hình, điện thoại dựng bằng CSS), nút chính và phần kết. Giao diện GrowDesk trong thiết bị giữ màu sáng thật (`landing/mock-screens.tsx`, `mock.css`). Hero có hai bản: thiết bị CSS (điện thoại, máy yếu, giảm chuyển động, không có WebGL) và cảnh Three.js (`landing/monitor-scene.ts`) vẽ vỏ máy quanh chính các màn hình HTML đó. Nền động ở `landing/cosmic-sky.tsx`, có gradient CSS thay thế. Hình chuyển động lặp phải dừng được bằng nút "Dừng hình động" (`data-still`) và khi ra khỏi màn hình. Chuyển động khi cuộn nằm trong `landing/landing-motion.ts`. Trong tiêu đề, một cụm từ chính tô chuyển màu xanh bằng `.ld-accent` (mỗi tiêu đề một cụm); ngoài ba trang này không dùng chữ chuyển màu.

Không đưa màu xanh của khu quản trị vào các khu đó, và ngược lại.

**Key Characteristics:**
- Bề mặt phẳng, tách nhau bằng đường kẻ mảnh và bóng gần như không thấy; chiều sâu đến từ ba lớp navy, nền trắng ngà và thẻ trắng.
- Một màu xanh cho thao tác; đỏ chỉ cho số đếm và thao tác phá hủy; xanh lá cho trạng thái thành công.
- Dùng font hệ thống cho mọi chữ; phân cấp bằng độ đậm (600–800) và cỡ chữ, không đổi font.
- Điều khiển rõ ràng và tự tin: nút chính tô đặc, vùng bấm từ 40px, nút trên header chỉ có icon.
- Chỉ có giao diện sáng; giao diện tối đã bỏ ngày 2026-12-28 theo quyết định của chủ dự án.

## Colors

Nền xám xanh và navy mát, một màu xanh cho thao tác, cộng vài màu tín hiệu nhỏ có chức năng rõ.

### Primary
- **Counter Blue** (`primary`): mọi nút thao tác chính, nút hành động cạnh tiêu đề trang, trạng thái chọn của điều khiển ghi dữ liệu (nhận đơn, lưu, cập nhật mật khẩu).
- **Deep Counter Blue** (`primary-deep`): trạng thái hover và nhấn của Counter Blue.
- **Signal Blue** (`signal-blue`): viền focus, vạch 3px đánh dấu mục đang mở trong thanh menu, gạch chân thẻ đang chọn, chấm chưa đọc. Không bao giờ dùng làm nền nút.
- **Link Blue** (`link-blue`): liên kết chữ, nút viền ("Chỉnh sửa", "Đánh dấu đã đọc") và icon trong các dòng danh sách tài khoản.

### Neutral
- **Midnight Slate** (`midnight-slate`): nền thanh menu và chữ đậm nhất (tên mục, giá trị).
- **Harbour Navy** (`harbour-navy`): tiêu đề trang (h1) trên vùng làm việc.
- **Slate Text / Soft / Muted / Faint** (`slate-text`, `slate-soft`, `slate-muted`, `slate-faint`): theo thứ tự nhấn mạnh giảm dần, gồm chữ nội dung; nhãn và icon phụ; chú thích và nhãn nhóm; chữ gợi ý và mũi tên ›.
- **Mist Line** (`mist-line`): viền thẻ, viền ô nhập, đường chia giữa các khối lớn.
- **Hairline** (`hairline`): đường chia giữa các dòng trong cùng một thẻ.
- **Cool Paper** (`cool-paper`): nền vùng làm việc phía sau thẻ.
- **Frost** (`frost`): nền nhẹ cho chip, hover và ô đếm trung tính.
- **Sky Tint** (`sky-tint`): ô nền sau icon xanh và hover của nút viền.
- **Surface** (`surface`): thẻ, popover, ô nhập, header.

### Signal
- **Alert Rose** (`alert-rose`): huy hiệu đếm trên chuông và thanh menu (đơn mới, bàn chưa thanh toán) và số chưa đọc. Luôn nhỏ và tròn, không tô mảng lớn.
- **Danger Red** (`danger-red`): thao tác phá hủy (đăng xuất, xóa), dùng làm màu chữ trên nền đỏ nhạt.
- **Success Green** (`success-green`): đã lưu, đã liên kết, đã xác nhận, trên nền xanh lá nhạt.


### Named Rules
**The One Action Blue Rule.** Mỗi màn hình chỉ có một kiểu nút xanh tô đặc: Counter Blue. Thao tác phụ dùng nút viền hoặc chữ; không thêm màu tô đặc thứ hai cho thao tác "quan trọng".

**The Red Means Count Rule.** Màu đỏ chỉ xuất hiện ở huy hiệu đếm nhỏ hoặc thao tác phá hủy, không dùng để trang trí hay làm màu cho cả một khu.

### Website cửa hàng
Màu của website khách do quán quyết định. CSS không bao giờ viết thẳng màu thương hiệu; mọi chỗ mang màu quán đều đọc ba biến sau (đặt trên `main.storefront-page`):

| Biến | Vai trò | Ví dụ màu có sẵn "Xanh lá" |
|---|---|---|
| `--accent` | nút đặt món, nút thêm món, giá món, huy hiệu "Bán chạy", mục đang chọn, viền focus của ô tìm kiếm | `sf-preset-accent` #16863f |
| `--green` | tông đậm của màu quán: chữ tiêu đề có màu, icon, nút tròn giỏ hàng, nền dải khuyến mãi, viền focus chung | `sf-preset-dark` #0b3d1d |
| `--theme-soft` | nền nhạt: hero, ô ảnh danh mục, ô ảnh món khi chưa có ảnh | `sf-preset-soft` #e9fbf0 |
| `--accent-ink` | chữ và icon trên header (header tô nền `--accent`); nút tròn trên header là `--accent-ink` 18% | trắng; màu tự chọn dưới 3:1 với chữ trắng thì #111827 |

- **10 màu có sẵn** (`data-theme` trong `globals.css`): green, orange, blue, rose, red, amber, teal, purple, brown, charcoal. Mỗi màu đã được chỉnh để chữ trắng trên `--accent` đạt từ 4.5:1.
- **Màu tự chọn** (`stores.brand_color`): `src/lib/brand-color.ts` suy ra `--green` (pha 55% với đen) và `--theme-soft` (pha 90% với trắng), rồi gán inline để thắng màu có sẵn. Form cảnh báo khi chữ trắng trên màu đó dưới 4.5:1, nhưng vẫn cho quán lưu.
- **Biến phụ** (`storefront-home.css`), cũng suy ra từ màu quán:
  - `--storefront-line`: `--green` pha 12% với trắng;
  - `--storefront-tint`: `--green` pha 6% với trắng.

**Màu cố định** (không đổi theo quán, vì mang nghĩa):
- **Ink** (`sf-ink`): chữ nội dung và tên món. **Muted** (`sf-muted`): mô tả món, chú thích, chân trang.
- **Sale Red** (`sf-sale-red`): huy hiệu giảm giá trên ảnh món. **Strike** (`sf-strike`): giá gốc gạch ngang (đạt 4.5:1 trên trắng).
- **New Green** (`sf-new-green`): huy hiệu "Mới" và dấu đặt món thành công. **Sold Out** (`sf-sold-out`): huy hiệu "Hết hàng".
- **Cart Count** (`sf-cart-count`): số món trên nút giỏ hàng. **Rating** (`sf-rating`): số sao đánh giá.
- Quán tạm nghỉ: nền #fff1e6, chữ #754725. Nút Zalo #0068ff, Facebook #1877f2 (màu thương hiệu của hai nền tảng đó).

**The Shop's Colour Rule.** Mọi chỗ mang màu quán dùng `var(--accent)`, `var(--green)`, `var(--theme-soft)` hoặc `color-mix()` từ chúng. Không viết thẳng mã màu thương hiệu, không dùng màu xanh của khu quản trị.

**The Meaning Colours Stay Fixed Rule.** Giảm giá luôn đỏ, món mới luôn xanh lá, hết món luôn xám đậm, dù màu quán là gì. Khách nhận ra nghĩa của huy hiệu nhờ màu này ở mọi quán.

## Typography

**Body Font:** Inter cho khu quản lý cửa hàng (tự host bằng `next/font`, có bộ dấu tiếng Việt, `display: swap` nên chữ hiện ngay bằng font hệ thống trong lúc tải). Trang quản trị GrowDesk, website cửa hàng và khung xem trước website vẫn dùng system-ui.

**Character:** Một font cho mọi máy, để bảng số và nút trông giống nhau trên Windows, Android và iPhone. Phân cấp dựa vào cỡ và độ đậm, không dùng font trang trí.

**Thang chữ của khu quản lý:** bảy cỡ 12, 13, 14, 16, 17, 20, 28px và bốn độ đậm 400, 500, 600, 700. Không thêm cỡ lẻ (12,5; 13,5…). Trang chưa chuyển đổi còn cỡ cũ; chuyển khi làm tới trang đó.

### Hierarchy
- **Headline** (750, 32px, 1.5): tiêu đề trang (h1) trên máy tính, màu Harbour Navy. Các trang kiểu tài khoản dùng 26px.
- **Topbar title** (700, 20px; điện thoại 18px): tên mục menu đang xem, cạnh nút ☰.
- **Title** (700, 17px): tiêu đề thẻ ("Thông tin cá nhân", "Bảo mật tài khoản") và tiêu đề popover.
- **Body** (400, 14px; dòng danh sách và ô nhập trên điện thoại 15–16px): nội dung, dòng danh sách, chữ trong form.
- **Label** (600, 11px, 0.08em, chữ hoa): nhãn đầu mục màu Slate Muted; nhãn nhóm trên thanh menu tối dùng `#8190a6` (Slate Muted chỉ đạt 3.7:1 trên nền menu, chưa đủ 4.5:1).
- **Caption** (500, 12px): thời gian, chữ hướng dẫn, chữ trong chip.

### Named Rules
**The Readable Input Rule.** Chữ trong ô nhập tối thiểu 14px (trên điện thoại 16px, để iPhone không tự phóng to khi bấm vào). Nhãn nằm trên ô nhập, cỡ 14–16px, độ đậm 600–700.

### Website cửa hàng
Chữ nội dung vẫn là font hệ thống. Tiêu đề (hero, tên mục, tên món, tiêu đề hộp thoại) đọc hai biến của phong cách:
- `--store-style-heading`: font tiêu đề. Ấm cúng dùng Playfair Display (tự host bằng `next/font` trong `src/lib/fonts.ts`, có bộ dấu tiếng Việt; không preload, chỉ tải khi trang có phong cách Ấm cúng); Truyền thống dùng Georgia. Các phong cách khác dùng font hệ thống.
- `--store-style-weight`: độ đậm tiêu đề, từ 600 (Tối giản) đến 900 (Năng động); mặc định 750.

Các cỡ chữ đều co giãn theo màn hình bằng `clamp()`; số trong ngoặc là cỡ lớn nhất trên máy tính:
- **Hero** (`sf-hero`, 32–56px; điện thoại 26–34px): tên quán hoặc lời chào trên hero, dòng cao 1.08.
- **Tên mục** (`sf-section`, 22–32px): "Thực đơn", tên từng danh mục, "Đánh giá".
- **Tên món** (`sf-dish-name`, 15–19px, 700): tối đa vài dòng, xuống dòng tự do.
- **Giá** (`sf-price`, 17–23px, 800, màu `--accent`): con số to nhất trên thẻ món.
- **Mô tả món** (`sf-body`, 13px; điện thoại 12px, màu Muted): cắt sau 2 dòng.
- **Huy hiệu và nhãn thanh dưới** (`sf-badge`, 11px, 700): cỡ nhỏ nhất được phép.

**The 11px Floor Rule.** 11px chỉ dành cho huy hiệu trên ảnh, nhãn thanh dưới và chú thích ngày giờ. Chữ nội dung tối thiểu 12px; ô nhập trong giỏ hàng và thanh toán luôn 16px.

## Layout

**Khung chung:**
- Thanh menu cố định rộng 252px, cộng vùng làm việc với header dính trên cùng cao 60px (điện thoại 56–58px).
- Trên máy tính, nội dung trang cách khoảng 27px phía trên, 34px hai bên, và trải hết chiều ngang vùng làm việc.
- Khoảng cách giữa các thẻ nội dung 20–24px.

**Máy tính:**
- Trang dạng thẻ chia hai cột từ 1280px (cột trái rộng hơn một chút, khoảng 1.15fr : 1fr); hẹp hơn thì xếp chồng.
- Từ 761px đến 1100px: thanh menu vẫn hiện, các nút trên header bỏ chữ, chỉ còn icon.

**Điện thoại (từ 760px trở xuống):**
- Thanh menu thành thanh nổi dưới đáy, cách mép 10px, bo góc 22px.
- Header gồm ☰, tên quán, gói (chỉ biểu tượng), Hỗ trợ và chuông (không có ảnh đại diện).
- Trang thành một cột, khoảng cách 12–16px, và chừa khoảng trống phía dưới để nút cuối không bị thanh dưới che.

**Bước khoảng cách** đang dùng: 6, 8, 12, 16, 20 và 22px (đệm trong thẻ). Dùng các bước này, tránh giá trị lẻ.

### Website cửa hàng
- **Lề hai bên** (`--storefront-gutter`): `max(clamp(14px, 2.5vw, 38px), (100% - 1340px) / 2)`, nên nội dung rộng tối đa 1340px và luôn cách mép ít nhất 14px. Mọi khối chính dùng chung lề này.
- **Thứ tự trang:** thông báo → header → hero → hàng thông tin (giờ mở cửa, giao hàng, liên hệ) → danh mục → thực đơn → khuyến mãi và đánh giá → giới thiệu → chân trang.
- **Lưới món:** 4 cột trên máy tính, 3 cột từ 960px trở xuống, 2 cột từ 640px trở xuống; khoảng cách 10–20px.
- **Hero:** hai cột (chữ 1.1fr, ảnh món tròn 0.9fr). Trên điện thoại xếp một cột, ảnh lên trước với tỷ lệ 16:9.
- **Header:**
  - máy tính: một hàng gồm logo, menu, ô tìm kiếm, nút giỏ hàng;
  - từ 960px trở xuống: menu xuống hàng thứ hai;
  - từ 640px trở xuống: menu ẩn, thay bằng thanh dưới; ô tìm kiếm ẩn sau nút kính lúp.
- **Thanh dưới (điện thoại):** cố định ở đáy, chừa `env(safe-area-inset-bottom)` cho iPhone; trang chừa khoảng trống để món cuối không bị che.

**The Thumb Reach Rule.** Trên điện thoại, mọi thao tác đặt món (thêm món, giỏ hàng, thanh toán) nằm trong nửa dưới màn hình hoặc trên thẻ món, với vùng bấm từ 36px (nút thêm món) đến 48px (mục thanh dưới).

## Elevation & Depth

Phần lớn là phẳng. Chiều sâu đến từ ba lớp màu (menu navy, nền Cool Paper, thẻ trắng) cùng viền Mist Line 1px. Bóng đổ rất nhẹ, gần như không thấy; chỉ lớp nổi (popover, menu thả xuống) mới có bóng rõ.

### Shadow Vocabulary
- **Card rest** (`box-shadow: 0 4px 14px rgba(23, 36, 58, 0.03)`): thẻ nội dung mặc định.
- **Soft card** (`box-shadow: 0 6px 20px -12px rgba(15, 23, 42, 0.18)`): thẻ trang tài khoản và cài đặt.
- **Popover** (`box-shadow: 0 24px 56px -20px #0f172a59, 0 4px 12px -6px #0f172a1f`): trung tâm thông báo và các menu thả xuống.
- **Focus ring** (`box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.18)`, hoặc `outline: 2px solid #3b82f6; outline-offset: 2px`): focus bằng bàn phím và ô nhập đang nhập.

### Named Rules
**The Flat-By-Default Rule.** Thẻ ở trạng thái nghỉ thì phẳng, có viền mảnh. Hiệu ứng nhấc lên (dịch 2px kèm bóng đậm hơn) chỉ dùng khi hover các ô bấm được.

### Website cửa hàng
Bóng của thẻ món và hero do phong cách quyết định (`--store-style-shadow`, xem bảng ở Shapes). Các bóng cố định:
- **Hộp thoại** (chọn món, giỏ hàng, thanh toán): `0 30px 80px rgb(15 23 42 / 28%)` trên lớp phủ `rgb(15 23 20 / 52%)` làm mờ 4px.
- **Nút thêm món và nút đặt món trên hero:** bóng cùng màu `--accent` (pha 30–32%), để nút như nổi lên từ màu quán.
- **Ảnh món tròn trên hero:** viền trắng 10px, bóng `--green` pha 22%.
- **Ô ảnh danh mục:** `0 6px 16px rgb(15 23 42 / 9%)`, đậm hơn và nhấc 2px khi hover; mục đang chọn có viền `--accent` và vòng sáng 3px.

**Chuyển động:** ngắn (0.15–0.26s) và chỉ để báo trạng thái: hộp thoại trượt lên, giỏ hàng trượt từ đáy trên điện thoại, dấu thành công hiện ra. Dùng đường cong ease-out `cubic-bezier(.2, .8, .2, 1)`, không nảy quá đích. Phong cách Năng động tắt hiệu ứng dịch thẻ khi người dùng bật giảm chuyển động.

## Shapes

Bo góc nhẹ, kiểu phần mềm quản lý. Từ 2026-12-24 khu quản trị dùng các mức sau, lấy từ token trong `ui-foundation.css`, không ghi số trực tiếp:

| Thành phần | Bo góc | Token |
|---|---|---|
| Huy hiệu trạng thái, nhãn | 4px | `--ui-radius-badge` |
| Nút, ô nhập, select, nút icon, mục trên thanh menu | 6px | `--ui-radius-control` |
| Thẻ nội dung, bảng, khung cảnh báo | 8px | `--ui-radius-card` |
| Hộp thoại (modal) | 8px | `--ui-radius-modal` |
| Popover, menu thả xuống | 12px | — |

Không bo tròn hẳn (999px) cho nút hay thẻ. Chỉ ảnh đại diện, icon tròn và huy hiệu đếm (viên tròn, viền trắng 2px) mới tròn.

### Website cửa hàng
Hình khối do phong cách quyết định, qua các biến `--store-style-*` trong `storefront-styles.css` (`bg` nền, `radius` thẻ, `cover` ảnh bìa, `action` nút, `weight` độ đậm tiêu đề, `shadow` bóng thẻ):

| Phong cách | Nền | Thẻ | Nút | Bóng thẻ | Dấu hiệu riêng |
|---|---|---|---|---|---|
| Nguyên bản (`original`) | trắng | 16px | tròn | không, chỉ viền mảnh `--storefront-line` | giao diện gốc, không đặt biến |
| Hiện đại (`modern`) | #f5f7fb | 18px | viên tròn | `0 8px 26px #172b4614` | thẻ không viền, chip danh mục tô `--accent` khi chọn |
| Ấm cúng (`cozy`) | `sf-cozy-paper` | 22px | viên tròn | `0 8px 24px #5f362012` | nền kem, tiêu đề serif, viền ấm #eadbc4, gạch đứt dưới tên mục |
| Tối giản (`minimal`) | trắng | 3px | 4px | không | viền mảnh #e5e7eb, tên mục chữ hoa nhỏ, nút thêm món dạng viền |
| Năng động (`bold`) | `--theme-soft` | 6px | 6px | `4px 4px 0 #111` | viền đen 2px, bóng cứng lệch, chữ hoa, nhãn vàng #ffd23f |
| Tươi mát (`fresh`) | `--theme-soft` nhạt dần sang trắng | 26px | viên tròn | `0 10px 30px rgb(15 23 42 / 7%)` | ảnh món lọt trong thẻ, bo 20px |
| Truyền thống (`classic`) | `sf-classic-paper` | 4px | 4px | không | Georgia, tên mục căn giữa kẹp giữa hai gạch "—", khung viền kép 3px #d9cbb0 |

Nền trang là màu nền phong cách pha 25% với trắng. Các phần không thuộc phong cách:
- Hộp thoại bo 22px (trên điện thoại chỉ bo hai góc trên, như tấm trượt từ đáy).
- Huy hiệu, ô tìm kiếm và số đếm giỏ hàng là viên tròn.
- Nút thêm món mặc định là hình tròn 42px (điện thoại 36px).

**The Style Changes Shape Rule.** Phong cách chỉ đổi hình khối, bóng và font tiêu đề; màu vẫn là của quán. Thành phần mới phải đọc `--store-style-radius`, `--store-style-action`, `--store-style-shadow` và `--store-style-heading` (kèm giá trị dự phòng), để cả 7 phong cách tự áp dụng mà không cần viết riêng từng cái.

## Components

### Buttons
- **Shape:** bo 6px (`--ui-radius-control`).
- **Primary:** nền Counter Blue (`--ui-primary`), chữ trắng đậm 650, cao 40px (`--ui-control-height`), đệm hai bên 18px. Nút nhỏ trong bảng cao 32px (`--ui-control-height-sm`). Trên điện thoại nút chính của form rộng hết hàng.
- **Hover / Focus:** nền đậm sang Deep Counter Blue; focus hiện viền Signal Blue.
- **Outline:** nền trắng, viền xanh nhạt (`--ui-primary-line`), chữ Link Blue, cao 40px, bo 6px, hover nền Sky Tint ("Chỉnh sửa", "Hủy").
- **Disabled / đang xử lý:** mờ đi, con trỏ `not-allowed`; khi đang xử lý thì đổi chữ ("Đang lưu…") và khóa nút.
- **Danger:** chữ Danger Red trên nền đỏ nhạt có viền đỏ (đăng xuất).

### Header icon buttons
Chỉ có icon: không viền, không nền, ô vuông 40px, icon 24px màu Slate Soft, đậm thành Midnight Slate khi hover. Dùng cho ☰, Hỗ trợ và chuông. Huy hiệu đếm của chuông nằm ở góc trên bên phải icon.

### Cards / Containers
- **Corner Style:** 8px (`--ui-radius-card`), bóng `--ui-shadow-card` rất nhẹ.
- **Background:** Surface đặt trên Cool Paper.
- **Shadow Strategy:** Card rest hoặc Soft card (xem Elevation & Depth).
- **Border:** Mist Line 1px.
- **Internal Padding:** 22px; tiêu đề thẻ có icon Link Blue đứng trước chữ.

### Inputs / Fields
- **Style:**
  - nền trắng, viền 1px Mist Line (`--ui-line`), bo 6px, chữ 14px (điện thoại 16px);
  - cao 40px (`--ui-control-height`) ở mọi form; form chỉ làm một việc (như đổi mật khẩu) có thể cao hơn.
- **Focus:** viền Signal Blue (`--ui-focus-color`) kèm vòng sáng `--ui-focus` 3px.
- **Error:** thông báo nằm dưới form, nền đỏ nhạt (#fef2f2), chữ #b91c1c, gắn `role="alert"`.

### Navigation
- **Thanh menu:**
  - nền Midnight Slate; mục menu chữ 13.5px, đậm 500, màu #cbd5e1, icon 18px;
  - mục đang mở có nền trắng 9%, chữ trắng đậm 600, và vạch Signal Blue 3px ở mép trái bên trong;
  - nhãn nhóm chữ hoa 11px;
  - trên máy tính ẩn được bằng nút ☰.
- **Thanh menu dưới (điện thoại):** thanh trắng nổi, năm mục; mục đang mở có nền nhạt sau icon; huy hiệu đếm chỉ hiện khi có việc.
- **Thẻ trong trung tâm thông báo:** thẻ dạng chữ, thẻ đang chọn có gạch chân Signal Blue và chip đếm nhỏ.

### Lists and rows
Danh sách tài khoản và cài đặt là thẻ trắng gồm các dòng cao 52–56px:
- icon Link Blue 22–24px;
- nhãn 15–16px;
- giá trị phụ màu nhạt bên phải (nếu có);
- mũi tên › màu Slate Faint.

Các dòng ngăn bằng đường Hairline, không đóng khung từng dòng.

### Stat tiles
Ô số liệu nhỏ, mỗi ô dẫn tới trang tương ứng; gồm icon, giá trị (17–22px, đậm 750) và nhãn ngắn.
- **Máy tính:** đặt trên nền nhạt nhiều màu (xanh, vàng, hồng, xanh lá), nhấc lên 2px khi hover.
- **Điện thoại:** cùng nằm trong một thẻ trắng, ngăn bằng đường kẻ dọc.

### Website cửa hàng
CSS nằm ở `src/components/storefront/` (`storefront-home.css` khung chung, `storefront-foodie.css` bố cục món ăn, `storefront-styles.css` 7 phong cách, `storefront-dialogs.css` hộp thoại). Mọi luật bắt đầu bằng `.storefront-home` để thắng các luật cũ trong `globals.css`.

- **Header:**
  - logo 44px bo 11px (hoặc ô chữ cái nền `--accent`), tên quán 15–23px;
  - ô tìm kiếm dạng viên tròn cao 42px, nền `--storefront-tint`; khi focus nền trắng, viền `--accent` kèm vòng sáng 3px;
  - nút giỏ hàng tròn 44px nền `--theme-soft`, icon `--green`, số đếm Cart Count có viền trắng 2px.
- **Hero:**
  - nền chuyển từ `--theme-soft` sang trắng, có vòng tròn `--accent` mờ phía sau ảnh;
  - ảnh món tròn tối đa 400px;
  - nút đặt món tô `--accent`, chữ trắng.
- **Hàng thông tin:** 4 cột căn giữa, ngăn bằng đường kẻ dọc `--storefront-line`, icon `--accent` 28–34px. Không đóng khung, không nền.
- **Danh mục:**
  - ô ảnh vuông 66–90px bo theo phong cách, tên bên dưới 12–13px;
  - trên điện thoại cuộn ngang tràn mép;
  - mục đang chọn có chữ `--accent` và viền `--accent`.
- **Thẻ món:**
  - ảnh 4:3, nền `--theme-soft` khi chưa có ảnh;
  - huy hiệu xếp dọc ở góc trên trái ("Bán chạy" nền `--accent`, "Mới" New Green, "Hết hàng" Sold Out); huy hiệu giảm giá Sale Red ở góc trên phải;
  - dưới ảnh: tên món, mô tả 2 dòng, rồi hàng giá. Giá gốc gạch ngang nhỏ nằm trên giá bán.
- **Nút thêm món:**
  - hình tròn 42px (điện thoại 36px), nền `--accent`, icon dấu cộng trắng, bóng màu `--accent`;
  - khi hết món thì nền #f3f4f6, icon #9ca3af và không bấm được.
- **Dải khuyến mãi:** nền chuyển từ `--green` sang `--accent`, chữ trắng, nhãn nhỏ chữ hoa trên nền trắng 18%, nút trắng chữ `--accent`, ảnh tròn mờ bên phải.
- **Hộp thoại** (chọn món, giỏ hàng, thanh toán, đặt thành công):
  - nền trắng bo 22px; trên điện thoại trượt từ đáy, chỉ bo hai góc trên;
  - nút đóng tròn 40px nền `--storefront-tint`;
  - nút thanh toán cao 52px, chữ 15px đậm 700;
  - ô nhập chữ 16px.
- **Thanh dưới (từ 640px trở xuống):**
  - năm mục: Trang chủ, Thực đơn, Khuyến mãi, Đơn hàng, Giỏ hàng;
  - nền trắng 96%, viền trên `--storefront-line`;
  - mỗi mục cao 48px, icon 22px, nhãn 11px; mục đang mở màu `--accent`;
  - số món trong giỏ hiện trên icon Giỏ hàng.
- **Xem trước ở `/dashboard/appearance`:** bản thu nhỏ dùng chung biến và `data-style` với website thật (`.appearance-preview`).

## Tokens của khu quản trị

Nguồn duy nhất: `src/app/ui-foundation.css`, nạp ở root layout. Giá trị nằm trên `:root`. File này cũng chứa các class dùng chung `.ui-btn`, `.ui-input`, `.ui-field`, `.ui-table`, `.ui-badge`, `.ui-alert`, `.ui-card` và `.ui-image`. CSS của từng trang dùng tên theo vai trò bên dưới thay cho số trực tiếp. Bộ `--fi-*` của Kho và Tài chính đã trỏ về các token này.

- **Hành động:** `--ui-primary` (#1b66d3), `--ui-primary-hover`, `--ui-primary-ink` (chữ trên nền xanh), `--ui-primary-soft`, `--ui-primary-line`, `--ui-link`.
- **Focus:** `--ui-focus` là vòng sáng (box-shadow), `--ui-focus-color` là màu viền hoặc outline. `--ui-focus-ring` là tên khác của `--ui-focus`.
- **Chữ và nền:** `--ui-heading`, `--ui-text` (= `--ui-ink`), `--ui-text-2`, `--ui-muted` (= `--ui-text-3`), `--ui-faint`, `--ui-line` (= `--ui-border`), `--ui-line-strong` (= `--ui-border-strong`), `--ui-hair`, `--ui-bg`, `--ui-surface`, `--ui-subtle` (= `--ui-surface-2`).
- **Tín hiệu:** `--ui-success`, `--ui-warning`, `--ui-danger`, `--ui-info`, mỗi màu có bản `-soft` làm nền. Chỉ dùng khi màu mang nghĩa: xong, cần chú ý, lỗi, thông tin.
- **Hình khối:** `--ui-radius-badge` 4px, `--ui-radius-control` 6px, `--ui-radius-card` 8px, `--ui-radius-modal` 10px (bí danh của `--ui-radius-xs/sm/md/lg`), `--ui-control-height` 40px, `--ui-control-height-sm` 32px (nút trong bảng).
- **Bóng:** `--ui-shadow-sm` (= `--ui-shadow-card`), `--ui-shadow-overlay` (= `--ui-shadow-popover`).
- **Cỡ chữ:** `--ui-h1` (22–28px), `--ui-h2` 17px, `--ui-h3` 15px, `--ui-body`/`--ui-font-md` 14px, `--ui-label`/`--ui-font-sm` 13px, `--ui-caption`/`--ui-font-xs` 12px.

### Thành phần dùng chung

Trang mới và trang được chuyển đổi dùng các class và component này, không tự vẽ lại:

- **Đầu trang** `.ui-page-head`: một tên trang, một dòng `.ui-page-meta` khi cần, nút ở `.ui-page-actions`. Không đặt dòng chữ nhỏ in hoa phía trên tên trang.
- **Khung trang:** sidebar mang logo và tên GrowDesk; thanh trên cao 56px mang tên quán, gói, Hỗ trợ, chuông, tài khoản. Tên trang chỉ nằm ở tiêu đề của trang, không lặp trên thanh trên. Không đặt nút nổi đè lên nội dung.
- **Thông báo đầu trang** `.order-push-prompt`, `.platform-feedback`: một hàng nền trắng viền mảnh, chỉ biểu tượng mang màu.
- **Thẻ số liệu** `components/ui/stat-card.tsx` trong `.ui-stats`: nhãn, số, một dòng giải thích, phần trăm thay đổi ở góc phải. Không biểu tượng, không màu trang trí. `isKey` cho đúng một số quan trọng nhất trong hàng; `tone` chỉ khi số đó cần chú ý.
- **Thẻ nội dung** `.ui-card` với `.ui-card-head`: chỉ viền mảnh, không bóng.
- **Bộ lọc** `.ui-segmented`: lọc danh sách hoặc biểu đồ trong trang. **Tab** `.ui-tabs` (gạch chân): chuyển trang con. Không thêm kiểu thứ ba.
- **Hộp xác nhận** `components/ui/confirm-submit.tsx`: câu hỏi là tiêu đề, nút đồng ý ghi đúng tên hành động, nút kia là "Quay lại". Không dùng `window.confirm`.
- **Cửa sổ nhập liệu** `.ui-dialog` + `DialogHead`; bấm ra ngoài để đóng bằng `closeOnBackdrop` gắn vào `onMouseDown` (kéo chuột từ trong ô nhập ra ngoài không làm mất form). Form dài giữ nút lưu luôn thấy ở đáy.
- **Danh sách món**: nhãn trạng thái chỉ hiện khi khách không đặt được (đã ẩn, bản nháp, hết món); món đang bán không cần nhãn.
- **Trạng thái đơn, tình trạng trả tiền** `components/ui/order-badge.tsx` (`OrderBadge`, `PaymentBadge`): cam chờ quán xử lý, xanh dương đang làm, xanh lá xong, đỏ đã hủy. Cách nhận món và cách trả tiền không phải trạng thái nên dùng `.ui-badge` xám.
- **Đầu hộp thoại** `components/ui/dialog-head.tsx`. **Nút từ chối, hủy** trên thẻ là `.ui-btn-danger-quiet` (chữ đỏ, nền trắng); nền đỏ `.ui-btn-danger` để cho bước xác nhận cuối và nút Báo hết món của bếp.
- **Khung trang** `.ui-page` (đặt trên `<main>`): một cột, khoảng cách đều, bảng và tab dài cuộn bên trong. **Giải thích dưới một khối** `.ui-note`.
- **Tab trang con** `components/ui/tabs-nav.tsx` (`TabsNav`): tự cuộn thẻ đang mở vào khung nhìn trên màn hình hẹp.
- **Lọc theo kỳ** `.ui-period` và **phân trang** `.ui-pager`: dùng qua `PeriodFilter`, `Pager` trong `dashboard/finance/finance-ui.tsx`.
- **Chọn ngày** `.ui-days`: dùng qua `DayNav` (`src/components/ui/day-nav.tsx`), gồm mũi tên trước/sau, ô ngày và "Hôm nay". Dùng ở Báo cáo cuối ngày và Hoạt động nhân viên.
- **Ảnh đại diện** `.ui-avatar`: `data-size="small|large"`; `data-tone="muted"` cho dòng không phải một người (ví dụ lời mời đang chờ).
- **Form dài trong một thẻ**: chia nhóm bằng `.ui-form-section` (tiêu đề `h3`), nút lưu ở `.ui-form-actions`. Lưu mà làm mất kết nối hoặc mã đang dùng thì hỏi lại bằng `ConfirmSubmit`.
- **Ô nhập kèm đơn vị** `.ui-group` (đ, kg, %), **số tiền trong bảng** `.ui-money`, **liên kết trong nội dung** `.ui-link`.
- **Hướng dẫn của trang** `dashboard/page-guide.tsx`: nút chữ "Hướng dẫn" ở đầu trang, mở `.ui-dialog`.
- **Hộp thoại** `.ui-dialog`, **nhãn trạng thái** `.ui-badge`, **trạng thái trống hoặc lỗi** `.ui-empty`.
- **Màu nhãn:** cam là đang chờ quán, xanh dương là đang xử lý, xanh lá là xong, đỏ là hủy hoặc lỗi. Cách nhận món và cách trả tiền không phải trạng thái nên dùng nhãn xám.
- **Công tắc** bật dùng màu chính. Trong form dùng `.ui-switch`: cả dòng là nhãn của ô chọn, câu giải thích nằm trong `<small>`.
- **Chọn một trong hai, ba cách trong form** `.ui-segmented.is-radio` (nút radio thật). **Số dòng của bộ lọc** `.ui-count`.
- **Biểu tượng của một dòng** (thông báo, thiết bị, mục cài đặt) `.ui-icon`: 20px, màu xám, không có ô nền màu. **Nút quay lại** đứng trên tiêu đề: `.ui-btn.ui-btn-ghost.ui-btn-sm.ui-back` với mũi tên trái và tên trang cha, không dùng đường dẫn nhiều cấp.
- **Trang tài khoản** dùng chung `dashboard/account/account.css` (tiền tố `ac-`). **Trang Gói dịch vụ** nằm ngoài khung quản lý nhưng dùng cùng các lớp `ui-*`; các bước mua gói là `plan-steps.tsx`.
- **Ảnh chữ cái của người** `components/ui/initial-avatar.tsx` (chữ đầu của tên gọi). **Thanh tỉ lệ** `.ui-bar`, luôn có con số bên cạnh.
- **Bảng trên màn hình hẹp**: bảng danh sách chính đổi thành từng khối chữ, đo theo bề rộng thẻ (`@container`) vì thanh bên chiếm 250px.

## Do's and Don'ts

### Do:
- **Do** dùng Counter Blue cho một thao tác chính duy nhất và Link Blue cho liên kết chữ cùng nút viền.
- **Do** giữ nút trên header chỉ có icon (vùng bấm 40px, icon 24px) và hiện số đếm bằng huy hiệu Alert Rose nhỏ.
- **Do** thiết kế mỗi màn hình quản trị cửa hàng cho điện thoại trước (thanh menu dưới, một cột, vùng bấm từ 44px), rồi mới mở rộng ra hết vùng làm việc trên máy tính.
- **Do** chỉ hiện số liệu mà vai trò của người dùng được xem; ẩn hẳn ô hoặc dòng thay vì hiện dấu gạch.
- **Do** (website cửa hàng) kiểm tra mỗi thay đổi với ít nhất hai màu quán (một sáng như amber, một tối như charcoal) và ba phong cách khác nhau (Tối giản, Năng động, Ấm cúng), trên điện thoại 375px.
- **Do** (website cửa hàng) làm chung cho bản xem trước ở `/dashboard/appearance`: thay đổi nào khách thấy được thì bản xem trước cũng phải thể hiện.
- **Do** (website cửa hàng) để ảnh món làm phần lớn nhất của thẻ món; khi chưa có ảnh thì hiện nền `--theme-soft` kèm icon mờ, không dùng ảnh minh họa giả.

### Don't:
- **Don't** thêm một màu xanh mới. Khu quản trị đã có vài màu xanh gần giống nhau (#1d5fd1, #1f63d0, #205eb3, #2563eb) từ các lần làm trước; việc mới dùng các token ở trên.
- **Don't** để chữ trong ô nhập dưới 14px. Lớp CSS cũ nhất ở đầu `globals.css` còn nhiều cỡ 9–10px; trang mới phải ghi đè lại, không kế thừa các cỡ đó.
- **Don't** dùng lại các token xanh lá cũ ở đầu `globals.css` (`--green`, `--accent`, `--paper`) cho khu quản trị. Chúng thuộc về website cửa hàng, nơi được gán lại theo màu thương hiệu từng quán.
- **Don't** đặt một vạch màu chạy dọc một cạnh của thẻ bo góc để làm điểm nhấn; dùng viền đầy đủ, nền nhạt hoặc icon đứng đầu.
- **Don't** thêm điều khiển không có chức năng thật phía sau (tải ảnh đại diện, công tắc 2FA, danh sách thiết bị) chỉ để giống bản mẫu.
- **Don't** (website cửa hàng) viết thẳng mã màu thương hiệu hay dùng màu xanh của khu quản trị; mọi màu của quán đi qua `--accent`, `--green`, `--theme-soft`.
- **Don't** (website cửa hàng) viết luật cho một phong cách cụ thể khi biến `--store-style-*` đã đủ diễn đạt; chỉ thêm luật `[data-style="..."]` cho dấu hiệu riêng của phong cách đó.
- **Don't** (website cửa hàng) đổi màu huy hiệu giảm giá, món mới, hết hàng theo màu quán.
- **Don't** (website cửa hàng) dùng chuyển động nảy quá đích hay hiệu ứng trang trí kéo dài; khách đang đói và muốn đặt nhanh.
- **Don't** (website cửa hàng) dùng chế độ tối: website khách chỉ có giao diện sáng.

## Trang giới thiệu GrowDesk

Trang `/` giới thiệu luồng bán hàng cho chủ quán, từ đăng thực đơn đến nhận đơn và theo dõi doanh thu. Trang mở bằng tiêu đề và nút đăng ký bên trái, bảng điều khiển minh họa bên phải. Trên màn hình nhỏ, nội dung và thao tác đăng ký đứng trước bảng điều khiển.

Màu thương hiệu xanh dương `#1b66d3` dành cho nút chính và biểu đồ minh họa. Màu `#1458bd` dùng cho chữ nhấn và trạng thái rê chuột của nút chính. Xanh đậm `#111e30` dùng ở khu khám phá sản phẩm và chân trang. Các màu của trang nằm trong `src/components/platform/platform-home.css` dưới phạm vi `#platform-home`.

Bản demo trên trang dùng HTML, CSS và đồ thị vector với nhãn dữ liệu minh họa. Năm tab có thể điều khiển bằng bàn phím. Các hiệu ứng cuộn tôn trọng tùy chọn giảm chuyển động. Bảng giá lấy từ danh mục gói mở bán. Khi truy vấn gặp lỗi, trang hiển thị giá tham khảo và chuyển khách đến đăng ký chung.
