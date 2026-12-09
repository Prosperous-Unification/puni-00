import { ok, strictEqual, deepStrictEqual, throws } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { TextEncoder } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const root = 'docs/twilight-structure/research/';
const out = import.meta.dir;
const read = (file) =>
  (file.endsWith('.gz') ? gunzipSync(readFileSync(join(out, file))) : readFileSync(join(out, file)))
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((t) => t.split('\t'));
const source = (path) => execFileSync('git', ['show', base + ':' + path]);
const files = read('files.tsv').filter(
  ([, snapshot, path]) => snapshot === 'baseline' && path.startsWith(root),
);
const ids = new Set(files.map((row) => row[0]));
const previous = new Set(
  read('markdown-structure.tsv.gz')
    .filter(([id]) => ids.has(id))
    .map(([id, l, h]) => [id, l, h].join(':')),
);
strictEqual(previous.size, 52);
const claims = read('claims.tsv.gz').filter(
  ([id, , , l, h, cl]) => ids.has(id) && cl === 'U' && !previous.has([id, l, h].join(':')),
);
strictEqual(claims.length, 11488);
const roles = {
  'assistant-runtime-boundary':
    'Adapter recommendation, external capabilities and unrun integration probes',
  'backlog-patterns': 'Upstream backlog inspection, WBS compatibility and migration probes',
  'initial-inspection': 'Dated initial comparison and prior inspection limits',
  'knowledge-patterns': 'Knowledge-source comparison and proposed ownership conventions',
  'local-workflow-observations':
    'Preserved pre-pilot local probe accounts and outstanding regressions',
  'phase-dependencies': 'Candidate sequencing, source conflicts and unresolved audience choices',
  'runtime-patterns': 'Runtime comparison, failure scenarios and deferred adoption decisions',
  'worker-pools': 'Candidate worker schedulers and operator selection criteria',
  README: 'Dated synthesis, recommended plan and decision questions',
  'factory-unit-economics':
    'Interactive published historical scenario model; outside original Markdown splitter',
  audit: 'Cross-model arithmetic reconciliation, disagreements and assumptions',
  'bottom-up-cost': 'Modeled per-activity cost, stage mix and scenario totals',
  'harness-payback-timeline': 'Modeled build effort, value actually captured and payback scenarios',
  'top-down-business': 'Modeled operator capacity, price, margin and throughput scenarios',
  'refute-p1-convergence': 'Counterargument and signal for subscription convergence',
  'refute-p2-harness-window': 'Counterargument and signal for the harness investment window',
  'refute-p3-open-weight': 'Counterargument and signal for cheaper open-model routing',
  'plan-allowances-reports':
    'Attributed field reports, retrieved aggregates and third-party calculations',
  'plan-allowances': 'Allowance reports, conflicting measurements and explicit gaps',
  'infra-prices': 'Dated provider product and price tables with gaps',
};
const sourceKeys = ['value', 'confidence', 'source', 'note'];
const reviewKeys = ['verdict', 'original', 'corrected', 'evidence', 'note'];
function structure(text) {
  const lines = text.split('\n'),
    contexts = [],
    records = [];
  let section = 1,
    record = null,
    table = 0;
  for (const [index, line] of lines.entries()) {
    const n = index + 1;
    if (/^#{1,6} /.test(line)) {
      section = n;
      record = null;
      if (/^### \d+\. /.test(line)) {
        const fields = new Map();
        for (let k = index + 1; k < lines.length && !/^#/.test(lines[k]); k++) {
          const m =
            /^- (value|confidence|source|note|verdict|original|corrected|evidence):\s*(.*)$/.exec(
              lines[k],
            );
          if (m) fields.set(m[1], { line: k + 1, text: m[2] });
        }
        const keys = [...fields.keys()];
        if ([sourceKeys, reviewKeys].some((schema) => schema.join() === keys.join())) {
          record = { line: n, fields };
          records.push(record);
        }
      }
    }
    if (line.startsWith('|') && /^\|\s*:?-{3,}/.test(lines[index + 1] ?? '')) table = n;
    if (!line.startsWith('|')) table = 0;
    const field = record && [...record.fields].find(([, v]) => v.line === n)?.[0];
    contexts[n] = { section, record, field, table };
  }
  return { contexts, records, lines };
}
const card = 'apps/twilight-structure/twilight-dash/cli/rate-cards/2026-10-22-list-prices.json';
const configured = JSON.parse(source(card).toString()).entries.filter(
  (entry) => entry.provider === 'openai' && /^gpt-(?:5\.6-|6(?:\.|-))/.test(entry.model),
);
strictEqual(configured.length, 4);
ok(configured.every(({ prices }) => prices.cacheWrite === prices.input * 1.25));
const witnessLocators = new Set();
const classRows = [
  'file_id\tstart_line\tend_line\tstart_byte\tend_byte\tclass\tstatus\tsection_line\tfield_line\twitness\tgrade',
];
const docRows = [
  'file_id\tpath\tblob\tbytes\theadings\tstructured_records\tpending_U\tqualified\tpartial\topen\tdocument_role',
];
const signature =
  /\b(?:should|must|ought|recommend(?:s|ed|ation)?|we need|you need|can safely|will soon|would|might|pending|provided that|choose|prefer|use this|do not|never use|cannot infer|twilight should)\b/i;
const numeric = /\d|\$|€|£/;
const statusCounts = {};
let redundantBytes = 0;
let redundantFields = 0;
function local(classification, status, witness = '-', grade = 'qualified') {
  return [classification, status, witness, grade];
}
function checkNumbers(table) {
  const diffs = [],
    passes = [];
  for (const [index, t] of table.entries()) {
    const cols = t
      .slice(1, -1)
      .split('|')
      .map((v) => v.trim().replaceAll('*', ''));
    const [input, cached] = cols[1].split(' / ').map(Number);
    const rates = [0.85, 0.9, 0.95].map((h) => input * (1 - h) * 1.25 + cached * h);
    for (const [slot, r] of rates.entries())
      ok(
        Math.abs(r - Number(cols[slot + 2])) <= 0.000500000001,
        'cache-rate source mismatch at ' + cols[0] + ' and ' + slot,
      );
    if (cols[6] === 'n/a') continue;
    const computed = rates[1] * Number(cols[6]);
    (Math.abs(computed - Number(cols[7])) <= 0.000500000001 ? passes : diffs).push(index + 26);
  }
  deepStrictEqual(passes, [28, 31, 32]);
  deepStrictEqual(diffs, [26, 27, 30, 33]);
}
for (const [id, , path, , blob, bytes] of files) {
  const stripped = path.slice(root.length),
    name = stripped
      .split('/')
      .at(-1)
      .replace(/\.(?:html|md)$/, '');
  const raw = source(path);
  strictEqual(raw.length, Number(bytes));
  const { contexts, records, lines } = structure(raw.toString());
  const isVerification = stripped.includes('/verification/'),
    isSources = stripped.includes('/sources/');
  const scope = claims.filter(([key]) => key === id);
  const role = isVerification
    ? name === 'plan-allowances'
      ? 'Attributed cap and calculator report verdicts with source URLs'
      : 'Second-pass recorded verdicts and corrections for ' + name
    : isSources
      ? (roles[name] ?? 'Attributed source sheet for ' + name)
      : (roles[name] ?? null);
  ok(role);
  const gradeCounts = { qualified: 0, partial: 0, open: 0 };
  if (isVerification) {
    for (const record of records) {
      const verdict = record.fields.get('verdict');
      const corrected = record.fields.get('corrected');
      if (
        verdict?.text === 'confirmed' &&
        corrected &&
        /^(?:same|unchanged)\.?$/i.test(corrected.text)
      ) {
        redundantFields++;
        redundantBytes += new TextEncoder().encode(lines[corrected.line - 1] + '\n').length;
      }
    }
  }
  if (name === 'bottom-up-cost') checkNumbers(lines.slice(25, 34));
  for (const row of scope) {
    const [, first, last, lo, hi] = row;
    const a = Number(first),
      b = Number(last),
      c = contexts[a];
    const span = raw.subarray(Number(lo), Number(hi)).toString().replace(/\s+/g, ' ').trim();
    const state = c.record,
      field = a === b ? c.field : null;
    let fieldLine = '-',
      decision = local('U', 'not-adjudicated', '-', 'open');
    const here = (n) => path + ':' + n;
    if (field) {
      fieldLine = a;
      const citation = state.fields.get(isVerification ? 'evidence' : 'source'),
        meta = state.fields.get(isVerification ? 'verdict' : 'confidence').text;
      const witness = here(citation.line);
      const external = /https?:\/\//.test(citation.text);
      const val = state.fields.get(field).text;
      decision = local('U', 'field-with-narrative', witness, 'partial');
      if (field === 'confidence' || field === 'verdict')
        decision = local('X', 'recorded-' + field, witness);
      else if (
        (field === 'evidence' || field === 'source') &&
        !signature.test(val) &&
        /^(?:https?:\/\/\S+|(?:[.\w-]+\/)+[\w./:-]+)(?:\s*\([^()]*\))*\s*\.?$/.test(val)
      )
        decision = local('X', 'citation-as-printed', witness);
      else if (field === 'corrected' && /^(?:same|unchanged)\.?$/i.test(val))
        decision = local('X', 'unchanged-verdict-field', witness);
      else if (
        (field === 'original' || field === 'corrected' || field === 'value') &&
        external &&
        !signature.test(span) &&
        !signature.test(val)
      ) {
        if (isVerification)
          decision = local(
            'X',
            field === 'original' ? 'claim-under-review' : 'recorded-' + meta + '-reading',
            here(state.fields.get('verdict').line) + ';' + witness,
          );
        else if (meta === 'quoted')
          decision = local(
            'X',
            /[$€£]|\bper (?:month|hour|token)|\/MTok|\/mo\b/i.test(val)
              ? 'attributed-price-or-allowance'
              : 'attributed-source-reading',
            witness,
          );
        else if (meta === 'derived' && numeric.test(val))
          decision = local('X', 'author-derived-quantity', witness);
        else if (meta === 'estimated' && numeric.test(val))
          decision = local('X', 'author-estimate', witness);
      }
    }
    if (
      isVerification &&
      name === 'plan-allowances' &&
      a === b &&
      /^- (?:confirmed|corrected|refuted|unverifiable):/.test(lines[a - 1]) &&
      lines[a - 1].split('|').length >= 3 &&
      /https?:\/\//.test(lines[a - 1])
    ) {
      fieldLine = a;
      decision = signature.test(span)
        ? local('U', 'verdict-and-interpretation', here(a), 'partial')
        : local('X', 'attributed-report-' + lines[a - 1].match(/^- (\w+):/)[1], here(a));
    }
    if (
      ['bottom-up-cost', 'harness-payback-timeline', 'top-down-business'].includes(name) &&
      c.table &&
      a === b &&
      a > c.table + 1
    ) {
      const header = lines[c.table - 1],
        cells = lines[a - 1]
          .split('|')
          .slice(1, -1)
          .map((s) => s.trim());
      if (
        cells.length >= 3 &&
        cells.filter((v) => numeric.test(v)).length >= 2 &&
        /low|base|per |model|attempts|token|unit|price|payback|hours|cost|eff\./i.test(header)
      ) {
        fieldLine = a;
        decision =
          !signature.test(lines[a - 1]) &&
          !/\b(?:corrected|wrong|contradiction|unverified|fails? to|estimated by|actually|requires?|observed|measured|recommendation)\b/i.test(
            lines[a - 1],
          )
            ? local('X', 'printed-model-scenario', here(c.table))
            : local('U', 'scenario-and-interpretation', here(c.table), 'partial');
      }
    }
    if (name === 'bottom-up-cost' && a >= 26 && a <= 34 && b === a) {
      fieldLine = a;
      decision = local(
        'M',
        [26, 27, 30, 33].includes(a) ? 'printed-multiplier-mismatch' : 'displayed-rate-arithmetic',
        here(22) + ';' + here(24),
      );
    }
    if (name === 'bottom-up-cost' && a === 22 && b === a)
      decision = local('M', 'model-equation', here(24));
    if (name === 'worker-pools' && a >= 8 && b <= 19)
      decision = local('J', 'proposed-architecture-choice', here(3));
    if (name === 'worker-pools' && a === 3)
      decision = local('X', 'dated-inspection-scope', here(3));
    if (name === 'assistant-runtime-boundary' && a >= 231 && b <= 237)
      decision = !/justify|enough|sufficient|prefer|acceptable|usable/i.test(span)
        ? local('M', 'unrun-acceptance-probe', here(229))
        : local('U', 'probe-and-judgment', here(229), 'partial');
    if (name === 'local-workflow-observations') {
      const task = 'openspec/changes/twilight-control-plane/tasks.md:238';
      if ([3, 4, 6, 9, 14, 20, 21].includes(a))
        decision = local('X', 'earlier-probe-or-change-record', here(3));
      if ([5, 11, 15, 29].includes(a)) decision = local('J', 'evidence-limit', task);
      if (a === 18)
        decision = local(
          'R',
          'baseline-schema-instruction',
          'openspec/schemas/sdd-lean/schema.yaml:45',
        );
      if (a === 19)
        decision = local(
          'R',
          'baseline-glossary-routing',
          span.startsWith('The monorepo')
            ? 'CONTEXT-MAP.md:1'
            : 'openspec/schemas/twilight-v1/schema.yaml:15',
        );
      if (a === 22) decision = local('J', 'proposed-architecture-choice', here(3));
    }
    const product = 'docs/twilight-structure/spec.md';
    const economicsReview = 'docs/twilight-structure/evidence/unit-economics-decision-review.md';
    if (name === 'README' && a >= 238 && b <= 251) {
      if (
        [24650, 24697, 24765, 24841, 25015, 25036, 25084, 25105, 25278, 25406].includes(Number(lo))
      )
        decision = local('J', 'research-recommendation', here(236));
      else if (Number(lo) === 25056)
        decision = local('J', 'contested-review-batching', economicsReview + ':198');
      else if (Number(lo) === 25146)
        decision = local(
          'U',
          'contested-dogfooding-and-model',
          economicsReview + ':217',
          'partial',
        );
      else if ([24922, 25439].includes(Number(lo)))
        decision = local('U', 'recommendation-and-model', here(236), 'partial');
      else decision = local('X', 'reported-model-sensitivity', here(236));
    }
    if (name === 'backlog-patterns') {
      if (a === 3) decision = local('X', 'dated-inspection-scope', here(3));
      if ([6, 7, 8, 13].includes(a))
        decision = local(
          'J',
          'accepted-storage-direction',
          'docs/twilight-structure/client-repositories.md:8;docs/twilight-structure/client-repositories.md:103',
        );
      if (a === 10)
        decision = local(
          'M',
          'cutover-prerequisite',
          'docs/twilight-structure/client-repositories.md:318',
        );
      if (a >= 208 && b <= 219) decision = local('M', 'unrun-migration-probe', here(206));
    }
    if (name === 'initial-inspection' && a <= 5)
      decision = local('X', 'dated-inspection-scope', here(3));
    if (name === 'knowledge-patterns' && a >= 9 && b <= 12)
      decision = local('J', 'proposed-knowledge-convention', here(9));
    if (name === 'phase-dependencies') {
      if (span.startsWith('The approved direction'))
        decision = local('J', 'accepted-audience-order', product + ':65');
      if (span.startsWith('The exact personal acceptance'))
        decision = local('X', 'open-at-inspection', here(6));
      if (a === 3) decision = local('X', 'dated-inspection-scope', here(3));
    }
    if (name === 'assistant-runtime-boundary') {
      if ([3, 5].includes(a)) decision = local('X', 'dated-inspection-scope', here(3));
      if (a === 7) decision = local('J', 'proposed-architecture-choice', here(7));
      if (a === 15) decision = local('J', 'accepted-audience-order', product + ':65');
    }
    if (name === 'runtime-patterns') {
      if (a === 3 || a === 12 || a === 13 || a === 14)
        decision = local('X', 'dated-inspection-scope', here(12));
      if (a === 4) decision = local('J', 'product-authority-route', product + ':31');
      if ([7, 9].includes(a) && !span.startsWith('None of'))
        decision = local('J', 'proposed-architecture-choice', here(12));
      if (a >= 300 && b <= 314 && c.table && a > c.table + 1)
        decision = local('M', 'unrun-failure-probe', here(293));
    }
    if (isSources && name === 'openai-pricing' && Number(lo) === 6051)
      decision = local('X', 'attributed-input-used-by-card', card + ':147;' + here(62));
    if (name === 'plan-allowances-reports') {
      const body = lines[a - 1];
      if (
        a === b &&
        /^- \[quoted\] /.test(body) &&
        body.includes(' | ') &&
        /n:\s*single user/i.test(body) &&
        /https?:\/\//.test(lines[a + 1] ?? '')
      ) {
        fieldLine = a;
        decision = local('X', 'one-user-self-report', here(a + 2));
      }
    }
    if (isSources && name === 'plan-allowances' && a >= 28 && a <= 30) {
      decision = local('X', 'unmeasured-plan-and-reported-proxy', here(26));
    }
    if (
      name === 'infra-prices' &&
      a === b &&
      a >= 19 &&
      a <= 24 &&
      lines[a - 1].includes('NOT FOUND (live)')
    ) {
      const citation = lines[a - 1].includes('https://')
        ? a
        : [...lines.slice(18, a)].findLastIndex((t) => t.includes('https://')) + 19;
      decision = local('X', 'dated-sku-with-missing-price', here(citation));
    }
    if (name === 'audit' && a === 11) {
      decision = local(
        'M',
        span.startsWith('Every other row')
          ? 'audit-claim-disagrees-with-displayed-inputs'
          : 'audit-recalculation',
        root + 'unit-economics/models/bottom-up-cost.md:24',
      );
    }
    if (name.startsWith('refute-p') && a === 7) {
      if (span.includes('uses the mandated formula'))
        decision = local('M', 'conditional-model-formula', here(7));
      else decision = local('J', 'adversarial-premise-assessment', here(5));
    }
    if (name === 'refute-p2-harness-window' && a === 122)
      decision = local('J', 'model-design-recommendation', here(120));
    if (name === 'refute-p3-open-weight' && a === 142) {
      decision = /m (?:<=|>=)/.test(span)
        ? local('M', 'proposed-falsifier-threshold', here(140))
        : local('X', 'prospective-measurement-label', here(140));
    }
    const [cl, status, witness, grade] = decision;
    if (witness !== '-') for (const locator of witness.split(';')) witnessLocators.add(locator);
    gradeCounts[grade]++;
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    classRows.push(
      [...row.slice(0, 5), cl, status, c.section, fieldLine, witness, grade].join('\t'),
    );
  }
  docRows.push(
    [
      id,
      path,
      blob,
      bytes,
      lines.filter((t) => /^#{1,6} /.test(t)).length,
      records.length,
      scope.length,
      gradeCounts.qualified,
      gradeCounts.partial,
      gradeCounts.open,
      role,
    ].join('\t'),
  );
}
strictEqual(redundantFields, 220);
strictEqual(redundantBytes, 3960);
const destinations = new Map();
for (const locator of witnessLocators) {
  const [, path, n] = /^(.+):(\d+)$/.exec(locator) ?? [];
  if (!destinations.has(path)) destinations.set(path, source(path).toString().split('\n'));
  ok(destinations.get(path)[Number(n) - 1]?.trim(), 'bad witness ' + locator);
}
for (const [name, table] of [
  ['research-boundary-files.tsv', docRows],
  ['research-boundary-claims.tsv.gz', classRows],
]) {
  const content = table.join('\n') + '\n';
  if (process.argv[2] === '--write')
    writeFileSync(join(out, name), name.endsWith('.gz') ? gzipSync(content) : content);
  else
    strictEqual(
      (name.endsWith('.gz')
        ? gunzipSync(readFileSync(join(out, name)))
        : readFileSync(join(out, name))
      ).toString(),
      content,
      name,
    );
}
const convention = 'For a confirmed verdict, omitted `corrected` means unchanged.';
const published = (path) => readFileSync(join(out, '../..', path), 'utf8');
function checkPublishedSheet(path, baselineText, publication) {
  const introduction = convention + '\n\n## Checks\n';
  strictEqual(publication.split(introduction).length, 2, 'missing display convention: ' + path);
  const plain = publication.replace(introduction, '## Checks\n');
  const shortRecord = /(^- verdict: confirmed\n- original:[^\n]*\n)(?=- evidence:)/gm;
  let inserted = 0;
  const expanded = plain.replace(shortRecord, (prefix) => {
    inserted++;
    return prefix + '- corrected: same\n';
  });
  // Proof: removing a substantive correction from an otherwise confirmed record fails byte reconstruction.
  ok(expanded === baselineText, 'original record bytes differ: ' + path);
  return inserted;
}
if (process.argv.includes('--publication')) {
  let restored = 0,
    sheets = 0;
  let negative;
  for (const [, , path] of files.filter(([, , p]) => p.includes('/unit-economics/verification/'))) {
    const old = source(path).toString();
    if (!/^- verdict: confirmed\n- original:[^\n]*\n- corrected: same$/m.test(old)) continue;
    const current = published(path);
    restored += checkPublishedSheet(path, old, current);
    sheets++;
    if (!negative) {
      const changed = current.replace(
        /(^- verdict: confirmed\n- original:[^\n]*\n)- corrected: (?!same$)[^\n]+\n(?=- evidence:)/m,
        '$1',
      );
      if (changed !== current) negative = { path, old, changed };
    }
  }
  strictEqual(sheets, 6);
  strictEqual(restored, 220);
  ok(negative);
  throws(
    () => checkPublishedSheet(negative.path, negative.old, negative.changed),
    /original record bytes differ/,
  );
  const model = root + 'unit-economics/models/bottom-up-cost.md';
  const liveModel = published(model);
  ok(liveModel === source(model).toString(), 'printed primary model changed');
  checkNumbers(liveModel.split('\n').slice(25, 34));
  const audit = published(root + 'unit-economics/models/audit.md').split('\n');
  ok(audit[4].includes('all 27 T1 cache-rate cells'));
  ok(audit[10].includes('GLM 0.49898 (printed 0.500) and GPT-5.6 Sol 0.1118 (printed 0.115)'));
  process.stdout.write(
    'Reconstructed six complete sheets and 220 omitted fields. Removing a substantive correction was detected. All primary model bytes matched.\n',
  );
}
if (process.argv.includes('--fault-control')) {
  const table = source(root + 'unit-economics/models/bottom-up-cost.md')
    .toString()
    .split('\n')
    .slice(25, 34);
  table[0] = table[0].replace('1.475', '1.875');
  let refused = false;
  try {
    checkNumbers(table);
  } catch (cause) {
    if (!String(cause).includes('cache-rate source mismatch')) throw cause;
    refused = true;
  }
  ok(refused, 'injected cache-rate error went undetected');
  process.stdout.write('Detected displaced cache-rate cell in a disposable copy.\n');
}
process.stdout.write(JSON.stringify(statusCounts) + '\n');
