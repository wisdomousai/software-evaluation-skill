#!/usr/bin/env node
"use strict";

/**
 * Writes report/competitor-analysis.docx (software-evaluation.docx in evaluation mode) from report/report.json, and a PDF next to it with
 * --pdf (needs LibreOffice: soffice on the PATH).
 * Usage: node render-docx.cjs <run-dir> [--pdf]      (needs `bun install` in this folder once)
 *
 * Portrait section: title, status line, findings. Landscape appendix: feature matrix by
 * capability group, fit by segment per scope, own-product gaps, vendors, rating basis, values.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ShadingType,
  AlignmentType,
  PageOrientation,
  PageNumber,
  Footer,
  ExternalHyperlink,
  LevelFormat,
  convertMillimetersToTwip,
  TableLayoutType,
} = require("docx");
const { usage } = require("./lib.cjs");
const { VALUE_STYLE, VALUE_MEANING, fitStyle, ROLE_LABEL, outputName } = require("./presentation.cjs");

const FONT = "Calibri";
const LANDSCAPE_WIDTH = 16838 - 1600; // A4 landscape in twips, less the margins
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

function runs(rs, base = {}) {
  return rs.map((r) => {
    const t = new TextRun({ text: r.text, bold: r.bold || base.bold, italics: r.italic, font: r.code ? "Consolas" : FONT, size: base.size, style: r.link ? "Hyperlink" : undefined });
    return r.link && /^https?:\/\//.test(r.link) ? new ExternalHyperlink({ link: r.link, children: [t] }) : t;
  });
}

function cell(content, opts = {}) {
  const children = Array.isArray(content) ? content : [new TextRun({ text: String(content ?? ""), bold: opts.bold, font: FONT, size: opts.size || 18, color: opts.fg })];
  return new TableCell({
    columnSpan: opts.span,
    children: [new Paragraph({ children, alignment: opts.right ? AlignmentType.RIGHT : opts.center ? AlignmentType.CENTER : AlignmentType.LEFT })],
    shading: opts.bg ? { type: ShadingType.CLEAR, color: "auto", fill: opts.bg } : undefined,
    width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
  });
}

/** Fixed-layout table; opts.widths are relative column widths, opts.total the width in twips. */
function simpleTable(header, rows, opts = {}) {
  const right = opts.right || [];
  const rel = opts.widths || header.map(() => 1);
  const sum = rel.reduce((a, b) => a + b, 0);
  const total = opts.total || LANDSCAPE_WIDTH;
  return new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: rel.map((w) => Math.floor((total * w) / sum)),
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, { bold: true, bg: "F3F4F6", right: right.includes(i), size: opts.headerSize })) }),
      ...rows.map((r) => new TableRow({ children: r.map((v, i) => (v && v.cellOpts ? cell(v.text, v.cellOpts) : cell(v, { right: right.includes(i) }))) })),
    ],
  });
}

function blocks(bs) {
  const out = [];
  for (const b of bs) {
    if (b.type === "heading") out.push(new Paragraph({ heading: HEADINGS[Math.min(3, b.level - 1)], children: [new TextRun({ text: b.text, font: FONT })] }));
    else if (b.type === "paragraph") out.push(new Paragraph({ children: runs(b.runs), spacing: { after: 120 } }));
    else if (b.type === "list") for (const it of b.items) out.push(new Paragraph({ children: runs(it.runs), numbering: { reference: b.ordered ? "numbers" : "bullets", level: it.depth } }));
    else if (b.type === "table") {
      out.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ tableHeader: true, children: b.header.map((h, i) => cell(runs(h, { bold: true, size: 18 }), { bg: "F3F4F6", right: b.align[i] === "right" })) }),
            ...b.rows.map((r) => new TableRow({ children: r.map((c, i) => cell(runs(c, { size: 18 }), { right: b.align[i] === "right" })) })),
          ],
        }),
        gap(),
      );
    }
  }
  return out;
}

function gap() {
  return new Paragraph({ children: [], spacing: { after: 160 } });
}

function h(text, level) {
  return new Paragraph({ heading: HEADINGS[level - 1], children: [new TextRun({ text, font: FONT })] });
}

function p(text, opts = {}) {
  return new Paragraph({ children: [new TextRun({ text, font: FONT, italics: opts.italic, color: opts.color, size: opts.size })], spacing: { after: 120 } });
}

async function main(runDir, { pdf = false } = {}) {
  const R = JSON.parse(fs.readFileSync(path.join(runDir, "report", "report.json"), "utf8"));
  const V = R.vendors;
  const appendix = [h("Appendix", 1), h("Feature matrix", 2), p("Legend: " + R.values.map((v) => `${VALUE_STYLE[v].short} ${v}`).join(", ") + ". Evidence and source per cell are in the workbook.", { size: 18 })];

  const groups = [...new Set(R.capabilities.map((c) => c.group))];
  const vendorHead = V.map((v) => v.name);
  const matrixRows = [];
  for (const g of groups) {
    matrixRows.push(new TableRow({ cantSplit: true, children: [cell(g, { bold: true, bg: "F9FAFB", span: V.length + 1, size: 16 })] }));
    for (const c of R.capabilities.filter((x) => x.group === g)) {
      matrixRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            cell(`${c.id} ${c.capability}`, { size: 16 }),
            ...V.map((v) => {
              const s = VALUE_STYLE[R.cells[v.slug][c.id].value];
              return cell(s.short, { bg: s.bg, fg: s.fg, bold: true, center: true, size: 16 });
            }),
          ],
        }),
      );
    }
  }
  const capW = 3400;
  const vW = Math.floor((LANDSCAPE_WIDTH - capW) / V.length);
  appendix.push(
    new Table({
      width: { size: capW + vW * V.length, type: WidthType.DXA },
      columnWidths: [capW, ...V.map(() => vW)],
      layout: TableLayoutType.FIXED,
      rows: [new TableRow({ tableHeader: true, children: [cell("Capability", { bold: true, bg: "F3F4F6", size: 16 }), ...vendorHead.map((n) => cell(n, { bold: true, bg: "F3F4F6", size: 14, center: true }))] }), ...matrixRows],
    }),
    gap(),
  );

  if (R.decisions.length) {
    appendix.push(h("Decision per requirement", 2), p("Buy: a new product. Integrate: connect a product to the current system. Extend: the current system. Build: in-house. Drop: not pursued.", { size: 18 }));
    appendix.push(simpleTable(["Requirement", "Priority", "Path", "Option", "Effort", "Status", "Rationale"], R.decisions.map((d) => [d.cap_id === "overall" ? "Overall" : `${d.cap_id} ${d.capability}`, d.priority, d.path, d.option_names, d.effort, d.status, d.rationale]), { widths: [2.6, 0.8, 0.9, 1.8, 0.6, 0.9, 4.4] }), gap());
  }
  if (R.knockouts.length) {
    appendix.push(h("Must-have results", 2), simpleTable(["Vendor", "Requirement", "Value", "Result", "Evidence", "Verification"], R.knockouts.map((k) => [k.vendor, `${k.cap_id} ${k.capability}`, { text: k.value, cellOpts: { bg: VALUE_STYLE[k.value].bg } }, k.result, k.evidence, k.verification]), { widths: [1.8, 2.6, 1, 1.4, 4, 1.3] }), gap());
  }
  if (R.commercials.length) {
    const money = (c, n) => (n ? `${c} ${Number(n).toLocaleString("en-US")}` : "");
    appendix.push(h("Commercials", 2), simpleTable(["Vendor", "Pricing model", "List price", "Period", "3-year cost", "Assumptions"], R.commercials.map((c) => [c.vendor_name, c.pricing_model, money(c.currency, c.list_price), c.period, money(c.currency, c.tco_3y), c.tco_assumptions]), { right: [2, 4], widths: [1.8, 2.2, 1.2, 0.9, 1.2, 4.5] }), gap());
  }
  for (const s of R.fit_scopes) {
    const rows = R.fit.filter((f) => f.scope === s.label);
    if (!rows.length) continue;
    appendix.push(h(`Fit by segment: ${s.label}`, 2), p(`${s.caps.length} capabilities. Score 0 to 100, weighted by ${R.segments.length ? "account segment" : "priority"}.`, { size: 18 }));
    appendix.push(
      simpleTable(
        ["Segment", "Accounts", ...vendorHead],
        rows.map((f) => [f.segment, f.accounts?.toLocaleString("en-US") ?? "", ...V.map((v) => {
          const n = f.values[v.slug];
          const st = fitStyle(n);
          return { text: n ?? "", cellOpts: { bg: st.bg, fg: st.fg, right: true } };
        })]),
        { right: [1], widths: [2.6, 1.1, ...V.map(() => 1)], headerSize: 14 },
      ),
      gap(),
    );
  }
  if (R.gaps.length) {
    appendix.push(h(`Gaps: ${R.own_label.toLowerCase()}`, 2));
    appendix.push(simpleTable(["Capability", R.own_label, "Top-tier accounts", "Native at", "Evidence"], R.gaps.map((g) => [`${g.cap_id} ${g.capability}`, { text: g.own_value, cellOpts: { bg: VALUE_STYLE[g.own_value].bg } }, g.top_tier_in_those_segments, g.competitors_native, g.own_evidence]), { right: [2], widths: [2.4, 1, 1, 3, 4] }), gap());
  }
  if (R.demand.length) {
    appendix.push(h("Demand map", 2), p("How many competitors build each capability, and the share of top-tier accounts whose detected system has it. Gaps first.", { size: 18 }));
    appendix.push(simpleTable(["Rank", "Capability", R.own_label, "Vendors native", "Top-tier covered", "Share"], R.demand.map((d) => [d.rank, `${d.cap_id} ${d.capability}`, { text: d.own_value, cellOpts: { bg: VALUE_STYLE[d.own_value] ? VALUE_STYLE[d.own_value].bg : undefined } }, `${d.vendors_native} of ${d.vendors_total}`, d.top_tier_covered, d.top_tier_covered_share === "" ? "" : `${Math.round(100 * d.top_tier_covered_share)}%`]), { right: [0, 3, 4, 5], widths: [0.6, 4, 1.3, 1.3, 1.3, 1] }), gap());
  }
  if (R.stories.length) {
    appendix.push(h("Stories", 2), p("User stories unbundled from competitor implementations. The proposed path is a suggestion for discussion.", { size: 18 }));
    let cap = null;
    for (const s of R.stories) {
      if (s.cap_id !== cap) {
        cap = s.cap_id;
        const c = R.capabilities.find((x) => x.id === cap);
        appendix.push(h(`${cap} ${c ? c.capability : ""}`, 3));
      }
      appendix.push(new Paragraph({ children: [new TextRun({ text: s.story_id + " ", bold: true, font: FONT }), new TextRun({ text: s.story, font: FONT })], spacing: { before: 120, after: 60 } }));
      for (const a of s.acceptance) appendix.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun({ text: a, font: FONT, size: 19 })] }));
      appendix.push(p(s.sources.join("  "), { size: 18 }));
      appendix.push(p(`Seen at ${s.seen_at.map((v) => (V.find((x) => x.slug === v) || { name: v }).name).join(", ")} (${s.commonality}). Segments: ${s.segments}. ${R.own_label} today: ${s.own_today} Gap: ${s.gap}. Proposed path: ${s.fix_path}. Status: ${s.status}.`, { size: 18, color: "4B5563" }));
    }
  }
  appendix.push(h("Vendors", 2));
  appendix.push(simpleTable(["Vendor", "Relation", "Accounts installed", "Website"], V.map((v) => [v.name, ROLE_LABEL[v.role] || v.role, v.installed.accounts?.toLocaleString("en-US") ?? "", v.website]), { right: [2], widths: [2, 2, 1, 3] }), gap());
  if (R.depth.length) {
    const keys = Object.keys(R.depth[0]);
    appendix.push(h("Rating basis", 2), simpleTable(keys.map((k) => k.replace(/_/g, " ")), R.depth.map((d) => keys.map((k) => d[k])), { right: keys.map((_, i) => i).slice(1), widths: [2.5, ...keys.slice(1).map(() => 1)] }), gap());
  }
  if (R.crosscheck.length) {
    const keys = Object.keys(R.crosscheck[0]);
    appendix.push(h("Cross-check agreement", 2), simpleTable(keys.map((k) => k.replace(/_/g, " ")), R.crosscheck.map((d) => keys.map((k) => d[k])), { right: keys.map((_, i) => i).slice(1), widths: [2.5, ...keys.slice(1).map(() => 1)] }), gap());
  }
  appendix.push(h("Values", 2), ...R.values.map((v) => new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun({ text: `${v} (${R.scores[v]}): `, bold: true, font: FONT }), new TextRun({ text: VALUE_MEANING[v], font: FONT })] })));

  const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [R.title + " · page ", PageNumber.CURRENT], size: 16, color: "6B7280", font: FONT })] })] });
  const bullet = (fmt) => [0, 1, 2].map((level) => ({ level, format: fmt, text: fmt === LevelFormat.BULLET ? ["•", "–", "·"][level] : `%${level + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 260 } } } }));
  const doc = new Document({
    creator: `${outputName(R)} skill`,
    title: R.title,
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    numbering: { config: [{ reference: "bullets", levels: bullet(LevelFormat.BULLET) }, { reference: "numbers", levels: bullet(LevelFormat.DECIMAL) }] },
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
        footers: { default: footer },
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: R.title, font: FONT })] }),
          p([R.date, R.run_status, R.status_note].filter(Boolean).join(" · "), { color: "6B7280" }),
          ...blocks(R.findings),
        ],
      },
      {
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: convertMillimetersToTwip(210), height: convertMillimetersToTwip(297) }, margin: { top: 800, bottom: 800, left: 800, right: 800 } } },
        footers: { default: footer },
        children: appendix,
      },
    ],
  });
  const out = path.join(runDir, "report", `${outputName(R)}.docx`);
  fs.writeFileSync(out, await Packer.toBuffer(doc));
  const files = [out];
  if (pdf) {
    const temp = fs.mkdtempSync(path.join(path.dirname(out), ".pdf-"));
    try {
      const profile = require("node:url").pathToFileURL(path.join(temp, "profile")).href;
      const r = spawnSync("soffice", [`-env:UserInstallation=${profile}`, "--headless", "--convert-to", "pdf", "--outdir", temp, out], { encoding: "utf8", timeout: 180000 });
      const target = out.replace(/\.docx$/, ".pdf");
      const converted = path.join(temp, path.basename(target));
      if (r.error?.code === "ENOENT") console.error("render-docx: LibreOffice (soffice) not found, PDF skipped");
      else if (r.status !== 0 || !fs.existsSync(converted) || !fs.statSync(converted).size) throw new Error(`PDF conversion failed. ${r.stderr || r.error || r.stdout || ""}`);
      else {
        fs.renameSync(converted, target);
        files.push(target);
      }
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  return files;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args[0] || args[0].startsWith("--")) usage("Usage: node render-docx.cjs <run-dir> [--pdf]");
  main(args[0], { pdf: args.includes("--pdf") }).then(
    (files) => console.log(files.join("\n")),
    (e) => {
      console.error(`render-docx: ${e.message}`);
      process.exit(1);
    },
  );
}

module.exports = { main };
