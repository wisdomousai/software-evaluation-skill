#!/usr/bin/env node
"use strict";

/**
 * Writes report/competitor-analysis.xlsx (software-evaluation.xlsx in evaluation mode) from report/report.json.
 * Usage: node render-xlsx.cjs <run-dir>      (needs `bun install` in this folder once)
 *
 * Sheets: About, Findings, Matrix, Evidence, Settings, Weights, Scores, Fit, and, when the run has
 * the data: Gaps, Comparisons, Demand, Stories, Decision, Must-haves, Commercials, Segments,
 * Installed, Rating basis, Cross-check, Vendors. Fit cells are formulas over
 * Settings, Weights and Scores, so a reader can change a score or a weight and see the fit change.
 * Each formula also carries its computed value, so the file reads correctly before recalculation.
 */

const fs = require("node:fs");
const path = require("node:path");
const ExcelJS = require("exceljs");
const { usage } = require("./lib.cjs");
const { VALUE_STYLE, VALUE_MEANING, fitStyle, ROLE_LABEL, runsText, outputName } = require("./presentation.cjs");

const FONT = { name: "Calibri", size: 11 };
const HEAD_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
const INPUT_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7D6" } };
const THIN = { bottom: { style: "thin", color: { argb: "FFE5E7EB" } } };
const fill = (hex) => ({ type: "pattern", pattern: "solid", fgColor: { argb: "FF" + hex } });

function colName(n) {
  let s = "";
  for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function header(ws, row, labels, opts = {}) {
  const r = ws.getRow(row);
  labels.forEach((l, i) => {
    const c = r.getCell(i + 1);
    c.value = l;
    c.font = { ...FONT, bold: true };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: "bottom", wrapText: true, horizontal: opts.right && opts.right.includes(i) ? "right" : "left" };
    c.border = THIN;
  });
  r.height = opts.height || 30;
}

function table(ws, labels, rows, opts = {}) {
  const start = opts.start || 1;
  header(ws, start, labels, opts);
  rows.forEach((vals, i) => {
    const r = ws.getRow(start + 1 + i);
    vals.forEach((v, j) => {
      const c = r.getCell(j + 1);
      c.value = v;
      c.font = FONT;
      c.alignment = { vertical: "top", wrapText: !!(opts.wrap && opts.wrap.includes(j)) };
      c.border = THIN;
    });
  });
  if (opts.widths) opts.widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: start, xSplit: opts.freezeCols || 0 }];
  if (rows.length) ws.autoFilter = { from: { row: start, column: 1 }, to: { row: start + rows.length, column: labels.length } };
}

function styleValue(c, value) {
  const s = VALUE_STYLE[value];
  if (!s) return;
  c.fill = fill(s.bg);
  c.font = { ...FONT, color: { argb: "FF" + s.fg }, bold: true };
  c.alignment = { horizontal: "center", vertical: "middle" };
}

async function main(runDir) {
  const R = JSON.parse(fs.readFileSync(path.join(runDir, "report", "report.json"), "utf8"));
  const V = R.vendors;
  const caps = R.capabilities;
  const wb = new ExcelJS.Workbook();
  wb.creator = `${outputName(R)} skill`;
  wb.calcProperties.fullCalcOnLoad = true;
  wb.created = new Date(R.date);

  // About
  const about = wb.addWorksheet("About");
  about.getColumn(1).width = 22;
  about.getColumn(2).width = 110;
  const aboutRows = [
    [R.title, ""],
    ["Date", R.date],
    ["Status", [R.run_status, R.status_note].filter(Boolean).join(" · ")],
    ["Question", R.question],
    ["Vendors", V.map((v) => v.name).join(", ")],
    ["Capabilities", `${caps.length} in ${new Set(caps.map((c) => c.group)).size} groups`],
    ["", ""],
    ["Sheet", "Content"],
    ["Findings", "The written findings"],
    ["Matrix", "Value per capability and vendor; hover a cell for evidence and source"],
    ["Evidence", "One row per cell with value, source link, source type, fetch date, evidence and verification"],
    ["Fit", "Fit per segment and vendor, as formulas"],
    ["Settings", "Score per value. Yellow cells are inputs: change them and Fit recalculates"],
    ["Weights", "Weight per capability and segment, and which capabilities each fit scope includes. Yellow cells are inputs"],
    ["Scores", "Matrix values turned into scores through Settings"],
    ["Decision", "Proposed or decided path per requirement: buy, integrate, extend, build or drop"],
    ["Must-haves", "Must-have requirements a vendor rates not found (knockout) or partial (check)"],
    ["Commercials", "Pricing, sources and 3-year cost estimates with their assumptions"],
    ["Gaps", "Capabilities of the own product or current system rated partial or not found, ranked by accounts exposed"],
    ["Comparisons", "Capabilities where a vendor and the own product or current system differ by half a point or more"],
    ["Demand", "Per capability: how many competitors build it, and the share of top-tier accounts whose installed system has it"],
    ["Stories", "User stories unbundled from competitor implementations, with acceptance criteria, sources and the proposed path"],
    ["Segments, Installed", "The account base by segment and the vendors installed there"],
    ["Rating basis", "Cells per value and source type per vendor"],
    ["", ""],
    ["Value", "Meaning"],
    ...R.values.map((v) => [v, VALUE_MEANING[v]]),
  ];
  aboutRows.forEach((vals, i) => {
    const r = about.getRow(i + 1);
    r.getCell(1).value = vals[0];
    r.getCell(2).value = vals[1];
    r.getCell(1).font = { ...FONT, bold: i === 0 || vals[0] === "Sheet" || vals[0] === "Value" || i < 6 };
    r.getCell(2).font = { ...FONT, bold: vals[0] === "Sheet" || vals[0] === "Value" };
    r.getCell(2).alignment = { wrapText: true, vertical: "top" };
    if (VALUE_STYLE[vals[0]]) styleValue(r.getCell(1), vals[0]);
  });
  about.getRow(1).getCell(1).font = { ...FONT, size: 14, bold: true };

  // Findings
  const fw = wb.addWorksheet("Findings");
  fw.getColumn(1).width = 120;
  let fr = 1;
  const put = (text, font = {}, indent = 0) => {
    const c = fw.getRow(fr++).getCell(1);
    c.value = text;
    c.font = { ...FONT, ...font };
    c.alignment = { wrapText: true, vertical: "top", indent };
  };
  for (const b of R.findings) {
    if (b.type === "heading") {
      if (fr > 1) fr++;
      put(b.text, { bold: true, size: b.level <= 2 ? 13 : 11 });
    } else if (b.type === "paragraph") put(runsText(b.runs));
    else if (b.type === "list") b.items.forEach((it, i) => put(`${b.ordered ? i + 1 + "." : "•"} ${runsText(it.runs)}`, {}, 1 + it.depth * 2));
    else if (b.type === "table") {
      put(b.header.map(runsText).join("  |  "), { bold: true });
      for (const row of b.rows) put(row.map(runsText).join("  |  "));
    }
  }

  // Matrix
  const mx = wb.addWorksheet("Matrix");
  header(mx, 1, ["ID", "Group", "Capability", ...V.map((v) => v.name)], { height: 45 });
  caps.forEach((c, i) => {
    const r = mx.getRow(i + 2);
    r.getCell(1).value = c.id;
    r.getCell(2).value = c.group;
    r.getCell(3).value = c.capability;
    r.getCell(3).note = c.definition;
    V.forEach((v, j) => {
      const x = R.cells[v.slug][c.id];
      const cell = r.getCell(4 + j);
      cell.value = x.value;
      styleValue(cell, x.value);
      cell.note = `${x.evidence}\n\nSource (${x.source_type}${x.fetched ? ", " + x.fetched : ""}): ${x.source_url}\nVerification: ${x.verification}${x.corrected_from ? " (corrected from " + x.corrected_from + ")" : ""}`;
    });
    [1, 2, 3].forEach((k) => (r.getCell(k).font = FONT));
  });
  mx.getColumn(1).width = 6;
  mx.getColumn(2).width = 22;
  mx.getColumn(3).width = 38;
  V.forEach((_, j) => (mx.getColumn(4 + j).width = 13));
  mx.views = [{ state: "frozen", xSplit: 3, ySplit: 1 }];
  mx.autoFilter = { from: { row: 1, column: 1 }, to: { row: caps.length + 1, column: 3 + V.length } };

  // Evidence
  const ev = wb.addWorksheet("Evidence");
  const evRows = [];
  for (const c of caps) for (const v of V) {
    const x = R.cells[v.slug][c.id];
    const first = x.source_url.split(/\s+/)[0];
    evRows.push([c.id, c.capability, v.name, x.value, x.source_type, /^https?:\/\//.test(first) ? { text: x.source_url, hyperlink: first } : x.source_url, x.fetched, x.evidence, x.verification, x.corrected_from]);
  }
  table(ev, ["ID", "Capability", "Vendor", "Value", "Source type", "Source", "Fetched", "Evidence", "Verification", "Corrected from"], evRows, { widths: [6, 30, 20, 12, 13, 40, 11, 70, 13, 12], wrap: [7], freezeCols: 3 });
  evRows.forEach((r, i) => {
    styleValue(ev.getRow(i + 2).getCell(4), r[3]);
    if (typeof r[5] === "object") ev.getRow(i + 2).getCell(6).font = { ...FONT, color: { argb: "FF1E3A8A" }, underline: true };
  });

  // Settings
  const st = wb.addWorksheet("Settings");
  table(st, ["Value", "Score"], R.values.map((v) => [v, R.scores[v]]), { widths: [16, 10] });
  R.values.forEach((v, i) => {
    styleValue(st.getRow(i + 2).getCell(1), v);
    st.getRow(i + 2).getCell(2).fill = INPUT_FILL;
  });
  const setRange = `Settings!$A$2:$A$${R.values.length + 1}`;
  const setScores = `Settings!$B$2:$B$${R.values.length + 1}`;

  // Weights: ID, Capability, needed_by, scope, one 0/1 column per fit scope, one column per segment
  const segs = [...new Set(R.fit.map((f) => f.segment))];
  const wsW = wb.addWorksheet("Weights");
  const scopeCols = R.fit_scopes.map((s) => `In: ${s.label}`);
  table(
    wsW,
    ["ID", "Capability", "needed_by", "Scope", ...scopeCols, ...segs],
    caps.map((c) => [c.id, c.capability, c.needed_by, c.scope, ...R.fit_scopes.map((s) => (s.caps.includes(c.id) ? 1 : 0)), ...segs.map((s) => (R.weights[c.id] ? R.weights[c.id][s] ?? 0 : 0))]),
    { widths: [6, 36, 26, 16, ...scopeCols.map(() => 12), ...segs.map(() => 14)], freezeCols: 2, height: 45 },
  );
  caps.forEach((_, i) => {
    for (let j = 0; j < scopeCols.length + segs.length; j++) wsW.getRow(i + 2).getCell(5 + j).fill = INPUT_FILL;
  });

  // Scores
  const sc = wb.addWorksheet("Scores");
  header(sc, 1, ["ID", ...V.map((v) => v.name)], { height: 45 });
  caps.forEach((c, i) => {
    const r = sc.getRow(i + 2);
    r.getCell(1).value = c.id;
    V.forEach((v, j) => {
      const m = `Matrix!${colName(3 + j)}${i + 2}`;
      r.getCell(2 + j).value = { formula: `IFERROR(INDEX(${setScores},MATCH(${m},${setRange},0)),0)`, result: R.scores[R.cells[v.slug][c.id].value] };
      r.getCell(2 + j).font = { ...FONT, color: { argb: "FF6B7280" } };
    });
  });
  sc.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];

  // Fit
  const fit = wb.addWorksheet("Fit");
  fit.getColumn(1).width = 34;
  fit.getColumn(2).width = 11;
  fit.getColumn(3).width = 11;
  V.forEach((_, j) => (fit.getColumn(4 + j).width = 13));
  const last = caps.length + 1;
  let row = 1;
  R.fit_scopes.forEach((s, si) => {
    const t = fit.getRow(row++).getCell(1);
    t.value = `Fit by segment: ${s.label} (${s.caps.length} capabilities)`;
    t.font = { ...FONT, bold: true, size: 12 };
    header(fit, row, ["Segment", "Accounts", "Top tier", ...V.map((v) => v.name)], { height: 45, right: [1, 2] });
    row++;
    const inCol = colName(4 + si);
    for (const seg of segs) {
      const f = R.fit.find((x) => x.scope === s.label && x.segment === seg);
      if (!f) continue;
      const r = fit.getRow(row);
      r.getCell(1).value = seg;
      r.getCell(2).value = f.accounts;
      r.getCell(3).value = f.top;
      const wCol = colName(4 + scopeCols.length + segs.indexOf(seg));
      V.forEach((v, j) => {
        const sCol = colName(1 + j);
        const rng = (sheet, col) => `${sheet}!$${col}$2:$${col}$${last}`;
        const formula = `IFERROR(ROUND(100*SUMPRODUCT(${rng("Weights", inCol)},${rng("Weights", wCol)},${rng("Scores", sCol)})/SUMPRODUCT(${rng("Weights", inCol)},${rng("Weights", wCol)}),0),"")`;
        const c = r.getCell(4 + j);
        c.value = { formula, result: f.values[v.slug] ?? "" };
        const fs_ = fitStyle(f.values[v.slug]);
        c.fill = fill(fs_.bg);
        c.font = { ...FONT, color: { argb: "FF" + fs_.fg } };
        c.alignment = { horizontal: "right" };
      });
      [1, 2, 3].forEach((k) => (r.getCell(k).font = FONT));
      row++;
    }
    row++;
  });
  fit.getRow(row).getCell(1).value = "Cell colours show the value at the time of writing. Change scores on Settings or weights on Weights and the numbers recalculate.";
  fit.getRow(row).getCell(1).font = { ...FONT, italic: true, color: { argb: "FF6B7280" } };
  fit.views = [{ state: "frozen", xSplit: 1 }];

  // Gaps, Comparisons, Segments, Installed, Rating basis, Cross-check
  const plain = (name, rows, widths, wrap = []) => {
    if (!rows.length) return;
    const ws = wb.addWorksheet(name);
    const keys = Object.keys(rows[0]);
    table(ws, keys.map((k) => k.replace(/_/g, " ")), rows.map((r) => keys.map((k) => (/^\d+(\.\d+)?$/.test(r[k]) ? Number(r[k]) : r[k]))), { widths: widths || keys.map(() => 16), wrap, height: 32 });
    return ws;
  };
  const gws = plain("Gaps", R.gaps, [7, 32, 12, 40, 12, 12, 40, 70], [3, 6, 7]);
  if (gws) R.gaps.forEach((g, i) => styleValue(gws.getRow(i + 2).getCell(3), g.own_value));
  const cws = plain("Comparisons", R.comparisons, [24, 20, 7, 36, 14, 14]);
  if (cws) R.comparisons.forEach((g, i) => { styleValue(cws.getRow(i + 2).getCell(5), g.vendor_value); styleValue(cws.getRow(i + 2).getCell(6), g.own_value); });
  const dws = plain("Demand", R.demand.map((d) => ({ rank: d.rank, cap_id: d.cap_id, capability: d.capability, own_value: d.own_value, vendors_native: d.vendors_native, vendors_offering: d.vendors_offering, vendors_total: d.vendors_total, native_at: d.native_at, core_segments: d.core_segments, top_tier_covered: d.top_tier_covered, top_tier_covered_share: d.top_tier_covered_share, accounts_covered: d.accounts_covered, covered_share: d.covered_share })), [6, 7, 32, 12, 10, 10, 10, 40, 36, 12, 12, 12, 12], [7, 8]);
  if (dws) R.demand.forEach((d, i) => {
    styleValue(dws.getRow(i + 2).getCell(4), d.own_value);
    for (const k of [11, 13]) dws.getRow(i + 2).getCell(k).numFmt = "0%";
  });
  if (R.stories.length) {
    const sws = wb.addWorksheet("Stories");
    const name = (v) => (V.find((x) => x.slug === v) || { name: v }).name;
    table(
      sws,
      ["Story", "Capability", "Role", "Segments", "Story text", "Acceptance criteria", "Seen at", "Commonality", R.own_label + " today", "Gap", "Proposed path", "Status", "Sources"],
      R.stories.map((s) => [s.story_id, s.cap_id, s.role, s.segments, s.story, s.acceptance.map((a) => "• " + a).join("\n"), s.seen_at.map(name).join(", "), s.commonality, s.own_today, s.gap, s.fix_path, s.status, s.sources.join("\n")]),
      { widths: [9, 9, 20, 24, 50, 60, 24, 13, 40, 9, 12, 12, 45], wrap: [3, 4, 5, 6, 8, 12], freezeCols: 1, height: 30 },
    );
  }
  plain("Decision", R.decisions.map((d) => ({ requirement: d.cap_id === "overall" ? "Overall" : `${d.cap_id} ${d.capability}`, priority: d.priority, path: d.path, option: d.option_names, effort: d.effort, status: d.status, rationale: d.rationale })), [36, 10, 11, 28, 8, 11, 80], [6]);
  const kws = plain("Must-haves", R.knockouts, [26, 7, 34, 12, 20, 80, 16], [5]);
  if (kws) R.knockouts.forEach((k, i) => styleValue(kws.getRow(i + 2).getCell(4), k.value));
  const mws = plain("Commercials", R.commercials.map((c) => ({ vendor: c.vendor_name, pricing_model: c.pricing_model, list_price: c.list_price, currency: c.currency, period: c.period, tco_3y: c.tco_3y, tco_assumptions: c.tco_assumptions, source_url: c.source_url, fetched: c.fetched, notes: c.notes })), [24, 28, 12, 9, 10, 12, 50, 40, 11, 40], [6, 9]);
  if (mws) R.commercials.forEach((c, i) => { for (const k of [3, 6]) mws.getRow(i + 2).getCell(k).numFmt = "#,##0.00####"; if (/^https?:\/\//.test(c.source_url)) mws.getRow(i + 2).getCell(8).value = { text: c.source_url, hyperlink: c.source_url }; });
  plain("Segments", R.segments, [30, 11, 11, ...Object.keys(R.segments[0] || {}).slice(3).map(() => 14)]);
  plain("Installed", R.segment_vendors, [30, 30, 11, 11]);
  plain("Rating basis", R.depth, [26, ...Object.keys(R.depth[0] || {}).slice(1).map(() => 12)]);
  plain("Cross-check", R.crosscheck, [26, 10, 12, 10, 12, 12, 14]);
  const vws = plain("Vendors", V.map((v) => ({ vendor: v.name, relation: ROLE_LABEL[v.role] || v.role, group: v.group, accounts_installed: v.installed.accounts, top_tier_installed: v.installed.top, website: v.website })), [26, 22, 30, 12, 12, 40]);
  if (vws) V.forEach((v, i) => { if (/^https:\/\//.test(v.website)) vws.getRow(i + 2).getCell(6).value = { text: v.website, hyperlink: v.website }; });

  const out = path.join(runDir, "report", `${outputName(R)}.xlsx`);
  await wb.xlsx.writeFile(out);
  return out;
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node render-xlsx.cjs <run-dir>");
  main(runDir).then(
    (out) => console.log(out),
    (e) => {
      console.error(`render-xlsx: ${e.message}`);
      process.exit(1);
    },
  );
}

module.exports = { main, colName };
