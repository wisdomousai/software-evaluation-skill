# Outputs

Phase 9, and output-only requests. The run writes one findings document by hand. The renderers share the findings and provide different appendix views.

## Findings document

`FINDINGS.md` in the run directory is the only prose of the run. Every other table comes from the run files. Structure for a competitor analysis:

1. `# <Title>`: the first line. It becomes the report title.
2. A short answer to the question from intake, in two to four sentences.
3. `## Fit by segment`: where the own product stands against the focus vendors, segment by segment, with numbers from `fit-matrix.csv`.
4. `## Gaps`: the own product's gaps that matter, in the order of `demand.csv`, each with the segments that need it, the vendors that have it and the installed coverage.
5. `## Demand`: what the aggregate of competitor features shows about the market, with the capabilities most vendors have built.
6. `## Stories`: the selected gaps, the number of stories each, the table-stakes stories, and the proposed paths labelled as suggestions.
7. `## Vendors`: one paragraph per focus vendor, from its profile and comparisons.
8. `## Method and limits`: date, profile, vendor and capability counts, the account snapshot, the verification sample and the share corrected, what was not done.
9. `## Open questions`: questions for the owner and the product team.

Supported Markdown: headings `#` to `####`, paragraphs, lists (nested by two spaces), pipe tables, `**bold**`, `*italic*`, `` `code` `` and `[links](https://…)`. Other syntax renders as plain text.

## Writing rules

- Headings are plain nouns that name the section. No slogans, taglines, numbered titles or "X, not Y".
- State what the run found and give the number. Every number comes from a run file; the claim check traces it.
- Name the date of the sources and of the account snapshot.
- Mark suggestions as suggestions ("Suggested path: partner"). Decisions belong to the owner, and a decision appears as decided only after the owner review.
- Say what the run did not cover: vendors left out, cells not verified, pages that could not be read.
- Use the owner's terms for the product, the accounts and plans. Write for readers who know the market; do not explain what they already know.
- Short sentences, active voice, no marketing words.

## Building the report

Once per skill install, for the workbook and the Word document:

```sh
cd <skill-dir>/scripts && bun install --frozen-lockfile
```

Then:

```sh
node <skill-dir>/scripts/build-report.cjs <run-dir>     # report/report.json
node <skill-dir>/scripts/render-md.cjs <run-dir>        # report/REPORT.md
node <skill-dir>/scripts/render-html.cjs <run-dir>      # report/index.html
node <skill-dir>/scripts/render-xlsx.cjs <run-dir>      # report/competitor-analysis.xlsx
node <skill-dir>/scripts/render-docx.cjs <run-dir> --pdf  # report/competitor-analysis.docx and .pdf
```

`build-report.cjs` reads every run file once; run it again after any change, then the renderers.

## Formats

| Format | File | Best for |
|---|---|---|
| Markdown | `REPORT.md` | A repository, a wiki, a reader who wants plain text |
| HTML page or artifact | `index.html` | Reading and exploring on screen; sharing a link |
| Excel workbook | `.xlsx` | Working with the numbers: filtering, changing weights and scores, adding notes |
| Word and PDF | `.docx`, `.pdf` | Printing, attaching to an email, a board or committee pack |

Default to all four. When the owner wants one, ask who reads it and pick from the table.

### Markdown

The findings, then an appendix: feature matrix with letter codes (N native, I integration, P partial, – not found), fit per scope and segment, decision per requirement, must-have results and commercials (evaluation runs), gaps, demand map, stories, vendors, rating basis, cross-check agreement, value definitions.

### HTML page

One self-contained file with the data embedded; it needs no server and no network. Views, each shown only when the run has its data:

- **Findings**: the findings document.
- **Decision**: the path per requirement, the must-have results and the commercials (evaluation runs).
- **Feature matrix**: capabilities by vendors in colour; click a cell for the evidence, source, date and verification.
- **Fit by segment**: one table per scope, picked from a list.
- **Gaps**: the own product's gaps with the competitors that have them.
- **Demand and stories**: the demand map, and the stories per capability with their acceptance criteria and sources.
- **Vendors**: profiles, installs and rating counts.
- **Method and sources**: value definitions, weights, rating basis, cross-check and every source URL.

To publish it as a claude.ai artifact: call the artifacts `guide` tool first, as its server requires, then publish `report/index.html` with `publish_files`. Confirm the destination and visibility with the owner. Before publishing, check that the page holds no account names or customer data the owner has not approved ([SKILL.md](SKILL.md), Execution boundary). The report holds segment counts and installed counts. Inspect the entire embedded report before publication, including profiles, evidence, stories, free-text notes and cost assumptions. Get approval for the content and destination.

### Excel workbook

| Sheet | Content |
|---|---|
| About | Title, question, date, profile, status, how to read the workbook |
| Findings | The findings document as rows |
| Matrix | Capabilities by vendors in colour; each cell's note holds the evidence |
| Evidence | One row per cell with the source as a link, the date and the verification |
| Settings | The score per value. Input cells: change them to test another scoring |
| Weights | Scope flags and segment weights per capability. Input cells |
| Scores | The score of each cell, as formulas over Matrix and Settings |
| Fit | Fit per scope, segment and vendor, as formulas over Weights and Scores |
| Gaps, Comparisons, Demand, Stories | From the run files, with filters |
| Decision, Must-haves, Commercials | Evaluation runs |
| Segments, Installed, Rating basis, Cross-check, Vendors | Reference tables |

Fit cells carry both the formula and the computed value, so the file reads correctly in viewers that do not recalculate. The workbook requests recalculation when opened. If a viewer retains cached results after an external edit, recalculate in a spreadsheet application. Headers are frozen, and the data sheets have filters.

### Word and PDF

The Word document has a portrait part with the findings and a landscape appendix with the tables: the matrix grouped by capability group, decision and commercials (evaluation runs), fit, gaps, demand map, stories, vendors, rating basis, cross-check and the value definitions. Page numbers in the footer.

`--pdf` converts it with LibreOffice (`soffice --headless`). Without LibreOffice the script writes the Word file and says the PDF was skipped; record that under Capabilities in `run-metadata.json`.

## Checking the outputs

Before handing them over:

- Open the HTML page and click through every view; open a few matrix cells.
- Open the workbook, change one score in Settings and check that Fit changes.
- Look at the first appendix pages of the PDF for cut-off columns.
- Compare three numbers in the findings with the same numbers in the tables.

For the HTML page use a headless browser (`agent-browser`), one at a time, and close the session afterwards.
