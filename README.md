This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Đăng nhập bằng Google

1. Trong Google Cloud Console, cấu hình màn hình đồng ý và tạo OAuth client loại **Web application**. Thêm **Authorized redirect URI** do Supabase hiển thị trong cấu hình provider Google, thường là `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Trong **Supabase → Authentication → Sign In / Providers → Google**, bật Google và lưu Client ID cùng Client Secret. Lưu secret trong Supabase.
3. Trong **Supabase → Authentication → URL Configuration**, đặt **Site URL** thành địa chỉ chính thức của ứng dụng. Thêm `http://localhost:3000/auth/callback` cho môi trường phát triển và `https://<ten-mien-growdesk>/auth/callback` cho môi trường triển khai. Nếu hỗ trợ đăng nhập ngay trên tên miền riêng của cửa hàng, thêm callback của từng tên miền đã xác minh.
4. Mở `/login`, bấm **Google** và chọn tài khoản. Kiểm tra luồng vào khu vực quản lý theo quyền tài khoản và luồng đăng nhập từ giỏ hàng rồi quay lại đúng cửa hàng. Thử hủy ở Google và kiểm tra có thể đăng nhập lại. Nếu ứng dụng Google đang ở chế độ Testing, dùng một email đã được thêm vào danh sách test users.

[Hướng dẫn thiết lập Google OAuth của Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Đăng nhập bằng Facebook

1. Tạo ứng dụng trong Meta for Developers và cấu hình Facebook Login. Bật quyền `email` và kiểm tra `public_profile` đã sẵn sàng.
2. Trong **Facebook Login → Settings → Valid OAuth Redirect URIs**, thêm callback hiển thị trong cấu hình Facebook provider của Supabase, thường là `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Trong **Supabase → Authentication → Sign In / Providers → Facebook**, bật Facebook và lưu App ID cùng App Secret từ Meta. Trong **URL Configuration → Redirect URLs**, thêm `http://localhost:3000/auth/callback` và callback của từng tên miền triển khai được phép. Nếu đã thêm các URL này cho Google thì dùng chung.
4. Mở `/login` và bấm **Facebook**. Khi ứng dụng Meta ở chế độ Development, dùng tài khoản Facebook có vai trò trên ứng dụng và email đã xác nhận. Kiểm tra đăng nhập thành công, hủy đăng nhập và quay lại đúng cửa hàng khi bắt đầu từ giỏ hàng.

[Hướng dẫn thiết lập Facebook OAuth của Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-facebook)

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
