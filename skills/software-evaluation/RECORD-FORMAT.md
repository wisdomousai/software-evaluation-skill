# Record format

Every file of a run, who writes it and its columns. CSV files are RFC 4180: comma-separated, a header row, fields with commas, quotes or line breaks in double quotes. UTF-8. Dates are `YYYY-MM-DD`. Lists inside a CSV field use `;` unless a column specifies spaces. `check-run.cjs` checks the files marked "checked".

## Run directory

```
<run-dir>/
  run-metadata.json          parent
  progress.json              parent
  inputs/                    owner's material: INTAKE.md, SNAPSHOT.txt, own-questions.md, account exports
  accounts.csv               parent, from the owner's list
  vendors.json               parent
  capabilities.csv           parent
  segments.csv, segment_weights.csv, segment_vendors.csv, segments.md      segments.cjs
  briefs/                    parent: agent briefs, verification-sample.json (sample-cells.cjs)
  agents/<agent-id>/         one folder per agent; only that agent writes there
  fragments/<slug>.csv       parent, copied from research agents
  features/<slug>.csv        parent, copied from research agents
  profiles/<slug>.md         parent, copied from research agents
  sources/<slug>/            parent: index.csv and pages/, copied from collectors and research agents
  crosscheck/                compare-crosscheck.cjs
  corrections.csv            parent, from verifiers and the owner
  verification.json          parent, from verifiers
  feature-matrix.csv … knockouts.csv      build-matrices.cjs
  demand.csv, demand-by-segment.csv       demand.cjs
  stories.csv, story-checks.json          parent, from story agents and checkers
  decisions.csv              parent, evaluation runs
  commercials.csv            parent, evaluation runs
  FINDINGS.md                parent
  owner-decisions.md         parent, the owner's answers in the review
  report/                    build-report.cjs and the renderers
```

## run-metadata.json

| Key | Required | Content |
|---|---|---|
| `run_id` | yes | Short id, for example `acme-2026-12` |
| `mode` | no | `competitor` (default) or `evaluation` |
| `own_product` | competitor mode | Name of the own product |
| `question` | yes | The question from intake, in the owner's words |
| `date` | no | Report date; default today |
| `profile` | yes | `quick`, `standard` or `deep` |
| `run_status` | yes | `in_progress`, then `complete` or `incomplete` |
| `incomplete_reason` | when incomplete | What was not done and why |
| `report_title` | no | Used when `FINDINGS.md` has no `#` title |
| `status_note` | no | One line shown under the title, such as "Draft for the product team" |
| `thresholds` | no | `{ "high": 0.5, "low": 0.2 }` for `needed_by` weights |
| `top_tiers` | no | Values of `accounts.csv` `tier` reported as top tier |
| `segment_order` | no | Segment names in display order |
| `scores` | no | Score per value; default native 1, integration 0.75, partial 0.5, not found 0 |
| `priority_weights` | no | Weight per priority; default must 3, should 2, could 1, won't 0 |
| `weight_label` | no | Name of the single weight column without accounts; default `Overall` |
| `fit_scopes` | no | Scope name to `"*"` or a list of `capabilities.csv` scope values; default `{ "all capabilities": "*" }` |
| `budget` | no | Agent invocations allowed, and reservations |
| `capabilities` | yes | Browser CLI, outside model, LibreOffice, artifact publisher: `available` or `missing` |
| `agent_roles` | no | Model or agent type per role |
| `seed` | no | Seed used by `sample-cells.cjs` |
| `validation_checks` | at the end | Each completion command with its exit status |

## progress.json

`{ "units": [ … ] }`, checked. One unit per piece of delegated work:

| Field | Content |
|---|---|
| `id` | Unique, for example `research-acme`, `verify-acme-1` |
| `kind` | `collect`, `research`, `ratings`, `catalogue-critic`, `coverage-critic`, `crosscheck`, `verify`, `stories`, `story-check`, `claim-check`, `prose-check`, `case-for-current` |
| `subject` | Vendor slug (collect, research), batch id or `<slug>/<cap_id>/round-2` (verify), capability id (stories, story-check) |
| `state` | `planned`, `running`, `done`, `deferred`, `blocked`, `dropped` |
| `agent_id` | Required when running or done; matches `^[a-z0-9][a-z0-9_-]{0,63}$` |
| `result` | Required when done: a file path relative to the run directory |
| `reason` | Required when deferred, blocked or dropped |

## accounts.csv

Required: `account_id` (unique), `segment`, `operations` (`;` list, lower case), `vendors` (`;` list of names or aliases). Optional: `tier`, and any column a `share:` rule names. Read by `segments.cjs` and `demand.cjs`. Absent in a run weighted by priority.

## vendors.json

```json
{
  "own": "ownco",
  "not_vendors": ["Wix", "Google Forms"],
  "vendors": [
    { "slug": "ownco", "name": "OwnCo", "role": "own", "in_matrix": true, "website": "https://ownco.example", "reason": "own product" },
    { "slug": "alpha", "name": "Alpha Suite", "aliases": ["Alpha"], "role": "competitor", "in_matrix": true, "focus": true, "group": "Suites", "reason": "most installs among retail accounts" },
    { "slug": "alphabuild", "name": "AlphaBuild", "role": "competitor", "in_matrix": false, "merged_into": "alpha", "reason": "built by Alpha" }
  ]
}
```

Checked. `own`: the own product's slug; in an evaluation the current system's slug or `null`. `slug` matches `^[a-z0-9][a-z0-9-]{0,63}$`. Names and aliases are unique, case ignored. `role`: `own`, `competitor`, `partner`, `competitor and partner`, `adjacent`, `incumbent`, `candidate`. `in_matrix` is required; a merged vendor is never in the matrix. `website` starts with `https://`. `reason` is required. `focus` and `group` are optional.

## capabilities.csv

`id,group,capability,definition,needed_by,scope`, and `priority` as an optional last column. Checked.

- `id` matches `^[A-Z]{1,3}[0-9]{2}$` and is unique.
- `needed_by`: `all`, `op:<operation>`, `share:<column>=<v1>,<v2>`, parts joined with `|`.
- `priority`: `must`, `should`, `could`, `won't`.

## Segment files

Written by `segments.cjs`.

- `segments.csv`: `segment`, `accounts`, `top_tier_accounts`, `share_<operation>` per operation, `no_vendor_detected`, `top_vendors`.
- `segment_weights.csv`: `cap_id`, `capability`, `needed_by`, one weight column per segment (whole numbers). Checked.
- `segment_vendors.csv`: `segment`, `vendor`, `accounts`, `top_tier_accounts`.
- `segments.md`: the same for reading, with the snapshot note.

## fragments/<slug>.csv

`vendor,cap_id,value,source_url,source_type,fetched,evidence`. Checked; also `check-run.cjs <run-dir> --fragment <file> --vendor <slug>` for one file.

- One row per capability. Use the assigned vendor’s slug or listed name in the vendor field.
- `value`: `native`, `integration`, `partial`, `not found`.
- `source_url`: one or more URLs separated by spaces.
- `source_type`: `docs`, `api reference`, `product page`, `partner page`, `review`, `archive copy`.
- `fetched`: not in the future.
- `evidence`: at most 400 characters. For `not found` it starts "Not mentioned in" or "Not found in" and names the pages checked.

## features/<slug>.csv

`vendor,feature,description,nearest_cap,source_url,source_type,fetched,evidence`. Checked. `nearest_cap` is a capability id or `none`.

## profiles/<slug>.md

Markdown in the subset in [OUTPUTS.md](OUTPUTS.md). Shown in the Vendors view.

## sources/<slug>/

`pages/` holds one Markdown text copy per saved page, first line the URL and the date fetched. `index.csv` lists every page the collector and the research agent found. Checked; also `check-run.cjs <run-dir> --index <file>` for one file.

| Column | Content |
|---|---|
| `url` | The page, listed once |
| `title` | The page title |
| `source_type` | As in fragments: `docs`, `api reference`, `product page`, `partner page`, `review`, `archive copy` |
| `section` | The documentation section, such as "Billing" or "API" |
| `fetched` | Date saved; required when saved |
| `method` | `fetch`, `browser` or `archive`; required when saved |
| `status` | `saved`, `needs_browser`, `login_required`, `not_found`, `blocked`, `skipped` (over the page limit) |
| `file` | Path of the saved copy, relative to the folder, such as `pages/help-example-com-billing.md` |

At the end of a run no page is still `needs_browser`.

## corrections.csv

`vendor,cap_id,value,source_url,source_type,fetched,evidence,reason,agent_id`. Checked. `agent_id` is the verifier's id or `owner`. Each correction needs a source URL, type, date, evidence and reason. Keep private owner observations in owner-decisions.md. A change to a sampled rating needs a matching verification record. The last row for a cell counts.

## verification.json

An array, checked:

```json
{ "vendor": "alpha", "cap_id": "M02", "verifier_id": "verify-alpha-1", "round": 1,
  "blind_value": "partial", "blind_evidence": "…", "blind_source_url": "https://…",
  "research_value": "native", "final_value": "partial", "verdict": "corrected",
  "note": "…", "question": "" }
```

- `verdict`: `confirmed` (final equals research), `corrected` (final differs, with a `corrections.csv` row of that value), `unverifiable`, `owner_question` (with `question`).
- `blind_value` may be `unreachable`.
- The verifier may not be the vendor's research agent.
- The entry with the highest `round` counts.

## briefs/verification-sample.json

Written by `sample-cells.cjs`: `profile`, `seed`, `batch_size`, `cells` (vendor, cap_id, value, reasons) and `batches` (`id` `verify-<slug>-<n>`, vendor, cap_ids).

## crosscheck/

Input: `vendor,cap_id,value,confidence,source_url,note` from the outside model. `compare-crosscheck.cjs` writes `agreement.csv` (per vendor) and `disagreements.csv` (`vendor_slug`, cell, both values).

## Matrix outputs

Written by `build-matrices.cjs`. Do not edit them; change the inputs and run it again.

| File | Columns |
|---|---|
| `feature-matrix.csv` | `cap_id, group, capability, vendor_slug, vendor, value, source_type, source_url, fetched, evidence, corrected_from, verification` |
| `feature-matrix-wide.csv` | `cap_id, group, capability`, one column per vendor |
| `fit-matrix.csv` | `scope, segment, accounts, top_tier_accounts`, one column per vendor |
| `fit-installed.csv` | `segment, vendor, fit_<scope>` per scope, `accounts_installed, top_tier_accounts_installed` |
| `gaps.csv` | `cap_id, capability, own_value, core_in_segments, accounts_in_those_segments, top_tier_in_those_segments, competitors_native, own_evidence` |
| `comparisons.csv` | `vendor, direction, cap_id, capability, vendor_value, own_value` |
| `depth.csv` | `vendor, cells`, count per value, count per source type, `corrected, verified` |
| `knockouts.csv` | `vendor, cap_id, capability, value, result, evidence, verification`; `result` is `knockout` or `check` |

## Demand outputs

Written by `demand.cjs`.

- `demand.csv`: `rank, cap_id, group, capability, own_value, vendors_native, vendors_offering, vendors_total, native_at, core_segments, needed_in_segments, accounts_with_detected_vendor, accounts_covered, covered_share, top_tier_with_detected_vendor, top_tier_covered, top_tier_covered_share`.
- `demand-by-segment.csv`: `cap_id, capability, segment, weight, accounts_with_detected_vendor, accounts_covered, covered_share`.

## stories.csv

`story_id,cap_id,role,segments,story,acceptance,seen_at,commonality,own_today,gap,fix_path,sources,status`. Checked. Field rules in [STORIES.md](STORIES.md). In addition:

- `story_id` matches `^[A-Z]{1,3}[0-9]{2}-S[0-9]{1,2}$` and starts with its `cap_id`.
- `story` reads "As a … I want … so that …".
- `segments` are segment names from `segment_weights.csv`.
- `distinctive` means exactly one vendor in `seen_at`.
- No story is `draft` at the end of a run.

## story-checks.json

An array of `{ story_id, verifier_id, verdict, criteria: [{ n, result, note }] }`. One criteria entry per acceptance line. `verdict` equals the story's status. The verifier wrote no stories.

## decisions.csv

`cap_id,path,option,rationale,effort,status`. Checked.

| Field | Content |
|---|---|
| `cap_id` | A requirement id, or `overall` for the whole decision |
| `path` | `buy` (a new product), `integrate` (connect a product to the current system), `extend` (the current system or a bought product), `build` (in-house), `drop` (not pursued) |
| `option` | Vendor slugs separated by `;`; required for buy, integrate and extend; empty for build and drop |
| `rationale` | Why, with the evidence |
| `effort` | `S`, `M`, `L`, `XL`; required for build |
| `status` | `proposed`, `accepted`, `changed`, `rejected` |

Every evaluation needs priorities, one overall decision and a decision for each must and should requirement. Include one commercial row for each matrix option, including the current system when present.

## commercials.csv

`vendor,pricing_model,list_price,currency,period,source_url,fetched,tco_3y,tco_assumptions,notes`. Checked. `pricing_model` is `not public` when unknown. `list_price` and `tco_3y` are plain numbers. A list price needs its source URL and date. A three-year total needs its assumptions.

## report/

`report.json` (format `competitor-analysis-report/1`) is the single input of the renderers: findings blocks, values and scores, capabilities, vendors with profiles and installs, cells, segments, weights, fit, gaps, comparisons, depth, cross-check, demand, knockouts, decisions, commercials, stories, rating basis and sources. `REPORT.md`, `index.html`, the workbook and the Word and PDF files are built from it.
