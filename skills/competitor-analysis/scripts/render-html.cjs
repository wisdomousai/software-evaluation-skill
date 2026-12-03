#!/usr/bin/env node
"use strict";

/**
 * Writes report/index.html from report/report.json: one self-contained page with no outside
 * requests, ready to open locally or to publish as an artifact.
 * Usage: node render-html.cjs <run-dir>
 *
 * Views: Findings; Decision (evaluation runs); Feature or Requirement matrix (click a cell for its
 * evidence and source); Fit by segment; Gaps; Demand and stories; Vendors or Options; Method and
 * sources. Views without data are left out.
 */

const fs = require("node:fs");
const path = require("node:path");
const { usage } = require("./lib.cjs");
const { VALUE_STYLE, VALUE_MEANING, FIT_STEPS, ROLE_LABEL } = require("./presentation.cjs");

const CSS = `
:root{--fg:#1f2937;--muted:#6b7280;--line:#e5e7eb;--bg:#fff;--soft:#f9fafb;--accent:#1e3a8a}
*{box-sizing:border-box}
body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--fg);background:var(--bg)}
header{padding:20px 28px 12px;border-bottom:1px solid var(--line)}
header h1{font-size:20px;margin:0 0 4px;font-weight:600}
header p{margin:0;color:var(--muted)}
nav{display:flex;gap:4px;padding:0 28px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg);z-index:5;overflow-x:auto}
nav button{border:0;background:none;padding:10px 12px;font:inherit;color:var(--muted);cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}
nav button[aria-selected=true]{color:var(--fg);border-bottom-color:var(--accent);font-weight:600}
main{padding:20px 28px 60px}
section{display:none}section.on{display:block}
.prose{max-width:860px}.prose.wide{max-width:1200px}
.prose h2{font-size:17px;margin:28px 0 8px}.prose h3{font-size:15px;margin:22px 0 6px}.prose h4{font-size:14px;margin:18px 0 4px}
.prose p{margin:0 0 10px}.prose ul,.prose ol{margin:0 0 12px;padding-left:22px}.prose li{margin:2px 0}
.prose li.d1{margin-left:20px}.prose li.d2{margin-left:40px}
code{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);padding:1px 4px;border-radius:3px}
table{border-collapse:collapse;margin:0 0 16px}
th,td{border-bottom:1px solid var(--line);padding:5px 8px;text-align:left;vertical-align:top}
th{font-weight:600;background:var(--soft)}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
.controls{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin:0 0 12px;color:var(--muted)}
.controls select{font:inherit}
.legend{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 12px;color:var(--muted)}
.chip{display:inline-block;min-width:22px;padding:0 6px;border-radius:3px;text-align:center;font-weight:600}
.matrix-wrap{overflow:auto;max-height:calc(100vh - 210px);border:1px solid var(--line)}
.matrix{margin:0}
.matrix th{position:sticky;top:0;z-index:2;font-size:12px;max-width:90px;white-space:normal}
.matrix td.cap,.matrix th.cap{position:sticky;left:0;background:var(--bg);z-index:1;min-width:260px}
.matrix th.cap{z-index:3;background:var(--soft)}
.matrix td.v{text-align:center;cursor:pointer;font-weight:600;min-width:44px}
.matrix td.v:hover,.matrix td.v.sel{outline:2px solid var(--accent);outline-offset:-2px}
.matrix tr.group td{background:var(--soft);font-weight:600;position:static}
.matrix .own{box-shadow:inset 2px 0 0 #9ca3af,inset -2px 0 0 #9ca3af}
.mark{color:var(--muted);font-weight:400;font-size:11px}
#detail{margin-top:14px;max-width:860px;border:1px solid var(--line);padding:12px 14px;border-radius:4px;display:none}
#detail h3{margin:0 0 6px;font-size:15px}
#detail dl{display:grid;grid-template-columns:130px 1fr;gap:4px 12px;margin:0}
#detail dt{color:var(--muted)}#detail dd{margin:0;word-break:break-word}
.vendor{border-top:1px solid var(--line);padding:14px 0}
.vendor h3{margin:0 0 4px;font-size:16px}
.meta{color:var(--muted);margin:0 0 8px}
details{margin:6px 0}summary{cursor:pointer;color:var(--accent)}
a{color:var(--accent)}
tr.click{cursor:pointer}
.scroll{overflow-x:auto}.fit td:first-child{min-width:190px}.fit th{min-width:64px}tr.click:hover td{background:var(--soft)}
.bar{display:inline-block;width:60px;height:8px;background:#eef0f3;border-radius:2px;vertical-align:middle;overflow:hidden}.bar span{display:block;height:100%;background:#4b8b63}
#stories{max-width:860px;margin-top:16px}#stories h3{font-size:16px;margin:0 0 4px}
.story{border-top:1px solid var(--line);padding:10px 0}.story p{margin:0 0 6px}.story ul{margin:0 0 6px;padding-left:20px}
@media print{nav,.controls{display:none}section{display:block !important;page-break-before:always}.matrix-wrap{max-height:none;overflow:visible}}
`;

const JS = `
const R = JSON.parse(document.getElementById('data').textContent);
const VS = ${JSON.stringify(VALUE_STYLE)};
const VM = ${JSON.stringify(VALUE_MEANING)};
const FIT = ${JSON.stringify(FIT_STEPS)};
const ROLE = ${JSON.stringify(ROLE_LABEL)};
const $ = (t, a = {}, ...kids) => { const e = document.createElement(t); for (const [k, v] of Object.entries(a)) { if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (const k of kids.flat()) if (k != null) e.append(k); return e; };
const safeUrl = (u) => /^https?:\\/\\//.test(u) ? u : null;
const runs = (rs) => rs.map(r => { if (r.link && safeUrl(r.link)) return $('a', { href: r.link, target: '_blank', rel: 'noopener', text: r.text }); if (r.code) return $('code', { text: r.text }); if (r.bold) return $('strong', { text: r.text }); if (r.italic) return $('em', { text: r.text }); return document.createTextNode(r.text); });
const blocks = (bs, shift = 0) => bs.map(b => {
  if (b.type === 'heading') return $('h' + Math.min(6, b.level + shift), { text: b.text });
  if (b.type === 'paragraph') return $('p', {}, runs(b.runs));
  if (b.type === 'list') return $(b.ordered ? 'ol' : 'ul', {}, b.items.map(it => $('li', { class: 'd' + it.depth }, runs(it.runs))));
  if (b.type === 'table') return $('table', {}, $('thead', {}, $('tr', {}, b.header.map((h, i) => $('th', { class: b.align[i] === 'right' ? 'num' : '' }, runs(h))))), $('tbody', {}, b.rows.map(r => $('tr', {}, r.map((c, i) => $('td', { class: b.align[i] === 'right' ? 'num' : '' }, runs(c)))))));
  return null;
});
const chip = (v) => { const s = VS[v]; return $('span', { class: 'chip', style: 'background:#' + s.bg + ';color:#' + s.fg, title: v, text: s.short }); };
const fitCell = (n) => { let s = FIT[0]; for (const f of FIT) if (n != null && n >= f[0]) s = f; return $('td', { class: 'num', style: 'background:#' + s[1] + ';color:#' + s[2], text: n == null ? '' : String(n) }); };
const fmt = (n) => n == null || n === '' ? '' : Number(n).toLocaleString('en-US');
const V = R.vendors;
const capById = Object.fromEntries(R.capabilities.map(c => [c.id, c]));
const vendorBySlug = Object.fromEntries(V.map(v => [v.slug, v]));

function findings() { return $('div', { class: 'prose' }, blocks(R.findings)); }

function matrix() {
  const groups = [...new Set(R.capabilities.map(c => c.group))];
  const sel = $('select', {}, $('option', { value: '', text: 'All groups' }), groups.map(g => $('option', { value: g, text: g })));
  const diff = $('input', { type: 'checkbox' });
  const detail = $('div', { id: 'detail' });
  const wrap = $('div', { class: 'matrix-wrap' });
  const score = (v) => R.scores[v];
  function show(slug, id, td) {
    document.querySelectorAll('.matrix td.sel').forEach(e => e.classList.remove('sel')); td.classList.add('sel');
    const c = R.cells[slug][id], cap = capById[id];
    const urls = c.source_url.split(/\\s+/).filter(Boolean);
    detail.replaceChildren($('h3', { text: vendorBySlug[slug].name + ' · ' + id + ' ' + cap.capability }),
      $('dl', {}, $('dt', { text: 'Value' }), $('dd', {}, chip(c.value), ' ' + c.value),
        $('dt', { text: 'Capability' }), $('dd', { text: cap.definition }),
        $('dt', { text: 'Evidence' }), $('dd', { text: c.evidence }),
        $('dt', { text: 'Source' }), $('dd', {}, urls.map((u, i) => [i ? ' · ' : null, safeUrl(u) ? $('a', { href: u, target: '_blank', rel: 'noopener', text: u }) : u]).flat()),
        $('dt', { text: 'Source type' }), $('dd', { text: c.source_type + (c.fetched ? ', fetched ' + c.fetched : '') }),
        $('dt', { text: 'Verification' }), $('dd', { text: c.verification + (c.corrected_from ? ' (corrected from ' + c.corrected_from + ')' : '') })));
    detail.style.display = 'block';
  }
  function draw() {
    const rows = [];
    let g = null;
    for (const c of R.capabilities) {
      if (sel.value && c.group !== sel.value) continue;
      const own = R.own ? R.cells[R.own][c.id].value : null;
      if (diff.checked && own && !V.some(v => Math.abs(score(R.cells[v.slug][c.id].value) - score(own)) >= 0.5)) continue;
      if (c.group !== g) { g = c.group; rows.push($('tr', { class: 'group' }, $('td', { class: 'cap', text: g }), V.map(() => $('td')))); }
      rows.push($('tr', {}, $('td', { class: 'cap', title: c.definition }, $('span', { class: 'mark', text: c.id + ' ' }), c.capability),
        V.map(v => { const x = R.cells[v.slug][c.id]; const s = VS[x.value]; const td = $('td', { class: 'v' + (v.own ? ' own' : ''), style: 'background:#' + s.bg + ';color:#' + s.fg, title: x.value, text: s.short + (x.verification === 'corrected' ? '*' : '') }); td.addEventListener('click', () => show(v.slug, c.id, td)); return td; })));
    }
    wrap.replaceChildren($('table', { class: 'matrix' }, $('thead', {}, $('tr', {}, $('th', { class: 'cap', text: 'Capability' }), V.map(v => $('th', { class: v.own ? 'own' : '', text: v.name })))), $('tbody', {}, rows)));
  }
  sel.addEventListener('change', draw); diff.addEventListener('change', draw); draw();
  return $('div', {}, $('div', { class: 'controls' }, sel, R.own && $('label', {}, diff, ' Only rows where a vendor differs from the ' + R.own_label.toLowerCase() + ' by half a point or more')),
    $('div', { class: 'legend' }, R.values.map(v => $('span', {}, chip(v), ' ' + v + ' (' + R.scores[v] + ')')), $('span', { text: '* corrected by a verifier · click a cell for evidence and source' })), wrap, detail);
}

function fit() {
  const sel = $('select', {}, R.fit_scopes.map(s => $('option', { value: s.label, text: s.label + ' (' + s.caps.length + ' capabilities)' })));
  const out = $('div');
  function draw() {
    const rows = R.fit.filter(f => f.scope === sel.value);
    out.replaceChildren($('div', { class: 'scroll' }, $('table', { class: 'fit' }, $('thead', {}, $('tr', {}, $('th', { text: 'Segment' }), $('th', { class: 'num', text: 'Accounts' }), $('th', { class: 'num', text: 'Top tier' }), V.map(v => $('th', { class: 'num', text: v.name })))),
      $('tbody', {}, rows.map(f => $('tr', {}, $('td', { text: f.segment }), $('td', { class: 'num', text: fmt(f.accounts) }), $('td', { class: 'num', text: fmt(f.top) }), V.map(v => fitCell(f.values[v.slug]))))))));
  }
  sel.addEventListener('change', draw); draw();
  return $('div', {}, $('div', { class: 'controls' }, $('span', { text: 'Scope' }), sel), out,
    $('p', { class: 'meta', text: 'Fit = weighted share of the capabilities a segment needs that a vendor covers: ' + R.values.map(v => v + ' ' + R.scores[v]).join(', ') + '. See Method for the weighting basis.' }));
}

function gaps() {
  if (!R.gaps.length) return $('p', { text: 'No own-product gaps.' });
  return $('table', {}, $('thead', {}, $('tr', {}, ['Capability', R.own_label, 'Core in segments', 'Top-tier accounts', 'Native at', 'Evidence'].map((h, i) => $('th', { class: i === 3 ? 'num' : '', text: h })))),
    $('tbody', {}, R.gaps.map(g => $('tr', {}, $('td', { text: g.cap_id + ' ' + g.capability }), $('td', {}, chip(g.own_value)), $('td', { text: g.core_in_segments }), $('td', { class: 'num', text: fmt(g.top_tier_in_those_segments) }), $('td', { text: g.competitors_native }), $('td', { text: g.own_evidence })))));
}

function vendors() {
  return $('div', {}, V.map(v => {
    const counts = R.values.map(x => [x, R.capabilities.filter(c => R.cells[v.slug][c.id].value === x).length]);
    return $('div', { class: 'vendor' }, $('h3', { text: v.name }),
      $('p', { class: 'meta' }, (ROLE[v.role] || v.role) + (v.group ? ' · ' + v.group : '') + (v.installed.accounts == null ? '' : ' · ' + fmt(v.installed.accounts) + ' accounts installed (' + fmt(v.installed.top) + ' top tier)'), v.website && safeUrl(v.website) ? [' · ', $('a', { href: v.website, target: '_blank', rel: 'noopener', text: v.website })] : null),
      $('p', {}, counts.map(([x, n]) => [chip(x), ' ' + n + '  '])),
      v.profile.length ? $('details', {}, $('summary', { text: 'Profile' }), $('div', { class: 'prose' }, blocks(v.profile, 1))) : null);
  }));
}

function method() {
  const tbl = (rows) => { if (!rows.length) return null; const keys = Object.keys(rows[0]); return $('table', {}, $('thead', {}, $('tr', {}, keys.map((k, i) => $('th', { class: i ? 'num' : '', text: k.replace(/_/g, ' ') })))), $('tbody', {}, rows.map(r => $('tr', {}, keys.map((k, i) => $('td', { class: i ? 'num' : '', text: r[k] })))))); };
  return $('div', { class: 'prose' },
    $('h2', { text: 'Values' }), $('ul', {}, R.values.map(v => $('li', {}, chip(v), ' ', $('strong', { text: v + ' (' + R.scores[v] + ')' }), ': ' + VM[v]))),
    $('h2', { text: 'Weights' }), $('p', { text: !R.segments.length ? 'Weights come from the owner’s priorities. See the Weights sheet for individual values.' : 'Each capability has a needed_by rule. "all" weighs 1 in every segment. An operation or attribute rule weighs 2 where at least the high share of a segment\\'s accounts show it, 1 above the low share, else 0. Several rules take the highest.' }),
    $('h2', { text: 'Run' }), $('p', { text: 'Question: ' + R.question }), $('p', { text: 'Profile: ' + R.profile + ' · status: ' + R.run_status + ' · ' + R.date }),
    $('h2', { text: 'Rating basis' }), tbl(R.depth),
    R.crosscheck.length ? [$('h2', { text: 'Cross-check agreement' }), tbl(R.crosscheck)] : null,
    $('h2', { text: 'Sources' }), V.map(v => $('details', {}, $('summary', { text: v.name + ' (' + (R.sources[v.slug] || []).length + ')' }), $('ul', {}, (R.sources[v.slug] || []).map(s => $('li', {}, safeUrl(s.url) ? $('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.url }) : s.url, ' · ' + s.types.join(', ')))))));
}

function decision() {
  const tbl = (head, rows, num = []) => $('table', {}, $('thead', {}, $('tr', {}, head.map((h, i) => $('th', { class: num.includes(i) ? 'num' : '', text: h })))), $('tbody', {}, rows.map(r => $('tr', {}, r.map((c, i) => c instanceof Node ? $('td', {}, c) : $('td', { class: num.includes(i) ? 'num' : '', text: c == null ? '' : String(c) }))))));
  const money = (cur, n) => n ? cur + ' ' + Number(n).toLocaleString('en-US') : '';
  const parts = [];
  if (R.decisions.length) {
    const paths = ['buy', 'integrate', 'extend', 'build', 'drop'];
    parts.push($('h2', { text: 'Decision per requirement' }), $('p', { class: 'meta', text: 'Buy: a new product. Integrate: connect a product to the current system. Extend: the current system. Build: in-house. Drop: not pursued. Status shows whether the owner has decided.' }),
      $('p', {}, paths.map(p => [$('strong', { text: p + ' ' }), String(R.decisions.filter(d => d.path === p).length) + '   '])),
      tbl(['Requirement', 'Priority', 'Path', 'Option', 'Effort', 'Status', 'Rationale'], R.decisions.map(d => [d.cap_id === 'overall' ? 'Overall' : d.cap_id + ' ' + d.capability, d.priority, d.path, d.option_names, d.effort, d.status, d.rationale])));
  }
  if (R.knockouts.length) parts.push($('h2', { text: 'Must-have results' }), tbl(['Vendor', 'Requirement', 'Value', 'Result', 'Evidence', 'Verification'], R.knockouts.map(k => [k.vendor, k.cap_id + ' ' + k.capability, chip(k.value), k.result, k.evidence, k.verification])));
  if (R.commercials.length) parts.push($('h2', { text: 'Commercials' }), tbl(['Vendor', 'Pricing model', 'List price', 'Period', '3-year cost', 'Assumptions', 'Source'], R.commercials.map(c => [c.vendor_name, c.pricing_model, money(c.currency, c.list_price), c.period, money(c.currency, c.tco_3y), c.tco_assumptions, safeUrl(c.source_url) ? $('a', { href: c.source_url, target: '_blank', rel: 'noopener', text: 'source' }) : c.source_url]), [2, 4]));
  return $('div', { class: 'prose wide' }, parts);
}

function demand() {
  const storiesFor = (id) => R.stories.filter(s => s.cap_id === id);
  const box = $('div', { id: 'stories' });
  const story = s => $('div', { class: 'story' },
        $('p', {}, $('strong', { text: s.story_id + ' ' }), s.story),
        $('ul', {}, s.acceptance.map(a => $('li', { text: a }))),
        $('p', { class: 'meta', text: 'Seen at ' + s.seen_at.map(v => (vendorBySlug[v] || { name: v }).name).join(', ') + ' (' + s.commonality + ') · segments: ' + s.segments + ' · gap: ' + s.gap + ' · proposed path: ' + s.fix_path + ' · ' + s.status }),
        $('p', { class: 'meta', text: R.own_label + ' today: ' + s.own_today }),
        $('details', {}, $('summary', { text: 'Sources (' + s.sources.length + ')' }), $('ul', {}, s.sources.map(u => $('li', {}, safeUrl(u) ? $('a', { href: u, target: '_blank', rel: 'noopener', text: u }) : u)))));
  if (!R.demand.length) return $('div', { class: 'prose' }, R.capabilities.filter(c => storiesFor(c.id).length).map(c =>
    $('div', {}, $('h3', { text: c.id + ' ' + c.capability }), storiesFor(c.id).map(story))));
  function showStories(d) {
    const ss = storiesFor(d.cap_id);
    box.replaceChildren(...[$('h3', { text: d.cap_id + ' ' + d.capability }),
      R.demand.length ? $('p', { class: 'meta', text: 'Native at ' + (d.native_at || 'no competitor') + ' · ' + (d.core_segments ? 'core in ' + d.core_segments : 'needed in ' + (d.needed_in_segments || 'no segment')) }) : null,
      ...(ss.length ? ss.map(story) : [$('p', { class: 'meta', text: 'No stories written for this capability.' })])].filter(Boolean));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const bar = (share) => { const p = share == null || share === '' ? 0 : Math.round(100 * Number(share)); return $('td', { class: 'num' }, $('span', { class: 'bar' }, $('span', { style: 'width:' + p + '%' })), ' ' + (share == null || share === '' ? '' : p + '%')); };
  const onlyGaps = $('input', { type: 'checkbox', ...(R.own && R.mode !== 'evaluation' ? { checked: '' } : {}) });
  const tb = $('tbody');
  function draw() {
    tb.replaceChildren(...R.demand.filter(d => !onlyGaps.checked || d.own_value === 'partial' || d.own_value === 'not found').map(d => {
      const n = storiesFor(d.cap_id).length;
      const tr = $('tr', { class: 'click' }, $('td', { class: 'num', text: d.rank ?? '' }), $('td', { text: d.cap_id + ' ' + d.capability }), $('td', {}, d.own_value ? chip(d.own_value) : null), $('td', { class: 'num', text: d.vendors_total == null ? '' : d.vendors_native + ' of ' + d.vendors_total }), $('td', { class: 'num', text: fmt(d.top_tier_covered) }), bar(d.top_tier_covered_share), $('td', { class: 'num', text: n ? String(n) : '' }));
      tr.addEventListener('click', () => showStories(d));
      return tr;
    }));
  }
  onlyGaps.addEventListener('change', draw); draw();
  return $('div', {},
    $('p', { class: 'meta prose', text: 'Vendors native: how many competitors build the capability themselves. Covered: top-tier accounts whose detected system has it (native or integration), as a share of top-tier accounts with a detected vendor in the segments that need it. Click a row for its stories.' }),
    $('div', { class: 'controls' }, R.own && R.demand.length ? $('label', {}, onlyGaps, ' Only gaps of the ' + R.own_label.toLowerCase()) : null),
    $('table', {}, $('thead', {}, $('tr', {}, ['Rank', 'Capability', R.own_label, 'Vendors native', 'Top-tier covered', 'Share', 'Stories'].map((h, i) => $('th', { class: [0, 3, 4, 5, 6].includes(i) ? 'num' : '', text: h })))), tb), box);
}

const views = [['findings', 'Findings', findings], R.decisions.length || R.knockouts.length || R.commercials.length ? ['decision', 'Decision', decision] : null, ['matrix', R.mode === 'evaluation' ? 'Requirement matrix' : 'Feature matrix', matrix], ['fit', R.mode === 'evaluation' ? 'Fit' : 'Fit by segment', fit], R.gaps.length ? ['gaps', 'Gaps', gaps] : null, R.demand.length || R.stories.length ? ['demand', R.demand.length ? 'Demand and stories' : 'Stories', demand] : null, ['vendors', R.mode === 'evaluation' ? 'Options' : 'Vendors', vendors], ['method', 'Method and sources', method]].filter(Boolean);
const nav = document.querySelector('nav'), main = document.querySelector('main');
for (const [id, label, fn] of views) {
  const sec = $('section', { id: 'v-' + id }, fn());
  main.append(sec);
  nav.append($('button', { 'aria-selected': 'false', 'data-id': id, text: label, onclick: () => { location.hash = id; } }));
}
function route() { const id = (location.hash || '#findings').slice(1); for (const [v] of views) { document.getElementById('v-' + v).classList.toggle('on', v === id); nav.querySelector('[data-id="' + v + '"]').setAttribute('aria-selected', String(v === id)); } }
addEventListener('hashchange', route); route();
`;

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function main(runDir) {
  const R = JSON.parse(fs.readFileSync(path.join(runDir, "report", "report.json"), "utf8"));
  const LS = new RegExp(String.fromCharCode(0x2028), "g");
  const PS = new RegExp(String.fromCharCode(0x2029), "g");
  const data = JSON.stringify(R).replace(/</g, "\\u003c").replace(LS, "\\u2028").replace(PS, "\\u2029");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(R.title)}</title>
<style>${CSS}</style>
</head>
<body>
<header><h1>${escHtml(R.title)}</h1><p>${escHtml([R.date, R.run_status, R.status_note].filter(Boolean).join(" · "))}</p></header>
<nav role="tablist"></nav>
<main></main>
<script type="application/json" id="data">${data}</script>
<script>${JS}</script>
</body>
</html>
`;
  const out = path.join(runDir, "report", "index.html");
  fs.writeFileSync(out, html);
  return out;
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node render-html.cjs <run-dir>");
  try {
    console.log(main(runDir));
  } catch (e) {
    console.error(`render-html: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };
