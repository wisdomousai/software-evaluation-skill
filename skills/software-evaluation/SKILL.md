---
name: software-evaluation
description: Answers which software product to buy, or whether to integrate, extend or build instead. Evaluate software tools, products or features against a requirement list for a buy, integrate, extend, build or drop decision, as in an RFP or a vendor selection. Rates the current system and the candidates from public sources, checks must-have knockouts, compares published pricing and three-year cost, and proposes a path per requirement. Research and verification run as a swarm of independent agents. Output as an Excel workbook, Markdown, an HTML page or artifact, or a Word or PDF document. Use for a question about one product or requirement, a full evaluation, a refresh, or a new output format.
---

# Software Evaluation

The question is which product to buy for a set of requirements, or whether to integrate, extend the current system or build. The method rates a current system and a shortlist of candidate products on the buyer's requirements. One agent researches each product from public documentation and cites a source for every rating. Fresh agents check a sample of the ratings blind, with every must-have knockout in the sample. Requirements are weighted by priority (must, should, could, won't). The result is a path for each requirement and for the decision as a whole: buy a new product, integrate one with the current system, extend the current system or a bought product, build in-house, or drop the requirement.

It shares its scripts and most of its method with [competitor-analysis](../competitor-analysis/SKILL.md). The difference is the point of view: a competitor analysis asks where the own product stands in its market; an evaluation asks which option serves the buyer's requirements.

## Modes

**Guidance is the default.** Loading this skill does not authorise a full run. Answer a focused question directly: "Does product X support SAML single sign-on?", "What does X cost for 50 users?", "Does X host data in the EU?". Read the vendor's public documentation, give the value (native, integration, partial or not found), the evidence, the URL and the date. Write no run files and start no agents.

**Full run requires an explicit request** for an evaluation, a vendor selection, an RFP comparison or a build-or-buy decision. Read [METHOD.md](METHOD.md) first. A run is complete only with the run files, a passing `check-run.cjs --final`, independent verification, a decision row for every must and should requirement, and a claim check of the findings.

**Refresh requires an explicit request** for one change to an existing run: add a candidate, add or reprioritise a requirement, re-research one product, update pricing, render another format. Read "Refresh" in [METHOD.md](METHOD.md).

**Output only** renders an existing run in another format. Read [OUTPUTS.md](OUTPUTS.md).

If the request could mean more than one mode, ask one question before creating files.

## Reading path

| Work | Read |
|---|---|
| Requirements, options, phases, knockouts, commercials, decisions, findings | [METHOD.md](METHOD.md) |
| Research brief, values, sources, vendor records | [RESEARCH.md](RESEARCH.md) |
| Critics, blind cell verification, scoring, claim check | [EVALUATION.md](EVALUATION.md) |
| Stories for requirements on the build or extend path | [STORIES.md](STORIES.md) |
| Findings document, writing rules, the four output formats, publishing | [OUTPUTS.md](OUTPUTS.md) |
| Every file of a run and its columns | [RECORD-FORMAT.md](RECORD-FORMAT.md) |
| The scripts | `scripts/` (usage at the top of each file) |

The shared files are the same as in competitor-analysis. Where they say "own product", read "current system".

## Evidence bar

- Every rating cites a public source: documentation, API reference, product page, partner listing, review or an archive copy. Prefer documentation over marketing pages.
- "Not found" means not documented in the sources checked. A must-have rated not found is a knockout to verify, because the vendor may do it without documenting it. Unresolved knockouts become questions for the vendor, which the owner sends.
- Prices come from published pricing pages with the date. A price that is not published is recorded as `not public`; never estimate it as if published.
- Rate the current system from its documentation with the same rules as the candidates. What its users know goes into questions for the owner.
- Facts are your job. Decisions belong to the owner: the requirements and their priorities, the shortlist, the weights and the path. Proposed paths are labelled as suggestions.

## Execution boundary

- Public sources only. No logins, sign-ups, demo requests, trials, forms or contact with vendors. Questions for vendors are drafted for the owner to send.
- Write only inside the run directory. Keep the skill directory read-only.
- Use the `agent-browser` CLI in headless mode when a page needs a browser. Run one browser-driving agent at a time, and close the session when done.
- Internal documents the owner supplies (requirement lists, contracts, current costs) stay in the run directory. They go to an outside model or onto a published page only with the owner's approval.
- Do not commit, push or publish unless the owner asks.
