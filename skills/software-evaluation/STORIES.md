# Stories

Phase 8. Competitors add features when their clients ask for them, so a capability that several vendors have built carries the requests behind it. Story agents read those implementations and write them back as user stories: who wants what and why, with acceptance criteria that each name the vendors that do it. The result is a backlog for a gap, built from what the market has shipped, with a source for every line.

In an evaluation run, stories are written for requirements whose decision is `build` or `extend`. They describe what the build has to do, from the options that already do it.

## Selecting the gaps

Default: every own-product gap (`partial` or `not found`) in the top ranks of `demand.csv`, about as many as the profile allows (`quick`: 3; `standard`: the owner selects; `deep`: every gap). Propose the list to the owner with the rank, the vendors native and the covered share, and a recommended cut.

A capability with no competitor rated native, integration or partial has nothing to unbundle. Leave it out and say so.

## Story writer brief

One story agent per capability, or per two or three small ones. The brief gives the paths of:

- The capability row and its weights in `segment_weights.csv`.
- The cells of every vendor rated native, integration or partial on it in `feature-matrix.csv`, with sources.
- The rows of every `features/<slug>.csv` whose `nearest_cap` is the capability, plus related rows the writer finds.
- The saved source copies in `sources/`.
- The own product's cell and evidence.

The agent:

1. Reads each vendor's implementation from the sources, and opens the live page where the saved copy is thin.
2. Lists the distinct things a user can do with it across vendors. One line per thing, with the vendors that do it.
3. Groups the lines into stories by role and goal. One story is one thing a person in one role wants. "As a customer, I want to book an appointment from my phone so that I don't have to call."
4. Writes acceptance criteria per story: one per line, each a testable statement of behaviour, each seen at one or more vendors. A criterion seen nowhere is left out; ideas of the writer's own go in the reply.
5. Fills the fields below and writes `agents/stories-<cap>/stories.csv`.
6. Replies with the path, the story count and anything that suggests the capability definition is wrong.

## Story fields

| Field | Content |
|---|---|
| `story_id` | `<cap_id>-S<n>`, for example `M04-S2` |
| `cap_id` | The capability |
| `role` | Who wants it: customer, staff, manager, administrator, guest |
| `segments` | Segments where the capability has weight, separated by `;` |
| `story` | "As a <role>, I want <what> so that <why>." |
| `acceptance` | One criterion per line inside the quoted field |
| `seen_at` | Vendor slugs that do the story, separated by spaces |
| `commonality` | `table stakes`, `common` or `distinctive` (below) |
| `own_today` | What the own product does today, from its cell evidence |
| `gap` | `none`, `partial` or `missing` for the own product |
| `fix_path` | Proposed path (below) |
| `sources` | At least one URL per vendor in `seen_at`, separated by spaces |
| `status` | `draft` until checked |

## Commonality

Count among the vendors that offer the capability (native, integration or partial):

- **table stakes**: more than half of them do the story. A client switching from any of them expects it.
- **common**: two or more do it, but not more than half.
- **distinctive**: exactly one does it. It may be a differentiator to copy, or a niche to leave.

## Fix paths

The writer proposes one path per story. It is a suggestion for the owner, and the findings label it so.

| Path | When |
|---|---|
| build | The own product has nothing for it and it fits the product. |
| extend | The own product has part of it (`gap` partial). |
| partner | Vendors deliver it through integrations, or it lies outside the product's focus. Name the partners seen. |
| configure | The own product can do it with settings or templates. Cite the own documentation. |
| leave out | Distinctive, or needed in no target segment. |

## Story checker brief

A fresh agent that wrote no stories checks each batch. For every criterion it opens the cited sources and checks that each vendor in `seen_at` does what the criterion says. It writes `agents/story-check-<cap>/checks.json`, one entry per story:

```json
{ "story_id": "M04-S2", "verifier_id": "story-check-m04", "verdict": "verified",
  "criteria": [{ "n": 1, "result": "supported", "note": "" }] }
```

`result` per criterion is `supported`, `unsupported` or `unclear`. The verdict is `verified` when every criterion is supported, `disputed` when one is not (the parent removes the criterion or the vendor and reruns the check for that story), and `owner_question` when only the vendor or product team can say. It also checks that `commonality` matches `seen_at`.

The parent merges the stories into `stories.csv` and the entries into `story-checks.json`, and sets each story's `status` to its verdict. `check-run.cjs` refuses a story whose status differs from its check or that a story writer checked.

## Ordering the backlog

Order the stories for the owner by: the capability's rank in `demand.csv`, then commonality (table stakes first), then the number of segments. The findings give the first stories per gap; the Excel, HTML and Word outputs carry the full list.

## Things to watch

- Writing stories from the own product's roadmap. Stories come from what competitors document.
- Criteria copied in a vendor's wording. Write them in the catalogue's plain terms, so the backlog reads the same whoever built it first.
- One story per vendor. Merge implementations that do the same thing for the same role.
- A partner path for a story that table-stakes vendors build natively. Say in the rationale why a partner is still the better path.
