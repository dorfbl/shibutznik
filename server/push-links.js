// Where tapping a push opens (release preparation 2026-12-08): always the
// new app under /next/, on the screen the notice is about. `go` names a tab
// (or the inbox); the app falls back to home when it no longer applies —
// a deleted round, a staff screen for a player. Admin messages and anything
// unknown open the inbox, where the notice itself is shown. See
// client/public/sw.js and LAUNCH_GO in client-next/src/main.jsx.
export const PUSH_DESTINATION = {
  promotion: "home", demotion: "home", postponed: "home", reconfirm_deadline: "home", payment_request: "home",
  round_deleted: "home", subscription_open: "home", subscription_lapsed: "home",
  lineup_change: "squad", late_cancel: "admin", reconfirm_declined: "admin"
};
export const pushUrl = (kind) => `/next/?go=${PUSH_DESTINATION[kind] || "inbox"}`;
