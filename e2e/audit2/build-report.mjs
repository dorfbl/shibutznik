// Audit 2 report → e2e/audit2-report/audit2-report.html (self-contained).
//   node e2e/audit2/build-report.mjs
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const R = (p) => new URL(`../audit2-report/${p}`, import.meta.url);
const read = (p, d) => (fs.existsSync(R(p)) ? JSON.parse(fs.readFileSync(R(p), "utf8")) : d);
const results = read("results.json", { suites: [] });
const found = read("findings.json", []);
const metrics = read("metrics.json", []);
const states = read("state.json", []);
const cov = read("coverage.json", []);
const N = JSON.parse(fs.readFileSync(new URL("./notes.json", import.meta.url), "utf8"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const cache = new Map();
function img(rel, w = 360) {
  if (!rel) return "";
  const src = R(rel).pathname;
  if (!fs.existsSync(src)) return "";
  const k = rel + w; if (cache.has(k)) return cache.get(k);
  const b64 = execFileSync("python3", ["-I", "-c", `
import sys, io, base64
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB"); w = int(sys.argv[2]); h = int(im.height * w / im.width)
im = im.resize((w, h), Image.LANCZOS)
if h > 1600: im = im.crop((0, 0, w, 1600))
b = io.BytesIO(); im.save(b, "JPEG", quality=70, optimize=True); sys.stdout.write(base64.b64encode(b.getvalue()).decode())`, src, String(w)], { maxBuffer: 64 << 20 }).toString();
  const uri = `data:image/jpeg;base64,${b64}`; cache.set(k, uri); return uri;
}

const tests = [];
(function walk(suites, file) {
  for (const s of suites || []) {
    for (const sp of s.specs || []) for (const t of sp.tests || []) {
      const last = t.results?.at(-1) || {};
      tests.push({ file: s.file || file, title: sp.title, project: t.projectName, status: last.status, ok: sp.ok && last.status === "passed",
        err: (last.errors || []).map((e) => (e.message || "").replace(/\u001b\[[0-9;]*m/g, "").split("\n")[0]).join(" | ") });
    }
    walk(s.suites, s.file || file);
  }
})(results.suites);

const SEV = { critical: 0, high: 1, medium: 2, low: 3 };
const findings = [...found, ...(N.extraFindings || [])].filter((f) => !(N.drop || []).includes(f.id)).sort((a, b) => SEV[a.severity] - SEV[b.severity] || a.id.localeCompare(b.id));
const count = (s) => findings.filter((f) => f.severity === s).length;

// Coverage: automated tests (by file) + explicit coverage rows + N.untested
const covRows = [
  ...tests.map((t) => ({ area: N.fileArea[t.file] || t.file, scenario: `${t.title}${t.project !== "chromium" ? ` (${t.project})` : ""}`, status: t.ok ? "passed" : t.status === "skipped" ? "blocked" : "failed", note: t.ok ? "" : t.err.slice(0, 180) })),
  ...cov,
  ...(N.untested || []).map(([area, scenario, note]) => ({ area, scenario, status: "untested", note }))
];
const tally = (s) => covRows.filter((r) => r.status === s).length;
const stOk = states.filter((s) => s.ok).length;

const findingHtml = (f) => `
<article class="finding sev-${f.severity}" id="${esc(f.id)}">
  <header><span class="fid">${esc(f.id)}</span><span class="sev">${esc(f.severity)}</span><span class="who">${esc(f.area)} · ${esc(f.persona || "")}</span></header>
  <h3>${esc(f.title)}</h3>
  <div class="cols">
    <div class="txt">
      <h4>Reproduce</h4><ol>${(f.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      <dl><dt>Expected</dt><dd>${esc(f.expected)}</dd><dt>Actual</dt><dd>${esc(f.actual)}</dd><dt>Business impact</dt><dd>${esc(f.impact)}</dd><dt>Suggested fix</dt><dd>${esc(f.fix)}</dd></dl>
    </div>
    ${img(f.shot) ? `<img loading="lazy" src="${img(f.shot)}" alt="Screenshot for ${esc(f.id)}">` : ""}
  </div>
</article>`;

const html = `<title>SQUADIO Audit 2</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
/* Layout: an incident file — verdict and backlog first, then each finding as a case card, then the measured evidence. */
:root {
  --bg: #f4f3ef; --panel: #ffffff; --ink: #17191c; --mute: #5f6670; --line: #dcdad3; --tint: #ecebe5;
  --crit: #b3261e; --high: #c45a12; --med: #96690a; --low: #39668c; --ok: #2d7a3c; --bad: #b3261e; --warn: #96690a;
  --display: "Barlow Condensed", "Arial Narrow", system-ui, sans-serif; --body: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif; --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #111315; --panel: #191c1f; --ink: #e9eaec; --mute: #9aa1aa; --line: #2c3035; --tint: #22262a; --crit: #ff8b80; --high: #ffa264; --med: #e6c35c; --low: #8fbbe0; --ok: #74c983; --bad: #ff8b80; --warn: #e6c35c; color-scheme: dark } }
:root[data-theme="dark"] { --bg: #111315; --panel: #191c1f; --ink: #e9eaec; --mute: #9aa1aa; --line: #2c3035; --tint: #22262a; --crit: #ff8b80; --high: #ffa264; --med: #e6c35c; --low: #8fbbe0; --ok: #74c983; --bad: #ff8b80; --warn: #e6c35c; color-scheme: dark }
* { box-sizing: border-box }
body { background: var(--bg); color: var(--ink); font: 15px/1.55 var(--body); margin: 0 }
.wrap { max-width: 1160px; margin: 0 auto; padding-block: 28px 64px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 44px }
h1, h2 { font-family: var(--display); font-weight: 700; margin: 0; line-height: 1; text-wrap: balance }
h1 { font-size: clamp(38px, 7vw, 62px) } h2 { font-size: 32px; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline }
h2 small { font: 500 13px var(--body); color: var(--mute) }
h3 { margin: 0; font-size: 17px; line-height: 1.35 } h4 { margin: 0 0 4px; font: 600 12px var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--mute) }
p { margin: 0; max-width: 75ch }
.eyebrow { font: 500 12px var(--mono); letter-spacing: .12em; text-transform: uppercase; color: var(--high) }
header.top { display: grid; gap: 14px }
.lede { color: var(--mute); font-size: 16px }
.board { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 10px; overflow: hidden }
.board div { background: var(--panel); padding: 14px 16px; display: grid; gap: 2px }
.board b { font: 700 38px/1 var(--display); font-variant-numeric: tabular-nums } .board span { font-size: 12px; color: var(--mute) }
.board .c b { color: var(--crit) } .board .h b { color: var(--high) } .board .g b { color: var(--ok) }
section { display: grid; gap: 18px; min-width: 0 }
.box { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 18px 20px; display: grid; gap: 10px }
.finding { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; display: grid; gap: 10px; border-inline-start: 4px solid var(--c) }
.finding header { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center }
.fid { font: 600 13px var(--mono) } .sev { font: 600 11px var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--c) } .who { font-size: 12.5px; color: var(--mute) }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 18px; align-items: start }
@media (max-width: 720px) { .cols { grid-template-columns: 1fr } }
.cols img { width: 100%; max-width: 100%; border-radius: 8px; border: 1px solid var(--line) }
.txt { display: grid; gap: 10px; min-width: 0 }
ol { margin: 0; padding-inline-start: 20px; display: grid; gap: 3px }
dl { margin: 0; display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 6px 14px }
@media (max-width: 520px) { dl { grid-template-columns: 1fr } }
dt { font: 600 12px var(--mono); color: var(--mute); padding-top: 2px } dd { margin: 0 }
.sev-critical { --c: var(--crit) } .sev-high { --c: var(--high) } .sev-medium { --c: var(--med) } .sev-low { --c: var(--low) }
.scroll { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel) }
table { border-collapse: collapse; width: 100%; font-size: 13.5px; font-variant-numeric: tabular-nums }
th, td { padding: 9px 12px; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top }
th { font: 500 12px var(--mono); color: var(--mute); background: var(--tint); white-space: nowrap; position: sticky; top: 0 }
td.n { text-align: end; white-space: nowrap }
.pill { font: 600 11px var(--mono); text-transform: uppercase; padding: 2px 8px; border-radius: 999px; white-space: nowrap; border: 1px solid currentColor }
.passed, .ok { color: var(--ok) } .failed, .no { color: var(--bad) } .blocked { color: var(--warn) } .untested { color: var(--mute) }
.score { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 14px }
.dim { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; display: grid; gap: 8px }
.dim .row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px }
.meter { display: flex; gap: 3px } .meter i { width: 22px; height: 8px; border-radius: 2px; background: var(--tint) } .meter i.on { background: var(--c, var(--high)) }
.backlog li { display: grid; gap: 2px }
.mono { font: 12.5px var(--mono); overflow-wrap: anywhere }
details summary { cursor: pointer; font-weight: 600 }
:focus-visible { outline: 2px solid var(--high); outline-offset: 2px }
</style>
<div class="wrap">
<header class="top">
  <div class="eyebrow">Audit 2 · independent exploratory + regression · ${esc(N.date)}</div>
  <h1>SQUADIO /next/: second UI, UX &amp; business-logic audit</h1>
  <p class="lede">${esc(N.lede)}</p>
  <div class="board">
    <div class="c"><b>${count("critical")}</b><span>critical</span></div>
    <div class="h"><b>${count("high")}</b><span>high</span></div>
    <div><b>${count("medium")}</b><span>medium</span></div>
    <div><b>${count("low")}</b><span>low</span></div>
    <div><b>${tests.length}</b><span>new automated scenarios</span></div>
    <div class="g"><b>${stOk}/${states.length}</b><span>business-state checks held</span></div>
    <div><b>${N.uxOverall}</b><span>UX score (separate from pass rate)</span></div>
  </div>
</header>

<section><h2>Verdict</h2><div class="box">${N.verdict.map((p) => `<p>${p}</p>`).join("")}</div></section>

<section><h2>Remediation backlog <small>ordered by business risk × effort</small></h2>
  <div class="scroll"><table><thead><tr><th>#</th><th>Do</th><th>Fixes</th><th>Effort</th><th>Why now</th></tr></thead>
  <tbody>${N.backlog.map((b, i) => `<tr><td class="n">${i + 1}</td><td>${esc(b.do)}</td><td class="mono">${esc(b.ids)}</td><td>${esc(b.effort)}</td><td>${esc(b.why)}</td></tr>`).join("")}</tbody></table></div>
</section>

<section><h2>New findings <small>${findings.length} · none repeat the first report</small></h2>${findings.map(findingHtml).join("")}</section>

<section><h2>UX assessment <small>judged on experience, not on whether the code works</small></h2>
  <div class="score">${N.ux.map((d) => `<div class="dim" style="--c:${d.score >= 4 ? "var(--ok)" : d.score === 3 ? "var(--warn)" : "var(--bad)"}">
    <div class="row"><h3>${esc(d.dim)}</h3><span class="meter" aria-label="${d.score} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= d.score ? "on" : ""}"></i>`).join("")}</span></div>
    <p>${esc(d.text)}</p></div>`).join("")}</div>
</section>

<section><h2>Workflow efficiency <small>measured during the run: every tap, typed field, swipe, and scroll to reach a control</small></h2>
  <div class="scroll"><table><thead><tr><th>Workflow</th><th>Persona</th><th>Taps</th><th>Fields</th><th>Swipes</th><th>Scrolls needed</th><th>Sheets</th><th>Prompts</th><th>Time</th><th>Assessment</th></tr></thead>
  <tbody>${metrics.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.persona)}</td><td class="n">${m.taps}</td><td class="n">${m.typed}</td><td class="n">${m.swipes}</td><td class="n ${m.scrolls ? "no" : ""}">${m.scrolls}</td><td class="n">${m.sheets}</td><td class="n">${(m.confirms || 0) + (m.pushPrompts || 0)}</td><td class="n">${(m.ms / 1000).toFixed(1)}s</td><td>${esc((N.metricNotes || {})[m.name] || "")}</td></tr>`).join("")}</tbody></table></div>
</section>

<section><h2>Business-state verification <small>${stOk} of ${states.length} held · read back from the API after each operation</small></h2>
  <div class="scroll"><table><thead><tr><th></th><th>Check</th><th>Expected</th><th>Actual</th></tr></thead>
  <tbody>${states.map((s) => `<tr><td><span class="pill ${s.ok ? "ok" : "no"}">${s.ok ? "held" : "broken"}</span></td><td>${esc(s.check)}</td><td>${esc(s.expected)}</td><td>${esc(s.actual)}</td></tr>`).join("")}</tbody></table></div>
</section>

<section><h2>Coverage matrix <small>${tally("passed")} passed · ${tally("failed")} failed · ${tally("blocked")} blocked · ${tally("untested")} untested</small></h2>
  <div class="scroll"><table><thead><tr><th>Status</th><th>Area</th><th>Scenario</th><th>Note</th></tr></thead>
  <tbody>${covRows.map((r) => `<tr><td><span class="pill ${r.status}">${r.status}</span></td><td>${esc(r.area)}</td><td>${esc(r.scenario)}</td><td class="mono">${esc(r.note)}</td></tr>`).join("")}</tbody></table></div>
</section>

<section><h2>How this was run</h2><div class="box">${N.method.map((p) => `<p>${p}</p>`).join("")}</div></section>
</div>`;
fs.writeFileSync(R("audit2-report.html"), html);
console.log(`audit2-report.html · ${tests.length} tests · ${findings.length} findings · ${states.length} state checks · ${(html.length / 1048576).toFixed(2)} MB`);
