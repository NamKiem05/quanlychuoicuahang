import CareNoteButton from "../../store-health/care-note";
import { createClient } from "@/lib/supabase/server";
import { careOutcomes, dayLabel, vietnamToday, type CareOutcome } from "@/lib/store-care";

type Note = { id: string; outcome: CareOutcome; note: string; next_contact_on: string | null; created_at: string; author: string | null };

/** Care notes of one store, newest first (the page has checked stores.view; the function checks it again). */
export default async function StoreCare({ store, canNote }: { store: { id: string; name: string; phone: string | null }; canNote: boolean }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("platform_store_care_history", { p_store: store.id, p_limit: 20 });
  const notes = (data ?? []) as Note[];
  return <section className="ui-card"><div className="ui-card-head"><div><h2>Chăm sóc cửa hàng</h2><p>Ghi chú nội bộ, chủ quán không thấy</p></div>
    {canNote && !error && <CareNoteButton store={store} back={`/admin/stores/${store.id}`} today={vietnamToday(new Date())} />}</div>
    {error ? <p className="ui-note">{error.code === "PGRST202" ? "Cần chạy migration 202701010007_store_care.sql." : "Không tải được ghi chú."}</p>
      : notes.length ? <ul className="al-rows">{notes.map((note) => <li key={note.id}><div>
        <b>{careOutcomes[note.outcome]}</b><p className="al-text">{note.note}</p>
        <small>{note.author || "Quản trị viên"}, {dayLabel(note.created_at)}{note.next_contact_on && `. Hẹn gọi lại ${dayLabel(note.next_contact_on)}`}</small>
      </div></li>)}</ul>
        : <p className="ui-note">Chưa có ghi chú nào.</p>}
  </section>;
}
