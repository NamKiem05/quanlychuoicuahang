import Link from "next/link";
import { signOut, signOutEverywhere } from "@/app/(merchant)/dashboard/actions";
import "../../login/login.css";

export default function SignOutFailedPage() {
  return <main className="store-auth">
    <section className="store-auth-content">
      <div className="store-auth-card">
        <h1>Chưa xác nhận được việc đăng xuất</h1>
        <p className="store-auth-intro">Bạn có thể thử đăng xuất lại.</p>
        <form className="store-auth-form" action={signOut}>
          <button className="store-auth-submit" type="submit">Đăng xuất máy này</button>
          <button className="store-auth-text-button" type="submit" formAction={signOutEverywhere}>Đăng xuất khỏi mọi thiết bị</button>
          <Link className="store-auth-text-button" href="/login">Quay lại GrowDesk</Link>
        </form>
      </div>
    </section>
  </main>;
}
