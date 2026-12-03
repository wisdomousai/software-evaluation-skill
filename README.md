# software-evaluation

Two coding-agent skills that compare software products from public sources:

- **competitor-analysis** answers whether your product competes. It rates the own product and its competitors on a capability catalogue, weights the result by the accounts the product serves or targets, finds the gaps, and unbundles competitor features into user stories.
- **software-evaluation** answers which product to buy. It rates a current system and candidate products on a buyer's requirement list, checks must-have knockouts, compares published pricing, and proposes a path per requirement: buy, integrate, extend, build or drop.

Both run research and verification as a swarm of independent agents, and both render the result as an Excel workbook, Markdown, a self-contained HTML page (which can be published as a claude.ai artifact), and a Word document with a PDF.

## Installation

With the [Skills CLI](https://skills.sh):

```sh
bunx skills add https://github.com/wisdomousai/software-evaluation-skill --skill competitor-analysis --copy
bunx skills add https://github.com/wisdomousai/software-evaluation-skill --skill software-evaluation --copy
```

Add `--global` for a user-level installation. Each skill is self-contained, with its own `scripts/`; install either one alone. Before the first workbook or Word output, run `bun install --frozen-lockfile` in the skill's `scripts/` folder.

## Usage

Ask a focused question, and the skill answers it from the vendor's documentation without creating files:

- "Does this vendor have a public API?"
- "Which of these three CRMs host data in the EU?"
- "What does this vendor publish about pricing?"

Ask for a full run, and the skill follows its method:

- "Run a competitor analysis of our product against the systems our target clients use."
- "Evaluate whether we replace our event booking tool or extend it. Here are our requirements."
- "Write user stories for our three biggest gaps."
- "Render the last run as a Word document."

A full run writes to a run directory outside the skill (`~/competitor-analysis/<product>/run-<N>` or `~/software-evaluation/<subject>/run-<N>` by default). It asks you for decisions one at a time, each with a recommended answer: the accounts or requirements, the vendor list, the catalogue, weights and priorities, disputed cells, and the proposed paths.

## How a run works

1. **Scope.** Intake questions; the account base and its segments (competitor analysis) or the requirements with priorities (evaluation).
2. **Catalogue.** A capability or requirement list with testable definitions, read by a catalogue critic.
3. **Collection and research.** One collector per product, on a small and fast model such as Claude Haiku, saves the product's public documentation: help centre, API reference, release notes, pricing, integration and security pages. Pages that need JavaScript are fetched in one headless `agent-browser` pass. One research agent per product then rates every capability from those pages with a source, a date and evidence, and lists every feature the vendor documents.
4. **Coverage.** A critic reads all feature lists and proposes capabilities several vendors have that the catalogue misses.
5. **Verification.** Fresh agents rate a sample of cells blind, then compare with the research. Corrections are recorded with their source.
6. **Scoring.** Weighted fit per segment or priority, gaps, knockouts, and the demand map: how many vendors build each capability and how many target accounts already run a system that has it.
7. **Stories.** For the gaps that matter, agents unbundle what competitors built into user stories, each acceptance criterion cited to the vendors that do it; fresh agents check them.
8. **Decision** (evaluation). Published pricing, three-year cost, and a proposed path per requirement.
9. **Findings and outputs.** A findings document, a claim check by a fresh agent, and the four formats.
10. **Owner review.** Open decisions one at a time.

`quick`, `standard` and `deep` profiles set how many critics run and how large the verification sample is. A budget in agent invocations limits the run, and work that does not fit is recorded as deferred.

## Scripts

Each skill has the same Node.js scripts in its `scripts/` folder, without dependencies except the workbook and Word renderers (`exceljs`, `docx`). Usage is at the top of each file.

| Script | Does |
|---|---|
| `segments.cjs` | Segments, installed vendors and capability weights from the account list, or priority weights |
| `build-matrices.cjs` | Feature matrix, fit, gaps, comparisons, rating depth, knockouts |
| `sample-cells.cjs` | The blind verification sample and its batches |
| `compare-crosscheck.cjs` | Agreement with an outside model's ratings |
| `demand.cjs` | The demand map |
| `check-run.cjs` | Checks run records and required evidence of completion with `--final` |
| `build-report.cjs` | `report/report.json` from the run files and `FINDINGS.md` |
| `render-md.cjs`, `render-html.cjs`, `render-xlsx.cjs`, `render-docx.cjs` | The four formats; `render-docx.cjs --pdf` also converts with LibreOffice |

Tests: `bun run test` in a skill's `scripts/` folder.

## Execution boundary

The skills read public sources only: no logins, trials, forms or contact with vendors. They write only in the run directory. Account lists and internal documents stay there and are sent to an outside model or published only with your approval. A browser is used through `agent-browser` in headless mode, one at a time.

## Requirements

- A coding agent whose model supports tool use and parallel sub-agents
- Node.js 20 or later; Bun to install the renderer dependencies
- LibreOffice for PDF output (optional)
- `agent-browser` for pages that need a browser (optional)

## Licence

MIT. See [LICENSE](LICENSE).
