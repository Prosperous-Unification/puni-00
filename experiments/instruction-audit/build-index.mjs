import { Database } from 'bun:sqlite';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { chmodSync, linkSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';
import { historicalFaultTables } from '../../tools/tool-devsync/src/historical-fault-tables.ts';
import { journalExcerpts, journalPath } from '../../tools/tool-devsync/src/parity-journal.ts';
import { partLedgers, wholeClaimLedgers } from './claim-parts.mjs';
import { allDesignLedgers } from './design-ledgers.mjs';
import { revisionReviews } from './revision-reviews.mjs';

const destination = process.argv[2];
if (!destination || process.argv.length !== 3)
  throw Error('Usage: build-index.mjs NEW_SQLITE_PATH');
const audit = import.meta.dir;
const repo = resolve(audit, '../..');
function lines(name) {
  const bytes = readFileSync(join(audit, name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .replace(/\n$/, '')
    .split('\n')
    .slice(1);
}
const files = lines('files.tsv').map((line) => line.split('\t'));
assert.ok(
  files.every((row) => row[1] === 'baseline'),
  'Inventory contains nonbaseline inputs',
);
const byId = new Map(files.map((row) => [row[0], row]));
const byPath = new Map(files.filter((row) => row[1] === 'baseline').map((row) => [row[2], row[0]]));
function blob(row) {
  const [, , path, , oid, length] = row;
  const bytes = execFileSync('git', ['cat-file', 'blob', oid], {
    cwd: repo,
    maxBuffer: 128 * 1024 * 1024,
  });
  assert.equal(bytes.length, +length, path);
  return bytes;
}
const temporary = mkdtempSync(join(dirname(resolve(destination)), '.instruction-index-'));
const scratch = join(temporary, 'index.sqlite');
try {
  const db = new Database(scratch, { create: true });
  chmodSync(scratch, 0o600);
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE files(id INTEGER PRIMARY KEY, snapshot TEXT, path TEXT, mode TEXT, blob TEXT, bytes INTEGER, role TEXT, alias TEXT, expected_spans INTEGER, UNIQUE(snapshot,path));
    CREATE TABLE claims(file_id INTEGER REFERENCES files(id), start_byte INTEGER, end_byte INTEGER, first_line INTEGER, last_line INTEGER, initial_class TEXT, basis TEXT, source_locator TEXT, wording TEXT, PRIMARY KEY(file_id,start_byte,end_byte)) WITHOUT ROWID;
    CREATE INDEX claim_lines ON claims(file_id,first_line,last_line);
    CREATE TABLE reviews(file_id INTEGER, start_byte INTEGER, end_byte INTEGER, ledger TEXT, ledger_line INTEGER, classification TEXT, status TEXT,
      FOREIGN KEY(file_id,start_byte,end_byte) REFERENCES claims);
    CREATE INDEX by_claim ON reviews(file_id,start_byte,end_byte);
    CREATE TABLE revision_reviews(
      ledger TEXT NOT NULL, ledger_line INTEGER NOT NULL,
      revision TEXT NOT NULL, path TEXT NOT NULL,
      start_byte INTEGER NOT NULL, end_byte INTEGER NOT NULL, first_line INTEGER NOT NULL,
      initial_class TEXT NOT NULL, disposition TEXT NOT NULL, wording TEXT NOT NULL,
      details_json TEXT NOT NULL, PRIMARY KEY(ledger,ledger_line)
    ) WITHOUT ROWID;
    CREATE INDEX revision_review_paths ON revision_reviews(path,revision,start_byte,end_byte);
    CREATE TABLE full_context_pruning(file_id INTEGER, start_byte INTEGER, end_byte INTEGER,
      direct_bytes INTEGER NOT NULL CHECK(direct_bytes > 0 AND direct_bytes <= end_byte - start_byte),
      changed_line_bytes INTEGER NOT NULL CHECK(changed_line_bytes BETWEEN 0 AND direct_bytes),
      PRIMARY KEY(file_id,start_byte,end_byte), FOREIGN KEY(file_id,start_byte,end_byte) REFERENCES claims) WITHOUT ROWID;
    CREATE VIEW observed_pruned_claims AS SELECT f.path,c.first_line,c.last_line,c.wording,c.initial_class,p.*
      FROM full_context_pruning p JOIN files f ON f.id=p.file_id JOIN claims c USING(file_id,start_byte,end_byte);
    CREATE TABLE pending(file_id INTEGER, start_byte INTEGER, end_byte INTEGER,
      PRIMARY KEY(file_id,start_byte,end_byte), FOREIGN KEY(file_id,start_byte,end_byte) REFERENCES claims) WITHOUT ROWID;
    CREATE VIEW pending_claims AS SELECT f.path,f.role,f.bytes AS file_bytes,c.first_line,c.last_line,c.wording,p.*
      FROM pending p JOIN files f ON f.id=p.file_id JOIN claims c USING(file_id,start_byte,end_byte);

    CREATE TABLE claim_parts(file_id INTEGER REFERENCES files(id), start_byte INTEGER, end_byte INTEGER, ledger TEXT, ledger_line INTEGER, kind TEXT, owner TEXT, observation TEXT, PRIMARY KEY(ledger,ledger_line)) WITHOUT ROWID;
    CREATE INDEX by_part_location ON claim_parts(file_id,start_byte,end_byte);
    CREATE TABLE declaration_copies(file_id INTEGER REFERENCES files(id), open_line INTEGER, close_line INTEGER, declaration_line INTEGER, last_line INTEGER, symbol TEXT, printed_sha256 TEXT, source_owners TEXT);
    CREATE TABLE apply_context(file_id INTEGER REFERENCES files(id), change_name TEXT, apply_state TEXT, artifact TEXT, PRIMARY KEY(file_id, change_name, artifact)) WITHOUT ROWID;
    CREATE TABLE parity_observations(file_id INTEGER REFERENCES files(id), first_line INTEGER NOT NULL, last_line INTEGER NOT NULL, ordinal INTEGER NOT NULL, row_line INTEGER, heading TEXT NOT NULL, label TEXT NOT NULL, cells TEXT NOT NULL, PRIMARY KEY(file_id,first_line,ordinal)) WITHOUT ROWID;
    CREATE TABLE fault_observations(file_id INTEGER REFERENCES files(id), table_line INTEGER NOT NULL, row_line INTEGER NOT NULL, fault TEXT NOT NULL, observed TEXT NOT NULL, test TEXT, cells TEXT NOT NULL, PRIMARY KEY(file_id,row_line)) WITHOUT ROWID;
    CREATE VIEW recorded_faults AS SELECT f.path,o.table_line,o.row_line,o.fault,o.observed,o.test,o.cells
      FROM fault_observations o JOIN files f ON f.id=o.file_id;
    CREATE TABLE compiler_diagnostics(
      file_id INTEGER REFERENCES files(id), output_line INTEGER NOT NULL, code INTEGER NOT NULL,
      source TEXT NOT NULL, source_line INTEGER NOT NULL, source_column INTEGER NOT NULL,
      matched_lines INTEGER NOT NULL, PRIMARY KEY(file_id,output_line)
    ) WITHOUT ROWID;
    CREATE VIEW recorded_compiler_diagnostics AS SELECT f.path, f.blob, o.output_line,
      o.code, o.source, o.source_line, o.source_column, o.matched_lines
      FROM compiler_diagnostics o JOIN files f ON f.id=o.file_id;
    CREATE TABLE process_receipts(
      file_id INTEGER PRIMARY KEY REFERENCES files(id),
      transcript_id INTEGER NOT NULL REFERENCES files(id),
      exit_code INTEGER NOT NULL, peak_kib INTEGER NOT NULL, ceiling_kib INTEGER NOT NULL,
      argv_json TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE VIEW recorded_process_receipts AS SELECT f.path AS receipt, f.blob AS receipt_blob,
      t.path AS transcript, t.blob AS transcript_blob, p.exit_code, p.peak_kib, p.ceiling_kib, p.argv_json
      FROM process_receipts p JOIN files f ON f.id=p.file_id JOIN files t ON t.id=p.transcript_id;
    CREATE TABLE markdown_reads(file_id INTEGER PRIMARY KEY REFERENCES files(id), calendar_full_readers INTEGER, checker_full_readers INTEGER, readers_all_arms INTEGER, full_root_injections INTEGER, full_catalog_mentions INTEGER, full_glob_mentions INTEGER);
    CREATE VIEW claim_inventory AS SELECT f.id AS file_id,f.snapshot,f.path,f.bytes AS file_bytes,c.start_byte,c.end_byte,c.first_line,c.last_line,c.wording,c.initial_class,c.basis,c.source_locator,
      (SELECT group_concat(DISTINCT classification) FROM reviews r WHERE r.file_id=c.file_id AND r.start_byte=c.start_byte AND r.end_byte=c.end_byte AND classification IS NOT NULL) AS review_classes
      FROM files f JOIN claims c ON c.file_id=f.id;
  `);
  const fileInsert = db.query('INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?)');
  const pendingBits = gunzipSync(readFileSync(join(audit, 'pending-current.bits.gz')));
  const pendingInsert = db.query('INSERT INTO pending VALUES(?,?,?)');
  let ordinal = 0;

  const claimInsert = db.query('INSERT INTO claims VALUES(?,?,?,?,?,?,?,?,?)');
  const reviewInsert = db.query('INSERT INTO reviews VALUES(?,?,?,?,?,?,?)');
  const partInsert = db.query('INSERT INTO claim_parts VALUES(?,?,?,?,?,?,?,?)');
  const declarationInsert = db.query('INSERT INTO declaration_copies VALUES(?,?,?,?,?,?,?,?)');
  const readInsert = db.query('INSERT INTO markdown_reads VALUES(?,?,?,?,?,?,?)');
  const located = db.query(
    'SELECT start_byte,end_byte FROM claims WHERE file_id=? AND first_line<=? AND last_line>=?',
  );
  const contained = db.query(
    'SELECT start_byte,end_byte FROM claims WHERE file_id=? AND start_byte>=? AND end_byte<=?',
  );
  db.transaction(() => {
    for (const [id, snapshot, path, mode, oid, bytes, role, alias, count] of files)
      fileInsert.run(+id, snapshot, path, mode, oid, +bytes, role, alias || null, +count);
    const [revision, ...registered] = readFileSync(
      join(repo, 'tools/tool-devsync/fixtures/historical-fault-tables.tsv'),
      'utf8',
    )
      .trimEnd()
      .split('\n');
    assert.equal(revision, JSON.parse(readFileSync(join(audit, 'protocol.json'), 'utf8')).baseline);
    const insertFault = db.query('INSERT INTO fault_observations VALUES(?,?,?,?,?,?,?)');
    const faultMatrices = readFileSync(
      join(repo, 'tools/tool-devsync/fixtures/historical-fault-matrices.tsv'),
      'utf8',
    )
      .trimEnd()
      .split('\n')
      .filter(Boolean);
    for (const entry of [...registered, ...faultMatrices]) {
      const [change, lines] = entry.split('\t');
      const path = 'openspec/changes/' + change + '/verify.md';
      const id = byPath.get(path);
      assert.ok(id, path);
      const tables = historicalFaultTables(blob(byId.get(id)).toString());
      const starts = new Set(lines.split(',').map(Number));
      for (const { position, rows } of tables) {
        if (!starts.delete(position.start.line)) continue;
        for (const row of rows)
          insertFault.run(
            +id,
            position.start.line,
            row.line,
            row.fault,
            row.observed,
            row.test,
            JSON.stringify(row.cells),
          );
      }
      assert.equal(starts.size, 0, 'Unresolved source tables in ' + path);
    }
    const journalId = byPath.get(journalPath);
    assert.ok(journalId, journalPath);
    const insertParity = db.query('INSERT INTO parity_observations VALUES (?,?,?,?,?,?,?,?)');
    for (const excerpt of journalExcerpts(blob(byId.get(journalId)).toString())) {
      for (const [index, row] of excerpt.rows.entries()) {
        insertParity.run(
          +journalId,
          excerpt.first,
          excerpt.last,
          index + 1,
          row.line,
          excerpt.heading,
          excerpt.label,
          JSON.stringify(row.cells),
        );
      }
    }
    let previous, bytes;
    for (const line of lines('claims.tsv.gz')) {
      const [id, first, last, lo, hi, prior, basis, ref] = line.split('\t');
      const file = byId.get(id);
      if (!file) continue;
      if (id !== previous) {
        bytes = blob(file);
        previous = id;
      }
      claimInsert.run(
        +id,
        +lo,
        +hi,
        +first,
        +last,
        prior,
        basis,
        ref || null,
        bytes.subarray(+lo, +hi).toString(),
      );
      if (prior === 'U' && file[1] === 'baseline') {
        if (pendingBits[Math.floor(ordinal / 8)] & (1 << (ordinal % 8)))
          pendingInsert.run(+id, +lo, +hi);
        ordinal++;
      }
    }
    assert.equal(pendingBits.length, Math.ceil(ordinal / 8));
    const records = (ledger, consume) =>
      lines(ledger).forEach((line, i) => consume(line.split('\t'), i + 2));
    function exact(ledger, decode) {
      records(ledger, (fields, line) => {
        const entry = decode(fields);
        if (!entry) return;
        const [key, classification, status] = entry;
        const [id, lo, hi] = key.split(/[:-]/).map(Number);
        reviewInsert.run(id, lo, hi, ledger, line, classification, status);
      });
    }
    const key = (row) => row[0] + ':' + row[1] + '-' + row[2];
    records('declaration-copies.tsv.gz', (r) =>
      declarationInsert.run(...r.slice(0, 5).map(Number), ...r.slice(5)),
    );
    for (const { name, fields } of partLedgers) {
      records(name, (row, line) => {
        const part = fields(row);
        if (!part) return;
        const [id, lo, hi, kind, owner, observation] = part;
        assert.ok(+lo >= 0 && +hi > +lo && +hi <= Number(byId.get(id)[5]));
        partInsert.run(+id, +lo, +hi, name, line, kind, owner, observation);
      });
    }
    for (const ledger of [
      ...allDesignLedgers,
      'proposal-claims.tsv.gz',
      'live-contract-additional.tsv.gz',
    ])
      exact(ledger, (row) => [key(row), row[5], row[6]]);
    exact('research-boundary-claims.tsv.gz', (r) => [
      r[0] + ':' + r[3] + '-' + r[4],
      r[5],
      r[10] + ': ' + r[6],
    ]);
    exact('registry-journal-claims.tsv.gz', (r) => [
      r[0] + ':' + r[3] + '-' + r[4],
      r[5],
      r[9] + ': ' + r[6],
    ]);
    exact('archive-tail-claims.tsv.gz', (r) => [
      r[0] + ':' + r[3] + '-' + r[4],
      r[5],
      r[9] + ': ' + r[6],
    ]);
    exact('evidence-breadth-claims.tsv.gz', (r) => [r[0] + ':' + r[3] + '-' + r[4], r[5], r[6]]);
    exact('pending-source-runs.tsv.gz', (r) => [r[0], 'R', r[1] + ': exact source reproduction']);
    exact('pending-structural-labels.tsv.gz', (r) => [r[0], 'X', r[1]]);
    exact('dated-run-claims.tsv.gz', (r) => [r[0], r[1], r[2] + ': historical ' + r[7]]);
    exact('journal-output-copy.tsv', (r) => [r[0], r[1], r[2] + ': exact output copy']);
    exact('spec-heading-ranges.tsv.gz', (r) => [
      r[0],
      r[3] === 'proposed-contract-example' ? 'M' : 'X',
      [r[3], r[10], r[7], r[8]].filter(Boolean).join(' / '),
    ]);
    exact('standing-refinements.tsv.gz', (r) => [r[0], r[3], r[4] + ': ' + r[5]]);
    exact('standing-example-ranges.tsv.gz', (r) => [r[0], r[2], r[3] + ': ' + r[4]]);
    exact('pending-sample-readings.tsv.gz', (r) => [r[0], r[1], r[2]]);
    exact('delta-owner-spans.tsv', (r) => [key(r), r[6], r[7] + ': ' + r[5]]);
    exact('markdown-structure.tsv.gz', (r) => [key(r), r[4], r[5]]);
    for (const ledger of [
      'local-setup-claims.tsv',
      'refactor-guidance.tsv',
      'plan-patch-claims.tsv.gz',
      'plan-project-port-claims.tsv.gz',
      'init-brief-claims.tsv',
    ])
      exact(ledger, (r) => [key(r), r[3], r[4]]);
    exact('root-migration-ranges.tsv.gz', (r) => [
      r[0] + ':' + r[3] + '-' + r[4],
      r[6],
      r[9] + ': ' + r[7],
    ]);
    exact('returned-error-claims.tsv', (r) => [key(r), r[4], r[5]]);
    for (const ledger of ['connected-graph-ranges.tsv.gz', 'migration-protocol-claims.tsv.gz'])
      exact(ledger, (r) => [key(r), r[5] === 'structure' ? 'X' : r[3], r[5] + ': ' + r[7]]);
    exact('bun-diff-receipts.tsv.gz', (r) => [
      r[0],
      'H',
      'recorded ' + r[4] + ' ' + r[5] + ' in ' + r[1] + ' comparison at capture line ' + r[2],
    ]);
    exact('record-custody-claims.tsv.gz', (r) => [
      r[0] + ':' + r[3] + '-' + r[4],
      r[5],
      r[8] + ': ' + r[6],
    ]);
    exact('recorded-faults.tsv.gz', (r) => [
      key(r),
      r[4],
      'historical fault row at line ' + r[3] + ' with header at ' + r[5],
    ]);
    exact('scenario-predicate-ranges.tsv.gz', (r) => [key(r), 'M', r[5] + ': ' + r[6]]);
    exact('test-axes-indexed-ranges.tsv.gz', (r) => [
      r[0],
      r[4] === 'native heading' ? 'X' : 'M',
      r[5] + ': ' + r[4],
    ]);
    const originalRange = db.query(
      'SELECT first_line, last_line, initial_class FROM claims WHERE file_id=? AND start_byte=? AND end_byte=?',
    );
    for (const ledger of wholeClaimLedgers)
      exact(ledger, (r) => {
        assert.deepEqual(
          originalRange.get(+r[0], +r[1], +r[2]),
          {
            first_line: +r[3],
            last_line: +r[4],
            initial_class: r[9],
          },
          ledger + ' ' + key(r),
        );
        return [key(r), r[8], r[5] + ': ' + r[7]];
      });
    exact('screen-catalogue-ranges.tsv', (r) => [key(r), 'M', r[5] + ': ' + r[7]]);
    exact('delta-additional.tsv.gz', (r) => [key(r), r[5], r[9] + ': ' + r[6]]);
    exact('change-design-claims.tsv.gz', (r) => [key(r), r[5], r[9] + ': ' + r[6]]);
    exact('delta-predicates-claims.tsv.gz', (r) => [
      r[0] + ':' + r[2] + '-' + r[3],
      r[7],
      r[8] + ': ' + r[9],
    ]);
    exact('http-contract-claims.tsv.gz', (r) => [key(r), r[5], r[9] + ': ' + r[6]]);
    exact('parity-report-claims.tsv.gz', (r) => [key(r), r[5], r[8] + ': ' + r[6]]);
    exact('dom-receipt-claims.tsv.gz', (r) => [r[0], 'X', r[4]]);
    for (const ledger of [
      'task-review-claims.tsv.gz',
      'runbook-audit-claims.tsv.gz',
      'cross-project-task-claims.tsv.gz',
    ])
      exact(ledger, (r) => [r[0] + ':' + r[2] + '-' + r[3], r[6], r[7]]);
    exact('decision-claims.tsv', (row) => [key(row), row[6], row[7]]);
    exact('live-contract-claims.tsv', (row) => [
      row[0] + ':' + row[4] + '-' + row[5],
      row[7],
      row[8],
    ]);
    for (const [ledger, c, s] of [
      ['delta-contract-claims.tsv.gz', 4, 5],
      ['domain-claims.tsv.gz', 1, 2],
      ['product-prompt-claims.tsv.gz', 2, 3],
      ['skill-spans.tsv.gz', 2, 3],
      ['skill-additional-spans.tsv.gz', 3, 4],
      ['other-text-claims.tsv', 3, 4],
      ['mcp-catalog-claims.tsv', 3, 4],
    ])
      exact(ledger, (row) => [row[0], row[c], row[s]]);
    for (const [ledger, explain] of [
      ['source-line-context.tsv.gz', (r) => r[1]],
      ['captured-markdown-spans.tsv.gz', () => 'same bytes in named document'],
      ['markdown-receipts.tsv.gz', (r) => r[1]],
      ['text-record-claims.tsv.gz', (r) => r[1]],
    ])
      exact(ledger, (r) => [r[0], null, explain(r)]);
    exact('archive-origin-spans.tsv.gz', (r) => [r[0], r[8] || null, r[2]]);
    for (const [path, ledger] of [
      ['AGENTS.md', 'root-claims.tsv'],
      ['LLM_README.md', 'index-claims.tsv'],
    ]) {
      records(ledger, (r, row) => {
        const matches = new Map();
        for (const range of r[0].split(',')) {
          const [lo, hi = lo] = range.split('-').map(Number);
          for (const claim of located.all(+byPath.get(path), hi, lo))
            matches.set(claim.start_byte, claim.end_byte);
        }
        for (const [start, end] of matches)
          reviewInsert.run(
            +byPath.get(path),
            start,
            end,
            ledger,
            row,
            path === 'AGENTS.md' ? r[4] : r[1],
            r[2],
          );
      });
    }
    for (const [ledger, decode] of [
      ['open-task-comments.tsv', (r) => [r[0], r[2], r[3], r[4], r[5]]],
      ['store-selection-ranges.tsv', (r) => [r[0], r[2], r[3], null, r[4]]],
      ...['plan-frontend-patch-members.tsv.gz', 'plan-remaining-patch-members.tsv.gz'].map(
        (ledger) => [
          ledger,
          (r) => [
            byPath.get(r[0]),
            r[3],
            r[4],
            'R',
            'byte-identical extracted member ' + r[2] + ', SHA-256 ' + r[6],
          ],
        ],
      ),
      [
        'source-excerpts.tsv',
        (r) => [
          r[0],
          r[1],
          r[2],
          'R',
          'Exact baseline bytes in ' + r[3] + ' at ' + r[4] + '..' + r[5],
        ],
      ],
      ['plan-instructions.tsv', (r) => [r[0], r[1], r[2], null, r[5]]],
      [
        'retained-plan-labels.tsv',
        (r) => [byPath.get(r[0]), r[1], r[2], null, 'deferral superseded by Packet I'],
      ],
      ['module-check-repetitions.tsv', (r) => [r[0], r[1], r[2], r[3], r[5]]],
      ['apply-workflow-ranges.tsv', (r) => [r[0], r[1], r[2], null, r[4] + ': ' + r[5]]],
    ]) {
      records(ledger, (r, line) => {
        const [id, lo, hi, classification, status] = decode(r);
        for (const c of contained.all(+id, +lo, +hi))
          reviewInsert.run(+id, c.start_byte, c.end_byte, ledger, line, classification, status);
      });
    }
    for (const [ledger, decode] of [
      ['fence-dispositions.tsv', (row) => [row[0], row[1] + '-' + row[2], null, row[7]]],
      ['skill-decisions.tsv', (row) => [row[0], row[1], row[2], row[3]]],
    ]) {
      records(ledger, (row, line) => {
        const [path, ranges, classification, status] = decode(row);
        const id = Number(byPath.get(path));
        const hits = new Map();
        for (const range of ranges.split(',')) {
          const [first, last = first] = range.split('-').map(Number);
          for (const c of located.all(id, last, first)) hits.set(c.start_byte, c.end_byte);
        }
        for (const [start, end] of hits)
          reviewInsert.run(id, start, end, ledger, line, classification, status);
      });
    }
    const listingSpans = db.query(
      'SELECT start_byte,end_byte,first_line,last_line FROM claims WHERE file_id=? AND first_line>=? AND last_line<=?',
    );
    records('plan-source-listings.tsv', ([path, first, last, owner, blob], line) => {
      const id = Number(byPath.get(path));
      for (const c of listingSpans.all(id, +first, +last)) {
        const category = c.first_line > +first && c.last_line < +last ? 'R' : 'X';
        reviewInsert.run(
          id,
          c.start_byte,
          c.end_byte,
          'plan-source-listings.tsv',
          line,
          category,
          'Removed exact listing of ' + owner + ' at ' + blob,
        );
      }
    });
    records('plan-exact.tsv', (row, line) => {
      for (const location of row[4].split(' ')) {
        const [id, start, end] = location.split(':').map(Number);
        for (const c of contained.all(id, start, end))
          reviewInsert.run(
            id,
            c.start_byte,
            c.end_byte,
            'plan-exact.tsv',
            line,
            null,
            'identical ' + row[0] + ' across plans',
          );
      }
    });
    const counts = db.query('SELECT path,count(*) AS n FROM pending_claims GROUP BY file_id').all();
    const ranked = new Map(
      lines('pending-by-file.tsv.gz').map((line) => {
        const [path, , , outstanding] = line.split('\t');
        return [path, Number(outstanding)];
      }),
    );
    assert.equal(counts.length, ranked.size);
    for (const { path, n } of counts) assert.equal(n, ranked.get(path), path);
    const offer = db.query('INSERT INTO apply_context VALUES(?,?,?,?)');
    records('apply-context-paths.tsv.gz', ([name, state, artifact, path, id, hash, bytes]) => {
      const owner = byId.get(id);
      assert.equal(owner?.[1], 'baseline');
      assert.deepEqual([owner[2], owner[4], owner[5]], [path, hash, bytes]);
      assert.ok(path.startsWith('openspec/changes/' + name + '/'));
      offer.run(+id, name, state, artifact);
    });
    const compilerDiagnostic = db.prepare('INSERT INTO compiler_diagnostics VALUES(?,?,?,?,?,?,?)');
    records(
      'compiler-receipt-catalog.tsv',
      ([path, oid, line, code, source, row, column, length]) => {
        const file = byId.get(byPath.get(path));
        assert.equal(file?.[4], oid, path);
        for (const value of [line, code, row, column, length]) assert.match(value, /^[1-9][0-9]*$/);
        compilerDiagnostic.run(+file[0], +line, +code, source, +row, +column, +length);
      },
    );
    const processReceipt = db.prepare('INSERT INTO process_receipts VALUES(?,?,?,?,?,?)');
    records(
      'process-receipt-catalog.tsv',
      ([path, oid, transcript, transcriptOid, exit, peak, ceiling, argv]) => {
        const file = byId.get(byPath.get(path));
        const stream = byId.get(byPath.get(transcript));
        assert.equal(file?.[4], oid, path);
        assert.equal(stream?.[4], transcriptOid, transcript);
        const command = JSON.parse(argv);
        assert.ok(
          Array.isArray(command) &&
            command.length > 0 &&
            command.every((arg) => typeof arg === 'string' && arg),
        );
        assert.ok(['-9', '0', '1'].includes(exit));
        assert.match(peak, /^[1-9][0-9]*$/);
        assert.equal(ceiling, '921600');
        assert.equal(exit === '-9', Number(peak) > Number(ceiling));
        processReceipt.run(+file[0], +stream[0], +exit, +peak, +ceiling, argv);
      },
    );
    // These are exposure summaries; an injected root can have zero explicit readers.
    const exposureInsert = db.prepare('INSERT INTO full_context_pruning VALUES(?,?,?,?,?)');
    records('pruning-exposure-spans.tsv.gz', ([id, path, lo, hi, prior, delivered, changed]) => {
      assert.equal(byPath.get(path), id);
      assert.equal(originalRange.get(+id, +lo, +hi).initial_class, prior);
      exposureInsert.run(+id, +lo, +hi, +delivered, +changed);
    });
    records('cross-task-reads.tsv.gz', (r) =>
      readInsert.run(+byPath.get(r[0]), ...r.slice(3).map(Number)),
    );
  })();
  const insertRevisionReview = db.query(
    'INSERT INTO revision_reviews VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  );
  db.transaction(() => {
    for (const review of revisionReviews(repo)) {
      insertRevisionReview.run(
        review.ledger,
        review.ledgerLine,
        review.revision,
        review.path,
        review.start,
        review.end,
        review.firstLine,
        review.initialClass,
        review.disposition,
        review.wording,
        JSON.stringify(review.details),
      );
    }
  })();
  const missing = db
    .query(
      'SELECT id FROM files WHERE expected_spans != (SELECT count(*) FROM claims WHERE file_id=files.id) LIMIT 1',
    )
    .get();
  assert.equal(missing, null, 'File claim counts must match the inventory');
  const total = db
    .query(
      'SELECT (SELECT count(*) FROM files) AS files,(SELECT count(*) FROM claims) AS claims,(SELECT count(*) FROM reviews) AS reviews,(SELECT count(*) FROM markdown_reads) AS markdown,(SELECT count(*) FROM revision_reviews) AS revision_reviews',
    )
    .get();
  assert.equal(
    total.markdown,
    files.filter((row) => row[1] === 'baseline' && row[2].endsWith('.md')).length,
  );
  assert.equal(db.query('PRAGMA quick_check').get().quick_check, 'ok');
  db.close();
  linkSync(scratch, resolve(destination));
  console.log(JSON.stringify(total));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
