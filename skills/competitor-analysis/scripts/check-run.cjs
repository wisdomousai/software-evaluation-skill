#!/usr/bin/env node
"use strict";

/**
 * Checks the files of a run against RECORD-FORMAT.md.
 * Usage:
 *   node check-run.cjs <run-dir> [--final]
 *   node check-run.cjs <run-dir> --fragment <file.csv> --vendor <slug>   (one fragment, for research agents)
 *
 * Checks capabilities.csv, vendors.json, run-metadata.json fit_scopes, segment_weights.csv,
 * every fragment, corrections.csv, verification.json against the verification sample, and
 * progress.json. With --final it also requires a finished run: no planned or running unit,
 * research done for every matrix vendor, a coverage critic, every verification batch, a
 * verdict for every sampled cell, and a claim check of the findings.
 * Exits 1 when any check fails.
 */

const fs = require("node:fs");
const path = require("node:path");
const { PRIORITIES, VALUES, SOURCE_TYPES, SLUG, AGENT_ID, CAP_ID, DAY, readCsv, readJson, readJsonIfExists, parseRule, runFile, usage } = require("./lib.cjs");

const { select, researchRows } = require("./sample-cells.cjs");

function fileInside(dir, relative) {
  if (!relative || path.isAbsolute(relative)) return false;
  const file = path.resolve(dir, relative);
  if (!fs.existsSync(file)) return false;
  const local = path.relative(fs.realpathSync(dir), fs.realpathSync(file));
  return local !== ".." && !local.startsWith(".." + path.sep) && fs.statSync(file).isFile();
}

const CAP_HEADER = ["id", "group", "capability", "definition", "needed_by", "scope"];
const FRAG_HEADER = ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence"];
const CORR_HEADER = ["vendor", "cap_id", "value", "source_url", "source_type", "fetched", "evidence", "reason", "agent_id"];
const ROLES = ["own", "competitor", "partner", "competitor and partner", "adjacent", "incumbent", "candidate"];
const MODES = ["competitor", "evaluation"];
const DECISION_HEADER = ["cap_id", "path", "option", "rationale", "effort", "status"];
const PATHS = ["buy", "integrate", "extend", "build", "drop"];
const EFFORTS = ["", "S", "M", "L", "XL"];
const DECISION_STATES = ["proposed", "accepted", "changed", "rejected"];
const COMMERCIAL_HEADER = ["vendor", "pricing_model", "list_price", "currency", "period", "source_url", "fetched", "tco_3y", "tco_assumptions", "notes"];
const UNIT_KINDS = ["collect", "research", "ratings", "catalogue-critic", "coverage-critic", "crosscheck", "verify", "stories", "story-check", "claim-check", "prose-check", "case-for-current"];
const FEATURE_HEADER = ["vendor", "feature", "description", "nearest_cap", "source_url", "source_type", "fetched", "evidence"];
const STORY_HEADER = ["story_id", "cap_id", "role", "segments", "story", "acceptance", "seen_at", "commonality", "own_today", "gap", "fix_path", "sources", "status"];
const COMMONALITY = ["table stakes", "common", "distinctive"];
const GAPS = ["none", "partial", "missing"];
const FIX_PATHS = ["build", "extend", "partner", "configure", "leave out"];
const STORY_STATES = ["draft", "verified", "disputed", "owner_question"];
const STORY_ID = /^[A-Z]{1,3}[0-9]{2}-S[0-9]{1,2}$/;
const UNIT_STATES = ["planned", "running", "done", "deferred", "blocked", "dropped"];
const VERDICTS = ["confirmed", "corrected", "unverifiable", "owner_question"];
const URL = /^https?:\/\/[^\s]+$/;
const INDEX_HEADER = ["url", "title", "source_type", "section", "fetched", "method", "status", "file"];
const FETCH_METHODS = ["fetch", "browser", "archive", ""];
const PAGE_STATES = ["saved", "needs_browser", "login_required", "not_found", "blocked", "skipped"];
const MAX_EVIDENCE = 400;

function validDay(value) {
  if (!DAY.test(value)) return false;
  const day = new Date(value + "T00:00:00Z");
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value) && value <= new Date().toISOString().slice(0, 10);
}

function checkCatalogue(runDir, err) {
  const caps = readCsv(runFile(runDir, "capabilities.csv"));
  const hasPriority = caps.header.join(",") === [...CAP_HEADER, "priority"].join(",");
  if (caps.header.join(",") !== CAP_HEADER.join(",") && !hasPriority) err(`capabilities.csv: header must be ${CAP_HEADER.join(",")} with an optional last column priority`);
  const ids = new Set();
  for (const r of caps.rows) {
    const at = `capabilities.csv line ${r._line}`;
    if (r._width !== caps.header.length) err(`${at}: ${r._width} fields, header has ${caps.header.length}`);
    if (!CAP_ID.test(r.id)) err(`${at}: id ${JSON.stringify(r.id)} must match ${CAP_ID}`);
    if (ids.has(r.id)) err(`${at}: duplicate id ${r.id}`);
    ids.add(r.id);
    for (const f of ["group", "capability", "definition", "scope"]) if (!r[f]) err(`${at}: empty ${f}`);
    const { errors } = parseRule(r.needed_by);
    for (const e of errors) err(`${at}: needed_by ${e}`);
    if (hasPriority && !PRIORITIES.includes(r.priority)) err(`${at}: priority must be one of ${PRIORITIES.join(", ")}`);
  }
  if (!caps.rows.length) err("capabilities.csv: no capabilities");

  let vendors = { vendors: [] };
  try {
    vendors = readJson(runFile(runDir, "vendors.json"));
  } catch (e) {
    err(`vendors.json: ${e.message}`);
  }
  const list = Array.isArray(vendors.vendors) ? vendors.vendors : [];
  if (!Array.isArray(vendors.vendors)) err("vendors.json: vendors must be an array");
  const slugs = new Set();
  const names = new Map();
  for (const [i, v] of list.entries()) {
    const at = `vendors.json vendors[${i}]`;
    if (!SLUG.test(v.slug || "")) err(`${at}: slug must match ${SLUG}`);
    if (slugs.has(v.slug)) err(`${at}: duplicate slug ${v.slug}`);
    slugs.add(v.slug);
    if (!v.name) err(`${at}: empty name`);
    for (const n of [v.slug, v.name, ...(v.aliases || [])]) {
      if (!n) continue;
      const key = String(n).toLowerCase();
      if (names.has(key) && names.get(key) !== v.slug) err(`${at}: name or alias ${JSON.stringify(n)} used twice`);
      names.set(key, v.slug);
    }
    if (!ROLES.includes(v.role)) err(`${at}: role must be one of ${ROLES.join(", ")}`);
    if (typeof v.in_matrix !== "boolean") err(`${at}: in_matrix must be true or false`);
    if (v.website && !/^https:\/\//.test(v.website)) err(`${at}: website must start with https://`);
    if (!v.reason) err(`${at}: reason (why it is in or out) is required`);
    if (v.merged_into && v.in_matrix) err(`${at}: a vendor merged into another is not a matrix column`);
  }
  for (const v of list) if (v.merged_into && !slugs.has(v.merged_into)) err(`vendors.json: ${v.slug} merged_into unknown slug ${v.merged_into}`);
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), null);
  const mode = (meta && meta.mode) || "competitor";
  if (!list.some((v) => v.in_matrix && v.slug !== vendors.own)) err("vendors.json needs a matrix option to compare");
  if (mode === "evaluation" && !hasPriority) err("capabilities.csv: evaluation requires a priority column");
  if (mode === "competitor" && (!vendors.own || !slugs.has(vendors.own))) err("vendors.json: own must be the slug of the own product");
  else if (vendors.own && !slugs.has(vendors.own)) err("vendors.json: own must be a vendor slug or null");
  else if (vendors.own && !list.find((v) => v.slug === vendors.own).in_matrix) err("vendors.json: the own product or current system must be in the matrix");
  if (!meta) err("run-metadata.json: missing");
  else {
    if (!MODES.includes(mode)) err(`run-metadata.json: mode must be one of ${MODES.join(", ")}`);
    for (const f of ["run_id", "question", "profile", "run_status", ...(mode === "competitor" ? ["own_product"] : [])]) if (!meta[f]) err(`run-metadata.json: ${f} is required`);
    if (meta.profile && !["quick", "standard", "deep"].includes(meta.profile)) err("run-metadata.json: profile must be quick, standard or deep");
    const scopes = new Set(caps.rows.map((r) => r.scope));
    for (const [label, def] of Object.entries(meta.fit_scopes || {})) {
      if (def === "*") continue;
      for (const s of Array.isArray(def) ? def : [def]) if (!scopes.has(s)) err(`run-metadata.json fit_scopes.${label}: no capability has scope ${JSON.stringify(s)}`);
    }
  }

  const wFile = runFile(runDir, "segment_weights.csv");
  if (fs.existsSync(wFile)) {
    const w = readCsv(wFile);
    const segs = w.header.filter((h) => !["cap_id", "capability", "needed_by"].includes(h));
    if (!segs.length) err("segment_weights.csv: no segment columns");
    const seen = new Set(w.rows.map((r) => r.cap_id));
    if (seen.size !== w.rows.length) err("segment_weights.csv: duplicate capability rows");
    for (const id of ids) if (!seen.has(id)) err(`segment_weights.csv: no row for ${id}`);
    for (const r of w.rows) {
      if (!ids.has(r.cap_id)) err(`segment_weights.csv line ${r._line}: unknown cap_id ${r.cap_id}`);
      for (const s of segs) if (!/^\d+$/.test(r[s])) err(`segment_weights.csv line ${r._line}: weight for ${s} must be a whole number`);
    }
    for (const s of segs) if (!w.rows.some((r) => Number(r[s]) > 0)) err(`segment_weights.csv: segment ${s} has no positive weight`);
  }
  return { ids, list, slugs, own: vendors.own, mode, hasPriority };
}

function checkFragment(file, slug, ids, err, vendor) {
  const name = path.basename(file);
  const t = readCsv(file);
  if (t.header.join(",") !== FRAG_HEADER.join(",")) err(`${name}: header must be ${FRAG_HEADER.join(",")}`);
  const seen = new Set();
  for (const r of t.rows) {
    const at = `${name} line ${r._line}`;
    if (r._width !== t.header.length) err(`${at}: ${r._width} fields, header has ${t.header.length} (quote fields that contain commas)`);
    if (!ids.has(r.cap_id)) err(`${at}: unknown cap_id ${JSON.stringify(r.cap_id)}`);
    if (seen.has(r.cap_id)) err(`${at}: second row for ${r.cap_id}`);
    seen.add(r.cap_id);
    if (vendor && ![vendor.slug, vendor.name, ...(vendor.aliases || [])].includes(r.vendor)) err(`${at}: row belongs to a different vendor`);
    if (!VALUES.includes(r.value)) err(`${at}: value must be one of ${VALUES.join(", ")} (lower case)`);
    const urls = r.source_url.split(/\s+/).filter(Boolean);
    if (!urls.length) err(`${at}: source_url is empty`);
    for (const u of urls) if (!URL.test(u)) err(`${at}: source_url ${JSON.stringify(u)} is not a URL`);
    if (!SOURCE_TYPES.includes(r.source_type)) err(`${at}: source_type must be one of ${SOURCE_TYPES.join(", ")}`);
    if (!validDay(r.fetched)) err(`${at}: fetched must be YYYY-MM-DD`);
    if (!r.evidence) err(`${at}: evidence is empty`);
    if (r.evidence.length > MAX_EVIDENCE) err(`${at}: evidence is longer than ${MAX_EVIDENCE} characters`);
    if (r.value === "not found" && !/^Not (mentioned|found) in /.test(r.evidence)) err(`${at}: evidence for not found starts with "Not mentioned in" and names the pages checked`);
  }
  for (const id of ids) if (!seen.has(id)) err(`${name}: no row for ${id}`);
  if (slug && !SLUG.test(slug)) err(`${name}: file name must be <vendor-slug>.csv`);
}

/** sources/<slug>/index.csv: one row per page a collector found. Files are relative to the index. */
function checkIndex(file, err, final) {
  const name = path.relative(path.dirname(path.dirname(path.dirname(file))), file);
  const t = readCsv(file);
  if (t.header.join(",") !== INDEX_HEADER.join(",")) return err(`${name}: header must be ${INDEX_HEADER.join(",")}`);
  const seen = new Set();
  let open = 0;
  for (const r of t.rows) {
    const at = `${name} line ${r._line}`;
    if (r._width !== t.header.length) err(`${at}: ${r._width} fields, header has ${t.header.length}`);
    if (!URL.test(r.url)) err(`${at}: url ${JSON.stringify(r.url)} is not a URL`);
    if (seen.has(r.url)) err(`${at}: url listed twice`);
    seen.add(r.url);
    if (!SOURCE_TYPES.includes(r.source_type)) err(`${at}: source_type must be one of ${SOURCE_TYPES.join(", ")}`);
    if (!PAGE_STATES.includes(r.status)) err(`${at}: status must be one of ${PAGE_STATES.join(", ")}`);
    if (!FETCH_METHODS.includes(r.method)) err(`${at}: method must be fetch, browser, archive or empty`);
    if (r.status === "saved") {
      if (!r.method) err(`${at}: a saved page needs its method`);
      if (!validDay(r.fetched)) err(`${at}: fetched must be a past YYYY-MM-DD`);
      if (!fileInside(path.dirname(file), r.file)) err(`${at}: file ${JSON.stringify(r.file)} is missing`);
    }
    if (r.status === "needs_browser") open++;
  }
  if (final && open) err(`${name}: ${open} pages still need the browser pass`);
}

function checkSources(runDir, cat, err, final) {
  const dir = runFile(runDir, "sources");
  if (!fs.existsSync(dir)) return;
  for (const slug of fs.readdirSync(dir)) {
    const idx = path.join(dir, slug, "index.csv");
    if (!fs.statSync(path.join(dir, slug)).isDirectory() || !fs.existsSync(idx)) continue;
    if (!cat.slugs.has(slug)) err(`sources/${slug}: no vendor with slug ${slug}`);
    checkIndex(idx, err, final);
    if (final) {
      const saved = new Set(readCsv(idx).rows.filter((r) => r.status === "saved").map((r) => r.url));
      for (const folder of ["fragments", "features"]) {
        const file = runFile(runDir, folder, slug + ".csv");
        if (!fs.existsSync(file)) continue;
        for (const row of readCsv(file).rows) for (const url of row.source_url.split(/\s+/)) {
          if (!saved.has(url)) err(`${folder}/${slug}.csv row ${row._line}: source missing from saved index: ${url}`);
        }
      }
    }
  }
}

function checkFragments(runDir, cat, err) {
  const dir = runFile(runDir, "fragments");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".csv")) : [];
  for (const f of files) {
    const slug = f.slice(0, -4);
    if (!cat.slugs.has(slug)) err(`fragments/${f}: no vendor with slug ${slug}`);
    checkFragment(path.join(dir, f), slug, cat.ids, err, cat.list.find((v) => v.slug === slug));
  }
  const corr = runFile(runDir, "corrections.csv");
  const corrections = new Map();
  if (fs.existsSync(corr)) {
    const t = readCsv(corr);
    if (t.header.join(",") !== CORR_HEADER.join(",")) err(`corrections.csv: header must be ${CORR_HEADER.join(",")}`);
    for (const r of t.rows) {
      const at = `corrections.csv line ${r._line}`;
      if (!cat.slugs.has(r.vendor)) err(`${at}: unknown vendor ${r.vendor}`);
      if (!cat.ids.has(r.cap_id)) err(`${at}: unknown cap_id ${r.cap_id}`);
      if (!VALUES.includes(r.value)) err(`${at}: bad value ${JSON.stringify(r.value)}`);
      if (!r.reason) err(`${at}: reason is empty`);
      if (r.agent_id !== "owner" && !AGENT_ID.test(r.agent_id)) err(`${at}: agent_id must be a verifier id or owner`);
      if (!r.source_url || r.source_url.split(/\s+/).some((u) => !URL.test(u))) err(`${at}: a correction needs a source_url`);
      if (!SOURCE_TYPES.includes(r.source_type) || !validDay(r.fetched)) err(`${at}: correction needs source type and date`);
      if (!r.evidence) err(`${at}: evidence is empty`);
      corrections.set(`${r.vendor}\u0000${r.cap_id}`, r);
    }
  }
  return { files: files.map((f) => f.slice(0, -4)), corrections };
}

function checkFeatures(runDir, cat, err) {
  const dir = runFile(runDir, "features");
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".csv"))) {
    if (!cat.slugs.has(f.slice(0, -4))) err(`features/${f}: no vendor with slug ${f.slice(0, -4)}`);
    const t = readCsv(path.join(dir, f));
    if (t.header.join(",") !== FEATURE_HEADER.join(",")) err(`features/${f}: header must be ${FEATURE_HEADER.join(",")}`);
    for (const r of t.rows) {
      const at = `features/${f} line ${r._line}`;
      if (!r.feature || !r.description || !r.evidence) err(`${at}: feature, description and evidence are required`);
      if (r.nearest_cap !== "none" && !cat.ids.has(r.nearest_cap)) err(`${at}: nearest_cap must be a capability id or none`);
      if (!r.source_url || r.source_url.split(/\s+/).some((u) => !URL.test(u))) err(`${at}: source_url must be one or more URLs`);
      if (!SOURCE_TYPES.includes(r.source_type)) err(`${at}: source_type must be one of ${SOURCE_TYPES.join(", ")}`);
      if (!validDay(r.fetched)) err(`${at}: fetched must be YYYY-MM-DD`);
    }
  }
}

function checkStories(runDir, cat, units, err, final) {
  const file = runFile(runDir, "stories.csv");
  if (!fs.existsSync(file)) return;
  const t = readCsv(file);
  if (t.header.join(",") !== STORY_HEADER.join(",")) err(`stories.csv: header must be ${STORY_HEADER.join(",")}`);
  const wFile = runFile(runDir, "segment_weights.csv");
  const segs = fs.existsSync(wFile) ? new Set(readCsv(wFile).header.filter((h) => !["cap_id", "capability", "needed_by"].includes(h))) : null;
  const checks = readJsonIfExists(runFile(runDir, "story-checks.json"), []);
  const writers = new Set(units.filter((u) => u.kind === "stories" && u.agent_id).map((u) => u.agent_id));
  const ids = new Set();
  for (const r of t.rows) {
    const at = `stories.csv line ${r._line} ${r.story_id}`;
    if (r._width !== t.header.length) err(`${at}: ${r._width} fields, header has ${t.header.length}`);
    if (!STORY_ID.test(r.story_id)) err(`${at}: story_id must look like E01-S1`);
    if (ids.has(r.story_id)) err(`${at}: duplicate story_id`);
    ids.add(r.story_id);
    if (!cat.ids.has(r.cap_id)) err(`${at}: unknown cap_id ${r.cap_id}`);
    else if (!r.story_id.startsWith(r.cap_id + "-")) err(`${at}: story_id must start with its cap_id`);
    if (!r.role) err(`${at}: role is empty`);
    if (!/^As an? .+, I want .+ so that .+/.test(r.story)) err(`${at}: story must read "As a <role>, I want <what> so that <why>"`);
    const crit = r.acceptance.split("\n").map((x) => x.trim()).filter(Boolean);
    if (!crit.length) err(`${at}: acceptance needs at least one criterion, one per line`);
    const seen = r.seen_at.split(/[\s;]+/).filter(Boolean);
    for (const v of seen) if (!cat.slugs.has(v)) err(`${at}: seen_at names unknown vendor ${v}`);
    if (!seen.length && r.commonality !== "distinctive") err(`${at}: seen_at is empty`);
    if (!COMMONALITY.includes(r.commonality)) err(`${at}: commonality must be one of ${COMMONALITY.join(", ")}`);
    else if ((r.commonality === "distinctive") !== (seen.length === 1)) err(`${at}: distinctive means seen at exactly one vendor`);
    if (segs) for (const s of r.segments.split(/\s*;\s*/).filter(Boolean)) if (!segs.has(s)) err(`${at}: unknown segment ${s}`);
    if (!r.segments) err(`${at}: segments is empty`);
    if (!r.own_today) err(`${at}: own_today is empty`);
    if (!GAPS.includes(r.gap)) err(`${at}: gap must be one of ${GAPS.join(", ")}`);
    if (!FIX_PATHS.includes(r.fix_path)) err(`${at}: fix_path must be one of ${FIX_PATHS.join(", ")}`);
    const urls = r.sources.split(/\s+/).filter(Boolean);
    if (urls.length < seen.length || urls.some((u) => !URL.test(u))) err(`${at}: sources needs at least one URL per vendor in seen_at`);
    if (!STORY_STATES.includes(r.status)) err(`${at}: status must be one of ${STORY_STATES.join(", ")}`);
    if (r.status !== "draft") {
      const c = checks.find((x) => x.story_id === r.story_id);
      if (!c) err(`${at}: status ${r.status} needs an entry in story-checks.json`);
      else {
        if (!AGENT_ID.test(c.verifier_id || "")) err(`${at}: story check needs a verifier id`);
        if (writers.has(c.verifier_id)) err(`${at}: checked by an agent that wrote stories`);
        if (c.verdict !== r.status) err(`${at}: story-checks.json verdict ${c.verdict} differs from status`);
        if (!Array.isArray(c.criteria) || c.criteria.length !== crit.length) err(`${at}: story-checks.json needs one result per acceptance criterion`);
        else for (const [i, criterion] of c.criteria.entries()) {
          if (criterion?.n !== i + 1 || !["supported", "unsupported", "unclear"].includes(criterion?.result)) err(`${at}: invalid check for criterion ${i + 1}`);
          if (c.verdict === "verified" && criterion?.result !== "supported") err(`${at}: verified criterion ${i + 1} needs support`);
        }
      }
    }
    if (final && r.status === "draft") err(`${at}: still draft at the end of the run`);
  }
}

function checkDecisions(runDir, cat, err, final) {
  const file = runFile(runDir, "decisions.csv");
  if (!fs.existsSync(file)) {
    if (final && cat.mode === "evaluation") err("decisions.csv: missing (an evaluation ends with a path per requirement)");
    return;
  }
  const t = readCsv(file);
  if (t.header.join(",") !== DECISION_HEADER.join(",")) err(`decisions.csv: header must be ${DECISION_HEADER.join(",")}`);
  const seen = new Set();
  for (const r of t.rows) {
    const at = `decisions.csv line ${r._line} ${r.cap_id}`;
    if (r.cap_id !== "overall" && !cat.ids.has(r.cap_id)) err(`${at}: cap_id must be a capability id or overall`);
    if (seen.has(r.cap_id)) err(`${at}: second row for ${r.cap_id}`);
    seen.add(r.cap_id);
    if (!PATHS.includes(r.path)) err(`${at}: path must be one of ${PATHS.join(", ")}`);
    const opts = r.option.split(/\s*;\s*/).filter(Boolean);
    if (["buy", "integrate", "extend"].includes(r.path) && !opts.length) err(`${at}: ${r.path} names the vendor slug in option`);
    for (const o of opts) if (!cat.slugs.has(o)) err(`${at}: option ${o} is not a vendor slug`);
    if (["drop", "build"].includes(r.path) && opts.length) err(`${at}: ${r.path} takes no option`);
    if (opts.some((o) => !cat.list.some((v) => v.slug === o && v.in_matrix))) err(`${at}: option must be in the matrix`);
    if (r.path === "buy" && opts.includes(cat.own)) err(`${at}: buy requires a new product`);
    if (r.path === "integrate" && !cat.own) err(`${at}: integrate requires a current system`);
    if (!r.rationale) err(`${at}: rationale is empty`);
    if (!EFFORTS.includes(r.effort)) err(`${at}: effort must be empty or one of S, M, L, XL`);
    if (r.path === "build" && !r.effort) err(`${at}: build needs an effort estimate`);
    if (!DECISION_STATES.includes(r.status)) err(`${at}: status must be one of ${DECISION_STATES.join(", ")}`);
  }
  if (final && cat.mode === "evaluation" && !seen.has("overall")) err("decisions.csv: no overall decision");
  if (cat.mode === "evaluation" && cat.hasPriority) {
    const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
    for (const c of caps) if (["must", "should"].includes(c.priority) && !seen.has(c.id) && final) err(`decisions.csv: no row for ${c.priority} requirement ${c.id}`);
  }
}

function checkCommercials(runDir, cat, err, final) {
  const file = runFile(runDir, "commercials.csv");
  if (!fs.existsSync(file)) {
    if (final && cat.mode === "evaluation") err("commercials.csv: missing");
    return;
  }
  const seen = new Set();
  const t = readCsv(file);
  if (t.header.join(",") !== COMMERCIAL_HEADER.join(",")) err(`commercials.csv: header must be ${COMMERCIAL_HEADER.join(",")}`);
  for (const r of t.rows) {
    const at = `commercials.csv line ${r._line} ${r.vendor}`;
    if (!cat.slugs.has(r.vendor)) err(`${at}: unknown vendor`);
    if (seen.has(r.vendor)) err(`${at}: duplicate commercial row`);
    seen.add(r.vendor);
    if ((r.list_price || r.tco_3y) && !r.currency) err(`${at}: currency required`);
    if (r.list_price && !r.period) err(`${at}: price period required`);
    if (!r.pricing_model) err(`${at}: pricing_model is empty (write "not public" when unknown)`);
    if (r.list_price && !/^\d+(\.\d+)?$/.test(r.list_price)) err(`${at}: list_price must be a number or empty`);
    if (r.tco_3y && !/^\d+(\.\d+)?$/.test(r.tco_3y)) err(`${at}: tco_3y must be a number or empty`);
    if (r.tco_3y && !r.tco_assumptions) err(`${at}: tco_3y needs its assumptions`);
    if (r.list_price && (!r.source_url || !URL.test(r.source_url))) err(`${at}: a list price needs its source_url`);
    if (r.source_url && !validDay(r.fetched)) err(`${at}: fetched must be YYYY-MM-DD`);
  }
  if (final && cat.mode === "evaluation") for (const v of cat.list.filter((v) => v.in_matrix)) {
    if (!seen.has(v.slug)) err(`commercials.csv: no row for ${v.slug}`);
  }
}

function checkProgress(runDir, err) {
  const p = readJsonIfExists(runFile(runDir, "progress.json"), null);
  if (!p) {
    err("progress.json: missing");
    return [];
  }
  const units = Array.isArray(p.units) ? p.units : [];
  const ids = new Set();
  for (const [i, u] of units.entries()) {
    const at = `progress.json units[${i}] ${u.id || ""}`;
    if (!u.id || ids.has(u.id)) err(`${at}: id missing or used twice`);
    ids.add(u.id);
    if (!UNIT_KINDS.includes(u.kind)) err(`${at}: kind must be one of ${UNIT_KINDS.join(", ")}`);
    if (!UNIT_STATES.includes(u.state)) err(`${at}: state must be one of ${UNIT_STATES.join(", ")}`);
    if (["running", "done"].includes(u.state) && !AGENT_ID.test(u.agent_id || "")) err(`${at}: agent_id is required when ${u.state}`);
    if (u.state === "done" && (!fileInside(runDir, u.result))) err(`${at}: result must name a file in the run directory`);
    if (["deferred", "blocked", "dropped"].includes(u.state) && !u.reason) err(`${at}: reason is required when ${u.state}`);
  }
  return units;
}

function checkVerification(runDir, cat, frag, units, err, final) {
  const sampleFile = runFile(runDir, "briefs", "verification-sample.json");
  const verFile = runFile(runDir, "verification.json");
  if (!fs.existsSync(verFile)) {
    if (final) err("verification.json: missing");
    return;
  }
  const entries = readJson(verFile);
  if (!Array.isArray(entries)) return err("verification.json: must be an array");
  const research = new Map();
  for (const slug of frag.files) for (const r of readCsv(runFile(runDir, "fragments", slug + ".csv")).rows) {
    research.set(`${slug}\u0000${r.cap_id}`, r.value);
  }
  const rounds = new Map();
  const latest = new Map();
  for (const [i, e] of entries.entries()) {
    const at = `verification.json [${i}] ${e.vendor}/${e.cap_id}`;
    if (!cat.slugs.has(e.vendor)) err(`${at}: unknown vendor`);
    if (!cat.ids.has(e.cap_id)) err(`${at}: unknown cap_id`);
    if (!AGENT_ID.test(e.verifier_id || "")) err(`${at}: verifier_id is required`);
    if (units.some((u) => u.kind === "research" && u.subject === e.vendor && u.agent_id === e.verifier_id)) err(`${at}: the verifier also researched this vendor`);
    if (!VERDICTS.includes(e.verdict)) err(`${at}: verdict must be one of ${VERDICTS.join(", ")}`);
    for (const f of ["blind_value", "research_value", "final_value"]) if (!VALUES.includes(e[f]) && !(f === "blind_value" && e[f] === "unreachable")) err(`${at}: ${f} must be one of ${VALUES.join(", ")}`);
    if (e.blind_value !== "unreachable" && !URL.test(e.blind_source_url || "")) err(`${at}: blind_source_url required`);
    const key = `${e.vendor}\u0000${e.cap_id}`;
    if (research.get(key) !== e.research_value) err(`${at}: research_value differs from the fragment`);
    if (![1, 2].includes(e.round)) err(`${at}: round must be 1 or 2`);
    if (!rounds.has(key)) rounds.set(key, new Map());
    if (rounds.get(key).has(e.round)) err(`${at}: duplicate verification round`);
    rounds.get(key).set(e.round, e);
    if (!e.blind_evidence) err(`${at}: blind_evidence is empty`);
    if (e.verdict !== "corrected" && e.final_value !== e.research_value) err(`${at}: a rating change requires a corrected verdict`);
    if (e.verdict === "corrected" && e.final_value === e.research_value) err(`${at}: corrected needs a final_value that differs from research_value`);
    if (e.verdict === "owner_question" && !e.question) err(`${at}: owner_question needs the question`);
    const k = `${e.vendor}\u0000${e.cap_id}`;
    if (!latest.has(k) || (e.round || 1) >= (latest.get(k).round || 1)) latest.set(k, e);
  }
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  for (const [key, e] of latest) {
    const correction = frag.corrections.get(key);
    if (e.final_value !== (correction?.value ?? research.get(key))) err(`${e.vendor}/${e.cap_id}: corrections.csv has no row matching the final verdict`);
    const first = rounds.get(key).get(1);
    if (!first || (e.round === 2 && e.verifier_id === first.verifier_id)) err(`${e.vendor}/${e.cap_id}: rounds need independent verifiers`);
    if (final && e.round === 2 && !units.some((u) => u.kind === "verify" && u.state === "done" && u.agent_id === e.verifier_id && u.subject === `${e.vendor}/${e.cap_id}/round-2`)) err(`${e.vendor}/${e.cap_id}: missing second review unit`);
    if (final && meta.profile !== "quick" && first?.verdict === "corrected" && e.round !== 2) err(`${e.vendor}/${e.cap_id}: missing second verifier`);
  }
  if (fs.existsSync(sampleFile)) {
    const sample = readJson(sampleFile);
    const cells = sample.cells || [];
    const missing = cells.filter((c) => !latest.has(`${c.vendor}\u0000${c.cap_id}`));
    if (missing.length && final) err(`verification.json: ${missing.length} sampled cells have no verdict`);
    if (final && cat.list.filter((v) => v.in_matrix).every((v) => frag.files.includes(v.slug))) {
      const expected = select(runDir, { profile: meta.profile, seed: sample.seed, batch: sample.batch_size }, researchRows(runDir));
      const key = (c) => `${c.vendor}/${c.cap_id}`;
      const wanted = new Set(expected.cells.map(key));
      const actual = new Set(cells.map(key));
      if (sample.profile !== meta.profile || !cells.length || actual.size !== cells.length || wanted.size !== actual.size || [...wanted].some((k) => !actual.has(k))) err("verification sample differs from the run profile and research fragments");
      const batched = new Set();
      const batchIds = new Set();
      for (const batch of sample.batches || []) {
        if (!batch.id || batchIds.has(batch.id) || !batch.cap_ids.length || batch.cap_ids.length > expected.batch_size) err("invalid verification batch");
        batchIds.add(batch.id);
        const agents = units.filter((u) => u.kind === "verify" && u.subject === batch.id && u.state === "done").map((u) => u.agent_id);
        const blindFile = path.join("agents", agents[0] || "", "blind.json");
        const blind = agents.length === 1 && AGENT_ID.test(agents[0]) && fileInside(runDir, blindFile) ? readJson(runFile(runDir, blindFile)) : [];
        const readings = new Map(Array.isArray(blind) ? blind.map((r) => [r.cap_id, r]) : []);
        for (const id of batch.cap_ids) {
          const k = key({ vendor: batch.vendor, cap_id: id });
          if (!actual.has(k) || batched.has(k)) err(`invalid verification batch cell ${k}`);
          batched.add(k);
          const verdict = rounds.get(`${batch.vendor}\u0000${id}`)?.get(1);
          const reading = readings.get(id);
          if (!reading || !verdict || ["blind_value", "blind_evidence", "blind_source_url"].some((f) => reading[f] !== verdict[f])) err(`${k}: blind record missing or inconsistent`);
          if (!agents.includes(verdict?.verifier_id)) err(`${k}: verdict needs the assigned batch verifier`);
        }
      }
      if (batched.size !== actual.size) err("verification batches must cover the sample");
    }
  } else if (final) err("briefs/verification-sample.json: missing (run sample-cells.cjs)");
}

function checkFinal(runDir, cat, frag, units, err) {
  const open = units.filter((u) => ["planned", "running", "deferred", "blocked"].includes(u.state));
  if (open.length) err(`progress.json: ${open.length} units still planned or running, deferred or blocked`);
  for (const v of cat.list.filter((x) => x.in_matrix)) {
    if (!units.some((u) => u.kind === "research" && u.subject === v.slug && u.state === "done")) err(`progress.json: no finished research unit for ${v.slug}`);
    if (!frag.files.includes(v.slug)) err(`fragments/${v.slug}.csv: missing`);
  }
  for (const v of cat.list.filter((x) => x.in_matrix)) {
    if (!units.some((u) => u.kind === "collect" && u.subject === v.slug && u.state === "done")) err(`progress.json: no collect unit for ${v.slug}`);
  }
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  const required = ["catalogue-critic", "coverage-critic", "claim-check"];
  if (cat.mode === "evaluation" && cat.own) required.push("case-for-current");
  if (meta.profile === "deep") required.push("prose-check");
  for (const kind of required) if (!units.some((u) => u.kind === kind && u.state === "done")) err(`progress.json: no finished ${kind} unit`);
  const claimFile = "agents/claim-check/claims.csv";
  if (!fileInside(runDir, claimFile)) err(`${claimFile}: missing claim check`);
  else {
    const claims = readCsv(runFile(runDir, claimFile));
    if (claims.header.join(",") !== "line,claim,source,result,note" || !claims.rows.length) err(`${claimFile}: expected checked claims`);
    for (const r of claims.rows) {
      if (!r.claim || !r.source || !/^[1-9]\d*$/.test(r.line) || r.result !== "supported") err(`${claimFile} row ${r._line}: claim needs a line, supporting source and supported result`);
    }
  }
  const requiredFiles = ["FINDINGS.md", "segment_weights.csv", "feature-matrix.csv", "fit-matrix.csv", "depth.csv", "gaps.csv", "comparisons.csv"];
  if (units.some((u) => u.kind === "stories" && u.state === "done")) requiredFiles.push("stories.csv", "story-checks.json");
  if (cat.mode === "evaluation") requiredFiles.push("knockouts.csv");
  else requiredFiles.push("demand.csv", "demand-by-segment.csv");
  for (const v of cat.list.filter((v) => v.in_matrix)) requiredFiles.push(`features/${v.slug}.csv`, `profiles/${v.slug}.md`, `sources/${v.slug}/index.csv`);
  for (const f of requiredFiles) if (!fileInside(runDir, f) || !fs.statSync(runFile(runDir, f)).size) err(`${f}: missing or empty`);
  if (!["in_progress", "complete", "incomplete"].includes(meta.run_status)) err("invalid run_status");
  if (meta.run_status === "incomplete" && !meta.incomplete_reason) err("run-metadata.json: incomplete_reason is required");
}

function main(args) {
  const runDir = args[0];
  const errors = [];
  const err = (m) => errors.push(m);
  const k = args.indexOf("--index");
  if (k > 0) {
    checkIndex(path.resolve(args[k + 1]), err, false);
    return errors;
  }
  const i = args.indexOf("--fragment");
  if (i > 0) {
    const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
    const j = args.indexOf("--vendor");
    const slug = j > 0 ? args[j + 1] : null;
    const vendor = readJson(runFile(runDir, "vendors.json")).vendors.find((v) => v.slug === slug);
    if (!vendor) err("--vendor must name a listed vendor");
    checkFragment(args[i + 1], slug, new Set(caps.map((c) => c.id)), err, vendor);
    return errors;
  }
  const final = args.includes("--final");
  const cat = checkCatalogue(runDir, err);
  const frag = checkFragments(runDir, cat, err);
  const units = checkProgress(runDir, err);
  checkVerification(runDir, cat, frag, units, err, final);
  checkFeatures(runDir, cat, err);
  checkSources(runDir, cat, err, final);
  checkStories(runDir, cat, units, err, final);
  checkDecisions(runDir, cat, err, final);
  checkCommercials(runDir, cat, err, final);
  if (final) checkFinal(runDir, cat, frag, units, err);
  return errors;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args[0] || args[0].startsWith("--")) usage("Usage: node check-run.cjs <run-dir> [--final] | <run-dir> --fragment <file.csv> --vendor <slug> | <run-dir> --index <sources/slug/index.csv>");
  let errors;
  try {
    errors = main(args);
  } catch (e) {
    errors = [e.message];
  }
  if (errors.length) {
    console.error(`${errors.length} problems`);
    console.error(errors.slice(0, 200).join("\n"));
    process.exit(1);
  }
  console.log("ok");
}

module.exports = { main };
