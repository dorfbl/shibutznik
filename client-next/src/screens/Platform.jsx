import React, { useEffect, useState } from "react";
import { Building2, Copy, Plus, UserCog } from "lucide-react";
import { api, post } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Btn, Field, Reveal, Sheet, burst } from "../ui/kit.jsx";
import { displayDate } from "../lib/format.js";

export function PlatformScreen() {
  const { run, toast } = useApp();
  const [orgs, setOrgs] = useState(null);
  const [creating, setCreating] = useState(false);
  const [adminFor, setAdminFor] = useState(null);
  const load = () => api("/api/platform/organizations").then((r) => setOrgs(r.organizations)).catch((e) => toast(e.message, "error"));
  useEffect(() => { load(); }, []);
  return (
    <div className="screen">
      <Reveal className="slab row between">
        <div><div className="kicker"><Building2 size={13} /> פלטפורמה</div><div className="title md">מועדונים</div></div>
        <button className="btn primary sm" onClick={() => setCreating(true)}><Plus size={16} /> מועדון</button>
      </Reveal>
      {(orgs || []).map((o, i) => (
        <Reveal key={o.id} i={i} className="slab">
          <div className="row between">
            <div><div className="title sm">{o.name}</div><small className="muted">{o.player_count} שחקנים · נוצר {displayDate(o.created_at)}</small></div>
            <button className="chip volt" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/next/?code=${o.join_code}`); toast("קישור ההזמנה הועתק"); }}><Copy size={13} /> {o.join_code}</button>
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            {o.admins.map((a) => <span key={a.id} className="chip">{a.full_name}</span>)}
            <button className="btn ghost xs" onClick={() => setAdminFor(o)}><UserCog size={14} /> מנהל</button>
          </div>
        </Reveal>
      ))}
      <CreateOrg open={creating} onClose={() => setCreating(false)} onDone={load} />
      <AssignAdmin org={adminFor} onClose={() => setAdminFor(null)} onDone={load} />
    </div>
  );
}

function CreateOrg({ open, onClose, onDone }) {
  const { run } = useApp();
  const [name, setName] = useState("");
  return (
    <Sheet open={open} onClose={onClose} kicker="מועדון חדש" title="פתיחת מועדון">
      <div className="stack lg">
        <Field label="שם המועדון" value={name} onChange={setName} />
        <Btn className="primary block" disabled={!name.trim()} onClick={async () => {
          const r = await run(() => post("/api/platform/organizations", { name }), { reload: false, reloadAdmin: false, ok: "המועדון נפתח" });
          if (r) { burst(); setName(""); onDone(); onClose(); }
        }}>יצירה</Btn>
      </div>
    </Sheet>
  );
}

function AssignAdmin({ org, onClose, onDone }) {
  const { run } = useApp();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  return (
    <Sheet open={Boolean(org)} onClose={onClose} kicker={org?.name} title="מינוי מנהל">
      <div className="stack lg">
        <Field label="טלפון" inputMode="tel" value={phone} onChange={setPhone} />
        <Field label="שם מלא (למשתמש חדש)" value={name} onChange={setName} />
        <p className="muted small" style={{ margin: 0 }}>משתמש חדש מקבל סיסמה זמנית 123456.</p>
        <Btn className="primary block" disabled={!phone.trim()} onClick={async () => {
          const r = await run(() => post(`/api/platform/organizations/${org.id}/admins`, { phone, fullName: name }), { reload: false, reloadAdmin: false, ok: "המנהל מונה" });
          if (r) { onDone(); onClose(); setPhone(""); setName(""); }
        }}>מינוי</Btn>
      </div>
    </Sheet>
  );
}
