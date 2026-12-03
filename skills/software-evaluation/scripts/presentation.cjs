"use strict";

/**
 * Presentation constants shared by the renderers, so the workbook, the page and the
 * document use the same labels, colours and section order (OUTPUTS.md, Shared layout).
 */

const VALUE_STYLE = Object.freeze({
  native: { label: "Native", short: "N", bg: "CFEBD6", fg: "14532D" },
  integration: { label: "Integration", short: "I", bg: "D5E5F7", fg: "1E3A8A" },
  partial: { label: "Partial", short: "P", bg: "FCEBC4", fg: "7C4A03" },
  "not found": { label: "Not found", short: "–", bg: "ECEDEF", fg: "4B5563" },
});

const VALUE_MEANING = Object.freeze({
  native: "The vendor's own product does it, including connectors the vendor builds itself.",
  integration: "Done through a named third-party product.",
  partial: "A limited version; the limit is named in the evidence.",
  "not found": "Not documented in the public sources checked. It does not mean the vendor lacks it.",
});

/** Background for a fit score from 0 to 100: white to green in five steps. */
const FIT_STEPS = Object.freeze([
  [0, "FFFFFF", "1F2937"],
  [50, "EEF6F0", "1F2937"],
  [65, "D3EBDB", "1F2937"],
  [75, "A9D8B8", "0F3D24"],
  [85, "6DBB8A", "0B2E1B"],
]);

function fitStyle(score) {
  let s = FIT_STEPS[0];
  for (const step of FIT_STEPS) if (score !== null && score >= step[0]) s = step;
  return { bg: s[1], fg: s[2] };
}

const ROLE_LABEL = Object.freeze({
  own: "Own product",
  competitor: "Competitor",
  partner: "Partner",
  "competitor and partner": "Competitor and partner",
  adjacent: "Adjacent",
});

function runsText(runs) {
  return runs.map((r) => r.text).join("");
}

function outputName(R) {
  return R.mode === "evaluation" ? "software-evaluation" : "competitor-analysis";
}

module.exports = {
  outputName, VALUE_STYLE, VALUE_MEANING, FIT_STEPS, fitStyle, ROLE_LABEL, runsText };
