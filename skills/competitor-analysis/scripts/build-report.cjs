#!/usr/bin/env node
"use strict";

/**
 * Collects the run into report/report.json, the one input of every renderer.
 * Usage: node build-report.cjs <run-dir>
 *
 * Reads FINDINGS.md (the Markdown subset in OUTPUTS.md), run-metadata.json, vendors.json,
 * capabilities.csv, feature-matrix.csv, fit-matrix.csv, gaps.csv, comparisons.csv, depth.csv,
 * segments.csv, segment_vendors.csv, segment_weights.csv, profiles/<slug>.md and, when present,
 * crosscheck/agreement.csv, demand.csv, stories.csv and app ratings (ratings.csv).
 * Run build-matrices.cjs and demand.cjs first.
 */

const fs = require("node:fs");
const { VALUES, readCsv, readJsonIfExists, scores, runFile, loadVendors, usage } = require("./lib.cjs");

/** Parses inline Markdown: **bold**, *italic*, `code`, [text](url). Returns runs. */
function inline(text) {
  const runs = [];
  const re = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*([^*\s][^*]*)\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    if (m[1]) runs.push({ text: m[2], bold: true });
    else if (m[3]) runs.push({ text: m[4], code: true });
    else if (m[5]) runs.push({ text: m[6], link: m[7] });
    else if (m[8]) runs.push({ text: m[9], italic: true });
    last = re.lastIndex;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs;
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** Parses the Markdown subset into blocks: heading, paragraph, list, table. */
function parseMarkdown(md) {
  const lines = md.replace(/\r/g, "").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push({ type: "heading", level: h[1].length, text: h[2].trim() });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const header = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c) => (/:$/.test(c) ? "right" : "left"));
      const rows = [];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitRow(lines[i++]).map(inline));
      blocks.push({ type: "table", header: header.map(inline), align, rows });
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && (/^\s*([-*]|\d+\.)\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const l = lines[i];
        const depth = Math.floor(l.match(/^\s*/)[0].length / 2);
        const text = l.replace(/^\s*([-*]|\d+\.)\s+/, "").trim();
        if (/^\s*([-*]|\d+\.)\s+/.test(l)) items.push({ depth: Math.min(depth, 2), runs: inline(text) });
        else items[items.length - 1].runs.push({ text: " " + l.trim() });
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    const para = [lines[i++].trim()];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s/.test(lines[i]) && !/^\s*\|/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) para.push(lines[i++].trim());
    blocks.push({ type: "paragraph", runs: inline(para.join(" ")) });
  }
  return blocks;
}

function optionalCsv(runDir, ...p) {
  const f = runFile(runDir, ...p);
  return fs.existsSync(f) ? readCsv(f).rows.map(({ _line, _width, ...r }) => r) : [];
}

function main(runDir) {
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  const V = loadVendors(runDir);
  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows.map(({ _line, _width, ...r }) => r);
  const matrix = readCsv(runFile(runDir, "feature-matrix.csv")).rows;
  if (!caps.length || !V.matrix.length) throw new Error("report needs capabilities and matrix vendors");
  const findingsFile = runFile(runDir, "FINDINGS.md");
  if (!fs.existsSync(findingsFile)) throw new Error("FINDINGS.md is missing");
  const findings = parseMarkdown(fs.readFileSync(findingsFile, "utf8"));
  const titleBlock = findings[0] && findings[0].type === "heading" && findings[0].level === 1 ? findings.shift() : null;

  const cells = Object.create(null);
  for (const r of matrix) {
    (cells[r.vendor_slug] ||= {})[r.cap_id] = {
      value: r.value,
      source_type: r.source_type,
      source_url: r.source_url,
      fetched: r.fetched,
      evidence: r.evidence,
      verification: r.verification,
      corrected_from: r.corrected_from,
    };
  }
  for (const v of V.matrix) for (const c of caps) {
    if (!VALUES.includes(cells[v.slug]?.[c.id]?.value)) throw new Error(`feature-matrix.csv: missing or invalid rating for ${v.slug}/${c.id}`);
  }
  const sv = optionalCsv(runDir, "segment_vendors.csv");
  const installed = (name) => {
    const rows = sv.filter((r) => r.vendor === name);
    if (!sv.length && !fs.existsSync(runFile(runDir, "accounts.csv"))) return { accounts: null, top: null };
    return { accounts: rows.reduce((a, r) => a + Number(r.accounts), 0), top: rows.reduce((a, r) => a + Number(r.top_tier_accounts), 0) };
  };
  const vendors = V.matrix.map((v) => {
    const pf = runFile(runDir, "profiles", `${v.slug}.md`);
    return {
      slug: v.slug,
      name: v.name,
      role: v.role,
      website: v.website || "",
      group: v.group || "",
      own: v.slug === V.own,
      installed: installed(v.name),
      profile: fs.existsSync(pf) ? parseMarkdown(fs.readFileSync(pf, "utf8")) : [],
    };
  });
  const weights = {};
  const wRows = optionalCsv(runDir, "segment_weights.csv");
  for (const r of wRows) {
    const { cap_id, capability, needed_by, ...segs } = r;
    weights[cap_id] = Object.fromEntries(Object.entries(segs).map(([k, v]) => [k, Number(v)]));
  }
  const fitRows = optionalCsv(runDir, "fit-matrix.csv");
  if (!fitRows.length || !wRows.length) throw new Error("report needs fit-matrix.csv and segment_weights.csv with rows");
  const nameToSlug = new Map(V.matrix.map((v) => [v.name, v.slug]));
  const fit = fitRows.map((r) => ({
    scope: r.scope,
    segment: r.segment,
    accounts: r.accounts === "" ? null : Number(r.accounts),
    top: r.top_tier_accounts === "" ? null : Number(r.top_tier_accounts),
    values: Object.fromEntries(Object.entries(r).filter(([k]) => nameToSlug.has(k)).map(([k, v]) => [nameToSlug.get(k), v === "" ? null : Number(v)])),
  }));
  const scopeDefs = meta.fit_scopes || { "all capabilities": "*" };
  const sources = Object.create(null);
  for (const r of matrix) for (const u of r.source_url.split(/\s+/).filter(Boolean)) ((sources[r.vendor_slug] ||= {})[u] ||= new Set()).add(r.source_type);

  const report = {
    format: "competitor-analysis-report/1",
    title: (titleBlock && titleBlock.text) || meta.report_title || (meta.mode === "evaluation" ? "Software evaluation" : `Competitor analysis of ${meta.own_product || V.own}`),
    date: meta.date || new Date().toISOString().slice(0, 10),
    status_note: [meta.status_note, meta.run_status === "incomplete" ? meta.incomplete_reason : ""].filter(Boolean).join(" · "),
    own: V.own || null,
    mode: meta.mode || "competitor",
    own_label: (meta.mode || "competitor") === "evaluation" ? "Current system" : "Own product",
    question: meta.question || "",
    profile: meta.profile || "",
    run_status: meta.run_status || "",
    values: VALUES,
    scores: scores(meta),
    findings,
    capabilities: caps,
    vendors,
    cells,
    segments: optionalCsv(runDir, "segments.csv"),
    segment_vendors: sv,
    weights,
    fit_scopes: Object.entries(scopeDefs).map(([label, def]) => ({ label, caps: def === "*" ? caps.map((c) => c.id) : caps.filter((c) => (Array.isArray(def) ? def : [def]).includes(c.scope)).map((c) => c.id), def })),
    fit,
    gaps: optionalCsv(runDir, "gaps.csv"),
    comparisons: optionalCsv(runDir, "comparisons.csv"),
    depth: optionalCsv(runDir, "depth.csv"),
    crosscheck: optionalCsv(runDir, "crosscheck", "agreement.csv"),
    demand: optionalCsv(runDir, "demand.csv"),
    knockouts: optionalCsv(runDir, "knockouts.csv").map((r) => ({
      ...r,
      result: r.result === "knockout" ? "Open must-have" : "Check partial coverage",
      verification: r.verification || cells[nameToSlug.get(r.vendor)]?.[r.cap_id]?.verification || "not sampled",
    })),
    decisions: optionalCsv(runDir, "decisions.csv").map((d) => {
      const c = caps.find((x) => x.id === d.cap_id);
      return { ...d, capability: c ? c.capability : "Overall", priority: c ? c.priority || "" : "", option_names: d.option.split(/\s*;\s*/).filter(Boolean).map((s) => (V.bySlug.get(s) || { name: s }).name).join(", ") };
    }),
    commercials: optionalCsv(runDir, "commercials.csv").map((c) => ({ ...c, vendor_name: (V.bySlug.get(c.vendor) || { name: c.vendor }).name })),
    stories: optionalCsv(runDir, "stories.csv").map((s) => ({ ...s, acceptance: s.acceptance.split("\n").map((x) => x.trim()).filter(Boolean), seen_at: s.seen_at.split(/[\s;]+/).filter(Boolean), sources: s.sources.split(/\s+/).filter(Boolean) })),
    ratings: optionalCsv(runDir, "ratings.csv"),
    sources: Object.fromEntries(Object.entries(sources).map(([v, m]) => [v, Object.entries(m).map(([url, t]) => ({ url, types: [...t] }))])),
  };
  fs.mkdirSync(runFile(runDir, "report"), { recursive: true });
  fs.writeFileSync(runFile(runDir, "report", "report.json"), JSON.stringify(report, null, 1) + "\n");
  return report;
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node build-report.cjs <run-dir>");
  try {
    const r = main(runDir);
    console.log(`report/report.json: ${r.vendors.length} vendors, ${r.capabilities.length} capabilities, ${r.findings.length} findings blocks`);
  } catch (e) {
    console.error(`build-report: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main, parseMarkdown, inline };
