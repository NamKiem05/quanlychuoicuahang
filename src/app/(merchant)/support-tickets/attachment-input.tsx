"use client";
import { maxTicketAttachmentBytes } from "./limits";

/** File field that refuses a file over 4 MB in the browser, so the form is not sent and rejected by the host. */
export default function AttachmentInput() {
  return <input className="ui-input" type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" required
    onChange={(event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.setCustomValidity(file && file.size > maxTicketAttachmentBytes ? "Tệp quá lớn. Hãy chọn tệp tối đa 4 MB." : "");
      input.reportValidity();
    }} />;
}
