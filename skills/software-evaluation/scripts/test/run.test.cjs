"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { parseCsv, readCsv, writeCsv, parseRule } = require("../lib.cjs");
const { parseMarkdown } = require("../build-report.cjs");

const DIR = path.join(__dirname, "..");
const run = (script, ...args) => spawnSync(process.execPath, [path.join(DIR, script), ...args], { encoding: "utf8" });
const today = new Date().toISOString().slice(0, 10);

const CAPS = [
  ["M01", "Accounts", "Self-service sign-up", "Customers open an account online", "all", "customer layer"],
  ["M02", "Billing", "Usage billing", "Invoices based on metered usage", "op:invoicing", "customer layer"],
  ["B01", "Scheduling", "Resource booking", "Book rooms and equipment", "share:type=wholesale,retail", "back office"],
  ["G01", "International", "Currencies", "Several currencies", "share:region=intl", "customer layer"],
];

function fragment(dir, slug, name, values) {
  writeCsv(
    path.join(dir, "fragments", `${slug}.csv`),
    ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence"],
    CAPS.map(([id], i) => [name, id, values[i], `https://${slug}.example/docs/${id.toLowerCase()}`, "docs", today, values[i] === "not found" ? `Not mentioned in https://${slug}.example/docs` : `${name} documents ${id}, with a comma`]),
  );
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ca-run-"));
  writeCsv(path.join(dir, "capabilities.csv"), ["id", "group", "capability", "definition", "needed_by", "scope"], CAPS);
  fs.writeFileSync(
    path.join(dir, "vendors.json"),
    JSON.stringify({
      own: "ownco",
      not_vendors: ["WordPress"],
      vendors: [
        { slug: "ownco", name: "OwnCo", role: "own", in_matrix: true, reason: "own product", website: "https://ownco.example" },
        { slug: "alpha", name: "Alpha Suite", role: "competitor", in_matrix: true, focus: true, reason: "most installed", aliases: ["Alpha (Legacy)"] },
        { slug: "beta", name: "Beta Apps", role: "competitor", in_matrix: true, reason: "second most installed" },
        { slug: "alpha-builder", name: "AlphaBuild", role: "competitor", in_matrix: false, merged_into: "alpha", reason: "builds Alpha Suite" },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(dir, "run-metadata.json"),
    JSON.stringify({ run_id: "test-1", own_product: "OwnCo", question: "Where does OwnCo fit?", profile: "standard", run_status: "in_progress", date: "2026-12-03", top_tiers: ["A"], fit_scopes: { "full system": "*", "customer layer": ["customer layer"] } }),
  );
  writeCsv(path.join(dir, "accounts.csv"), ["account_id", "name", "segment", "tier", "type", "region", "operations", "vendors"], [
    ["a1", "One", "Retail", "A", "retail", "us", "invoicing; scheduling", "Alpha Suite"],
    ["a2", "Two", "Retail", "B", "retail", "us", "invoicing", "AlphaBuild; WordPress"],
    ["a3", "Three", "Retail", "A", "wholesale", "us", "", "Beta Apps"],
    ["a4", "Four", "Export", "A", "service", "intl", "invoicing", ""],
    ["a5", "Five", "Export", "B", "service", "intl", "", "Alpha (Legacy)"],
  ]);
  fragment(dir, "ownco", "OwnCo", ["native", "not found", "partial", "native"]);
  fragment(dir, "alpha", "Alpha Suite", ["partial", "native", "native", "not found"]);
  fragment(dir, "beta", "Beta Apps", ["native", "integration", "not found", "partial"]);
  return dir;
}

test("parseCsv handles quotes, commas, newlines and a BOM", () => {
  assert.deepEqual(parseCsv('﻿a,b\n"x, y","say ""hi""\nthere"\n'), [["a", "b"], ["x, y", 'say "hi"\nthere']]);
});

test("parseRule accepts the grammar and rejects other parts", () => {
  assert.equal(parseRule("all|op:invoicing|share:type=wholesale,retail").parts.length, 3);
  assert.ok(parseRule("type:retail").errors.length);
  assert.ok(parseRule("").errors.length);
});

test("segments.cjs computes shares, weights and installed vendors with merges and aliases", () => {
  const dir = fixture();
  const r = run("segments.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const w = Object.fromEntries(readCsv(path.join(dir, "segment_weights.csv")).rows.map((x) => [x.cap_id, x]));
  assert.equal(w.M01.Retail, "1");
  assert.equal(w.M02.Retail, "2"); // 2 of 3 invoicing
  assert.equal(w.M02.Export, "2"); // 1 of 2 = 50%
  assert.equal(w.B01.Retail, "2");
  assert.equal(w.B01.Export, "0");
  assert.equal(w.G01.Export, "2");
  assert.equal(w.G01.Retail, "0");
  const sv = readCsv(path.join(dir, "segment_vendors.csv")).rows;
  const alphaRetail = sv.find((x) => x.segment === "Retail" && x.vendor === "Alpha Suite");
  assert.equal(alphaRetail.accounts, "2"); // AlphaBuild merged into Alpha Suite
  assert.equal(alphaRetail.top_tier_accounts, "1");
  assert.ok(!sv.some((x) => x.vendor === "WordPress"));
  assert.equal(sv.find((x) => x.segment === "Export" && x.vendor === "Alpha Suite").accounts, "1"); // alias
  const segs = readCsv(path.join(dir, "segments.csv")).rows;
  assert.equal(segs.find((x) => x.segment === "Export").no_vendor_detected, "1");
});

test("build-matrices.cjs computes fit, gaps and comparisons and applies corrections", () => {
  const dir = fixture();
  assert.equal(run("segments.cjs", dir).status, 0);
  let r = run("build-matrices.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const fit = readCsv(path.join(dir, "fit-matrix.csv")).rows;
  const full = fit.find((x) => x.scope === "full system" && x.segment === "Retail");
  // Retail weights M01 1, M02 2, B01 2, G01 0. OwnCo: 1*1 + 0 + 2*0.5 = 2 / 5 = 40
  assert.equal(full.OwnCo, "40");
  assert.equal(full["Alpha Suite"], "90"); // 0.5 + 2 + 2 = 4.5 / 5
  const customer = fit.find((x) => x.scope === "customer layer" && x.segment === "Retail");
  assert.equal(customer.OwnCo, "33"); // 1 / 3
  const gaps = readCsv(path.join(dir, "gaps.csv")).rows;
  assert.deepEqual(gaps.map((g) => g.cap_id), ["M02", "B01"]);
  assert.equal(gaps[0].competitors_native, "Alpha Suite");
  const comps = readCsv(path.join(dir, "comparisons.csv")).rows;
  assert.ok(comps.some((c) => c.vendor === "Alpha Suite" && c.cap_id === "G01" && c.direction === "own product stronger"));

  writeCsv(path.join(dir, "corrections.csv"), ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence", "reason", "agent_id"], [["alpha", "M02", "partial", "https://alpha.example/kb/min", "docs", today, "Tracks minimums, no shortfall billing", "verifier read the help article", "verify-alpha-1"]]);
  r = run("build-matrices.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const cell = readCsv(path.join(dir, "feature-matrix.csv")).rows.find((x) => x.vendor_slug === "alpha" && x.cap_id === "M02");
  assert.equal(cell.value, "partial");
  assert.equal(cell.corrected_from, "native");
});

test("build-matrices.cjs refuses a fragment with a missing cell and writes nothing", () => {
  const dir = fixture();
  assert.equal(run("segments.cjs", dir).status, 0);
  const f = path.join(dir, "fragments", "beta.csv");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").split("\n").slice(0, 3).join("\n") + "\n");
  const r = run("build-matrices.cjs", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /beta: missing/);
  assert.ok(!fs.existsSync(path.join(dir, "fit-matrix.csv")));
});

test("sample-cells.cjs picks the own column, gap evidence, focus comparisons and a seeded sample", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  run("build-matrices.cjs", dir);
  const r = run("sample-cells.cjs", dir, "--profile", "standard", "--seed", "7");
  assert.equal(r.status, 0, r.stderr);
  const s = JSON.parse(fs.readFileSync(path.join(dir, "briefs", "verification-sample.json"), "utf8"));
  const has = (v, c, why) => s.cells.some((x) => x.vendor === v && x.cap_id === c && x.reasons.includes(why));
  assert.ok(has("ownco", "M01", "own_column"));
  assert.ok(has("ownco", "M02", "own_gap"));
  assert.ok(has("alpha", "M02", "gap_evidence"));
  assert.ok(has("alpha", "G01", "comparison"));
  assert.ok(s.cells.some((x) => x.vendor === "beta"));
  const again = run("sample-cells.cjs", dir, "--profile", "standard", "--seed", "7");
  assert.equal(again.status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "briefs", "verification-sample.json"), "utf8")), s);
  const deep = run("sample-cells.cjs", dir, "--profile", "deep");
  assert.match(deep.stdout, /^12 cells/);
});

test("compare-crosscheck.cjs reports agreement and disagreements", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  run("build-matrices.cjs", dir);
  const cc = path.join(dir, "cc.csv");
  writeCsv(cc, ["vendor", "cap_id", "value", "confidence", "source_url", "note"], [
    ["Alpha Suite", "M01", "partial", "high", "", ""],
    ["Alpha Suite", "M02", "unknown", "low", "", ""],
    ["Alpha Suite", "G01", "native", "medium", "https://x.example", "says it supports many currencies"],
    ["Gamma", "M01", "native", "low", "", ""],
  ]);
  const r = run("compare-crosscheck.cjs", dir, cc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not matched to a matrix vendor: Gamma/);
  const a = readCsv(path.join(dir, "crosscheck", "agreement.csv")).rows[0];
  assert.equal(a.rated_by_crosscheck, "2");
  assert.equal(a.same_value, "1");
  const d = readCsv(path.join(dir, "crosscheck", "disagreements.csv")).rows;
  assert.deepEqual(d.map((x) => x.cap_id), ["G01"]);
});

test("check-run.cjs passes a valid run, flags bad fragments and enforces --final", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  fs.writeFileSync(path.join(dir, "progress.json"), JSON.stringify({ units: [{ id: "research-alpha", kind: "research", subject: "alpha", state: "running", agent_id: "research-alpha" }] }));
  let r = run("check-run.cjs", dir);
  assert.equal(r.status, 0, r.stderr);

  r = run("check-run.cjs", dir, "--final");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /still planned or running/);
  assert.match(r.stderr, /no finished coverage-critic unit/);
  assert.match(r.stderr, /no collect unit for alpha/);

  const src = path.join(dir, "sources", "alpha");
  fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, "help-billing.md"), "https://alpha.example/help/billing " + today + "\n\nBilling help");
  const ih = ["url", "title", "source_type", "section", "fetched", "method", "status", "file"];
  writeCsv(path.join(src, "index.csv"), ih, [
    ["https://alpha.example/help/billing", "Billing", "docs", "Help centre", today, "fetch", "saved", "help-billing.md"],
    ["https://alpha.example/app", "App", "product page", "", "", "", "needs_browser", ""],
  ]);
  r = run("check-run.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  r = run("check-run.cjs", dir, "--final");
  assert.match(r.stderr, /1 pages still need the browser pass/);
  writeCsv(path.join(src, "index.csv"), ih, [["https://alpha.example/help/billing", "Billing", "docs", "", today, "", "saved", "gone.md"]]);
  r = run("check-run.cjs", dir, "--index", path.join(src, "index.csv"));
  assert.equal(r.status, 1);
  for (const m of [/needs its method/, /file "gone.md" is missing/]) assert.match(r.stderr, m);
  fs.rmSync(path.join(dir, "sources"), { recursive: true });

  const bad = path.join(dir, "bad.csv");
  writeCsv(bad, ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence"], [
    ["X", "M01", "Native", "https://x.example", "docs", today, "ok"],
    ["X", "M02", "not found", "", "blog", "2026-13-01", "nothing"],
  ]);
  r = run("check-run.cjs", dir, "--fragment", bad, "--vendor", "x");
  assert.equal(r.status, 1);
  for (const m of [/value must be one of/, /source_url is empty/, /source_type must be one of/, /fetched must be/, /Not mentioned in/, /no row for B01/]) assert.match(r.stderr, m);
});

test("check-run.cjs ties verification to corrections and blocks self-verification", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  fs.writeFileSync(path.join(dir, "progress.json"), JSON.stringify({ units: [{ id: "research-alpha", kind: "research", subject: "alpha", state: "running", agent_id: "res-alpha" }] }));
  fs.writeFileSync(
    path.join(dir, "verification.json"),
    JSON.stringify([
      { vendor: "alpha", cap_id: "M02", verifier_id: "res-alpha", round: 1, blind_value: "partial", blind_source_url: "https://a.example", blind_evidence: "x", research_value: "native", final_value: "partial", verdict: "corrected" },
    ]),
  );
  const r = run("check-run.cjs", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /also researched this vendor/);
  assert.match(r.stderr, /corrections.csv has no row/);
});

test("parseMarkdown reads headings, lists, tables and inline marks", () => {
  const b = parseMarkdown("# T\n\nSome **bold** and [a link](https://x.example).\n\n- one\n  - two\n\n| A | B |\n|---|---:|\n| x | 1 |\n");
  assert.deepEqual(b.map((x) => x.type), ["heading", "paragraph", "list", "table"]);
  assert.equal(b[1].runs[1].bold, true);
  assert.equal(b[1].runs[3].link, "https://x.example");
  assert.equal(b[2].items[1].depth, 1);
  assert.equal(b[3].align[1], "right");
});

test("build-report and the Markdown and HTML renderers produce the report", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  run("build-matrices.cjs", dir);
  fs.writeFileSync(path.join(dir, "FINDINGS.md"), "# Test analysis\n\n## Fit by segment\n\nOwnCo scores 40 in Retail.\n\n- <script>alert(1)</script> stays text\n");
  let r = run("build-report.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  r = run("render-md.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const md = fs.readFileSync(path.join(dir, "report", "REPORT.md"), "utf8");
  assert.match(md, /^# Test analysis/);
  assert.match(md, /### Feature matrix/);
  assert.match(md, /### Fit by segment: customer layer/);
  r = run("render-html.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(path.join(dir, "report", "index.html"), "utf8");
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.match(html, /<title>Test analysis<\/title>/);
});

test("workbook and Word renderers run when their packages are installed", { skip: !fs.existsSync(path.join(DIR, "node_modules", "exceljs")) }, () => {
  const dir = fixture();
  run("segments.cjs", dir);
  run("build-matrices.cjs", dir);
  fs.writeFileSync(path.join(dir, "FINDINGS.md"), "# Test analysis\n\nText.\n");
  run("build-report.cjs", dir);
  let r = run("render-xlsx.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.statSync(path.join(dir, "report", "competitor-analysis.xlsx")).size > 5000);
  r = run("render-docx.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.statSync(path.join(dir, "report", "competitor-analysis.docx")).size > 5000);
});

test("demand.cjs ranks own-product gaps by installed coverage", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  run("build-matrices.cjs", dir);
  const r = run("demand.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4 of 5 accounts have a detected matrix vendor/);
  const d = readCsv(path.join(dir, "demand.csv")).rows;
  assert.deepEqual(d.slice(0, 2).map((x) => x.cap_id), ["M02", "B01"]); // not found first, then partial
  const m02 = d[0];
  assert.equal(m02.vendors_native, "1");
  // M02 needs invoicing: Retail (weight 2) and Export (weight 2). Accounts with a vendor: a1, a2 (Alpha), a3 (Beta), a5 (Alpha).
  // Alpha native, Beta integration: all 4 covered.
  assert.equal(m02.accounts_with_detected_vendor, "4");
  assert.equal(m02.accounts_covered, "4");
  const g01 = d.find((x) => x.cap_id === "G01");
  assert.equal(g01.needed_in_segments, "Export");
  assert.equal(g01.accounts_with_detected_vendor, "1"); // a5 only
  assert.equal(g01.accounts_covered, "0"); // Alpha not found
});

test("check-run.cjs checks stories and their independent checks", () => {
  const dir = fixture();
  run("segments.cjs", dir);
  fs.writeFileSync(path.join(dir, "progress.json"), JSON.stringify({ units: [{ id: "stories-m02", kind: "stories", subject: "M02", state: "running", agent_id: "stories-1" }] }));
  const header = ["story_id", "cap_id", "role", "segments", "story", "acceptance", "seen_at", "commonality", "own_today", "gap", "fix_path", "sources", "status"];
  const good = ["M02-S1", "M02", "Finance manager", "Retail; Export", "As a finance manager, I want usage billed at period end so that metered use is collected", "Usage is totalled per period\nUsage posts to the customer invoice", "alpha", "distinctive", "Not documented", "missing", "build", "https://alpha.example/docs/m02", "verified"];
  writeCsv(path.join(dir, "stories.csv"), header, [good]);
  fs.writeFileSync(path.join(dir, "story-checks.json"), JSON.stringify([{ story_id: "M02-S1", verifier_id: "stories-1", verdict: "verified", criteria: [{ verdict: "supported" }] }]));
  let r = run("check-run.cjs", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /checked by an agent that wrote stories/);
  assert.match(r.stderr, /one result per acceptance criterion/);

  fs.writeFileSync(path.join(dir, "story-checks.json"), JSON.stringify([{ story_id: "M02-S1", verifier_id: "check-1", verdict: "verified", criteria: [{ verdict: "supported" }, { verdict: "supported" }] }]));
  r = run("check-run.cjs", dir);
  assert.equal(r.status, 0, r.stderr);

  const bad = [...good];
  bad[0] = "B01-S1";
  bad[4] = "Customers want usage billing";
  bad[3] = "Moon";
  bad[7] = "common";
  bad[10] = "maybe";
  writeCsv(path.join(dir, "stories.csv"), header, [bad]);
  r = run("check-run.cjs", dir);
  for (const m of [/must start with its cap_id/, /story must read/, /unknown segment Moon/, /distinctive means seen at exactly one vendor/, /fix_path must be one of/]) assert.match(r.stderr, m);
});

function evalFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ca-eval-"));
  writeCsv(path.join(dir, "capabilities.csv"), ["id", "group", "capability", "definition", "needed_by", "scope", "priority"], [
    ["R01", "Identity", "Single sign-on", "SAML or OIDC sign-in", "all", "core", "must"],
    ["R02", "Data", "EU data residency", "Data stored in the EU", "all", "core", "must"],
    ["R03", "Reporting", "Custom dashboards", "Users build their own dashboards", "all", "core", "should"],
    ["R04", "Extras", "Mobile app", "Native mobile app", "all", "extra", "could"],
  ]);
  fs.writeFileSync(path.join(dir, "vendors.json"), JSON.stringify({
    own: "legacy",
    vendors: [
      { slug: "legacy", name: "Legacy CRM", role: "incumbent", in_matrix: true, reason: "current system" },
      { slug: "acme", name: "Acme", role: "candidate", in_matrix: true, focus: true, reason: "shortlisted" },
      { slug: "zen", name: "Zen", role: "candidate", in_matrix: true, focus: true, reason: "shortlisted" },
    ],
  }));
  fs.writeFileSync(path.join(dir, "run-metadata.json"), JSON.stringify({ run_id: "eval-1", mode: "evaluation", question: "Replace or extend the CRM?", profile: "standard", run_status: "in_progress", fit_scopes: { "all requirements": "*", core: ["core"] } }));
  const frag = (slug, values) => writeCsv(path.join(dir, "fragments", `${slug}.csv`), ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence"],
    ["R01", "R02", "R03", "R04"].map((id, i) => [slug, id, values[i], `https://${slug}.example/${id}`, "docs", today, values[i] === "not found" ? `Not mentioned in https://${slug}.example/docs` : "Documented"]));
  frag("legacy", ["partial", "native", "not found", "not found"]);
  frag("acme", ["native", "not found", "native", "native"]);
  frag("zen", ["native", "native", "partial", "integration"]);
  return dir;
}

test("evaluation mode: priority weights, knockouts, decisions, commercials and all renderers", () => {
  const dir = evalFixture();
  let r = run("segments.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  const w = readCsv(path.join(dir, "segment_weights.csv"));
  assert.deepEqual(w.header, ["cap_id", "capability", "needed_by", "Overall"]);
  assert.deepEqual(w.rows.map((x) => x.Overall), ["3", "3", "2", "1"]);
  r = run("build-matrices.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 must-have knockouts/);
  const fit = readCsv(path.join(dir, "fit-matrix.csv")).rows.find((x) => x.scope === "all requirements");
  assert.equal(fit.Zen, "86"); // (3 + 3 + 2*0.5 + 0.75) / 9 = 86.1
  const k = readCsv(path.join(dir, "knockouts.csv")).rows;
  assert.deepEqual(k.map((x) => [x.vendor, x.cap_id, x.result]), [["Acme", "R02", "knockout"]]);
  assert.equal(readCsv(path.join(dir, "gaps.csv")).rows.length, 3); // legacy partial or not found on R01, R03, R04
  r = run("sample-cells.cjs", dir, "--profile", "standard");
  const s = JSON.parse(fs.readFileSync(path.join(dir, "briefs", "verification-sample.json"), "utf8"));
  assert.ok(s.cells.some((c) => c.vendor === "acme" && c.cap_id === "R02" && c.reasons.includes("knockout")));
  assert.ok(s.cells.some((c) => c.vendor === "zen" && c.cap_id === "R01" && c.reasons.includes("must_have")));

  writeCsv(path.join(dir, "decisions.csv"), ["cap_id", "path", "option", "rationale", "effort", "status"], [
    ["overall", "buy", "zen", "Zen meets both must-haves", "", "proposed"],
    ["R01", "buy", "zen", "Native SSO", "", "proposed"],
    ["R02", "buy", "zen", "EU hosting documented", "", "proposed"],
    ["R03", "build", "", "Dashboards on the warehouse", "M", "proposed"],
  ]);
  writeCsv(path.join(dir, "commercials.csv"), ["vendor", "pricing_model", "list_price", "currency", "period", "source_url", "fetched", "tco_3y", "tco_assumptions", "notes"], [
    ["zen", "per user per month", "40", "EUR", "month", "https://zen.example/pricing", today, "72000", "50 users, list price, no discount", ""],
    ["acme", "not public", "", "", "", "", "", "", "", "quote needed"],
  ]);
  fs.writeFileSync(path.join(dir, "progress.json"), JSON.stringify({ units: [] }));
  r = run("check-run.cjs", dir);
  assert.equal(r.status, 0, r.stderr);
  writeCsv(path.join(dir, "decisions.csv"), ["cap_id", "path", "option", "rationale", "effort", "status"], [["R03", "build", "", "x", "", "maybe"]]);
  r = run("check-run.cjs", dir, "--final");
  for (const m of [/build needs an effort estimate/, /status must be one of/, /no row for must requirement R01/]) assert.match(r.stderr, m);
  writeCsv(path.join(dir, "decisions.csv"), ["cap_id", "path", "option", "rationale", "effort", "status"], [["overall", "buy", "zen", "x", "", "proposed"]]);

  fs.writeFileSync(path.join(dir, "FINDINGS.md"), "# CRM evaluation\n\nZen meets both must-haves.\n");
  for (const script of ["build-report.cjs", "render-md.cjs", "render-html.cjs"]) {
    r = run(script, dir);
    assert.equal(r.status, 0, `${script}: ${r.stderr}`);
  }
  const md = fs.readFileSync(path.join(dir, "report", "REPORT.md"), "utf8");
  assert.match(md, /### Decision per requirement/);
  assert.match(md, /### Must-have results/);
  assert.match(md, /### Commercials/);
  assert.match(md, /Gaps: current system/);
  if (fs.existsSync(path.join(DIR, "node_modules", "exceljs"))) {
    for (const script of ["render-xlsx.cjs", "render-docx.cjs"]) {
      r = run(script, dir);
      assert.equal(r.status, 0, `${script}: ${r.stderr}`);
    }
    assert.ok(fs.existsSync(path.join(dir, "report", "software-evaluation.xlsx")));
    assert.ok(fs.existsSync(path.join(dir, "report", "software-evaluation.docx")));
  }
});
