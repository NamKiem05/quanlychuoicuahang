"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { createClient, isSocialLoginEnabled, setRememberLogin } from "@/lib/supabase/client";
import { isPlanCode } from "@/lib/merchant-plans";
import { loginDestination, resolveLoginDestination } from "@/lib/auth/login-destination";
import { checkSignIn, reportSignIn } from "./security-actions";
import { LockDialog } from "../lock-dialog";

/** Sign-in log entry; waits at most 3 s so a slow log never holds the visitor back. A failure returns the seconds of a lock it caused. */
function logSignIn(...args: Parameters<typeof reportSignIn>) {
  return Promise.race([reportSignIn(...args).catch(() => 0), new Promise<number>((done) => setTimeout(() => done(0), 3000))]);
}

/** Seconds the visitor must wait after too many failed attempts; 0 if the check is slow or fails. */
function lockSeconds(method: "password" | "email_code", email: string) {
  return Promise.race([checkSignIn(method, email).catch(() => 0), new Promise<number>((done) => setTimeout(() => done(0), 3000))]);
}
const lockedMessage = "Bạn đã nhập sai nhiều lần nên đăng nhập tạm bị khóa để bảo vệ tài khoản. Vui lòng chờ hết thời gian bên dưới.";

function failureReason(error: { status?: number; code?: string }) {
  if (error.code === "invalid_credentials") return "invalid_credentials";
  if (error.code === "email_not_confirmed") return "email_not_confirmed";
  if (error.code === "user_banned") return "user_banned";
  if (error.status === 429 || error.code === "over_request_rate_limit") return "rate_limited";
  if (error.status === 0 || (error.status ?? 0) >= 500) return "unavailable";
  return "other";
}
import { minimumPasswordLength, passwordStrength } from "@/lib/auth/password";
import { normalizePhone, phoneFormatHint } from "@/lib/phone";
import { AuthIcon } from "../auth-icon";
import AuthShowcase from "./auth-showcase";
import { CODE_LENGTH, isEmailCode } from "@/lib/auth/otp";
import OtpDialog from "../otp-dialog";
import GoogleLogo from "@/components/ui/google-logo";
import "./login.css";

export default function LoginFormFromUrl() {
  const params = useSearchParams();
  const mode = params.get("mode") === "signup" ? "signup" : "signin";
  // Only the plan code is remembered at sign-up; the plan page checks it against the catalog.
  const planCode = params.get("plan");
  const plan = isPlanCode(planCode) ? { id: planCode } : undefined;
  const callbackError = params.get("message");
  const accessError = callbackError === "account-access-failed";
  const destination = loginDestination(params);
  const { store: returnStore = null, next } = destination;
  const invitationNext = next === "staff-invitations";
  const customerOrdersNext = next === "customer-orders";
  const customerAccountNext = next === "customer-account";
  return <LoginForm key={`${mode}:${plan?.id ?? ""}:${invitationNext}:${customerOrdersNext}:${customerAccountNext}:${returnStore ?? ""}`} destination={destination} initialMode={mode} plan={plan} callbackError={callbackError} accessError={accessError} invitationNext={invitationNext} customerOrdersNext={customerOrdersNext} customerAccountNext={customerAccountNext} returnStore={returnStore} />;
}

function LoginForm({ destination, initialMode, plan, callbackError, accessError, invitationNext, customerOrdersNext, customerAccountNext, returnStore }: { destination: ReturnType<typeof loginDestination>; initialMode: "signin" | "signup"; plan: { id: string } | undefined; callbackError: string | null; accessError: boolean; invitationNext: boolean; customerOrdersNext: boolean; customerAccountNext: boolean; returnStore: string | null }) {
  const supabase = useMemo(() => createClient(), []);
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // On by default: store accounts stay signed in for 30 days without activity (growdesk_session_status);
  // unticked, the session cookies end with the browser. Admin sessions keep their own short limits either way.
  const [rememberLogin, setRememberLoginChecked] = useState(true);
  const [theme, setTheme] = useState<"light" | "dark" | undefined>();
  const [lock, setLock] = useState<{ seconds: number; id: number } | null>(null);
  const lockFor = (seconds: number) => { setErrorMessage(""); setLock((current) => ({ seconds, id: (current?.id ?? 0) + 1 })); };
  const [errorMessage, setErrorMessage] = useState(
    callbackError === "facebook-signin-failed" || callbackError === "oauth-failed"
      ? "Chưa đăng nhập được bằng Facebook. Hãy thử lại hoặc dùng email và mật khẩu."
      : callbackError === "facebook-access-denied" ? "Facebook chưa cấp quyền đăng nhập. Nếu muốn tiếp tục, hãy bấm Facebook và đồng ý cấp quyền."
      : callbackError === "facebook-email-verification" ? "Email của tài khoản Facebook cần được xác minh. Hãy kiểm tra hộp thư và xác minh email trước khi thử lại."
      : callbackError === "facebook-signup-disabled" ? "Hệ thống đang tạm dừng tạo tài khoản mới bằng Facebook."
      : callbackError === "facebook-user-banned" ? "Tài khoản GrowDesk liên kết với Facebook đang bị khóa. Vui lòng liên hệ quản trị viên."
      : callbackError === "facebook-restart" ? "Lượt xác thực Facebook không còn hợp lệ. Hãy bấm Facebook để bắt đầu lại trên cùng trình duyệt."
      : callbackError === "facebook-provider-error" ? "Facebook hoặc Supabase báo lỗi trước khi gửi mã đăng nhập về GrowDesk. Vui lòng liên hệ hỗ trợ nếu lỗi lặp lại."
      : callbackError === "facebook-session-error" ? "Đã nhận mã đăng nhập Facebook nhưng chưa tạo được phiên GrowDesk. Hãy bấm Facebook để thử lại."
      : callbackError === "google-signin-failed" ? "Chưa đăng nhập được bằng Google. Hãy thử lại hoặc dùng email và mật khẩu."
      : callbackError === "session-expired" ? "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại."
      : callbackError === "verification-failed" ? "Liên kết xác nhận không hợp lệ hoặc đã hết hạn. Hãy thử đăng nhập lại."
      : callbackError === "signout-failed" ? "Chưa xác nhận được việc đăng xuất. Bạn có thể quay lại và thử lại."
      : accessError ? "Chưa xác định được quyền truy cập. Hãy thử đăng nhập lại hoặc liên hệ hỗ trợ." : "",
  );
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [oauthProvider, setOauthProvider] = useState<"google" | "facebook" | null>(null);
  // Email waiting for its 6-digit sign-up code; null while the normal form is shown.
  const [otpEmail, setOtpEmail] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [resendWait, setResendWait] = useState(0);
  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = window.setTimeout(() => setResendWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);
  const inFlight = useRef(false);
  const isBusy = isSubmitting || oauthProvider !== null;
  useEffect(() => {
    function restoreForm(event: PageTransitionEvent) {
      if (!event.persisted) return;
      inFlight.current = false;
      setOauthProvider(null);
      setIsSubmitting(false);
    }
    window.addEventListener("pageshow", restoreForm);
    return () => window.removeEventListener("pageshow", restoreForm);
  }, []);
  const [branding, setBranding] = useState<{ platform_name: string; logo_url: string | null }>({ platform_name: "GrowDesk", logo_url: null });
  useEffect(() => { let cancelled = false; void supabase.from("platform_general_settings").select("platform_name, logo_url").eq("id", true).maybeSingle().then(({ data }) => { if (!cancelled && data) setBranding(data); }); return () => { cancelled = true; }; }, [supabase]);
  const [signupEnabled, setSignupEnabled] = useState<boolean | null>(null);
  useEffect(() => { let cancelled = false; void supabase.from("platform_operations_settings").select("public_signup_enabled").eq("id", true).maybeSingle().then(({ data }) => { if (!cancelled && data) setSignupEnabled(data.public_signup_enabled === true); }); return () => { cancelled = true; }; }, [supabase]);
  // Legal versions a new merchant must accept (empty until an admin publishes one that requires it).
  // If this fails, signup still works and the /chap-thuan page asks after the first sign-in.
  const [legalRequirements, setLegalRequirements] = useState<{ version_id: string; slug: string; title: string }[]>([]);
  const [legalAccepted, setLegalAccepted] = useState(false);
  useEffect(() => { let cancelled = false; void supabase.rpc("legal_signup_requirements").then(({ data }) => { if (!cancelled && Array.isArray(data)) setLegalRequirements(data); }); return () => { cancelled = true; }; }, [supabase]);
  const merchantSignup = mode === "signup" && !returnStore && !customerOrdersNext && !customerAccountNext;
  // The terms and the privacy policy are always listed; other documents that require acceptance are added.
  const consentDocuments = [
    { slug: "dieu-khoan-dich-vu", title: "Điều khoản dịch vụ" },
    { slug: "chinh-sach-bao-mat", title: "Chính sách bảo mật" },
    ...legalRequirements.filter((item) => item.slug !== "dieu-khoan-dich-vu" && item.slug !== "chinh-sach-bao-mat"),
  ].map((item) => legalRequirements.find((required) => required.slug === item.slug) ?? item);
  const legalStatement = `Tôi đã đọc và đồng ý với ${consentDocuments.map((item) => item.title).join(" và ")}.`;

  function callbackUrl() {
    const url = new URL("/auth/callback", window.location.origin);
    if (returnStore) url.searchParams.set("store", returnStore);
    else if (invitationNext) url.searchParams.set("next", "staff-invitations");
    else if (customerOrdersNext) url.searchParams.set("next", "customer-orders");
    else if (customerAccountNext) url.searchParams.set("next", "customer-account");
    return url;
  }

  async function signInWithProvider(provider: "google" | "facebook") {
    if (inFlight.current) return;
    inFlight.current = true;
    setOauthProvider(provider);
    setErrorMessage("");
    setNotice("");
    const providerName = provider === "google" ? "Google" : "Facebook";
    let failureMessage = `Chưa kết nối được với ${providerName}. Hãy thử lại.`;
    try {
      if (await isSocialLoginEnabled(provider)) {
        const redirectTo = callbackUrl();
        redirectTo.searchParams.set("flow", provider);
        setRememberLogin(rememberLogin);
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: redirectTo.href,
            ...(provider === "google" && { queryParams: { prompt: "select_account" } }),
          },
        });
        if (!error && data.url) return;
      } else {
        failureMessage = `Đăng nhập bằng ${providerName} chưa được bật. Bạn có thể dùng email và mật khẩu.`;
      }
    } catch {
      // Show the same message for network and provider failures.
    }
    inFlight.current = false;
    setOauthProvider(null);
    setErrorMessage(failureMessage);
  }

  /** Shows the code step for this email; Supabase Auth has just sent (or re-sent) the code. */
  function askForCode(address: string, message: string) {
    setOtpEmail(address);
    setOtp("");
    setResendWait(60);
    setNotice(message);
  }

  // Sends a new sign-up code. The answer never tells whether the email has an account.
  async function resendConfirmation(address = email.trim()) {
    if (inFlight.current) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setErrorMessage("Hãy nhập email hợp lệ để yêu cầu xác minh."); return; }
    inFlight.current = true;
    setIsSubmitting(true); setErrorMessage(""); setNotice("");
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email: address, options: { emailRedirectTo: callbackUrl().href } });
      if (error && (error.status === 429 || error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit")) {
        setErrorMessage("Bạn vừa yêu cầu gửi mã. Hãy chờ khoảng một phút rồi thử lại.");
      } else if (error && (error.status === 0 || [502, 503, 504].includes(error.status ?? 0))) {
        setErrorMessage("Dịch vụ xác minh tạm thời không phản hồi. Bạn hãy thử lại sau.");
      } else askForCode(address, `Nếu tài khoản chưa được xác minh, mã gồm ${CODE_LENGTH} chữ số sẽ được gửi đến email này.`);
    } catch { setErrorMessage("Chưa gửi được yêu cầu xác minh. Vui lòng thử lại sau."); }
    finally { inFlight.current = false; setIsSubmitting(false); }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !otpEmail) return;
    setErrorMessage("");
    if (!isEmailCode(otp)) { setErrorMessage(`Hãy nhập đủ ${CODE_LENGTH} chữ số trong email.`); return; }
    inFlight.current = true;
    setIsSubmitting(true);
    try {
      const wait = await lockSeconds("email_code", otpEmail);
      if (wait > 0) { lockFor(wait); return; }
      setRememberLogin(mode === "signup" || rememberLogin);
      const { data, error } = await supabase.auth.verifyOtp({ email: otpEmail, token: otp, type: "email" });
      if (error || !data.session) {
        const locked = await logSignIn("failed", "email_code", otpEmail, error ? failureReason(error) : "other");
        if (locked > 0) { setOtp(""); lockFor(locked); return; }
        setErrorMessage(error?.status === 429 || error?.code === "over_request_rate_limit"
          ? "Bạn đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại."
          : error && (error.status === 0 || (error.status ?? 0) >= 500)
            ? "Dịch vụ xác minh tạm thời không phản hồi. Bạn hãy thử lại."
            : "Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc gửi mã mới.");
        return;
      }
      await logSignIn("success", "email_code");
      const path = await resolveLoginDestination(supabase, data.session.user.id, destination);
      if (!path) { setErrorMessage("Chưa xác định được quyền truy cập. Hãy thử lại hoặc liên hệ hỗ trợ."); return; }
      window.location.replace(path);
    } catch {
      setErrorMessage("Không thể xác minh mã. Bạn hãy kiểm tra kết nối và thử lại.");
    } finally {
      inFlight.current = false;
      setIsSubmitting(false);
    }
  }

  function leaveCodeStep() {
    if (isBusy) return;
    setOtpEmail(null);
    setOtp("");
    setErrorMessage("");
    setNotice("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const address = email.trim();
    setErrorMessage("");
    setNotice("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254 || !password) {
      setErrorMessage("Hãy nhập email hợp lệ và mật khẩu.");
      return;
    }

    inFlight.current = true;
    setIsSubmitting(true);
    try {
      let userId: string;
      if (mode === "signup") {
        const setting = await supabase.from("platform_operations_settings").select("public_signup_enabled").eq("id", true).maybeSingle();
        if (setting.data?.public_signup_enabled === false) {
          setSignupEnabled(false);
          setErrorMessage("Đăng ký tài khoản mới đang tạm dừng.");
          return;
        }
        const normalizedPhone = normalizePhone(phone);
        if (!normalizedPhone) {
          setErrorMessage(`Số điện thoại chưa đúng. ${phoneFormatHint}`);
          return;
        }
        if (password.length < minimumPasswordLength || password !== confirmation) {
          setErrorMessage("Hãy nhập mật khẩu ít nhất 8 ký tự và xác nhận đúng mật khẩu.");
          return;
        }
        const legalVersions = merchantSignup ? legalRequirements.map((item) => item.version_id) : [];
        if (merchantSignup && !legalAccepted) {
          setErrorMessage("Hãy đọc và đánh dấu đồng ý với các văn bản bên dưới trước khi tạo tài khoản.");
          return;
        }

        setRememberLogin(true);
        const { data, error } = await supabase.auth.signUp({
          email: address, password,
          options: {
            data: {
              display_name: name.trim(), phone: normalizedPhone, requested_plan: plan?.id,
              // Recorded by the database (trigger auth_user_created_legal_acceptance) for versions still in effect.
              ...(legalVersions.length ? { legal_acceptance: { version_ids: legalVersions, statement: legalStatement, client_time: new Date().toISOString() } } : {}),
            },
            emailRedirectTo: callbackUrl().href,
          },
        });
        // A verified account comes back as an error when enumeration protection is off, or as a user
        // without identities when it is on (no email is sent then). Unverified accounts get a new code.
        if (error?.code === "user_already_exists" || error?.code === "email_exists" || (!error && data.user && data.user.identities?.length === 0)) {
          setErrorMessage("Email này đã có tài khoản. Hãy đăng nhập hoặc dùng Quên mật khẩu.");
          return;
        }
        if (error) {
          setErrorMessage(
            error.code === "weak_password" ? "Mật khẩu chưa đáp ứng chính sách bảo mật."
              : error.status === 429 || error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit" ? "Hệ thống đang gửi quá nhiều email xác minh. Bạn hãy thử lại sau ít phút."
                : error.code === "email_address_invalid" ? "Địa chỉ email này không nhận được thư. Hãy kiểm tra lại email."
                  // Supabase Auth could not send the code (mail server settings); no account was created.
                  : /sending confirmation email/i.test(error.message) ? "Hệ thống chưa gửi được email xác minh nên chưa tạo tài khoản. Bạn hãy thử lại sau hoặc liên hệ hỗ trợ."
                    : "Chưa thể hoàn tất đăng ký. Bạn hãy thử lại sau.");
          return;
        }
        if (!data.session) {
          askForCode(address, `Mã xác minh gồm ${CODE_LENGTH} chữ số đã được gửi đến email của bạn.`);
          return;
        }
        userId = data.session.user.id;
      } else {
        const wait = await lockSeconds("password", address);
        if (wait > 0) { lockFor(wait); return; }
        setRememberLogin(rememberLogin);
        const { data, error } = await supabase.auth.signInWithPassword({ email: address, password });
        const locked = await logSignIn(error ? "failed" : "success", "password", error ? address : undefined, error ? failureReason(error) : undefined);
        if (error && locked > 0) { setPassword(""); lockFor(locked); return; }
        if (error?.code === "email_not_confirmed") {
          // Correct password but the email was never verified: send a fresh code and ask for it.
          inFlight.current = false;
          setIsSubmitting(false);
          await resendConfirmation(address);
          return;
        }
        if (error) {
          setErrorMessage(error.status === 429 || error.code === "over_request_rate_limit"
            ? "Có quá nhiều yêu cầu đăng nhập. Bạn hãy chờ rồi thử lại."
            : error.status === 0 || (error.status ?? 0) >= 500
              ? "Dịch vụ đăng nhập tạm thời không phản hồi. Bạn hãy thử lại."
              : "Không đăng nhập được. Hãy kiểm tra thông tin hoặc email xác minh.");
          return;
        }
        userId = data.user.id;
      }

      const path = await resolveLoginDestination(supabase, userId, destination);
      if (!path) {
        setErrorMessage("Chưa xác định được quyền truy cập. Hãy thử lại hoặc liên hệ hỗ trợ.");
        return;
      }
      window.location.replace(path);
    } catch {
      setErrorMessage("Không thể hoàn tất yêu cầu. Bạn hãy kiểm tra kết nối và thử lại.");
    } finally {
      inFlight.current = false;
      setIsSubmitting(false);
    }
  }

  function changeMode(nextMode: "signin" | "signup") {
    if (mode === nextMode || isBusy) return;
    setMode(nextMode);
    setOtpEmail(null);
    setShowPassword(false);
    setConfirmation("");
    setErrorMessage("");
    setNotice("");
  }

  function toggleTheme() {
    const dark = theme ? theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setTheme(dark ? "light" : "dark");
  }

  const signingUp = mode === "signup";
  const strength = passwordStrength(password);

  return (
    <main className="store-auth" data-theme={theme}>
      <div className="store-auth-panel store-auth-login-panel">
        <aside className="store-auth-brand-panel">
          <Link className="store-auth-brand" href="/" aria-label={`Trở về trang giới thiệu ${branding.platform_name}`}>
            {branding.logo_url
              ? <Image src={branding.logo_url} width={104} height={36} alt="" unoptimized />
              : <span className="store-auth-brand-mark"><AuthIcon name="box" /></span>}
            <span>{branding.platform_name}</span>
          </Link>
          <div className="store-auth-brand-copy">
            <p>Website bán hàng của riêng bạn.</p>
            <span>Quản lý sản phẩm, theo dõi đơn hàng và vận hành cửa hàng tại một nơi.</span>
            <AuthShowcase />
          </div>
        </aside>
        <section className="store-auth-content" data-mode={mode} aria-labelledby="store-auth-title">
          <button type="button" className="store-auth-theme" onClick={toggleTheme} aria-label="Đổi giao diện sáng hoặc tối">
            <span className="store-auth-theme-sun"><AuthIcon name="sun" /></span>
            <span className="store-auth-theme-moon"><AuthIcon name="moon" /></span>
          </button>
          <div className="store-auth-card">
            <div className="store-auth-modes" role="group" aria-label="Chọn đăng nhập hoặc đăng ký">
              <button type="button" aria-pressed={!signingUp} disabled={isBusy} onClick={() => changeMode("signin")}>Đăng nhập</button>
              <button type="button" aria-pressed={signingUp} disabled={isBusy} onClick={() => changeMode("signup")}>Đăng ký</button>
            </div>
            <h1 id="store-auth-title">{!signingUp ? "Chào mừng bạn trở lại": returnStore || customerOrdersNext || customerAccountNext ? "Tạo tài khoản mua hàng" : "Tạo tài khoản chủ cửa hàng"}</h1>
            <p className="store-auth-intro">{returnStore ? "Đăng nhập hoặc đăng ký để tiếp tục đặt hàng." : customerOrdersNext ? "Đăng nhập để xem đơn hàng của bạn." : customerAccountNext ? "Đăng nhập để xem thông tin tài khoản." : !signingUp ? "Đăng nhập để vào khu vực quản lý cửa hàng." : plan ? "Tạo tài khoản để đăng ký gói bạn đã chọn." : "Tạo tài khoản để thiết lập gian hàng."}</p>

            <form key={mode} className="store-auth-form" method="post" onSubmit={handleSubmit} aria-busy={isBusy}>
              {signingUp && <>
                <label>Họ và tên
                  <span className="store-auth-field"><AuthIcon name="person" />
                    <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required maxLength={120} placeholder="Nguyễn Văn An" />
                  </span>
                </label>
                <label>Số điện thoại
                  <span className="store-auth-field"><AuthIcon name="phone" />
                    <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" required maxLength={30} placeholder="Ví dụ 090 123 4567" />
                  </span>
                </label>
              </>}
              <label>Email
                <span className="store-auth-field"><AuthIcon name="mail" />
                  <input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="ban@cuahang.vn" />
                </span>
              </label>
              <div>
                <label htmlFor="store-auth-password">Mật khẩu</label>
                <div className="store-auth-field">
                  <AuthIcon name="lock" />
                  <input id="store-auth-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={signingUp ? "new-password" : "current-password"} required minLength={signingUp ? minimumPasswordLength : undefined} placeholder={signingUp ? "Ít nhất 8 ký tự" : "Nhập mật khẩu"} aria-describedby={signingUp && strength ? "store-auth-strength" : undefined} />
                  <button className="store-auth-eye" type="button" onClick={() => setShowPassword(!showPassword)} aria-controls={signingUp ? "store-auth-password store-auth-confirmation" : "store-auth-password"} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                    <AuthIcon name={showPassword ? "eye-off" : "eye"} />
                  </button>
                </div>
                {signingUp && <>
                  <div className="store-auth-meter" data-strength={strength} aria-hidden="true">
                    {[1, 2, 3, 4].map((bar) => <span key={bar} data-filled={bar <= strength} />)}
                  </div>
                  {strength > 0 && <small id="store-auth-strength">Độ mạnh mật khẩu · {["Rất yếu", "Yếu", "Khá", "Mạnh"][strength - 1]}</small>}
                </>}
              </div>
              {!signingUp && (
                <div className="store-auth-login-options">
                  <label className="store-auth-consent">
                    <input type="checkbox" checked={rememberLogin} onChange={(event) => setRememberLoginChecked(event.target.checked)} disabled={isBusy} />
                    <span>Ghi nhớ đăng nhập<small>Bỏ chọn nếu dùng máy chung</small></span>
                  </label>
                  <Link className="store-auth-text-button store-auth-resend" href="/forgot-password">Quên mật khẩu?</Link>
                </div>
              )}
              {signingUp && <label>Xác nhận mật khẩu
                <span className="store-auth-field"><AuthIcon name="shield" />
                  <input id="store-auth-confirmation" type={showPassword ? "text" : "password"} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" required minLength={8} placeholder="Nhập lại mật khẩu" />
                </span>
              </label>}
              {merchantSignup && (
                <label className="store-auth-consent">
                  <input type="checkbox" checked={legalAccepted} onChange={(event) => setLegalAccepted(event.target.checked)} required />
                  <span>Tôi đã đọc và đồng ý với {consentDocuments.map((item, index) => <span key={item.slug}>{index > 0 && " và "}<Link href={`/phap-ly/${item.slug}`} target="_blank">{item.title}</Link></span>)}.</span>
                </label>
              )}
              {signingUp && signupEnabled === false && <p className="store-auth-message" role="status">Đăng ký tài khoản mới đang tạm dừng.</p>}
              {/* While the code modal is open, its messages are shown inside it. */}
              {!otpEmail && errorMessage && <p className="store-auth-message" role="alert">{errorMessage}</p>}
              {!otpEmail && notice && <p className="store-auth-message" role="status">{notice}</p>}
              <button className="store-auth-submit" type="submit" disabled={isBusy || (signingUp && signupEnabled === false)}>
                {isSubmitting && <span className="store-auth-spinner" aria-hidden="true" />}
                {isSubmitting ? "Đang xử lý…" : signingUp ? "Tạo tài khoản" : "Đăng nhập"}
              </button>
              {signingUp && !merchantSignup && <p className="store-auth-legal">Xem <Link href="/phap-ly/chinh-sach-bao-mat" target="_blank">Chính sách bảo mật</Link> để biết cách dữ liệu của bạn được xử lý.</p>}
            </form>
            {!signingUp && <>
              <div className="store-auth-oauth-divider">Hoặc đăng nhập với</div>
              <div className="store-auth-social">
                {(["google", "facebook"] as const).map((provider) => (
                  <button key={provider} type="button" disabled={isBusy} onClick={() => void signInWithProvider(provider)}>
                    <span className={`store-auth-social-mark store-auth-social-${provider}`} aria-hidden="true">{provider === "google" ? <GoogleLogo /> : "f"}</span>
                    {oauthProvider === provider ? "Đang chuyển hướng…" : provider === "google" ? "Google" : "Facebook"}
                  </button>
                ))}
              </div>
            </>}
            <p className="store-auth-footer">
              {signingUp ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
              <button type="button" className="store-auth-text-button" disabled={isBusy} onClick={() => changeMode(signingUp ? "signin" : "signup")}>{signingUp ? "Đăng nhập" : "Tạo tài khoản"}</button>
            </p>
            <Link className="store-auth-back" href="/">← Về trang giới thiệu</Link>
            {lock && <LockDialog key={lock.id} seconds={lock.seconds} message={lockedMessage} onDone={() => setLock(null)} />}
            {otpEmail && <OtpDialog email={otpEmail} code={otp} onCodeChange={setOtp} busy={isBusy} submitting={isSubmitting} errorMessage={errorMessage} notice={notice} resendWait={resendWait} onSubmit={verifyCode} onResend={() => void resendConfirmation(otpEmail)} onClose={leaveCodeStep} />}
          </div>
        </section>
      </div>
    </main>
  );
}
