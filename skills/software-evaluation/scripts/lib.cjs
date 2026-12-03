"use strict";

/**
 * Shared helpers for the competitor-analysis scripts: CSV reading and
 * writing (RFC 4180), JSON reading, run-file paths, value scores and the
 * needed_by rule grammar. No dependencies beyond Node.
 */

const fs = require("node:fs");
const path = require("node:path");

const VALUES = ["native", "integration", "partial", "not found"];
const PRIORITIES = ["must", "should", "could", "won't"];
const DEFAULT_PRIORITY_WEIGHTS = Object.freeze({ must: 3, should: 2, could: 1, "won't": 0 });
const DEFAULT_SCORES = Object.freeze({ native: 1, integration: 0.75, partial: 0.5, "not found": 0 });
const SOURCE_TYPES = ["docs", "api reference", "product page", "partner page", "review", "archive copy"];
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AGENT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CAP_ID = /^[A-Z]{1,3}[0-9]{2}$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_INPUT_BYTES = 64 * 1024 * 1024;

function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let fieldStarted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (closed && ![",", "\r", "\n"].includes(c)) throw new Error("unexpected text after a quoted field");
    if (c === '"' && fieldStarted) throw new Error("quote inside an unquoted field");
    if (c === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
      fieldStarted = false;
      closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (fieldStarted || row.length > 1) rows.push(row);
      row = [];
      field = "";
      fieldStarted = false;
      closed = false;
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (quoted) throw new Error("unterminated quoted field");
  if (fieldStarted || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function readText(file) {
  const stat = fs.statSync(file);
  if (stat.size > MAX_INPUT_BYTES) throw new Error(`${file}: larger than ${MAX_INPUT_BYTES} bytes`);
  return fs.readFileSync(file, "utf8");
}

/** Reads a CSV file into {header, rows}; each row is an object keyed by the trimmed header. */
function readCsv(file) {
  const table = parseCsv(readText(file));
  if (!table.length) return { header: [], rows: [] };
  const header = table[0].map((h) => h.trim());
  if (new Set(header).size !== header.length || header.some((h) => !h || ["_line", "_width", "__proto__"].includes(h))) {
    throw new Error(`${file}: empty, duplicate or reserved CSV header`);
  }
  const rows = table.slice(1).map((cells, index) => {
    if (cells.length !== header.length) throw new Error(`${file}: record ${index + 2} has ${cells.length} fields, expected ${header.length}`);
    const row = { _line: index + 2, _width: cells.length };
    header.forEach((h, i) => {
      row[h] = (cells[i] ?? "").trim();
    });
    return row;
  });
  return { header, rows };
}

function csvCell(value) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, header, rows) {
  const lines = [header.map(csvCell).join(",")];
  for (const r of rows) lines.push((Array.isArray(r) ? r : header.map((h) => r[h])).map(csvCell).join(","));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join("\n") + "\n");
}

function readJson(file) {
  return JSON.parse(readText(file));
}

function readJsonIfExists(file, fallback) {
  return fs.existsSync(file) ? readJson(file) : fallback;
}

/** Rounds half up, as Excel's ROUND does for positive numbers. */
function roundHalfUp(x) {
  return Math.round(Number(x.toPrecision(15)));
}

function scores(meta) {
  const s = { ...DEFAULT_SCORES, ...((meta && meta.scores) || {}) };
  for (const v of VALUES) {
    if (!Number.isFinite(s[v]) || s[v] < 0 || s[v] > 1) throw new Error(`run-metadata.json scores.${v} must be a number from 0 to 1`);
  }
  return s;
}

/**
 * Parses a needed_by rule: parts joined by "|". Each part is
 *   all | op:<operation> | share:<column>=<value>[,<value>...]
 * Returns {parts, errors}.
 */
function parseRule(rule) {
  const parts = [];
  const errors = [];
  if (!rule || !rule.trim()) return { parts, errors: ["empty rule"] };
  for (const raw of rule.split("|")) {
    const part = raw.trim();
    if (part === "all") {
      parts.push({ kind: "all" });
      continue;
    }
    const op = /^op:([a-z0-9][a-z0-9 _-]*)$/.exec(part);
    if (op) {
      parts.push({ kind: "op", op: op[1].trim() });
      continue;
    }
    const share = /^share:([a-z0-9_]+)=([^=]+)$/.exec(part);
    if (share) {
      const values = share[2].split(",").map((v) => v.trim());
      if (values.every(Boolean)) {
        parts.push({ kind: "share", column: share[1], values });
        continue;
      }
    }
    errors.push(`bad rule part ${JSON.stringify(part)}`);
  }
  return { parts, errors };
}

function splitList(value) {
  return (value || "").split(";").map((s) => s.trim()).filter(Boolean);
}

function runFile(runDir, ...parts) {
  return path.join(runDir, ...parts);
}

/** Loads vendors.json and returns lookups used by every script. */
function loadVendors(runDir) {
  const doc = readJson(runFile(runDir, "vendors.json"));
  const vendors = Array.isArray(doc.vendors) ? doc.vendors : [];
  const bySlug = new Map(vendors.map((v) => [v.slug, v]));
  const byName = new Map();
  for (const v of vendors) {
    for (const n of [v.name, v.slug, ...(v.aliases || [])]) if (n) byName.set(String(n).toLowerCase(), v);
  }
  const canonical = (v) => {
    let cur = v;
    const seen = new Set();
    while (cur && cur.merged_into && !seen.has(cur.slug)) {
      seen.add(cur.slug);
      cur = bySlug.get(cur.merged_into) || cur;
      if (seen.has(cur.slug)) break;
    }
    return cur;
  };
  const notVendors = new Set((doc.not_vendors || []).map((n) => String(n).toLowerCase()));
  const matrix = vendors.filter((v) => v.in_matrix === true);
  return { doc, vendors, bySlug, byName, canonical, notVendors, matrix, own: doc.own };
}

function usage(text) {
  process.stderr.write(text.trim() + "\n");
  process.exit(2);
}

module.exports = {
  PRIORITIES,
  DEFAULT_PRIORITY_WEIGHTS,
  VALUES,
  DEFAULT_SCORES,
  SOURCE_TYPES,
  SLUG,
  AGENT_ID,
  CAP_ID,
  DAY,
  parseCsv,
  readCsv,
  writeCsv,
  readJson,
  readJsonIfExists,
  roundHalfUp,
  scores,
  parseRule,
  splitList,
  runFile,
  loadVendors,
  usage,
};
