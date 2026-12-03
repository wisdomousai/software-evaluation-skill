#!/usr/bin/env node
"use strict";

/**
 * Builds the segment files from the account snapshot.
 * Usage: node segments.cjs <run-dir>
 *
 * Without accounts.csv, and with a priority column in capabilities.csv (an evaluation), it writes
 * only segment_weights.csv with one column (weight_label, default "Overall") from the priorities:
 * must 3, should 2, could 1, won't 0, or run-metadata.json priority_weights.
 *
 * Reads:  accounts.csv, capabilities.csv, vendors.json, run-metadata.json (optional
 *         keys: thresholds {high, low}, top_tiers, segment_order), inputs/SNAPSHOT.txt.
 * Writes: segments.csv, segment_weights.csv, segment_vendors.csv, segments.md.
 *
 * Weight of a capability in a segment, from its needed_by rule:
 *   all                      1
 *   op:<operation>           2 if at least thresholds.high of the segment's accounts list the
 *                            operation, 1 if at least thresholds.low, else 0
 *   share:<col>=<v1>,<v2>    the same thresholds on the share of accounts whose <col> is one of the values
 *   several parts a|b        the highest of them
 */

const fs = require("node:fs");
const { DEFAULT_PRIORITY_WEIGHTS, readCsv, writeCsv, readJsonIfExists, parseRule, splitList, runFile, loadVendors, usage } = require("./lib.cjs");

/** Without an account list: one weight column from each requirement's priority. */
function priorityWeights(runDir, meta) {
  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
  if (!caps.length || !("priority" in caps[0])) throw new Error("accounts.csv is missing and capabilities.csv has no priority column");
  const pw = { ...DEFAULT_PRIORITY_WEIGHTS, ...(meta.priority_weights || {}) };
  const label = meta.weight_label ?? "Overall";
  if (typeof label !== "string" || !label.trim() || label !== label.trim() || ["cap_id", "capability", "needed_by", "_line", "_width", "__proto__"].includes(label)) throw new Error("invalid weight_label");
  for (const [priority, w] of Object.entries(pw)) {
    if (!Object.hasOwn(DEFAULT_PRIORITY_WEIGHTS, priority) || !Number.isSafeInteger(w) || w < 0 || (priority === "won't" && w !== 0)) {
      throw new Error(`invalid priority weight for ${priority}`);
    }
  }
  for (const c of caps) if (!Object.hasOwn(pw, c.priority)) throw new Error(`${c.id}: unknown priority ${c.priority}`);
  if (!caps.some((c) => pw[c.priority] > 0)) throw new Error("no requirement has a positive weight");
  writeCsv(runFile(runDir, "segment_weights.csv"), ["cap_id", "capability", "needed_by", label], caps.map((c) => [c.id, c.capability, c.needed_by, pw[c.priority]]));
  for (const file of ["segments.csv", "segment_vendors.csv", "segments.md"]) fs.rmSync(runFile(runDir, file), { force: true });
  return { accounts: 0, segments: [label] };
}

function main(runDir) {
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  if (!fs.existsSync(runFile(runDir, "accounts.csv"))) return priorityWeights(runDir, meta);
  const high = (meta.thresholds && meta.thresholds.high) ?? 0.5;
  const low = (meta.thresholds && meta.thresholds.low) ?? 0.2;
  if (![low, high].every(Number.isFinite) || low < 0 || low > high || high > 1) throw new Error("thresholds must satisfy 0 <= low <= high <= 1");
  const topTiers = new Set(meta.top_tiers || []);
  const { header, rows } = readCsv(runFile(runDir, "accounts.csv"));
  for (const col of ["account_id", "segment", "operations", "vendors"]) {
    if (!header.includes(col)) throw new Error(`accounts.csv: missing column ${col}`);
  }
  if (!rows.length) throw new Error("accounts.csv has no accounts");
  if (meta.mode === "evaluation") throw new Error("evaluation uses priority weights. Keep the account snapshot in inputs/.");
  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
  const V = loadVendors(runDir);

  const rules = new Map();
  const ops = new Set();
  for (const c of caps) {
    const { parts, errors } = parseRule(c.needed_by);
    if (errors.length) throw new Error(`capabilities.csv ${c.id}: ${errors.join("; ")}`);
    for (const p of parts) {
      if (p.kind === "op") ops.add(p.op);
      if (p.kind === "share" && !header.includes(p.column)) throw new Error(`capabilities.csv ${c.id}: accounts.csv has no column ${p.column}`);
    }
    rules.set(c.id, parts);
  }
  const opList = [...ops].sort();

  const seen = new Set();
  const segs = new Map();
  const order = [...new Set(meta.segment_order || [])];
  for (const r of rows) {
    if (!r.account_id) throw new Error(`accounts.csv line ${r._line}: empty account_id`);
    if (seen.has(r.account_id)) throw new Error(`accounts.csv line ${r._line}: duplicate account_id ${r.account_id}`);
    seen.add(r.account_id);
    if (!r.segment) throw new Error(`accounts.csv line ${r._line}: empty segment`);
    if (!segs.has(r.segment)) {
      segs.set(r.segment, { n: 0, top: 0, none: 0, ops: new Map(), rows: [], vendors: new Map(), vendorsTop: new Map() });
      if (!order.includes(r.segment)) order.push(r.segment);
    }
    const d = segs.get(r.segment);
    const isTop = topTiers.has(r.tier);
    d.n++;
    if (isTop) d.top++;
    d.rows.push(r);
    for (const o of new Set(splitList(r.operations).map((s) => s.toLowerCase()))) d.ops.set(o, (d.ops.get(o) || 0) + 1);
    const found = new Set();
    for (const name of splitList(r.vendors)) {
      if (V.notVendors.has(name.toLowerCase())) continue;
      const v = V.byName.get(name.toLowerCase());
      found.add(v ? V.canonical(v).name : name);
    }
    if (!found.size) d.none++;
    for (const name of found) {
      d.vendors.set(name, (d.vendors.get(name) || 0) + 1);
      if (isTop) d.vendorsTop.set(name, (d.vendorsTop.get(name) || 0) + 1);
    }
  }
  const segNames = order.filter((s) => segs.has(s));

  const level = (share) => (share >= high ? 2 : share >= low ? 1 : 0);
  const weight = (parts, d) => {
    let best = 0;
    for (const p of parts) {
      let w = 0;
      if (p.kind === "all") w = 1;
      else if (p.kind === "op") w = level((d.ops.get(p.op) || 0) / d.n);
      else if (p.kind === "share") w = level(d.rows.filter((r) => p.values.includes(r[p.column])).length / d.n);
      best = Math.max(best, w);
    }
    return best;
  };
  const byCount = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  writeCsv(
    runFile(runDir, "segments.csv"),
    ["segment", "accounts", "top_tier_accounts", ...opList.map((o) => `share_${o.replace(/[^a-z0-9]+/g, "_")}`), "no_vendor_detected", "top_vendors"],
    segNames.map((s) => {
      const d = segs.get(s);
      return [s, d.n, d.top, ...opList.map((o) => ((d.ops.get(o) || 0) / d.n).toFixed(3)), d.none, byCount(d.vendors).slice(0, 10).map(([v, c]) => `${v} ${c}`).join("; ")];
    }),
  );
  writeCsv(
    runFile(runDir, "segment_weights.csv"),
    ["cap_id", "capability", "needed_by", ...segNames],
    caps.map((c) => [c.id, c.capability, c.needed_by, ...segNames.map((s) => weight(rules.get(c.id), segs.get(s)))]),
  );
  const sv = [];
  for (const s of segNames) for (const [v, c] of byCount(segs.get(s).vendors)) sv.push([s, v, c, segs.get(s).vendorsTop.get(v) || 0]);
  writeCsv(runFile(runDir, "segment_vendors.csv"), ["segment", "vendor", "accounts", "top_tier_accounts"], sv);

  const snapFile = runFile(runDir, "inputs", "SNAPSHOT.txt");
  const snap = fs.existsSync(snapFile) ? fs.readFileSync(snapFile, "utf8").trim() : "no snapshot note";
  const total = rows.length;
  const pct = (n, d) => `${Math.round((100 * n) / d)}%`;
  const L = [
    "# Segments",
    "",
    `Built by \`segments.cjs\` from \`accounts.csv\` (${snap}; ${total.toLocaleString("en-US")} accounts). Weight thresholds: ${high} and ${low}.${topTiers.size ? ` Top tiers: ${[...topTiers].join(", ")}.` : ""}`,
    "",
    "## Accounts",
    "",
    "| Segment | Accounts | Top tier | No vendor detected |",
    "|---|---:|---:|---:|",
    ...segNames.map((s) => {
      const d = segs.get(s);
      return `| ${s} | ${d.n.toLocaleString("en-US")} | ${d.top.toLocaleString("en-US")} | ${d.none.toLocaleString("en-US")} |`;
    }),
  ];
  if (opList.length) {
    L.push("", "## Operations (share of accounts)", "", `| Segment | ${opList.join(" | ")} |`, `|---|${opList.map(() => "---:|").join("")}`);
    for (const s of segNames) {
      const d = segs.get(s);
      L.push(`| ${s} | ${opList.map((o) => pct(d.ops.get(o) || 0, d.n)).join(" | ")} |`);
    }
  }
  L.push("", "## Installed vendors", "", "Accounts per vendor, top tier in brackets. Eight per segment; all in `segment_vendors.csv`.", "", "| Segment | Vendors |", "|---|---|");
  for (const s of segNames) {
    const d = segs.get(s);
    L.push(`| ${s} | ${byCount(d.vendors).slice(0, 8).map(([v, c]) => `${v} ${c} (${d.vendorsTop.get(v) || 0})`).join("; ")} |`);
  }
  L.push("", "## Capability weights", "", "Full table in `segment_weights.csv`.", "");
  fs.writeFileSync(runFile(runDir, "segments.md"), L.join("\n"));
  return { accounts: total, segments: segNames };
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node segments.cjs <run-dir>");
  try {
    const r = main(runDir);
    console.log(`${r.accounts} accounts in ${r.segments.length} segments: ${r.segments.join(", ")}`);
  } catch (e) {
    console.error(`segments: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };
