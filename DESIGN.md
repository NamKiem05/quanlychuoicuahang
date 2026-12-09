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
  dark-bg: "#0b1220"
  dark-surface: "#111a2b"
  dark-surface-2: "#17223a"
  dark-line: "#24324a"
  dark-ink: "#e6edf7"
  dark-ink-2: "#9fb0c7"
  dark-accent: "#6aa5ff"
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
  topbar-title:
    fontFamily: "system-ui, \"Segoe UI\", \"Noto Sans\", Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    letterSpacing: "-0.01em"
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
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
  xl: "16px"
  pill: "999px"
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
    rounded: "{rounded.sm}"
    padding: "0 22px"
    height: "45px"
  button-primary-hover:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.surface}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.link-blue}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.slate-soft}"
    rounded: "{rounded.md}"
    size: "40px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.midnight-slate}"
    rounded: "{rounded.sm}"
    padding: "10px 11px"
    height: "39px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card}"
  sidebar:
    backgroundColor: "{colors.midnight-slate}"
    textColor: "#cbd5e1"
    width: "252px"
  sidebar-link:
    textColor: "#cbd5e1"
    rounded: "{rounded.sm}"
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
---

# Design System: GrowDesk

## Overview

**Creative North Star: "The Tidy Control Panel" (Bảng điều khiển gọn gàng)**

Các khu vận hành của GrowDesk, gồm khu quản trị cửa hàng (`/dashboard`) và khu quản trị nền tảng (`/admin`), hoạt động như một bảng điều khiển ngăn nắp: phẳng, gọn và yên tĩnh. Nhờ vậy, việc cần chú ý (đơn mới, bàn chưa thanh toán, gói sắp hết hạn) là thứ duy nhất nổi bật. Màu dành cho thao tác và tín hiệu, không dùng để trang trí. Thanh menu xanh navy đậm neo mép trái; vùng làm việc có nền trắng ngà lạnh với các thẻ trắng; một màu xanh dương tự tin dùng cho mọi nút chính.

Khu quản trị cửa hàng được dùng trên điện thoại nhiều hơn máy tính: nhân viên xử lý đơn trên điện thoại trong giờ bán, chủ quán thiết lập trên máy tính. Vì vậy mỗi màn hình có hai dạng:
- **Điện thoại:** thanh menu thành thanh nổi dưới đáy (Dashboard, Online, Món ăn, Tại bàn, Tài khoản) kèm ngăn kéo ☰; trang thành một cột, vùng bấm lớn.
- **Máy tính:** ẩn được thanh menu bằng nút ☰; trang dùng hết chiều ngang vùng làm việc.

Khu quản trị nền tảng chỉ dùng trên máy tính, trải hết chiều ngang.

Các khu khác giữ thế giới giao diện riêng, ở đây chỉ ghi ràng buộc:
- **Website cửa hàng:** màu nhấn lấy theo màu thương hiệu quán chọn (`--accent`, kèm `--green` và `--theme-soft` suy ra từ nó).
- **Trang gọi món tại bàn** (`/ban/[token]`): tông kem và cam ấm.
- **Trang giới thiệu:** font Be Vietnam Pro và bộ token `--landing-*` riêng.

Không đưa màu xanh của khu quản trị vào các khu đó, và ngược lại.

**Key Characteristics:**
- Bề mặt phẳng, tách nhau bằng đường kẻ mảnh và bóng gần như không thấy; chiều sâu đến từ ba lớp navy, nền trắng ngà và thẻ trắng.
- Một màu xanh cho thao tác; đỏ chỉ cho số đếm và thao tác phá hủy; xanh lá cho trạng thái thành công.
- Dùng font hệ thống cho mọi chữ; phân cấp bằng độ đậm (600–800) và cỡ chữ, không đổi font.
- Điều khiển rõ ràng và tự tin: nút chính tô đặc, vùng bấm từ 40px, nút trên header chỉ có icon.
- Đủ giao diện sáng và tối (`html[data-theme]`) với bộ token `--dk-*` tương ứng.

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

### Dark theme
Khi `html[data-theme="dark"]`, giao diện đổi sang:

| Token | Vai trò |
|---|---|
| **Night Harbour** (`dark-bg`) | nền trang |
| `dark-surface` | thẻ và header |
| `dark-surface-2` | ô nhập và ô nhỏ |
| `dark-line` | viền |
| `dark-ink`, `dark-ink-2` | chữ |
| **Night Signal** (`dark-accent`) | liên kết |

Icon xanh sáng lên thành #60a5fa. Nền trạng thái nhạt đổi thành sắc đậm: thành công #12351f, lỗi #3a1418.

### Named Rules
**The One Action Blue Rule.** Mỗi màn hình chỉ có một kiểu nút xanh tô đặc: Counter Blue. Thao tác phụ dùng nút viền hoặc chữ; không thêm màu tô đặc thứ hai cho thao tác "quan trọng".

**The Red Means Count Rule.** Màu đỏ chỉ xuất hiện ở huy hiệu đếm nhỏ hoặc thao tác phá hủy, không dùng để trang trí hay làm màu cho cả một khu.

## Typography

**Body Font:** system-ui (dự phòng "Segoe UI", "Noto Sans", Arial, sans-serif)

**Character:** Font hệ thống hiển thị dấu tiếng Việt sắc nét và hiện ngay trên các điện thoại Android rẻ ở quầy. Phân cấp dựa vào độ đậm (650–800) và khoảng cách chữ hơi âm ở tiêu đề, không dùng font trang trí.

### Hierarchy
- **Headline** (750, 32px, 1.5): tiêu đề trang (h1) trên máy tính, màu Harbour Navy. Các trang kiểu tài khoản dùng 26px.
- **Topbar title** (700, 20px; điện thoại 18px): tên mục menu đang xem, cạnh nút ☰.
- **Title** (700, 17px): tiêu đề thẻ ("Thông tin cá nhân", "Bảo mật tài khoản") và tiêu đề popover.
- **Body** (400, 14px; dòng danh sách và ô nhập trên điện thoại 15–16px): nội dung, dòng danh sách, chữ trong form.
- **Label** (600, 11px, 0.08em, chữ hoa): nhãn đầu mục màu Slate Muted; nhãn nhóm trên thanh menu tối dùng `#8190a6` (Slate Muted chỉ đạt 3.7:1 trên nền menu, chưa đủ 4.5:1).
- **Caption** (500, 12px): thời gian, chữ hướng dẫn, chữ trong chip.

### Named Rules
**The Readable Input Rule.** Chữ trong ô nhập tối thiểu 14px (trên điện thoại 16px, để iPhone không tự phóng to khi bấm vào). Nhãn nằm trên ô nhập, cỡ 14–16px, độ đậm 600–700.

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
- Header gồm ☰, tên trang, chuông và nút sáng/tối (không có ảnh đại diện).
- Trang thành một cột, khoảng cách 12–16px, và chừa khoảng trống phía dưới để nút cuối không bị thanh dưới che.

**Bước khoảng cách** đang dùng: 6, 8, 12, 16, 20 và 22px (đệm trong thẻ). Dùng các bước này, tránh giá trị lẻ.

## Elevation & Depth

Phần lớn là phẳng. Chiều sâu đến từ ba lớp màu (menu navy, nền Cool Paper, thẻ trắng) cùng viền Mist Line 1px. Bóng đổ rất nhẹ, gần như không thấy; chỉ lớp nổi (popover, menu thả xuống) mới có bóng rõ.

### Shadow Vocabulary
- **Card rest** (`box-shadow: 0 4px 14px rgba(23, 36, 58, 0.03)`): thẻ nội dung mặc định.
- **Soft card** (`box-shadow: 0 6px 20px -12px rgba(15, 23, 42, 0.18)`): thẻ trang tài khoản và cài đặt.
- **Popover** (`box-shadow: 0 24px 56px -20px #0f172a59, 0 4px 12px -6px #0f172a1f`): trung tâm thông báo và các menu thả xuống.
- **Focus ring** (`box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.18)`, hoặc `outline: 2px solid #3b82f6; outline-offset: 2px`): focus bằng bàn phím và ô nhập đang nhập.

### Named Rules
**The Flat-By-Default Rule.** Thẻ ở trạng thái nghỉ thì phẳng, có viền mảnh. Hiệu ứng nhấc lên (dịch 2px kèm bóng đậm hơn) chỉ dùng khi hover các ô bấm được.

## Shapes

Bo góc nhẹ; chỉ chip và huy hiệu mới bo tròn hẳn:

| Thành phần | Bo góc |
|---|---|
| Nút, ô nhập, mục trên thanh menu | 8px |
| Nút icon, ô nhỏ | 10–12px |
| Thẻ nội dung | 13–16px (trang mới dùng 16px) |
| Popover | 16px |
| Thanh menu dưới trên điện thoại | 22px |

Ảnh đại diện là hình tròn. Huy hiệu đếm là viên tròn có viền trắng 2px.

## Components

### Buttons
- **Shape:** bo góc nhẹ (8px).
- **Primary:** nền Counter Blue, chữ trắng đậm 650, cao 45px, đệm hai bên 22px. Trên điện thoại rộng hết hàng, cao 52–56px.
- **Hover / Focus:** nền đậm sang Deep Counter Blue; focus hiện viền Signal Blue.
- **Outline:** nền trắng, viền xanh nhạt, chữ Link Blue, cao 36px, bo 10px, hover nền Sky Tint ("Chỉnh sửa", "Hủy").
- **Danger:** chữ Danger Red trên nền đỏ nhạt có viền đỏ (đăng xuất).

### Header icon buttons
Chỉ có icon: không viền, không nền, ô vuông 40px, icon 24px màu Slate Soft, đậm thành Midnight Slate khi hover. Dùng cho ☰, chuông và nút sáng/tối. Huy hiệu đếm của chuông nằm ở góc trên bên phải icon.

### Cards / Containers
- **Corner Style:** 13–16px.
- **Background:** Surface đặt trên Cool Paper.
- **Shadow Strategy:** Card rest hoặc Soft card (xem Elevation & Depth).
- **Border:** Mist Line 1px.
- **Internal Padding:** 22px; tiêu đề thẻ có icon Link Blue đứng trước chữ.

### Inputs / Fields
- **Style:**
  - nền trắng, viền 1px (#e1e7ef), bo 8px, chữ 14px;
  - cao 39px trong form thường; cao 52–54px trên điện thoại và trong các form chỉ làm một việc (như đổi mật khẩu).
- **Focus:** viền chuyển xanh nhạt (#86b3ef) kèm vòng sáng xanh nhạt 3px.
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

## Do's and Don'ts

### Do:
- **Do** dùng Counter Blue cho một thao tác chính duy nhất và Link Blue cho liên kết chữ cùng nút viền.
- **Do** giữ nút trên header chỉ có icon (vùng bấm 40px, icon 24px) và hiện số đếm bằng huy hiệu Alert Rose nhỏ.
- **Do** thiết kế mỗi màn hình quản trị cửa hàng cho điện thoại trước (thanh menu dưới, một cột, vùng bấm từ 44px), rồi mới mở rộng ra hết vùng làm việc trên máy tính.
- **Do** làm đủ hai giao diện: mỗi màu mới cần một màu tương ứng trong `html[data-theme="dark"]` lấy từ bộ token `--dk-*`.
- **Do** chỉ hiện số liệu mà vai trò của người dùng được xem; ẩn hẳn ô hoặc dòng thay vì hiện dấu gạch.

### Don't:
- **Don't** thêm một màu xanh mới. Khu quản trị đã có vài màu xanh gần giống nhau (#1d5fd1, #1f63d0, #205eb3, #2563eb) từ các lần làm trước; việc mới dùng các token ở trên.
- **Don't** để chữ trong ô nhập dưới 14px. Trang `/dashboard/promotions` vẫn còn ô nhập 10px từ lớp CSS cũ nhất.
- **Don't** dùng lại các token xanh lá cũ ở đầu `globals.css` (`--green`, `--accent`, `--paper`) cho khu quản trị. Chúng thuộc về website cửa hàng, nơi được gán lại theo màu thương hiệu từng quán.
- **Don't** đặt một vạch màu chạy dọc một cạnh của thẻ bo góc để làm điểm nhấn; dùng viền đầy đủ, nền nhạt hoặc icon đứng đầu.
- **Don't** thêm điều khiển không có chức năng thật phía sau (tải ảnh đại diện, công tắc 2FA, danh sách thiết bị) chỉ để giống bản mẫu.
