# Full Run

Load this file for an explicit full run or a refresh. Guidance mode uses SKILL.md only.

## Terms

- **Parent**: the agent that coordinates the run. It is the only writer of shared run files.
- **Agent**: a delegated sub-agent (the platform's task or agent tool). Each agent gets a brief file, writes only to its own folder and replies with the path of its result and a short summary.
- **Continuing an agent**: a follow-up message to an agent that has returned, so it keeps its context. It does not count against the budget.
- **Cell**: one vendor's rating on one capability.
- **Own product**: the product the analysis is for.

## Setup

Resolve these before phase 1 and write them to `run-metadata.json` ([RECORD-FORMAT.md](RECORD-FORMAT.md)):

- **Skill directory**: the absolute directory of `SKILL.md`. The scripts are in `scripts/`. During installation, prepare renderer dependencies there with `bun install --frozen-lockfile` before the run.
- **Run directory**: the owner names it, or use `~/competitor-analysis/<own-product>/run-<N>`. A run inside a repository goes in a folder the owner chooses.
- **Own product, question, date**: what decision the analysis supports, in the owner's words.
- **Profile**: `quick`, `standard` (default) or `deep` (below).
- **Capabilities**: whether a browser CLI, an outside model for the cross-check, LibreOffice (PDF) and an artifact publisher are available. Record each as available or missing.
- **Agent roles**: which model or agent type does collection, research, verification, stories and critics. Follow the owner's instructions. Collection and other mass reading suit a small, fast model such as Claude Haiku; research and verification need a model that reads documentation carefully.

Create `inputs/`, `fragments/`, `features/`, `profiles/`, `sources/`, `briefs/`, `agents/` and `progress.json` with an empty unit list.

## Write ownership

The parent writes every shared file: `run-metadata.json`, `vendors.json`, `capabilities.csv`, `accounts.csv`, `fragments/`, `features/`, `profiles/`, `sources/`, `corrections.csv`, `verification.json`, `stories.csv`, `story-checks.json`, `progress.json`, `FINDINGS.md`, `decisions.csv`, `commercials.csv`, `owner-decisions.md`.

Each agent gets `agents/<agent-id>/` and writes only there. A research agent writes its fragment, feature inventory, profile and saved sources inside its folder; the parent checks them with `check-run.cjs --fragment` and copies them into place. An agent never edits a shared file or another agent's folder. Agent ids match `^[a-z0-9][a-z0-9_-]{0,63}$`, for example `research-acme`, `verify-acme-1`, `stories-e01`.

Keep large files on disk and give agents their paths instead of pasting the contents.

If the runtime cannot launch independent agents, record the missing roles and end the full run as incomplete. If no usable public source can be saved for a vendor, record the collection failure and ask whether the owner wants to change the shortlist. A blocked collection cannot support a full column of negative ratings.

## Progress

`progress.json` lists one unit per piece of delegated work: kind, subject, state, agent id, result path, reason. Update it when an agent starts and when its result is read. A later session continues from it: units in `planned` or `running` without a result are started again with a fresh agent.

## Phases

1. **Scope and account base.** Ask the owner the intake questions ([RESEARCH.md](RESEARCH.md), Intake). Build `accounts.csv` when the owner supplies a list. Tally raw vendor names to draft `vendors.json`. The owner confirms the shortlist and aliases. Calculate segment weights once the catalogue exists.
2. **Capability catalogue.** Draft `capabilities.csv` ([RESEARCH.md](RESEARCH.md), Capability catalogue). A catalogue critic reads the draft against competitor feature pages and the account operations. The owner confirms the catalogue and the `needed_by` rules. Run `segments.cjs` again for the weights.
3. **Source collection and research.** First the collection wave: one collector per vendor on a small, fast model saves pages in its agent folder for the parent to merge into `sources/<slug>/`, then one browser pass fetches the pages that need JavaScript ([RESEARCH.md](RESEARCH.md), Source collection). Then the research wave: one research agent per vendor, the own product included, in parallel ([RESEARCH.md](RESEARCH.md), Research brief). Each returns a fragment (one row per capability), a feature inventory, a profile and saved source copies. Check each fragment and copy it into place.
4. **Catalogue growth and coverage.** The coverage critic reads all feature inventories, the vendor list and the installed counts ([EVALUATION.md](EVALUATION.md), Coverage critic). Features seen at two or more vendors that no capability covers become proposed capabilities. A missed vendor or an ownership link becomes a new unit. The owner accepts or drops each proposed capability. An accepted capability goes back to the research agents (each agent continued in its conversation) for one more row each. Repeat until the critic proposes nothing, at most two rounds in `standard`.
5. **Outside cross-check** (optional, owner-approved). Build the initial matrix before comparing it. An outside model rates the matrix from its own knowledge and web search, without the research. `compare-crosscheck.cjs` lists the disagreements ([EVALUATION.md](EVALUATION.md), Outside cross-check).
6. **Blind verification.** Run `build-matrices.cjs`, then `sample-cells.cjs --profile <profile>`. Verifier agents rate each sampled cell from sources before they see the research value ([EVALUATION.md](EVALUATION.md), Blind cell verification). Write `verification.json` and `corrections.csv`, then run `build-matrices.cjs` again.
7. **Scoring and demand.** Run `build-matrices.cjs` and `demand.cjs`. Read `depth.csv` for uneven rating depth.
8. **Stories.** For the gaps the owner selects (default: every own-product gap in the top ranks of `demand.csv`), story agents unbundle competitor implementations into user stories; fresh agents check them ([STORIES.md](STORIES.md)).
9. **Findings and outputs.** Write `FINDINGS.md` ([OUTPUTS.md](OUTPUTS.md), Findings document). A fresh claim checker traces every number and statement to a run file or a cited source. Run `build-report.cjs` and the renderers for the formats the owner chose.
10. **Owner review.** Give a short summary, then the open decisions one at a time, each with a recommended answer: disputed own-product cells to confirm with the product team, proposed paths for the gaps, open questions. Record answers in `owner-decisions.md`.

## Profiles

| | quick | standard | deep |
|---|---|---|---|
| Vendors | up to 6 | as confirmed | as confirmed |
| Pages collected per vendor | up to 50 | up to 250 | up to 600 |
| Catalogue critic | one pass | one pass | until clean |
| Coverage critic | one pass | up to two rounds | until clean |
| Verification sample | own-product gaps, their competitor evidence, 5% of the rest | own column, gap evidence, focus-vendor differences, cross-check disagreements, 10% of the rest | every cell |
| Second verifier on disputes | no, dispute goes to the owner | yes | yes |
| Stories | top 3 gaps | gaps the owner selects | every gap |
| Claim check of the findings | yes | yes | yes, and a prose check |

The evidence bar is the same in every profile. A `quick` run says in its findings that coverage is partial.

## Budget

When the owner sets a budget in agent invocations, record it in `run-metadata.json`. Reserve before each wave: one verifier per verification batch, one checker per story batch, the critics and the claim check. Launch a wave only when its reservations fit. Work that does not fit is recorded as `deferred` in `progress.json` with the reason, and the run ends `incomplete`.

Rough cost for 14 vendors and 48 capabilities in `standard`: 14 collectors on a small model, 1 browser pass, 14 research agents, 1 catalogue critic, 1 to 2 coverage critics, about 25 verifiers (12 cells each), 1 to 3 second verifiers, about 5 story writers and 5 story checkers, 1 claim checker. This example uses 68 to 71 launches including the browser agent.

Count each new agent launch, including retries, census work and extra coverage rounds. Track follow-up turns and page reads separately because they still consume time and tokens. Before opening a wave, reserve its agents and the remaining mandatory checks. If the estimate exceeds the limit, ask the owner to change the scope or budget. Record unfinished work and its effect on the result.

## Refresh

Set the run status to `in_progress` before changing evidence. Keep the original evidence and decisions in a dated snapshot in the run directory. Rebuild weights after catalogue or priority changes. Retire stale corrections and verdicts for changed research, regenerate the sample, and verify new or changed sampled cells. Preserve the blind record for unchanged cells. Recheck affected stories, costs and decisions. After a factual change, repeat the claim check, final check and requested exports. A format-only request uses the existing evidence.

| Change | Redo |
|---|---|
| Re-research one vendor | Its collect unit (new pages only), its research unit, its sampled cells, `build-matrices.cjs`, `demand.cjs`, stories that cite it, the findings sections that name it, the claim check |
| Add a vendor | Its collect unit, its research unit, coverage critic for its features, its verification sample, scoring, demand, findings, claim check |
| Add a capability | One continued row per research agent, verification of the new row's own-product cell and gap evidence, scoring, demand, findings |
| New account snapshot | `segments.cjs`, `build-matrices.cjs`, `demand.cjs`, the findings numbers, claim check |
| More stories | Story writers and checkers for the new gaps, `build-report.cjs`, renderers |
| Another output format | `build-report.cjs` and that renderer only |

## Completion

Run and record in `run-metadata.json` under `validation_checks`, with each exit status:

```sh
node <skill-dir>/scripts/build-matrices.cjs <run-dir>
node <skill-dir>/scripts/demand.cjs <run-dir>
node <skill-dir>/scripts/check-run.cjs <run-dir> --final
```

Run the final check while the status is `in_progress`. Set `run_status` to `complete` after all required work and checks succeed. Rebuild the report and requested formats with the final status and owner decisions. Otherwise set `incomplete` with `incomplete_reason`, and say in the findings what was not done. Review the blind records and claim-check results before handoff. The script checks record consistency. Human or agent review establishes whether the cited evidence supports each claim.

## Failure handling

- Rating the own product from what the team knows instead of what its documentation says. Rate it from public documentation, and list team knowledge as questions for the product team.
- Treating "not found" as "not offered", especially for vendors that publish little.
- Letting a research agent verify its own vendor, or giving a verifier the research value before it has written its own reading.
- Weighting capabilities by what the own product does well. Weights come from what the accounts show.
- Counting one product twice: a vendor that builds another vendor's product, a rebrand, or a parent company's apps. Merge them in `vendors.json`.
- Editing an account list that another process is still writing. Work from a fixed snapshot.
- Writing stories from the own product's roadmap instead of from what competitors have built and cite.
- Presenting a suggested path (build, partner, leave out) as a decision.
