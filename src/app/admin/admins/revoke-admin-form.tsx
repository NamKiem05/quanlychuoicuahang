import ConfirmSubmit from "@/components/ui/confirm-submit";
import { revokePlatformAdmin } from "./actions";

/** Takes away full platform access, after asking. className: the look where it stands (row menu or page head). */
export default function RevokeAdminForm({ userId, email, className = "ui-btn ui-btn-danger-quiet" }: { userId: string; email: string; className?: string }) {
  return (
    <form action={revokePlatformAdmin}>
      <input type="hidden" name="user_id" value={userId} />
      <ConfirmSubmit className={className} danger message={`Thu hồi quyền quản trị nền tảng? ${email} sẽ không còn truy cập được khu vực quản trị.`}>Thu hồi quyền</ConfirmSubmit>
    </form>
  );
}
