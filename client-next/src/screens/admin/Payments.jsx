import React from "react";
import { Check, Crown, Gift, Send, Sparkles, Undo2, Wallet } from "lucide-react";
import { patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Sheet } from "../../ui/kit.jsx";
import { REG_LABEL } from "../../lib/rules.js";
import { monthLabel, shekel } from "../../lib/format.js";
import { PaymentLinkButton } from "./Admin.jsx";

const ACTIVE = ["attending", "payment_pending", "standby"];

// Everything about money on this round in one place: who paid, how (cash,
// credit, subscription), who still owes, and cancellations waiting for a
// money decision. Payment is shown next to — never instead of — the
// registration status (seat / standby), which it doesn't depend on.
export function PaymentsSheet({ open, onClose }) {
  const { admin, run, confirm, data } = useApp();
  const bundle = admin?.activeMatch;
  if (!bundle) return <Sheet open={open} onClose={onClose} title="אין מחזור" />;
  const money = data.user.role === "admin";
  const m = bundle.match;
  const regs = bundle.registrations;
  const active = regs.filter((r) => ACTIVE.includes(r.status));
  const owes = active.filter((r) => !r.is_monthly_member && !r.payment_confirmed && r.status === "payment_pending");
  const waitingUnpaid = active.filter((r) => !r.is_monthly_member && !r.payment_confirmed && r.status === "standby");
  // Money actually received (025). A seat covered by the subscription is never "paid".
  const cash = active.filter((r) => r.payment_confirmed && r.paid_cash && !r.paid_with_credit);
  const credit = active.filter((r) => !r.is_monthly_member && r.payment_confirmed && r.paid_with_credit);
  const members = active.filter((r) => r.is_monthly_member);
  const review = regs.filter((r) => r.status === "cancelled" && !r.cancellation_review);
  const sub = admin.subscription?.status === "open" ? admin.subscription : null;
  const credits = (id) => Number((admin.players || []).find((p) => p.id === id)?.credits || 0);

  async function reverse(r) {
    const viaCredit = r.paid_with_credit;
    const ok = await confirm({
      kicker: "ביטול תשלום", title: `לבטל את התשלום של ${r.player_name}?`, danger: true, swipe: true, confirmLabel: "החליקו לביטול התשלום",
      text: [
        viaCredit ? `הזיכוי יחזור לחשבון של ${r.player_name} (יתרה אחרי: ${credits(r.player_id) + 1}).` : `${shekel(m.one_time_price)} יסומנו כלא שולמו. כסף לא מוחזר דרך האפליקציה.`,
        r.status === "standby" ? "הוא נשאר בהמתנה." : "המקום והקבוצה שלו נשמרים; הוא יחזור ל״ממתין לתשלום״ ויראה שוב בקשת תשלום.",
        "הפעולה נרשמת ביומן."
      ].join("\n")
    });
    if (ok) run(() => patch(`/api/admin/registrations/${r.id}`, { payment_confirmed: false, reverse: true }), { ok: viaCredit ? "התשלום בוטל · הזיכוי הוחזר" : "התשלום בוטל", reload: false });
  }

  const Row = ({ r, tag, children }) => (
    <div className="li" style={{ flexWrap: "wrap", minHeight: 56 }}>
      <Avatar src={r.player_avatar_url} name={r.player_name} size="sm" />
      <span className="grow"><b>{r.player_name}</b><small>{tag} · {REG_LABEL[r.status]}</small></span>
      {children}
    </div>
  );
  const Group = ({ title, list, tone, icon, children, empty }) => (
    <div className="slab flat tight">
      <div className="row between"><b style={tone ? { color: `var(--${tone})` } : undefined}>{icon} {title}</b><span className="chip">{list.length}</span></div>
      <div className="list" style={{ marginTop: 6 }}>{list.length ? children : <span className="muted small">{empty}</span>}</div>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} full kicker={`${m.title} · ${shekel(m.one_time_price)} למחזור`} title="תשלומים">
      <div className="stack lg">
        <div className="kpis">
          <div className="kpi"><b style={{ color: "var(--gold)" }}>{owes.length}</b><small>לא שילמו</small></div>
          <div className="kpi good"><b>{cash.length + credit.length}</b><small>שילמו</small></div>
          <div className="kpi"><b style={{ color: "var(--volt)" }}>{members.length}</b><small>מנויים</small></div>
        </div>
        {!money && <div className="chip" style={{ height: "auto", whiteSpace: "normal", padding: "8px 12px" }}>אישור וביטול תשלומים שמורים למנהל הראשי</div>}

        {money && owes.length > 0 && (
          <Btn className="block" id="remind-unpaid" onClick={async () => {
            const ok = await confirm({
              kicker: "תזכורת תשלום", title: `לשלוח תזכורת ל־${owes.length} שלא שילמו?`, swipe: false, confirmLabel: "שליחה", cancelLabel: "לא עכשיו",
              text: `${owes.map((r) => r.player_name).join(", ")}\nרק מי שעדיין חייב על המחזור הזה מקבל (מי ששילם או ביטל — לא).`
            });
            if (ok) run(() => post("/api/admin/notifications/send", {
              audienceType: "unpaid_round", audienceParams: { matchId: m.id }, audienceLabel: "לא שילמו על המחזור",
              title: "תזכורת תשלום", body: `תזכורת ידידותית: ${shekel(m.one_time_price)} על ${m.title}. הקישור לתשלום מחכה בעמוד הראשי 🙏`
            }), { ok: `נשלחה תזכורת ל־${owes.length}`, reload: false });
          }}><Send size={15} /> תזכורת לכל מי שלא שילם</Btn>
        )}
        <Group title="לא שילמו" tone="gold" icon={<Wallet size={14} />} list={owes} empty="אין חובות על המחזור 👌">
          {owes.map((r) => (
            <Row key={r.id} r={r} tag={`${shekel(m.one_time_price)}${r.payment_link_sent_at ? " · בקשת תשלום פתוחה" : ""}`}>
              {money && <Btn className="primary sm" onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { payment_confirmed: true }), { ok: `התשלום של ${r.player_name} אושר`, reload: false })}><Check size={15} /> שולם</Btn>}
              <PaymentLinkButton registrationId={r.id} name={r.player_name} />
            </Row>
          ))}
        </Group>

        <Group title="ממתינים לאישור ביטול" tone="flare" icon={<Gift size={14} />} list={review} empty="אין ביטולים שמחכים להחלטה">
          {review.map((r) => (
            <Row key={r.id} r={r} tag={r.is_monthly_member ? "מנוי" : r.paid_with_credit && r.payment_confirmed ? "שילם בזיכוי" : r.payment_confirmed ? `שילם ${shekel(m.one_time_price)}` : r.payment_link_sent_at ? "ממתין לאישור תשלום" : "לא שילם"}>
              {money && <Btn className="sm" onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { cancellation_review: "אושר זיכוי", credited: true }), { ok: "ניתן זיכוי", reload: false })}><Gift size={15} /> זיכוי</Btn>}
              {money && <Btn className="ghost sm" onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { cancellation_review: "טופל ללא זיכוי" }), { ok: "סומן כמטופל", reload: false })}>בלי זיכוי</Btn>}
            </Row>
          ))}
        </Group>

        <Group title="שילמו" tone="volt" icon={<Check size={14} />} list={cash} empty="עוד אף אחד">
          {cash.map((r) => (
            <Row key={r.id} r={r} tag={`שילם ${shekel(m.one_time_price)}`}>
              {money && <Btn className="ghost sm" aria-label={`ביטול התשלום של ${r.player_name}`} onClick={() => reverse(r)}><Undo2 size={14} /> ביטול</Btn>}
            </Row>
          ))}
        </Group>

        <Group title="שילמו בזיכוי" tone="gold" icon={<Sparkles size={14} />} list={credit} empty="אף אחד לא השתמש בזיכוי">
          {credit.map((r) => (
            <Row key={r.id} r={r} tag="זיכוי אחד">
              {money && <Btn className="ghost sm" aria-label={`ביטול התשלום של ${r.player_name}`} onClick={() => reverse(r)}><Undo2 size={14} /> ביטול</Btn>}
            </Row>
          ))}
        </Group>

        <Group title="מכוסים במנוי" icon={<Crown size={14} />} list={members} empty="אין מנויים במחזור">
          {members.map((r) => <Row key={r.id} r={r} tag="מנוי" />)}
        </Group>

        {waitingUnpaid.length > 0 && (
          <p className="muted small" style={{ margin: 0 }}>{waitingUnpaid.length} בהמתנה עוד לא שילמו — הם יתבקשו לשלם רק כשיקבלו מקום.</p>
        )}

        {sub && (
          <div className="slab flat tight">
            <div className="row between"><b><Crown size={14} /> מנוי {monthLabel(sub.year, sub.month)}</b>{sub.overdue && <span className="chip flare">המועד עבר</span>}</div>
            <div className="muted small" style={{ marginTop: 4 }}>
              {sub.counts.paid} שילמו · {sub.counts.pending} ממתינים{sub.counts.overdue ? ` · ${sub.counts.overdue} באיחור` : ""}{sub.counts.not_signed ? ` · ${sub.counts.not_signed} מנויים עוד לא נרשמו` : ""}
            </div>
            <div className="muted small">לטיפול: מועדון ← מנוי</div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
