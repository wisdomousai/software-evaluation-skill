---
name: competitor-analysis
description: Answers whether a product competes in its market. Rate competitors and the own product on a capability catalogue from public sources, weight it by the account base the product serves or targets, find the gaps, and unbundle competitor features into user stories. Research and verification run as a swarm of independent agents. Output as an Excel workbook, Markdown, an HTML page or artifact, or a Word or PDF document. Use for a question about one vendor or capability, a full competitor analysis, a refresh of one part, or a new output format.
---

# Competitor Analysis

The question is whether the own product competes with the products its target accounts use. The method compares the own product with its competitors on a fixed list of capabilities. Collector agents on a small, fast model first save each vendor's public documentation (help centre, API reference, release notes, pricing, integration directory), using a headless browser for pages that need one. One research agent per vendor then rates it from those pages and cites a source for every rating. Fresh agents check a sample of the ratings blind. The ratings are then weighted by what the target accounts need, so the result answers where the own product fits and what it lacks.

Competitors build what their clients ask for. The capabilities they have built, taken together, show what the market pays for. The analysis uses this in three places:

- The capability catalogue grows from the features the research agents find at competitors as well as from the own product's feature list.
- The demand map counts how many vendors build each capability and how many target accounts already run a system that has it.
- For each gap, story agents unbundle the competitor implementations into user stories with acceptance criteria, each criterion cited to the vendors that do it.

## Modes

**Guidance is the default.** Loading this skill does not authorise a full run. Answer a focused question directly: "Does vendor X support Y?", "How does X price?", "Which vendors have a public API?". Read the vendor's public documentation, give the value (native, integration, partial or not found), the evidence, the URL and the date. Write no run files and start no agents. Say when a source could not be read.

**Full run requires an explicit request** for a competitor analysis, a feature or fit matrix, a gap analysis or a story backlog. Read [METHOD.md](METHOD.md) first. A run is complete only with the run files, a passing `check-run.cjs --final`, independent verification and a claim check of the findings. If any of these is missing, record the run as incomplete.

**Refresh requires an explicit request** for one change to an existing run: re-research one vendor, add a vendor or a capability, take a new account snapshot, write stories for more gaps, or render another format. Read "Refresh" in [METHOD.md](METHOD.md). Redo only the work that depends on the change.

**Output only** renders an existing run in another format. Read [OUTPUTS.md](OUTPUTS.md).

If the request could mean more than one mode, ask one question before creating files.

## Reading path

| Work | Read |
|---|---|
| Run setup, agent roles, phases, profiles, budget, progress, completion | [METHOD.md](METHOD.md) |
| Account base, segments, vendor selection, capability catalogue, vendor research brief | [RESEARCH.md](RESEARCH.md) |
| Coverage critic, outside cross-check, blind cell verification, scoring, demand map | [EVALUATION.md](EVALUATION.md) |
| Unbundling gaps into user stories, story checks, proposed paths | [STORIES.md](STORIES.md) |
| Findings document, writing rules, the four output formats, publishing | [OUTPUTS.md](OUTPUTS.md) |
| Every file of a run and its columns | [RECORD-FORMAT.md](RECORD-FORMAT.md) |
| The scripts | `scripts/` (usage at the top of each file) |

## Evidence bar

- Every rating cites a public source: documentation, API reference, product page, partner listing, review or an archive copy. Prefer documentation over marketing pages.
- "Not found" means not documented in the sources checked. Write "not offered" only when the vendor says so.
- Rate the own product from its own documentation with the same rules as everyone else. Its documentation is usually the most detailed, so record where depth differs (`depth.csv`).
- Every acceptance criterion in a story names the vendors that do it and cites them.
- Facts are your job. Decisions belong to the owner: the target accounts, the vendor list, the capability catalogue, weights, and what to build. Recommendations are labelled as the analyst's suggestions and never presented as decided.

## Execution boundary

- Public sources only. No logins, sign-ups, demo requests, forms, trials or contact with vendors. No gated content.
- Write only inside the run directory. Keep the skill directory read-only.
- Use the `agent-browser` CLI in headless mode when a page needs a browser. Run one browser-driving agent at a time, and close the session when done.
- Send run content to an outside model or service (an outside cross-check, publishing a page) only after the owner names it.
- Account lists and customer data the owner supplies stay in the run directory. They never go into a prompt for an outside model and never onto a published page without the owner's approval.
- Do not commit, push or publish unless the owner asks.
