# Full Run

Load this file for an explicit full evaluation or a refresh. Guidance mode uses SKILL.md only.

## Setup

Resolve these before phase 1 and write them to `run-metadata.json` with `"mode": "evaluation"` ([RECORD-FORMAT.md](RECORD-FORMAT.md)):

- **Skill directory**: the absolute directory of `SKILL.md`. The scripts are in `scripts/`. During installation, prepare renderer dependencies there with `bun install --frozen-lockfile` before the run.
- **Run directory**: the owner names it, or use `~/software-evaluation/<subject>/run-<N>`.
- **Subject, question, date**: what is being decided, in the owner's words.
- **Profile**: `quick`, `standard` (default) or `deep` ([Profiles](#profiles)).
- **Capabilities**: whether a browser CLI, an outside model for a cross-check, LibreOffice (PDF) and an artifact publisher are available. Record each as available or missing.
- **Agent roles**: which model or agent type does collection, research, verification, stories and critics. Follow the owner's instructions. Collection and other mass reading suit a small, fast model such as Claude Haiku; research and verification need a model that reads documentation carefully.

Create `fragments/`, `features/`, `profiles/`, `sources/`, `briefs/`, `agents/`, `inputs/` and `progress.json` with an empty unit list.

## Write ownership

The parent is the agent that coordinates the run. It writes every shared file: `run-metadata.json`, `vendors.json`, `capabilities.csv`, `fragments/`, `features/`, `profiles/`, `sources/`, `corrections.csv`, `verification.json`, `stories.csv`, `story-checks.json`, `decisions.csv`, `commercials.csv`, `progress.json`, `FINDINGS.md`, `owner-decisions.md`.

Each delegated agent gets `agents/<agent-id>/` and writes only there. The parent checks a research agent's fragment with `check-run.cjs <run-dir> --fragment <file> --vendor <slug>` and copies the files into place. Agent ids match `^[a-z0-9][a-z0-9_-]{0,63}$`, for example `research-acme`, `verify-acme-1`. Give agents the paths of large files instead of their contents.

If the runtime cannot launch independent agents, record the missing roles and end the full run as incomplete. If no usable public source can be saved for a vendor, record the collection failure and ask whether the owner wants to change the shortlist. A blocked collection cannot support a full column of negative ratings.

## Progress

`progress.json` lists one unit per piece of delegated work: kind, subject, state, agent id, result path, reason. Update it when an agent starts and when its result is read. A later session continues from it: units in `planned` or `running` without a result are started again with a fresh agent.

## Terms

- **Current system**: what the buyer uses today for the scope of the evaluation. It is `own` in `vendors.json` with role `incumbent`. Without one, `own` is `null`.
- **Candidate**: a product on the shortlist, role `candidate`.
- **Requirement**: a row of `capabilities.csv` with a `priority`.
- **Option**: one of the paths for a requirement or for the whole decision: buy, integrate, extend, build, drop.

## Phases

1. **Question and scope.** Ask the owner one question at a time, each with a proposed answer: what is being decided and by when; the current system and what is wrong with it; who uses the result (stakeholder groups by role); constraints (budget, data location, security, contracts and notice periods); what must be handed over (a decision memo, an RFP, a vendor shortlist). Record them in `run-metadata.json` and `inputs/INTAKE.md`.
2. **Requirements.** Build `capabilities.csv` from the owner's material ([Requirements](#requirements)). A catalogue critic reads the draft ([EVALUATION.md](EVALUATION.md), Catalogue critic). The owner confirms the list and every priority. Run `segments.cjs` for the priority weights.
3. **Longlist and shortlist.** Propose candidates ([Options](#options)). The owner confirms the shortlist, usually three to six products plus the current system.
4. **Source collection and research.** First the collection wave: one collector per product on a small, fast model saves pages in its agent folder for the parent to merge into `sources/<slug>/`, then one browser pass fetches the pages that need JavaScript ([RESEARCH.md](RESEARCH.md), Source collection). Then the research wave: one research agent per product, the current system included, in parallel ([RESEARCH.md](RESEARCH.md), Research brief). The profile adds the buyer facts in [Buyer facts](#buyer-facts).
5. **Coverage critic.** The coverage critic reads the feature inventories ([EVALUATION.md](EVALUATION.md), Coverage critic). Its proposals are requirements the buyer may have missed: features several candidates offer that the list does not mention. The owner decides whether each becomes a requirement and with which priority.
6. **Blind verification.** `build-matrices.cjs`, then `sample-cells.cjs --profile <profile>`. The sample includes every knockout and, in `standard`, every must-have cell of a focus candidate ([EVALUATION.md](EVALUATION.md), Blind cell verification).
7. **Scoring and knockouts.** `build-matrices.cjs`. Read `knockouts.csv` and `fit-matrix.csv` ([Scoring](#scoring)).
8. **Commercials.** Published pricing and a three-year cost per option in `commercials.csv` ([Commercials](#commercials)).
9. **Decision draft.** A path per must and should requirement and one overall row in `decisions.csv` ([Decision](#decision)). For requirements on the build or extend path, story agents write the stories from the candidates that do it ([STORIES.md](STORIES.md)).
10. **Findings and outputs.** `FINDINGS.md` ([Findings](#findings)), a claim check, `build-report.cjs` and the renderers ([OUTPUTS.md](OUTPUTS.md)).
11. **Owner review.** A short summary, then the open decisions one at a time with a recommended answer: unresolved knockouts, questions for vendors, the path per requirement, the overall path. Record answers in `owner-decisions.md` and set the `status` of each row in `decisions.csv`.

## Profiles

| | quick | standard | deep |
|---|---|---|---|
| Candidates | up to 4 | as confirmed | as confirmed |
| Pages collected per vendor | up to 50 | up to 250 | up to 600 |
| Catalogue critic | one pass | one pass | until clean |
| Coverage critic | one pass | up to two rounds | until clean |
| Verification sample | knockouts, current-system gaps and their evidence, 5% of the rest | knockouts, must-haves of focus candidates, the current system's column, differences with focus candidates, 10% of the rest | every cell |
| Second verifier on disputes | no, dispute goes to the owner | yes | yes |
| Stories | requirements on the build path | build and extend paths | build and extend paths |
| Claim check of the findings | yes | yes | yes, and a prose check |

The evidence bar is the same in every profile. A `quick` run says in its findings that coverage is partial.

## Budget

When the owner sets a budget in agent invocations, record it in `run-metadata.json`. Reserve before each wave: one verifier per verification batch, one checker per story batch, the critics, the case for the current system and the claim check. Launch a wave only when its reservations fit. Work that does not fit is recorded as `deferred` in `progress.json` with the reason, and the run ends `incomplete`.

Rough cost for 5 products and 40 requirements in `standard`: 5 collectors on a small model, 1 browser pass, 5 research agents, 1 catalogue critic, 1 to 2 coverage critics, about 10 verifiers, 1 to 2 second verifiers, 1 case for the current system, 2 story writers and 2 checkers, 1 claim checker. This example uses 30 to 32 launches including the browser agent.

Count each new agent launch, including retries, census work and extra coverage rounds. Track follow-up turns and page reads separately because they still consume time and tokens. Before opening a wave, reserve its agents and the remaining mandatory checks. If the estimate exceeds the limit, ask the owner to change the scope or budget. Record unfinished work and its effect on the result.

## Requirements

`capabilities.csv` takes the same columns as in a competitor analysis, plus `priority` as the last column: `must`, `should`, `could` or `won't`.

- **must**: without it the option is not acceptable. A must-have that an option does not meet is a knockout for that option.
- **should**: important; an option without it needs a workaround or an extension.
- **could**: useful; counts in the fit but decides nothing alone.
- **won't**: out of scope for this decision. Kept in the list so the record shows it was considered; weight 0.

Sources for the list: the owner's requirement documents and RFP drafts, the complaints about the current system, the processes the stakeholder groups run, regulation and security policies, and the features the candidates advertise. Each requirement names one thing, with a definition testable from documentation.

Before a requirement gets a priority, ask what it is for and who needs it. A requirement that exists because the current system forced a workaround may not be needed in a new one. When nobody can name who needs it, propose `won't` or a question, and let the owner decide.

Keep musts few. A list where half the rows are musts knocks out every candidate and decides nothing; ask the owner to rank them.

Weights come from the priority: must 3, should 2, could 1, won't 0 (`run-metadata.json` `priority_weights` can change them). Keep optional account lists under `inputs/`. In evaluation mode `segments.cjs` writes one priority weight column, `Overall` (`weight_label` renames it). When stakeholder groups disagree on a priority, record each group's view in `inputs/INTAKE.md` and let the owner set one priority.

`needed_by` is `all` for most requirements in an evaluation.

## Options

Look for candidates in: the owner's list, the current system's competitors, products named in the requirement sources, comparison and "alternatives to" pages, review-site categories, and the integration directories of the current system and of the other systems the buyer keeps. Record every product considered in `vendors.json`, with `in_matrix: false` and a reason for those not shortlisted.

The paths per requirement:

| Path | Meaning | `option` |
|---|---|---|
| buy | A new product does it | The product's slug |
| integrate | A product connected to the current system does it | The product's slug |
| extend | Configuration, a plan upgrade or an add-on of the current system or a bought product | That product's slug |
| build | In-house development | Empty; `effort` S, M, L or XL |
| drop | Not pursued | Empty |

The `overall` row states the main path for the decision, for example `buy` with one product, or `extend` with the current system.

## Buyer facts

The research agent's profile for each product adds, with sources and dates:

- Hosting and data location, certifications listed on the vendor's security or trust page, single sign-on and user provisioning.
- Public API, webhooks, export formats, and the integrations with the buyer's other systems.
- Plans, what each includes, published prices, minimum terms, implementation services offered.
- Company facts that affect the risk: owner or parent company, the age of the product, recent acquisitions or end-of-life notices.

These go into `profiles/<slug>.md` and, for security and data, into requirements when the owner lists them.

## Scoring

`build-matrices.cjs` writes `fit-matrix.csv` with the priority-weighted fit per scope and `knockouts.csv` with every must-have an option rates `not found` (`knockout`) or `partial` (`check`).

- A missing public reference leaves the must-have open even when two reviewers agree. Record the source of an explicit limitation, or ask the owner whether documented support is a condition of purchase. The owner decides whether to exclude the option or accept a documented workaround.
- An unverified knockout is a question for the vendor, drafted in `inputs/vendor-questions.md` for the owner to send.
- Fit compares options on documented coverage of the weighted requirements. It does not cover usability, service quality or implementation risk; the findings say what was not assessed.
- `gaps.csv` lists the current system's gaps, which are the case for change. Without a current system it is empty.

## Commercials

`commercials.csv` has one row per option. From the published pricing page: the pricing model (per user per month, per location, flat, `not public`), the list price, currency, period, source and date. The three-year cost `tco_3y` is optional and needs `tco_assumptions`: users or units, plan, list price or a quote, implementation and migration, integration work, and the current system's exit cost. Use a common currency, seat count and 36-month period across options. Itemise recurring charges by period and one-off costs once. State tax, discount and exchange-rate assumptions where relevant. Leave the total blank when a required input is unknown and name the missing input in notes. Require a source for each amount, including a documented zero.

For the build path, the cost is the owner's to estimate. Give the effort size and the stories.

## Decision

`decisions.csv`: one row per must and should requirement, optionally for could requirements, and one `overall` row ([RECORD-FORMAT.md](RECORD-FORMAT.md)). Each row gives the path, the option, the rationale with the evidence (fit, knockouts, price) and `status` `proposed`. The owner review sets `accepted`, `changed` or `rejected`.

When a current system exists, a fresh agent builds the case for keeping it before the overall proposal: what it does well that the candidates lack, what a change would cost the users, what would be lost in migration. It is a `case-for-current` unit in `progress.json`. Write it to `agents/case-for-current/review.md` and answer it in the findings. With `own: null`, omit this unit, its budget reservation and findings section. Rate and verify the candidates as usual.

## Findings

`FINDINGS.md` for an evaluation:

1. `# <Title>`.
2. The question and the proposed overall path, in two to four sentences, labelled as a proposal until the owner decides.
3. `## Must-have results`: knockouts per option, verified or open.
4. `## Fit`: the weighted fit per option, with what it covers and what it does not.
5. `## Decision per requirement`: the proposed paths, grouped by path.
6. `## Commercials`: published prices and the three-year cost with its assumptions.
7. `## Case for the current system`: the strongest arguments for keeping it and the answer to each.
8. `## Questions for vendors`: open knockouts and missing prices.
9. `## Method and limits`: date, profile, products and requirements, the verification sample, what was not assessed.
10. `## Open decisions`: what the owner has to decide.

## Refresh

Set the run status to `in_progress` before changing evidence. Keep the original evidence and decisions in a dated snapshot in the run directory. Rebuild weights after catalogue or priority changes. Retire stale corrections and verdicts for changed research, regenerate the sample, and verify new or changed sampled cells. Preserve the blind record for unchanged cells. Recheck affected stories, costs and decisions. After a factual change, repeat the claim check, final check and requested exports. A format-only request uses the existing evidence.

| Change | Redo |
|---|---|
| Add a candidate | Its collect unit, its research unit, its verification sample (knockouts and must-haves), scoring, its commercials row, the decision rows it affects, findings, claim check |
| Add or reprioritise a requirement | One continued row per research agent for a new requirement, `segments.cjs`, scoring, knockouts, the decision row, findings |
| Re-research one product | Its collect unit (new pages only), its research unit, its sampled cells, scoring, the decision rows that cite it, findings, claim check |
| New pricing | `commercials.csv`, the decision rationale that cites price, findings |
| Another output format | `build-report.cjs` and that renderer only |

## Completion

```sh
node <skill-dir>/scripts/segments.cjs <run-dir>
node <skill-dir>/scripts/build-matrices.cjs <run-dir>
node <skill-dir>/scripts/check-run.cjs <run-dir> --final
```

`--final` also requires a decision row for every must and should requirement. Record the exit statuses under `validation_checks`. Check the run while its status is `in_progress`. Set it to `complete` after required work and checks succeed, or to `incomplete` with a reason. Build the final report and requested formats with that status and the latest owner decisions.

## Failure handling

- Writing requirements from one candidate's feature list, so that product wins by construction. Check the definitions for vendor terms.
- Too many musts, or musts that are really preferences.
- Reading a not-found must-have as a confirmed knockout without verification.
- Comparing a list price with a negotiated price, or a three-year cost without implementation and exit costs.
- Leaving the current system out of the matrix, so the case for change is never tested.
- Presenting the proposed path as the decision.
