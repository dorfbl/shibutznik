// Builds e2e/report/ux-report.html — one self-contained page (screenshots inlined)
// from: Playwright JSON results, ux-findings.json, audit.json, review-notes.json.
//   node e2e/build-report.mjs
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const R = (p) => new URL(`./report/${p}`, import.meta.url);
const read = (p, d) => (fs.existsSync(R(p)) ? JSON.parse(fs.readFileSync(R(p), "utf8")) : d);
const results = read("results.json", { suites: [], stats: {} });
const findings = read("ux-findings.json", []);
const audit = read("audit.json", { screens: [] });
const notes = JSON.parse(fs.readFileSync(new URL("./review-notes.json", import.meta.url), "utf8"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Screenshots → small JPEG data URIs (python/PIL does the resize).
const thumbs = new Map();
function thumb(rel, width = 360) {
  if (!rel) return "";
  const key = `${rel}@${width}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const src = R(rel).pathname;
  if (!fs.existsSync(src)) return "";
  const out = execFileSync("python3", ["-I", "-c", `
import sys, io, base64
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
w = int(sys.argv[2]); h = int(im.height * w / im.width)
im = im.resize((w, h), Image.LANCZOS)
if h > 2400: im = im.crop((0, 0, w, 2400))
b = io.BytesIO(); im.save(b, "JPEG", quality=72, optimize=True)
sys.stdout.write(base64.b64encode(b.getvalue()).decode())`, src, String(width)], { maxBuffer: 64 * 1024 * 1024 }).toString();
  const uri = `data:image/jpeg;base64,${out}`;
  thumbs.set(key, uri);
  return uri;
}

// Flatten Playwright results.
const tests = [];
(function walk(suites, file) {
  for (const s of suites || []) {
    const f = s.file || file;
    for (const sp of s.specs || []) {
      for (const t of sp.tests || []) {
        const last = t.results?.at(-1) || {};
        const errs = (last.errors || []).map((e) => (e.message || "").replace(/\u001b\[[0-9;]*m/g, "").split("\n").slice(0, 3).join(" ")).join(" | ");
        tests.push({ file: f, title: sp.title, status: last.status || t.status, ok: sp.ok, ms: last.duration || 0, err: errs });
      }
    }
    walk(s.suites, f);
  }
})(results.suites);
const byFile = new Map();
for (const t of tests) { if (!byFile.has(t.file)) byFile.set(t.file, []); byFile.get(t.file).push(t); }
const passed = tests.filter((t) => t.ok).length;
const failed = tests.length - passed;
const totalMs = tests.reduce((a, t) => a + t.ms, 0);

const SEV = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const allFindings = [...notes.findings, ...findings.filter((f) => !notes.findings.some((n) => n.title === f.title) && !(notes.suppress || []).includes(f.title))]
  .sort((a, b) => SEV[a.severity] - SEV[b.severity]);
const sevCount = (s) => allFindings.filter((f) => f.severity === s).length;

// Axe roll-up.
const axe = new Map();
for (const sc of audit.screens) for (const v of sc.axe || []) {
  const k = v.id; const cur = axe.get(k) || { ...v, screens: new Set(), nodes: 0 };
  cur.screens.add(`${sc.id}`); cur.nodes += v.count; axe.set(k, cur);
}
const axeRows = [...axe.values()].sort((a, b) => ({ critical: 0, serious: 1, moderate: 2, minor: 3 })[a.impact] - ({ critical: 0, serious: 1, moderate: 2, minor: 3 })[b.impact]);

const FILE_LABEL = {
  "01-auth.spec.js": "Sign-in & joining", "02-fixture.spec.js": "Fixture build & change", "03-registration.spec.js": "Player registration",
  "04-queue.spec.js": "Admin queue", "05-teams.spec.js": "Team builder", "06-live.spec.js": "Live scoring", "07-results.spec.js": "Results & publishing",
  "08-players.spec.js": "Players admin", "09-club.spec.js": "Club: subscription, push, settings", "10-ux-audit.spec.js": "Screen audit", "seed.spec.ts": "Agent seed"
};

const finding = (f) => `
  <article class="finding sev-${f.severity}">
    <div class="f-head"><span class="sev">${f.severity}</span><span class="area">${esc(f.area)}</span></div>
    <h3>${esc(f.title)}</h3>
    <p>${esc(f.detail)}</p>
    ${f.fix ? `<p class="fix"><b>Fix:</b> ${esc(f.fix)}</p>` : ""}
    ${f.where ? `<p class="where">${esc(f.where)}</p>` : ""}
    ${f.shot && thumb(f.shot) ? `<img loading="lazy" src="${thumb(f.shot)}" alt="${esc(f.title)}">` : ""}
  </article>`;

const auditIds = [...new Set(audit.screens.map((s) => s.id))];
const widths = [...new Set(audit.screens.map((s) => s.width))].sort((a, b) => a - b);
const cell = (id, w) => {
  const s = audit.screens.find((x) => x.id === id && x.width === w && x.theme === "night");
  if (!s) return `<td class="na">—</td>`;
  const over = s.scrollW > s.vw;
  const ax = (s.axe || []).reduce((a, v) => a + v.count, 0);
  return `<td class="${over ? "bad" : "ok"}" title="${esc([...(s.overflow || []), ...(s.smallTargets || []).slice(0, 6)].join("\n"))}">
    <span class="dot"></span>${over ? `+${s.scrollW - s.vw}px` : "fits"}<small>${s.smallTargets.length} small · ${ax} a11y</small></td>`;
};

const gallery = notes.gallery.map(([shotPath, caption]) => thumb(shotPath) ? `<figure><img loading="lazy" src="${thumb(shotPath, 300)}" alt="${esc(caption)}"><figcaption>${esc(caption)}</figcaption></figure>` : "").join("");

const html = `<title>SQUADIO Matchday UX Test Report</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
/* Layout: a match report — scoreline header, then findings by severity, then the evidence (coverage, audit grid, gallery). */
:root {
  --bg: #f3f5f0; --panel: #ffffff; --ink: #14181a; --mute: #5d6862; --line: #d9ded6;
  --pitch: #2f7d3b; --pitch-soft: #e2f0df; --crit: #b42318; --high: #c2410c; --med: #a16207; --low: #3f6c8f; --ok: #2f7d3b; --bad: #b42318;
  --display: "Barlow Condensed", "Arial Narrow", system-ui, sans-serif;
  --body: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #0f1311; --panel: #171c19; --ink: #e8ece6; --mute: #9aa59d; --line: #2a322d; --pitch: #6cc47a; --pitch-soft: #1c2b1f;
  --crit: #ff8a7a; --high: #ffa366; --med: #e8c15a; --low: #8ab8de; --ok: #6cc47a; --bad: #ff8a7a; color-scheme: dark } }
:root[data-theme="dark"] { --bg: #0f1311; --panel: #171c19; --ink: #e8ece6; --mute: #9aa59d; --line: #2a322d; --pitch: #6cc47a; --pitch-soft: #1c2b1f;
  --crit: #ff8a7a; --high: #ffa366; --med: #e8c15a; --low: #8ab8de; --ok: #6cc47a; --bad: #ff8a7a; color-scheme: dark }
* { box-sizing: border-box }
body { background: var(--bg); color: var(--ink); font: 15px/1.55 var(--body); margin: 0 }
.wrap { max-width: 1120px; margin: 0 auto; padding-block: 28px 64px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 40px }
h1, h2 { font-family: var(--display); font-weight: 700; letter-spacing: .01em; text-wrap: balance; margin: 0; line-height: 1 }
h1 { font-size: clamp(38px, 7vw, 64px) }
h2 { font-size: 32px; display: flex; align-items: baseline; gap: 12px }
h2 small { font: 500 13px var(--body); color: var(--mute) }
h3 { font-size: 16px; margin: 0; line-height: 1.35 }
p { margin: 0; max-width: 72ch }
.eyebrow { font: 500 12px var(--mono); letter-spacing: .12em; text-transform: uppercase; color: var(--pitch) }
header { display: grid; gap: 16px }
.lede { color: var(--mute); font-size: 16px }
.board { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 10px; overflow: hidden }
.board div { background: var(--panel); padding: 14px 16px; display: grid; gap: 2px }
.board b { font: 700 40px/1 var(--display); font-variant-numeric: tabular-nums }
.board span { font-size: 12px; color: var(--mute) }
.board .g b { color: var(--ok) } .board .r b { color: var(--bad) }
section { display: grid; gap: 18px; min-width: 0 }
.verdict { background: var(--panel); border: 1px solid var(--line); border-left: 4px solid var(--pitch); border-radius: 8px; padding: 18px 20px; display: grid; gap: 10px }
.verdict ul { margin: 0; padding-inline-start: 20px; display: grid; gap: 6px }
.findings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); gap: 14px; align-items: start }
.finding { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; display: grid; gap: 8px; border-top: 3px solid var(--c) }
.finding img { border-radius: 6px; border: 1px solid var(--line); max-height: 340px; object-fit: cover; object-position: top; width: 100% }
.f-head { display: flex; gap: 8px; align-items: center }
.sev { font: 600 11px var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--c) }
.area { font-size: 12px; color: var(--mute) }
.finding p { font-size: 14px; color: var(--ink) }
.finding .fix { color: var(--mute) } .finding .where { font: 12px var(--mono); color: var(--mute); overflow-wrap: anywhere }
.sev-critical { --c: var(--crit) } .sev-high { --c: var(--high) } .sev-medium { --c: var(--med) } .sev-low { --c: var(--low) } .sev-info { --c: var(--mute) }
.cov { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 14px }
.cov details { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px }
.cov summary { cursor: pointer; display: flex; justify-content: space-between; gap: 10px; font-weight: 600; list-style: none }
.cov summary::-webkit-details-marker { display: none }
.cov summary .score { font: 500 13px var(--mono); color: var(--mute); white-space: nowrap }
.cov ol { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 6px }
.cov li { display: grid; grid-template-columns: 18px 1fr auto; gap: 8px; font-size: 13.5px; align-items: start }
.cov li .ms { font: 12px var(--mono); color: var(--mute); font-variant-numeric: tabular-nums }
.cov li .err { grid-column: 2 / 4; font: 12px var(--mono); color: var(--bad); overflow-wrap: anywhere }
.mark { width: 14px; height: 14px; border-radius: 50%; margin-top: 3px; background: var(--ok) } .mark.f { background: var(--bad) }
.scroll { overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; background: var(--panel) }
table { border-collapse: collapse; width: 100%; font-size: 13px; font-variant-numeric: tabular-nums }
th, td { padding: 9px 12px; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top }
th { font: 500 12px var(--mono); color: var(--mute); background: var(--bg); white-space: nowrap }
td small { display: block; color: var(--mute); font-size: 11.5px }
td.ok .dot, td.bad .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; background: var(--ok) }
td.bad .dot { background: var(--bad) } td.bad { color: var(--bad); font-weight: 600 } td.na { color: var(--mute) }
.impact { font: 600 11px var(--mono); text-transform: uppercase }
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 170px), 1fr)); gap: 14px }
.gallery figure { margin: 0; display: grid; gap: 6px }
.gallery img { border-radius: 10px; border: 1px solid var(--line); aspect-ratio: 390/844; object-fit: cover; object-position: top; width: 100% }
.gallery figcaption { font-size: 12.5px; color: var(--mute) }
.notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 14px }
.note { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; display: grid; gap: 6px }
.note.good { border-inline-start: 3px solid var(--ok) }
code, .mono { font: 13px var(--mono); background: var(--pitch-soft); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere }
pre { font: 12.5px/1.6 var(--mono); background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; overflow-x: auto; margin: 0 }
[dir=rtl], .he { unicode-bidi: plaintext }
a { color: var(--pitch) }
:focus-visible { outline: 2px solid var(--pitch); outline-offset: 2px }
</style>
<div class="wrap">
<header>
  <div class="eyebrow">Playwright e2e · iPhone 13 + 320/375/390/430px · ${esc(notes.date)}</div>
  <h1>SQUADIO Matchday: UI &amp; UX test report</h1>
  <p class="lede">${esc(notes.lede)}</p>
  <div class="board">
    <div><b>${tests.length}</b><span>scenarios run</span></div>
    <div class="g"><b>${passed}</b><span>passed</span></div>
    <div class="r"><b>${failed}</b><span>failed (bugs found)</span></div>
    <div><b>${sevCount("critical") + sevCount("high")}</b><span>high-severity findings</span></div>
    <div><b>${allFindings.length}</b><span>findings in total</span></div>
    <div><b>${auditIds.length}</b><span>screens audited</span></div>
    <div><b>${Math.round(totalMs / 60000)}m</b><span>test time</span></div>
  </div>
</header>

<section>
  <h2>Verdict</h2>
  <div class="verdict">${notes.verdict.map((p) => `<p>${p}</p>`).join("")}
    <ul>${notes.fixFirst.map((x) => `<li>${x}</li>`).join("")}</ul>
  </div>
</section>

<section>
  <h2>Findings <small>${sevCount("critical")} critical · ${sevCount("high")} high · ${sevCount("medium")} medium · ${sevCount("low")} low</small></h2>
  <div class="findings">${allFindings.map(finding).join("")}</div>
</section>

<section>
  <h2>What works well</h2>
  <div class="notes">${notes.strengths.map(([t, d]) => `<div class="note good"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join("")}</div>
</section>

<section>
  <h2>Scenario coverage <small>${tests.length} tests in ${byFile.size} suites · expand a suite for each step</small></h2>
  <div class="cov">${[...byFile.entries()].map(([file, list]) => {
    const ok = list.filter((t) => t.ok).length;
    return `<details${ok < list.length ? " open" : ""}><summary><span>${esc(FILE_LABEL[file] || file)}</span><span class="score">${ok}/${list.length} pass</span></summary><ol>${list.map((t) => `
      <li><span class="mark ${t.ok ? "" : "f"}" aria-label="${t.ok ? "passed" : "failed"}"></span><span>${esc(t.title)}</span><span class="ms">${(t.ms / 1000).toFixed(1)}s</span>${t.ok ? "" : `<span class="err">${esc(t.err.slice(0, 260))}</span>`}</li>`).join("")}</ol></details>`;
  }).join("")}</div>
</section>

<section>
  <h2>Screen audit <small>horizontal overflow · tap targets under 40px · axe WCAG 2 A/AA nodes · hover a cell for detail</small></h2>
  <div class="scroll"><table>
    <thead><tr><th>Screen</th>${widths.map((w) => `<th>${w}px</th>`).join("")}</tr></thead>
    <tbody>${auditIds.map((id) => `<tr><th scope="row">${esc(id)}</th>${widths.map((w) => cell(id, w)).join("")}</tr>`).join("")}</tbody>
  </table></div>
</section>

<section>
  <h2>Accessibility rules hit <small>axe-core, night + day themes</small></h2>
  <div class="scroll"><table>
    <thead><tr><th>Impact</th><th>Rule</th><th>What it means</th><th>Nodes</th><th>Screens</th></tr></thead>
    <tbody>${axeRows.map((v) => `<tr><td class="impact">${esc(v.impact)}</td><td class="mono">${esc(v.id)}</td><td>${esc(v.help)}<small class="mono">${esc(v.sample || "")}</small></td><td>${v.nodes}</td><td>${esc([...v.screens].join(", "))}</td></tr>`).join("") || `<tr><td colspan="5">No violations.</td></tr>`}</tbody>
  </table></div>
</section>

<section>
  <h2>Screens captured during the run</h2>
  <div class="gallery">${gallery}</div>
</section>

<section>
  <h2>Re-running this suite</h2>
  <div class="notes">${notes.howto.map(([t, d]) => `<div class="note"><h3>${esc(t)}</h3><p>${d}</p></div>`).join("")}</div>
</section>
</div>`;

fs.writeFileSync(R("ux-report.html"), html);
console.log(`ux-report.html · ${tests.length} tests · ${allFindings.length} findings · ${(html.length / 1024 / 1024).toFixed(2)} MB`);
