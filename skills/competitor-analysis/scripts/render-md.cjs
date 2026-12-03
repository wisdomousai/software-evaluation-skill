#!/usr/bin/env node
"use strict";

/**
 * Writes report/REPORT.md from report/report.json: the findings, then the appendix tables.
 * Usage: node render-md.cjs <run-dir>
 */

const fs = require("node:fs");
const path = require("node:path");
const { usage } = require("./lib.cjs");
const { VALUE_STYLE, VALUE_MEANING, ROLE_LABEL } = require("./presentation.cjs");

const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

function runs(rs) {
  return rs
    .map((r) => {
      const t = esc(r.text);
      if (r.link) return `[${t}](${r.link})`;
      if (r.code) return `\`${r.text}\``;
      if (r.bold) return `**${t}**`;
      if (r.italic) return `*${t}*`;
      return t;
    })
    .join("");
}

function blocks(bs, shift = 0) {
  const out = [];
  for (const b of bs) {
    if (b.type === "heading") out.push(`${"#".repeat(Math.min(6, b.level + shift))} ${b.text}`, "");
    else if (b.type === "paragraph") out.push(runs(b.runs), "");
    else if (b.type === "list") {
      b.items.forEach((it, i) => out.push(`${"  ".repeat(it.depth)}${b.ordered ? `${i + 1}.` : "-"} ${runs(it.runs)}`));
      out.push("");
    } else if (b.type === "table") {
      out.push(`| ${b.header.map(runs).join(" | ")} |`, `|${b.align.map((a) => (a === "right" ? "---:" : "---")).join("|")}|`);
      for (const r of b.rows) out.push(`| ${r.map(runs).join(" | ")} |`);
      out.push("");
    }
  }
  return out;
}

function table(header, rows, right = []) {
  return [`| ${header.map(esc).join(" | ")} |`, `|${header.map((_, i) => (right.includes(i) ? "---:" : "---")).join("|")}|`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`), ""];
}

function main(runDir) {
  const R = JSON.parse(fs.readFileSync(path.join(runDir, "report", "report.json"), "utf8"));
  const V = R.vendors;
  const L = [`# ${R.title}`, ""];
  if (R.run_status || R.status_note) L.push([R.run_status, R.status_note].filter(Boolean).join(" · "), "");
  L.push(...blocks(R.findings));
  L.push("## Appendix", "");

  L.push("### Feature matrix", "", "Legend: " + R.values.map((v) => `${VALUE_STYLE[v].short} ${v}`).join(", ") + ". Evidence and source for every cell are in the workbook and the page.", "");
  let group = null;
  const header = ["ID", "Capability", ...V.map((v) => v.name)];
  const rows = [];
  for (const c of R.capabilities) {
    if (c.group !== group) {
      group = c.group;
      rows.push([`**${group}**`, "", ...V.map(() => "")]);
    }
    rows.push([c.id, c.capability, ...V.map((v) => VALUE_STYLE[R.cells[v.slug][c.id].value].short)]);
  }
  L.push(...table(header, rows));

  for (const s of R.fit_scopes) {
    const rs = R.fit.filter((f) => f.scope === s.label);
    if (!rs.length) continue;
    L.push(`### Fit by segment: ${s.label}`, "", `${s.caps.length} capabilities. Score 0 to 100, weighted by ${R.segments.length ? "account segment" : "priority"}.`, "");
    L.push(...table(["Segment", "Accounts", ...V.map((v) => v.name)], rs.map((f) => [f.segment, f.accounts, ...V.map((v) => f.values[v.slug] ?? "")]), [1, ...V.map((_, i) => i + 2)]));
  }

  if (R.decisions.length) {
    L.push("### Decision per requirement", "", "Paths: buy, integrate (connect a product to the current system), extend (the current system), build, drop. Status shows whether the owner has decided.", "");
    L.push(...table(["Requirement", "Priority", "Path", "Option", "Effort", "Status", "Rationale"], R.decisions.map((d) => [d.cap_id === "overall" ? "Overall" : `${d.cap_id} ${d.capability}`, d.priority, d.path, d.option_names, d.effort, d.status, d.rationale])));
  }
  if (R.knockouts.length) {
    L.push("### Must-have results", "", "Must-have requirements a vendor rates not found (knockout) or partial (check).", "");
    L.push(...table(["Vendor", "Requirement", "Value", "Result", "Evidence", "Verification"], R.knockouts.map((k) => [k.vendor, `${k.cap_id} ${k.capability}`, k.value, k.result, k.evidence, k.verification])));
  }
  if (R.commercials.length) {
    L.push("### Commercials", "");
    L.push(...table(["Vendor", "Pricing model", "List price", "Period", "3-year cost", "Assumptions", "Source"], R.commercials.map((c) => [c.vendor_name, c.pricing_model, c.list_price ? `${c.currency} ${Number(c.list_price).toLocaleString("en-US")}` : "", c.period, c.tco_3y ? `${c.currency} ${Number(c.tco_3y).toLocaleString("en-US")}` : "", c.tco_assumptions, c.source_url]), [2, 4]));
  }
  if (R.gaps.length) {
    L.push(`### Gaps: ${R.own_label.toLowerCase()}`, "");
    L.push(...table(["Capability", R.own_label, "Top-tier accounts exposed", "Native at", "Evidence"], R.gaps.map((g) => [`${g.cap_id} ${g.capability}`, g.own_value, g.top_tier_in_those_segments, g.competitors_native, g.own_evidence]), [2]));
  }

  if (R.demand.length) {
    L.push("### Demand map", "", "How widely competitors have built each capability, and the share of top-tier accounts with a detected vendor whose system has it. Gaps first.", "");
    L.push(...table(["Rank", "Capability", R.own_label, "Vendors native", "Top-tier accounts covered", "Share"], R.demand.map((d) => [d.rank, `${d.cap_id} ${d.capability}`, d.own_value, `${d.vendors_native} of ${d.vendors_total}`, d.top_tier_covered, d.top_tier_covered_share ? `${Math.round(100 * d.top_tier_covered_share)}%` : ""]), [0, 4, 5]));
  }
  if (R.stories.length) {
    L.push("### Stories", "", "User stories unbundled from competitor implementations of the capabilities above. The proposed path is a suggestion for discussion.", "");
    let cap = null;
    for (const s of R.stories) {
      if (s.cap_id !== cap) {
        cap = s.cap_id;
        const c = R.capabilities.find((x) => x.id === cap);
        L.push(`#### ${cap} ${c ? c.capability : ""}`, "");
      }
      L.push(`**${s.story_id}** ${s.story}`, "", ...s.acceptance.map((a) => `- ${a}`), "");
      L.push(s.sources.join("  "), "");
      L.push(`Seen at: ${s.seen_at.map((v) => (R.vendors.find((x) => x.slug === v) || { name: v }).name).join(", ")} (${s.commonality}). Segments: ${s.segments}. ${R.own_label} today: ${s.own_today} Gap: ${s.gap}. Proposed path: ${s.fix_path}. Status: ${s.status}.`, "");
    }
  }
  L.push("### Vendors", "");
  L.push(...table(["Vendor", "Relation", "Accounts installed", "Website"], V.map((v) => [v.name, ROLE_LABEL[v.role] || v.role, v.installed.accounts, v.website]), [2]));

  if (R.depth.length) {
    L.push("### Rating basis", "", "Cells per value and per source type. A column that rests on product pages is less certain than one that rests on documentation.", "");
    const keys = Object.keys(R.depth[0]);
    L.push(...table(keys.map((k) => k.replace(/_/g, " ")), R.depth.map((d) => keys.map((k) => d[k])), keys.map((_, i) => i).slice(1)));
  }
  if (R.crosscheck.length) {
    L.push("### Cross-check agreement", "");
    const keys = Object.keys(R.crosscheck[0]);
    L.push(...table(keys.map((k) => k.replace(/_/g, " ")), R.crosscheck.map((d) => keys.map((k) => d[k])), keys.map((_, i) => i).slice(1)));
  }
  L.push("### Values", "", ...R.values.map((v) => `- **${v}** (${R.scores[v]}): ${VALUE_MEANING[v]}`), "");
  const out = path.join(runDir, "report", "REPORT.md");
  fs.writeFileSync(out, L.join("\n"));
  return out;
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node render-md.cjs <run-dir>");
  try {
    console.log(main(runDir));
  } catch (e) {
    console.error(`render-md: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };
