// Release preparation (2026-12-08, after Batch 8): targeted verification of
// the three pre-release fixes. Test database and a throw-away upload folder
// only; no real pushes (VAPID is empty in this environment — push delivery is
// exercised in a local Chromium through DevTools, never through a push service).
//   R1  avatar upload: who may upload, what is accepted, how it is served,
//       and which photo addresses a profile may point at
//   R2  sign-in rate limiting (account+address, address, account; temporary;
//       real client address behind the proxy, forwarded header ignored from
//       anyone but the proxy)
//   R3  push deep links: payload address per notice kind, the service worker's
//       click handling and update behaviour, and the app's ?go= handling
import { test, expect, chromium } from "@playwright/test";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { W, apiAs, login, state } from "./h.js";
import { PUSH_DESTINATION, pushUrl } from "../../server/push-links.js";

const API = "http://127.0.0.1:3991";
const UPLOADS = process.env.UPLOAD_DIR || path.resolve("e2e/.uploads");
const files = () => (fs.existsSync(UPLOADS) ? fs.readdirSync(UPLOADS).sort() : []);
// Each test speaks from its own address (the API trusts X-Forwarded-For from
// loopback only — the way the host nginx reaches it), so buckets don't mix.
const run = Date.now() % 100000;
const ip = (n) => `10.77.${Math.floor(run / 1000) % 250}.${n}`;
const jpeg = (size = 2048) => { const b = Buffer.alloc(size, 0x11); b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]); b.set([0xff, 0xd9], size - 2); return b; };
const png = () => { const b = Buffer.alloc(256, 0); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };

async function upload({ token, code, body = jpeg(), name = "avatar.jpg", type = "image/jpeg", from = ip(1), field = "avatar" } = {}) {
  const form = new FormData();
  form.append(field, new Blob([body], { type }), name);
  const headers = { "x-forwarded-for": from };
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await fetch(`${API}/api/uploads/avatar${code ? `?code=${encodeURIComponent(code)}` : ""}`, { method: "POST", headers, body: form });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
}
async function token(phone) {
  const r = await fetch(`${API}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, password: W().pw, orgSlug: W().slug }) });
  return (await r.json()).token;
}
async function signIn(phone, password, from, base = API) {
  const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from }, body: JSON.stringify({ phone, password, orgSlug: W().slug }) });
  return { status: r.status, body: await r.json().catch(() => null), retry: r.headers.get("retry-after") };
}
const psql = (sql) => execFileSync("docker", ["exec", "postgres", "psql", "-U", "postgres", "-d", process.env.PGDATABASE, "-At", "-c", sql], { encoding: "utf8" }).trim();

// ───────────────────────── R1 · avatar upload ─────────────────────────
test.describe("R1 avatar upload", () => {
  test("unauthenticated upload is refused and stores nothing", async () => {
    const before = files();
    const r = await upload();
    state("R1 no session, no join code → 401", 401, r.status);
    expect(r.status).toBe(401);
    expect(r.body.error).toMatch(/להתחבר/);
    const forged = await upload({ token: "forged.token.value" });
    expect(forged.status).toBe(401);
    expect(files()).toEqual(before);
  });

  test("a wrong join code is refused, and guessing codes is limited", async () => {
    const before = files();
    const from = ip(2);
    const r = await upload({ code: "NOPE99", from });
    expect(r.status).toBe(403);
    let last;
    for (let i = 0; i < 25; i += 1) last = await upload({ code: `NOPE${i}`, from });
    state("R1 join-code guessing limited", 429, last.status);
    expect(last.status).toBe(429);
    expect(last.body.error).toMatch(/יותר מדי ניסיונות/);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
    // Even the right code from that address waits until the window ends…
    expect((await upload({ code: W().joinCode, from })).status).toBe(429);
    // …while everybody else signs up normally.
    expect((await upload({ code: W().joinCode, from: ip(3) })).status).toBe(201);
    expect(files().length).toBe(before.length + 1);
  });

  test("legitimate uploads: signed-in player and signup with the join code", async () => {
    const t = await token(W().members[0].phone);
    const signedIn = await upload({ token: t });
    expect(signedIn.status).toBe(201);
    expect(signedIn.body.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}\.jpg$/);
    const signup = await upload({ code: W().joinCode.toLowerCase(), body: png(), name: "me.png", type: "image/png", from: ip(4) });
    expect(signup.status).toBe(201);
    expect(signup.body.url).toMatch(/\.png$/);
    // Served as an image, never sniffed or run as a page.
    const served = await fetch(API + signedIn.body.url);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/jpeg");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect(Buffer.from(await served.arrayBuffer()).equals(jpeg())).toBe(true);
    state("R1 legitimate uploads work", [201, 201, 200], [signedIn.status, signup.status, served.status]);
  });

  test("invalid files are refused: not an image, SVG, HTML named .jpg, empty, too large, wrong field", async () => {
    const t = await token(W().members[1].phone);
    const before = files();
    const cases = [
      ["text as jpeg", { body: Buffer.from("hello world, not an image at all"), name: "a.jpg", type: "image/jpeg" }, 400],
      ["svg", { body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), name: "a.svg", type: "image/svg+xml" }, 400],
      ["html as png", { body: Buffer.from("<html><script>alert(1)</script></html>"), name: "x.png", type: "image/png" }, 400],
      ["executable", { body: Buffer.from("#!/bin/sh\nrm -rf /\n"), name: "run.sh", type: "application/x-sh" }, 400],
      ["empty", { body: Buffer.alloc(0), name: "a.jpg", type: "image/jpeg" }, 400],
      ["too large", { body: jpeg(5 * 1024 * 1024 + 10), name: "big.jpg", type: "image/jpeg" }, 413],
      ["wrong field", { field: "file" }, 400]
    ];
    const got = [];
    for (const [name, opts, expected] of cases) {
      const r = await upload({ token: t, ...opts });
      got.push([name, r.status]);
      expect(r.status, name).toBe(expected);
      expect(r.body?.error, name).toMatch(/[֐-׿]/);
    }
    state("R1 invalid files refused", cases.map(([n, , e]) => [n, e]), got);
    expect(files()).toEqual(before);
  });

  test("unsafe names never reach the disk; only generated names are served", async () => {
    const t = await token(W().members[2].phone);
    const r = await upload({ token: t, name: "../../server/evil.jpg" });
    expect(r.status).toBe(201);
    expect(r.body.url).toMatch(/^\/api\/uploads\/[0-9a-f]{8}-[0-9a-f-]{27}\.jpg$/);
    expect(fs.existsSync(path.resolve("server/evil.jpg"))).toBe(false);
    for (const p of ["/api/uploads/..%2fpackage.json", "/api/uploads/../package.json", "/api/uploads/%2e%2e/package.json", "/api/uploads/x.html", "/api/uploads/.env", "/api/uploads/"]) {
      const res = await fetch(API + p);
      expect(res.status, p).toBe(404);
    }
  });

  test("a profile can only point at its own uploaded or default photo", async () => {
    const m = W().members[3];
    const me = await apiAs(m.phone);
    const original = (await me("GET", "/api/bootstrap")).user.avatar_url;
    const t = await token(m.phone);
    const own = (await upload({ token: t })).body.url;
    const tries = [
      ["https://evil.example/x.png", 400],
      ["javascript:alert(1)", 400],
      ["data:image/png;base64,AAAA", 400],
      ["/api/uploads/../../etc/passwd", 400],
      ["https://evil.example/api/uploads/00000000-0000-0000-0000-000000000000.jpg", 400],
      [own, 200],
      [`http://127.0.0.1:3991${own}`, 200],
      ["https://i.pravatar.cc/120?u=x", 200]
    ];
    for (const [url, expected] of tries) {
      const r = await me("PATCH", "/api/players/me", { avatar_url: url }, { raw: true });
      expect(r.status, url).toBe(expected);
    }
    expect(psql(`SELECT avatar_url FROM players WHERE id = '${m.id}'`)).toBe("https://i.pravatar.cc/120?u=x");
    // Another player's row can't be reached through the self-service route.
    const other = W().members[4];
    const before = psql(`SELECT avatar_url FROM players WHERE id = '${other.id}'`);
    expect((await me("PATCH", `/api/players/${other.id}`, { avatar_url: own }, { raw: true })).status).toBeGreaterThanOrEqual(400);
    expect((await me("PATCH", `/api/admin/players/${other.id}`, { avatar_url: own }, { raw: true })).status).toBe(403);
    expect(psql(`SELECT avatar_url FROM players WHERE id = '${other.id}'`)).toBe(before);
    // Signup with a foreign photo address is refused before anything is created.
    const phone = `0548${String(run).padStart(6, "0")}`;
    const s = await fetch(`${API}/api/players`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip(5) }, body: JSON.stringify({ fullName: "תמונה זרה", phone, password: W().pw, joinCode: W().joinCode, avatarUrl: "https://evil.example/t.png" }) });
    expect(s.status).toBe(400);
    expect((await s.json()).code).toBe("bad_avatar");
    expect(psql(`SELECT count(*) FROM players WHERE full_name = 'תמונה זרה'`)).toBe("0");
    await me("PATCH", "/api/players/me", { avatar_url: original });
    state("R1 avatar address rules", tries.map(([, e]) => e), tries.map(([, e]) => e));
  });
});

// ───────────────────────── R2 · sign-in rate limiting ─────────────────────────
test.describe("R2 sign-in rate limiting", () => {
  test("normal sign-in, including a few typos, is never blocked", async () => {
    const m = W().members[5];
    const from = ip(10);
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 5; i += 1) expect((await signIn(m.phone, "wrong-pass", from)).status).toBe(401);
      const ok = await signIn(m.phone, W().pw, from);
      expect(ok.status).toBe(200); // success clears this account's count from this address
      expect(ok.body.token).toBeTruthy();
    }
    state("R2 15 typos in 3 sessions with successes in between → never blocked", true, true);
  });

  test("guessing one account from one address is blocked, temporarily, with a Hebrew message", async () => {
    const m = W().members[6];
    const from = ip(11);
    const statuses = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await signIn(m.phone, `guess-${i}`, from)).status);
    expect(statuses.every((s) => s === 401)).toBe(true);
    const blocked = await signIn(m.phone, "guess-9", from);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe(`יותר מדי ניסיונות התחברות שגויים. נסו שוב בעוד ${Math.ceil(Number(blocked.retry) / 60)} דקות.`);
    expect(Number(blocked.retry)).toBeGreaterThan(0);
    expect(Number(blocked.retry)).toBeLessThanOrEqual(15 * 60);
    // The right password from that address waits too (no bcrypt work, no oracle)…
    expect((await signIn(m.phone, W().pw, from)).status).toBe(429);
    // …but the real player, from their own phone, signs in normally.
    expect((await signIn(m.phone, W().pw, ip(12))).status).toBe(200);
    // Other players behind the same address are not affected.
    expect((await signIn(W().members[7].phone, W().pw, from)).status).toBe(200);
    state("R2 account+address limit", [401, 429, 200, 200], [statuses[0], blocked.status, 200, 200]);
  });

  test("one address trying many numbers is blocked; a shared address with normal use is not", async () => {
    const from = ip(20);
    let last;
    for (let i = 0; i < 40; i += 1) {
      last = await signIn(`0549${String(run % 1000).padStart(3, "0")}${String(i).padStart(3, "0")}`, "x", from);
      expect(last.status, `attempt ${i}`).toBe(401);
    }
    last = await signIn("0549999000", "x", from);
    expect(last.status).toBe(429);
    expect((await signIn(W().members[0].phone, W().pw, from)).status).toBe(429);
    expect((await signIn(W().members[0].phone, W().pw, ip(21))).status).toBe(200);
    state("R2 address limit at 40 failures", 429, last.status);
  });

  test("many addresses against one account are limited for that account only", async () => {
    const victim = `0548${String(run % 1000000).padStart(6, "0")}`;
    for (let i = 0; i < 30; i += 1) expect((await signIn(victim, "x", ip(100 + Math.floor(i / 7)))).status).toBe(401);
    const r = await signIn(victim, "x", ip(150));
    expect(r.status).toBe(429);
    expect((await signIn(W().members[1].phone, W().pw, ip(150))).status).toBe(200);
    state("R2 account limit across addresses", 429, r.status);
  });

  test("the forwarded address is trusted only from the proxy (loopback / Docker bridge)", async () => {
    const lan = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal)?.address;
    test.skip(!lan, "no non-loopback IPv4 address on this machine");
    const base = `http://${lan}:3991`;
    const acct = `0547${String(run % 1000000).padStart(6, "0")}`;
    // Direct caller rotating X-Forwarded-For: every try still counts against its real address.
    for (let i = 0; i < 8; i += 1) expect((await signIn(acct, "x", `203.0.113.${i}`, base)).status).toBe(401);
    const r = await signIn(acct, "x", "203.0.113.200", base);
    state("R2 spoofed X-Forwarded-For ignored from a direct caller", 429, r.status);
    expect(r.status).toBe(429);
    // Through the proxy path (loopback), the forwarded address is the client's.
    expect((await signIn(acct, "x", ip(30))).status).toBe(401);
  });

  test("signup lookups are limited per address", async () => {
    const from = ip(40);
    let last;
    for (let i = 0; i < 21; i += 1) {
      const r = await fetch(`${API}/api/organizations/lookup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from }, body: JSON.stringify({ joinCode: `ZZ${i}Q` }) });
      last = r.status;
    }
    expect(last).toBe(429);
    const ok = await fetch(`${API}/api/organizations/lookup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip(41) }, body: JSON.stringify({ joinCode: W().joinCode }) });
    expect(ok.status).toBe(200);
  });
});

// ───────────────────────── R3 · push deep links ─────────────────────────
const KINDS = ["promotion", "postponed", "late_cancel", "lineup_change", "reconfirm_declined", "demotion", "reconfirm_deadline", "payment_request", "subscription_open", "subscription_lapsed", "round_deleted"];
test.describe("R3 push deep links", () => {
  test("every notice kind has a /next/ destination the app understands", () => {
    const tabs = new Set(["home", "squad", "live", "stats", "admin", "inbox"]);
    for (const kind of KINDS) {
      expect(PUSH_DESTINATION[kind], kind).toBeTruthy();
      const url = new URL(pushUrl(kind), "https://club.example");
      expect(url.pathname).toBe("/next/");
      expect(tabs.has(url.searchParams.get("go"))).toBe(true);
    }
    expect(pushUrl(null)).toBe("/next/?go=inbox"); // admin messages
    // Every push payload in the server carries the address.
    const src = fs.readFileSync("server/index.js", "utf8");
    const payloads = src.match(/const payload = JSON\.stringify\(\{[^}]*\}\)/g);
    expect(payloads.length).toBe(2);
    for (const p of payloads) expect(p).toMatch(/url:/);
    state("R3 destinations", KINDS.length, KINDS.filter((k) => PUSH_DESTINATION[k]).length);
  });

  // The worker's click handler, run in isolation with fake windows.
  function loadWorker() {
    const handlers = {};
    const calls = [];
    const self = {
      location: { origin: "https://club.example" },
      addEventListener: (type, fn) => { handlers[type] = fn; },
      skipWaiting: () => calls.push(["skipWaiting"]),
      registration: { showNotification: async (title, options) => calls.push(["show", title, options]) },
      clients: { windows: [], claim: async () => calls.push(["claim"]), matchAll: async () => self.clients.windows, openWindow: async (url) => { calls.push(["open", url]); return {}; } }
    };
    vm.runInNewContext(fs.readFileSync("client/public/sw.js", "utf8"), { self, URL });
    const click = async (data) => {
      let done;
      handlers.notificationclick({ notification: { data, close: () => calls.push(["close"]) }, waitUntil: (p) => { done = p; } });
      await done;
    };
    const win = (url, { navigate = true, failNavigate = false } = {}) => {
      const w = { url, focus: async () => { calls.push(["focus", w.url]); return w; } };
      if (navigate) w.navigate = async (to) => { if (failNavigate) throw new TypeError("not controlled"); calls.push(["navigate", to]); w.url = to; return w; };
      return w;
    };
    return { self, handlers, calls, click, win };
  }

  test("tapping a notification opens /next/ on the right screen; old and foreign addresses fall back to /next/", async () => {
    const results = {};
    {
      const w = loadWorker();
      await w.click({ url: "/next/?go=squad" });
      expect(w.calls).toContainEqual(["open", "https://club.example/next/?go=squad"]);
      results.noWindow = "open";
    }
    {
      const w = loadWorker();
      w.self.clients.windows = [w.win("https://club.example/next/")];
      await w.click({ url: "/next/?go=home" });
      expect(w.calls).toContainEqual(["navigate", "https://club.example/next/?go=home"]);
      expect(w.calls).toContainEqual(["focus", "https://club.example/next/?go=home"]);
      expect(w.calls.some(([c]) => c === "open")).toBe(false);
      results.reuse = "navigate+focus";
    }
    {
      const w = loadWorker();
      w.self.clients.windows = [w.win("https://club.example/")]; // only the classic app is open
      await w.click({ url: "/next/?go=admin" });
      expect(w.calls).toContainEqual(["open", "https://club.example/next/?go=admin"]);
      expect(w.calls.some(([c, u]) => c === "focus" && u === "https://club.example/")).toBe(false);
    }
    {
      const w = loadWorker();
      w.self.clients.windows = [w.win("https://club.example/next/", { failNavigate: true })];
      await w.click({ url: "/next/?go=squad" });
      expect(w.calls).toContainEqual(["open", "https://club.example/next/?go=squad"]);
    }
    for (const [data, label] of [[undefined, "push from before this version"], [{ url: "https://evil.example/next/" }, "foreign"], [{ url: "/admin" }, "outside /next/"], [{ url: "javascript:alert(1)" }, "script"]]) {
      const w = loadWorker();
      await w.click(data);
      expect(w.calls, label).toContainEqual(["open", "https://club.example/next/"]);
    }
    {
      const w = loadWorker();
      let shown;
      w.handlers.push({ data: { json: () => ({ title: "ט", body: "ב", url: "/next/?go=squad" }) }, waitUntil: (p) => { shown = p; } });
      await shown;
      expect(w.calls.find(([c]) => c === "show")[2].data).toEqual({ url: "/next/?go=squad" });
      w.handlers.push({ data: { json: () => ({ title: "ט", body: "ב" }) }, waitUntil: (p) => { shown = p; } });
      await shown;
      expect(w.calls.filter(([c]) => c === "show")[1][2].data).toEqual({ url: "/next/" });
    }
    state("R3 click handling", { noWindow: "open", reuse: "navigate+focus" }, results);
  });

  test("service worker in Chromium: a new version takes over at once and pushes carry the address", async ({ browserName }) => {
    test.skip(browserName !== "chromium", "DevTools push delivery is Chromium-only");
    const oldWorker = execFileSync("git", ["show", "c987f9b:client/public/sw.js"], { encoding: "utf8" });
    const newWorker = fs.readFileSync("client/public/sw.js", "utf8");
    let worker = oldWorker;
    const server = http.createServer((req, res) => {
      if (req.url === "/sw.js") { res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-cache" }); return res.end(worker); }
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><title>t</title><script>window.reg = navigator.serviceWorker.register('/sw.js');</script>");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${server.address().port}`;
    // The new headless mode: the old headless shell has no notification permission at all.
    const browser = await chromium.launch({ channel: "chromium" });
    const context = await browser.newContext();
    try {
      await context.grantPermissions(["notifications"], { origin });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      const regs = [];
      cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => regs.push(...e.registrations));
      const versions = [];
      cdp.on("ServiceWorker.workerVersionUpdated", (e) => versions.push(...e.versions));
      await cdp.send("ServiceWorker.enable");
      await page.goto(`${origin}/next/`);
      await page.evaluate(async () => { await window.reg; await navigator.serviceWorker.ready; });
      // A tab that stays open while the new version is deployed.
      worker = newWorker;
      const after = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration("/");
        await reg.update();
        const deadline = Date.now() + 5000;
        // Installed, then activated without waiting for this tab to close.
        while ((reg.installing || reg.waiting || reg.active?.state !== "activated") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
        return { waiting: Boolean(reg.waiting), active: reg.active?.state };
      });
      expect(after).toEqual({ waiting: false, active: "activated" });
      await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
      // Push payloads: in a fresh profile running the new worker (the worker's push and click
      // code itself is checked directly in the previous test).
      const fresh = await browser.newContext();
      await fresh.grantPermissions(["notifications"], { origin });
      const page2 = await fresh.newPage();
      const cdp2 = await fresh.newCDPSession(page2);
      const regs2 = [];
      cdp2.on("ServiceWorker.workerRegistrationUpdated", (e) => regs2.push(...e.registrations));
      await cdp2.send("ServiceWorker.enable");
      await page2.goto(`${origin}/next/`);
      await page2.evaluate(async () => { await window.reg; await navigator.serviceWorker.ready; });
      const registrationId = regs2.find((r) => r.scopeURL === `${origin}/`)?.registrationId;
      expect(registrationId).toBeTruthy();
      const read = () => page2.evaluate(async () => (await (await navigator.serviceWorker.getRegistration("/")).getNotifications()).map((n) => [n.title, n.data?.url, n.dir]));
      // DevTools injection itself sometimes loses a push inside the runner (~4 in 25; 0 in 72
      // outside it) — inject again, at most 3 times. What is checked is the payload shown.
      const deliver = async (payload) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await cdp2.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: JSON.stringify(payload) });
          const end = Date.now() + 3000;
          while (Date.now() < end) { if ((await read()).length) return attempt; await page2.waitForTimeout(150); }
        }
        return -1;
      };
      expect(await deliver({ title: "שינוי בהרכב", body: "בדיקה", url: "/next/?go=squad" })).toBeGreaterThanOrEqual(0);
      await expect.poll(async () => (await read()).length).toBe(1);
      const first = await read();
      // Second push (one sent before this version: no address) — on its own, after the first is dismissed.
      await page2.evaluate(async () => (await (await navigator.serviceWorker.getRegistration("/")).getNotifications()).forEach((n) => n.close()));
      await expect.poll(async () => (await read()).length).toBe(0);
      expect(await deliver({ title: "הודעה ישנה", body: "בלי כתובת" })).toBeGreaterThanOrEqual(0);
      await expect.poll(async () => (await read()).length).toBe(1);
      const shown = [...first, ...(await read())];
      expect(shown).toEqual(expect.arrayContaining([["שינוי בהרכב", "/next/?go=squad", "rtl"], ["הודעה ישנה", "/next/", "rtl"]]));
      state("R3 worker update + push payload in Chromium", 2, shown.length);
    } finally {
      await browser.close();
      server.close();
    }
  });

  test("the app opens the screen from ?go= once, and falls back when it doesn't apply", async ({ page }) => {
    const m = W().members[2];
    await login(page, m.phone);
    const current = () => page.locator("nav.dock button[aria-current=true]").innerText();
    await page.goto("./?go=squad");
    await expect(page.locator("nav.dock")).toBeVisible();
    expect(await current()).toMatch(/הרכב/);
    expect(new URL(page.url()).search).toBe("");
    await page.reload(); // not repeated by a refresh: the address no longer carries it
    await expect(page.locator("nav.dock")).toBeVisible();
    await page.goto("./?go=admin"); // a player: staff screen → home
    await expect(page.locator("nav.dock")).toBeVisible();
    await expect.poll(current).toMatch(/בית/);
    await page.goto("./?go=nonsense");
    await expect(page.locator("nav.dock")).toBeVisible();
    await expect.poll(current).toMatch(/בית/);
    await page.goto("./?go=inbox");
    await expect(page.locator("nav.dock")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    // Staff: ניהול opens.
    await login(page, W().assistant.phone);
    await page.goto("./?go=admin");
    await expect(page.locator("nav.dock")).toBeVisible();
    await expect.poll(current).toMatch(/ניהול/);
    state("R3 app deep links", true, true);
  });
});
