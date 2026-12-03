# Research

Covers intake, the account base, vendor selection, the capability catalogue, source collection and the research brief. In this skill the capability catalogue is the requirement list, and "own product" means the current system.

Buyer intake, priorities and selection follow METHOD.md. The account and segment instructions below apply to account-based competitive research. Start buyer research at “Values” after the owner approves the requirements and shortlist.

## Intake

Ask the owner one question at a time, each with a proposed answer. Record the answers in `run-metadata.json` and `inputs/INTAKE.md`.

1. The own product and the decision the analysis supports. Example: "Which gaps do we close next year to win more mid-size clients in our main market?"
2. The accounts the product serves today and the accounts it aims to serve. Is there an account list (CRM export, client list, a census of the target market)? Which columns does it have?
3. Vendors the owner already counts as competitors, partners or adjacent products.
4. Market and region limits: countries, languages, client size.
5. Profile (`quick`, `standard`, `deep`) and a budget in agent invocations, if any.
6. Output formats: Markdown, HTML page or artifact, Excel workbook, Word or PDF. Default: all four.
7. Whether an outside model may run a cross-check, and which one.

Do not ask what the run files or public sources can answer.

## Account base

`accounts.csv` has one row per account. Required columns: `account_id`, `segment`, `operations`, `vendors`. Optional: `tier`, and any column a `share:` rule names (for example `type`, `region`, `country`). Lists inside a field are separated by `;`.

- **segment**: the group the account belongs to for weighting, such as "Retail" or "Wholesale". Keep segments few (3 to 8) and large enough to read shares from.
- **operations**: what the account runs, in lower case: `invoicing; scheduling; inventory; payroll`. These drive the `op:` rules.
- **vendors**: the systems detected at the account, by name or alias from `vendors.json`. Leave it empty when none was detected.
- **tier**: a size or value band. `run-metadata.json` `top_tiers` names the tiers reported separately ("top tier").

Accounts the product serves and accounts it aims to serve can share one file: use the segment or a column such as `status` (client, prospect) and a `share:` rule where it matters.

Sources for the list, in order of preference: the owner's CRM or client list, a census of the target market the owner already has, a census built for the run. A census built for the run is a separate piece of work: crawl the public websites of the target accounts and tag operations and detected vendors with a small model in batches. Detected vendors come from booking links, embedded scripts, login pages, app store listings and press releases. Record the method, the date and the coverage in `inputs/SNAPSHOT.txt`. `segments.cjs` prints that note in `segments.md`.

Work from a fixed snapshot. Copy the list into the run directory before the run starts, and do not edit it while agents work.

Without an account list, record that in `run-metadata.json` and weight by owner priority instead: add a `priority` column to `capabilities.csv` (`must`, `should`, `could`, `won't`, weighted 3, 2, 1 and 0). The demand map then reports vendor counts only.

## Segments and weights

`node <skill-dir>/scripts/segments.cjs <run-dir>` writes `segments.csv`, `segment_weights.csv`, `segment_vendors.csv` and `segments.md`.

The weight of a capability in a segment comes from its `needed_by` rule:

| Rule | Weight |
|---|---|
| `all` | 1 in every segment |
| `op:<operation>` | 2 if at least `thresholds.high` (default 0.5) of the segment's accounts list the operation, 1 if at least `thresholds.low` (default 0.2), else 0 |
| `share:<column>=<v1>,<v2>` | the same thresholds on the share of accounts whose column has one of the values |
| `<rule>\|<rule>` | the highest of the parts |

A weight of 0 means the segment does not need the capability, and fit in that segment ignores it. Show `segments.md` to the owner before research starts. The weights decide which gaps matter, so the owner confirms them.

## Vendor selection

Propose the vendor list from these sources and let the owner confirm it:

- `segment_vendors.csv`: systems installed at the target accounts, with counts.
- The owner's list from intake.
- Comparison pages ("X vs Y", "alternatives to X") of the vendors already on the list.
- Category pages of review sites and partner directories of the platforms the accounts use.

Each vendor in `vendors.json` has a role (`own`, `competitor`, `partner`, `competitor and partner`, `adjacent`) and a reason. Set `in_matrix: false` with the reason for vendors that are listed but not rated, such as a payment provider that appears in the account data. Set `focus: true` for the main competitors; the standard sample includes score differences of at least half a point.

Merge one product that appears under several names. A rebrand, a product built by another vendor, or a parent company's white-label apps get `merged_into` the vendor whose product they are, and their names go in that vendor's `aliases` if they are only names. Names in the account data that are not competing systems (a website builder, a generic form tool) go in `not_vendors`, so they do not count as detected vendors.

A run with more than about 15 matrix vendors costs more than it adds. Leave out vendors with few installs and no distinct approach, and record why.

## Capability catalogue

`capabilities.csv`: `id`, `group`, `capability`, `definition`, `needed_by`, `scope`, and `priority` in an evaluation.

- **id**: one to three capital letters for the group and two digits, such as `M01` or `EV03`. Keep ids stable across refreshes; retire an id instead of reusing it.
- **capability**: a short name for one thing a client could ask for. Split bundles: "Online booking and payment" is two capabilities.
- **definition**: what must be true to rate it native, testable from documentation. Use plain terms instead of one vendor's feature name. Example: "Customers book an appointment from a phone without staff, and the booking appears in the staff calendar."
- **needed_by**: the weighting rule above.
- **scope**: a label for grouping in the fit table, such as `core`, `customer layer`, `operations`. `run-metadata.json` `fit_scopes` maps a fit scope name to `"*"` or to a list of these labels.

Draft the catalogue from three sources at once:

1. The own product's documentation: what it covers.
2. Competitor feature pages, comparison pages and help centre indexes: what the market has built. Read at least the focus vendors.
3. The operations in the account base: what the target accounts run.

30 to 60 capabilities is a workable size. A catalogue critic reads the draft before research ([EVALUATION.md](EVALUATION.md), Catalogue critic), and the coverage critic adds capabilities after research. The owner confirms the catalogue and the `needed_by` rules before the research wave, because a change after it costs one continued row per vendor.

## Values

| Value | Score | Meaning |
|---|---|---|
| native | 1 | The vendor's own product does what the definition says, documented. A capability on a higher plan is still native; name the plan in the evidence. |
| integration | 0.75 | Documented through a named third-party product or connector. Name it in the evidence. |
| partial | 0.5 | Part of the definition is documented, or it needs manual steps. Say which part is missing. |
| not found | 0 | Not documented in the sources checked. The evidence starts "Not mentioned in" or "Not found in" and names the pages checked. |

`run-metadata.json` `scores` can change the scores for a run. Record why in the findings.

## Source collection

Before any rating, collector agents gather each vendor's public documentation into the run directory. The source index records coverage within the page limit. Research and story agents can reopen the saved pages.

Collection is reading and saving, with no judgement about capabilities, so it runs on a small, fast model (for example Claude Haiku): one collector per matrix vendor, the own product included, all in one wave. Write each brief to `briefs/collect-<slug>.md`. A brief contains the vendor's name, slug, website and aliases, the page limit of the profile ([METHOD.md](METHOD.md), Profiles), the agent's folder `agents/collect-<slug>/`, and the execution boundary.

The collector:

1. Finds the documentation hosts: the help centre or knowledge base, API reference and developer portal, release notes or changelog, pricing page, integration or marketplace directory, security or trust page, status page, and app store listings. Sitemaps, `robots.txt`, the website's footer and the help centre's index pages are the usual starting points.
2. Walks each host from its index, section by section, and fetches every article page with a plain web fetch, up to the page limit. Documentation comes before product and marketing pages.
3. Saves each page as Markdown text in `agents/collect-<slug>/pages/` (`<host>-<path>.md`). The first line is the URL and the date; the rest is the page text without navigation, cookie banners and footers.
4. Writes `agents/collect-<slug>/index.csv`, one row per page found: `url`, `title`, `source_type`, `section`, `fetched`, `method`, `status`, `file` ([RECORD-FORMAT.md](RECORD-FORMAT.md)). A page that returns no content without JavaScript gets `needs_browser`; a page behind a login gets `login_required` and is not fetched.
5. Replies with the hosts found, the counts by status and section, and whether the page limit cut anything off.

Collectors do not open a browser. After the wave, one browser pass fetches every `needs_browser` page of every vendor with `agent-browser` in headless mode, one vendor after another, and saves them the same way with `method` `browser`. The browser agent writes in its own folder. The parent merges its pages and index rows. If a page remains inaccessible or the browser is unavailable, record `blocked` and the reason in the profile. Close the session at the end.

Use absolute paths for standalone index and fragment checks. The parent runs `check-run.cjs <run-dir> --index <run-dir>/agents/collect-<slug>/index.csv`, sends problems back to the same collector, and copies the folder to `sources/<slug>/` (`index.csv` and `pages/`). A vendor whose documentation is mostly behind a login is recorded so in its profile; its ratings will rest on fewer sources.

## Research brief

One research agent per matrix vendor, the own product included, all in one wave. Write each brief to `briefs/research-<slug>.md` and give the agent its path. A brief contains:

- The vendor's name, slug, website and aliases, and the paths of `capabilities.csv`, `sources/<slug>/index.csv` and this file.
- The agent's folder `agents/research-<slug>/` and the four outputs below.
- The evidence bar from SKILL.md and the execution boundary.

The agent:

1. Reads the collected pages in `sources/<slug>/` first, searching them by capability. Fetches further pages only where the collection has nothing for a capability, and adds them to its own `index.csv` the same way. Marketing pages count only where nothing better exists.
2. Rates every capability once, with the value, the source URL (several separated by spaces), the source type, the date fetched and the evidence: a short quote or close paraphrase, at most 400 characters, naming the page. Writes `fragment.csv` with the columns in [RECORD-FORMAT.md](RECORD-FORMAT.md).
3. Lists every feature the vendor documents in `features.csv`, whether or not a capability covers it, with `nearest_cap` set to the closest capability id or `none`. This inventory is what the coverage critic and the story writers read, so completeness matters more here than in the fragment.
4. Writes `profile.md`: what the product is, who it is for, plans and published prices, integrations and partners, ownership and parent company, notable dates. Plain sentences with links.
5. Cites only pages that are saved, in the collection or in its own folder. Uses an archive copy only when the live page is gone, and marks it `archive copy`.
6. Replies with the folder path, the counts by value, the pages that could not be read, and anything that looked like a merged product or a missed vendor.

The parent runs `check-run.cjs <run-dir> --fragment <run-dir>/agents/research-<slug>/fragment.csv --vendor <slug>`, sends problems back to the same agent (continued), and copies the files to `fragments/<slug>.csv`, `features/<slug>.csv` and `profiles/<slug>.md`, and merges its new pages and index rows into `sources/<slug>/` by URL.

## Own product

The own product's research agent follows the same brief. Two rules apply to it only:

- Rate from public documentation. What the team says the product does goes into `inputs/own-questions.md` as a question for the product team, with the capability id. The owner review asks them.
- Compare the depth and recency of the documentation for every vendor. `depth.csv` shows the spread of values and sources per vendor; mention an uneven spread in the findings.

## Things to watch

- A vendor that publishes little gets many not-found cells. Say so in its profile and in the findings instead of reading it as weak.
- Plan names and prices change often. Date every price.
- Review sites and partner pages show that an integration exists. They say little about how well it works.
- A help centre article older than three years may describe a retired feature. Prefer the newest source and note the date.
