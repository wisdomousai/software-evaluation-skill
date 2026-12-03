# Evaluation

Use these checks at the phases specified in METHOD.md. When the run uses priorities, give critics the approved requirements and priorities in place of account and segment files.

## Catalogue critic

A fresh agent reads the draft `capabilities.csv`, `segments.md` and the feature pages of the focus vendors before the research wave. Its brief asks for:

- Capabilities that bundle two things a client could ask for separately.
- Definitions that cannot be tested from documentation, or that use one vendor's feature name.
- Operations in the account base that no capability serves.
- Features that two or more focus vendors advertise and the catalogue lacks.
- `needed_by` rules that give a capability weight in a segment that does not need it, or none in one that does.

It writes `agents/catalogue-critic/review.md` with one proposal per item: the change, the reason and the source. The parent puts each proposal to the owner, with a recommended answer, and edits the catalogue.

## Coverage critic

After the research wave, a fresh agent reads every `features/<slug>.csv`, `capabilities.csv`, `vendors.json` and `segment_vendors.csv`. It reports:

- **Uncovered features**: features with `nearest_cap` `none`, or a poor match, that appear at two or more vendors. Each proposal groups the features, names the vendors and sources, and drafts the capability row.
- **Missed vendors**: systems named in the account data, a vendor's partner pages or comparison pages with installs at the target accounts and no row in `vendors.json`.
- **Ownership links**: a vendor that owns, resells or builds another vendor's product.

It writes `agents/coverage-critic-<n>/review.md` and `proposed-capabilities.csv` (same columns as `capabilities.csv`). The owner accepts or drops each proposal. For an accepted capability, continue every research agent with one request: rate this capability and add the row to your fragment. Continuing an agent costs no new invocation. A missed vendor becomes a new research unit.

After adding rows, rerun `segments.cjs`, check the new weights with the owner and rebuild the matrix. Repeat within the profile and budget limits. Features seen at only one vendor stay in the inventory; the story writers use them as distinctive examples.

## Outside cross-check

Optional, and only with an outside model the owner names. The model gets `capabilities.csv` (id, capability, definition) and the vendor list, never the research, the account list or customer data. It rates each cell from its own knowledge and web search and writes `vendor,cap_id,value,confidence,source_url,note`, using `unknown` where it cannot say.

`node <skill-dir>/scripts/compare-crosscheck.cjs <run-dir> <file>` writes `crosscheck/agreement.csv` (agreement per vendor) and `crosscheck/disagreements.csv` (cells whose scores differ by half a point or more). The standard verification sample includes every disagreement. A low agreement for one vendor usually means one of the two read old or thin sources; verification decides the cell.

## Blind cell verification

Run `build-matrices.cjs`, then `node <skill-dir>/scripts/sample-cells.cjs <run-dir> --profile <profile>`. The sample is in `briefs/verification-sample.json`: the cells, the reason each was picked, and batches of about 12 cells of one vendor. Reasons: `own_column`, `own_gap`, `gap_evidence`, `comparison`, `crosscheck_disagreement`, `must_have`, `knockout`, `random`, `all`. The random part is seeded; record the seed.

The sample file contains the research ratings and selection reasons. Keep it with the parent. Give the verifier only its vendor, capability IDs and definitions for the blind reading. One verifier agent per batch. A verifier never researched the vendor it checks. It works in two steps in the same conversation.

**Step 1, blind.** The brief names the vendor, its website and the capabilities of the batch with their definitions. It contains no research value, evidence or source. For each cell the verifier finds the vendor's documentation, rates the cell with the same rules, and writes `blind_value`, `blind_evidence` and `blind_source_url` to `agents/verify-<slug>-<n>/blind.json`. A source that cannot be reached gives `blind_value` `unreachable`. Save a JSON array. Each entry has `cap_id`, `blind_value`, `blind_evidence` and `blind_source_url`. The verifier replies when it has saved the file. The parent preserves that first reading through adjudication.

**Step 2, compare.** Continue the same agent with the research rows of the batch. For each cell it reads the research source and decides:

| Verdict | When | Record |
|---|---|---|
| confirmed | The research value is right. | `final_value` = research value |
| corrected | The research value is wrong. | `final_value` differs; a row in `corrections.csv` with value, source, evidence, reason and the verifier id |
| unverifiable | Neither reading can be checked from public sources. | `final_value` = research value; the cell is marked in the matrix |
| owner_question | Only the vendor or the product team can say. | `question`; the owner review asks it |

The verifier writes `agents/verify-<slug>-<n>/verdicts.json`. The parent appends the entries to `verification.json` and the corrections to `corrections.csv`, then runs `build-matrices.cjs` again. `feature-matrix.csv` then shows `corrected_from` and `verification` per cell.

**Disputes.** A cell where the blind reading and the research differ and the verifier corrected it is a dispute. In `standard` and `deep`, a second fresh verifier gets both readings and their sources, decides, and records `round: 2` against the original fragment value. If it restores the original rating, append a sourced correction restoring that value. Keep both rounds. Record the second review as a verify unit with subject `<slug>/<cap_id>/round-2`. The latest verdict and last correction must agree. In `quick` the dispute goes to the owner. Own-product disputes always go to the owner review as well, because the product team can settle them.

Report verified agreement, corrections, open questions and unreachable sources separately. The findings state the sample size and the share of cells corrected, per vendor where it differs much.

## Scoring

`node <skill-dir>/scripts/build-matrices.cjs <run-dir>` writes:

- `feature-matrix.csv`: one row per cell, after corrections, with the evidence and the verification result.
- `feature-matrix-wide.csv`: capabilities by vendors, values only.
- `fit-matrix.csv`: fit per scope, segment and vendor.
- `fit-installed.csv`: fit per segment and vendor next to the vendor's installs in that segment.
- `gaps.csv`: capabilities the own product rates partial or not found, with segments weighted at least 2, or all positively weighted segments if none reach 2, the accounts in those segments, the competitors that rate native, and the own evidence.
- `comparisons.csv`: per vendor, the capabilities where it rates higher or lower than the own product by half a point or more.
- `depth.csv`: per vendor, the counts by value and by source type, corrected and verified cells.
- In evaluation mode, `knockouts.csv` lists must-have requirements a vendor rates not found (`knockout`) or partial (`check`).

Fit of a vendor in a segment for a scope is `round(100 × Σ(weight × score) / Σ weight)` over the capabilities of the scope, rounding halves up. It answers: of what this segment needs, how much does this vendor document? It is a coverage measure. It says nothing about quality, price or ease of use, and the findings say so where fit is quoted.

The script exits 1 without writing when a matrix vendor lacks a cell, a value or a source. Fix the fragment and run the script again; the output files are never edited by hand.

## Demand map

`node <skill-dir>/scripts/demand.cjs <run-dir>` writes `demand.csv` and `demand-by-segment.csv`. Use these measures with their denominators.

- `vendors_native` counts other matrix products with native support. `vendors_offering` also includes documented integrations. Report the total number of products compared.
- An account is covered when a detected matrix product other than the own product offers the capability. Count each account once. Overall shares use accounts with a detected comparison product in segments with a positive capability weight. The segment file also lists segments with zero weight. Report detection coverage alongside each share.

An installation shows that an account could have access. Its plan, enabled integrations, actual use and purchase priorities may be unknown. Rank gaps by own rating, top-tier accounts covered, all accounts covered, then native vendor count. Use buyer or account evidence to decide which gaps matter.

Without `accounts.csv` the coverage columns are empty and the rank uses the vendor counts.

## Claim check

After `FINDINGS.md` is written, a fresh agent that did not write it checks it. Its brief names the findings file and the run directory. For each number, comparison and factual statement it finds the run file or cited source that supports it and writes `agents/claim-check/claims.csv`: `line`, `claim`, `source`, `result` (`supported`, `unsupported`, `imprecise`), `note`. The parent revises or removes every unsupported or imprecise claim. The checker reads the revised findings and updates the claim rows and line numbers before the parent marks the unit done.

In `deep`, a second fresh agent reads the findings for the writing rules in [OUTPUTS.md](OUTPUTS.md) and lists sentences to change (`prose-check`).

## Things to watch

- A verifier that sees the research before its blind reading anchors on it. Keep step 2 out of the first brief.
- Corrections go in `corrections.csv`. Never edit a fragment to correct a verified cell, because the matrix then loses the record of what changed.
- Fit across segments with different weights is not comparable. Compare vendors within one segment and scope.
- Installed coverage depends on vendor detection at the accounts. State the share of accounts with no detected vendor (`segments.md`).
