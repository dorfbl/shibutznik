// One owner for the browser history and the phone's Back button.
//
// Sheets: every open sheet registers here. All open sheets share ONE history
// entry (pushed when the first opens), so:
//   - Back closes only the topmost sheet; if others remain open the entry is
//     re-armed for the next Back.
//   - A sheet closed from code (save, cancel, a confirm answering) never
//     touches history while another sheet is still open. When the LAST one
//     closes, its entry is taken back with history.back(), and that one
//     resulting popstate is recognised and ignored — it can't close a parent
//     or a sheet that opened meanwhile (the old per-sheet listeners did).
//   - History writes requested while that back() is in flight wait for it,
//     so the order of entries is always deterministic.
// Tabs: Shell pushes an entry per tab change and gets Back events that no
// sheet consumed, so Back walks through previously visited tabs.
// Keyboard: Escape closes the topmost sheet; Tab is kept inside it.

const stack = []; // [{ id, close: () => void, node: () => HTMLElement|null, opener }]
let armed = false; // our sheet entry is the current history entry
let skipping = 0; // popstates we caused ourselves (history.back)
let skipTimer = null;
const deferred = [];
let tabHandler = null;
let pendingTab = null; // a tab change made while a sheet was open

function flushDeferred() {
  while (deferred.length && !skipping) deferred.shift()();
}
function whenSettled(fn) {
  if (skipping) deferred.push(fn); else fn();
}
function arm() {
  whenSettled(() => {
    if (armed || !stack.length) return;
    history.pushState({ ...(history.state || {}), sheet: true }, "");
    armed = true;
  });
}
function takeBack() {
  armed = false;
  skipping += 1;
  history.back();
  // If the browser never reports the pop (rare), don't block history forever.
  clearTimeout(skipTimer);
  skipTimer = setTimeout(() => { if (skipping) { skipping = 0; flushDeferred(); } }, 1500);
}

function onPopState(event) {
  if (skipping) {
    skipping -= 1;
    if (!skipping) clearTimeout(skipTimer);
    flushDeferred();
    if (stack.length) arm();
    return;
  }
  if (stack.length) {
    // The user pressed Back with sheets open: close the topmost only.
    armed = false;
    const top = stack[stack.length - 1];
    top.close();
    // Its unregister runs on the next render; re-arm for any that remain.
    setTimeout(() => { if (stack.length) arm(); }, 0);
    return;
  }
  tabHandler?.(event.state);
}

function focusables(root) {
  return [...root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length);
}
function onKeyDown(event) {
  const top = stack[stack.length - 1];
  if (!top) return;
  const node = top.node();
  if (event.key === "Escape") {
    event.preventDefault();
    top.close();
  } else if (event.key === "Tab" && node) {
    const items = focusables(node);
    if (!items.length) { event.preventDefault(); node.focus(); return; }
    const first = items[0]; const last = items[items.length - 1];
    if (!node.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
}

// Background (the app and every sheet but the top) is inert while sheets are open.
function syncInert() {
  const app = document.querySelector(".app");
  if (app) app.inert = stack.length > 0;
  document.body.style.overflow = stack.length ? "hidden" : "";
  stack.forEach((entry, i) => {
    const node = entry.node();
    if (node) node.inert = i !== stack.length - 1;
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", onPopState);
  window.addEventListener("keydown", onKeyDown);
}

let seq = 0;
/** A sheet opened. Returns an unregister function. */
export function openSheet({ close, node }) {
  const entry = { id: ++seq, close: () => close(), node, opener: document.activeElement };
  stack.push(entry);
  arm();
  // Next frame: the sheet is in the DOM.
  requestAnimationFrame(() => {
    syncInert();
    const el = node();
    if (el && !el.contains(document.activeElement)) (el.querySelector("[data-autofocus]") || el).focus({ preventScroll: true });
  });
  return () => {
    const i = stack.indexOf(entry);
    if (i === -1) return;
    stack.splice(i, 1);
    syncInert();
    if (!stack.length) {
      if (armed) takeBack();
      if (pendingTab) { const tab = pendingTab; pendingTab = null; whenSettled(() => history.pushState({ tab }, "")); }
    }
    const opener = entry.opener;
    const top = stack[stack.length - 1];
    requestAnimationFrame(() => {
      if (top) { const el = top.node(); if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); }
      else if (opener && document.contains(opener) && !opener.closest("[inert]")) opener.focus({ preventScroll: true });
    });
  };
}

export const sheetsOpen = () => stack.length;

/** Shell: Back with no sheet open → previous tab. */
export function onTabBack(handler) { tabHandler = handler; return () => { if (tabHandler === handler) tabHandler = null; }; }
/** Shell: record a tab change (after any pending history.back). */
export function pushTab(tab) {
  // From inside a sheet (e.g. an inbox shortcut): record it once the sheet's
  // own entry has been taken back, so the new tab sits where Back expects it.
  if (stack.length || armed) { pendingTab = tab; return; }
  whenSettled(() => history.pushState({ tab }, ""));
}
export function replaceTab(tab) {
  whenSettled(() => history.replaceState({ ...(history.state || {}), tab }, ""));
}
