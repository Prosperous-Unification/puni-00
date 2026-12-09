import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, isAbsolute, relative, resolve } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  root,
  strict,
  treePaths,
  allowed,
  injections,
  git,
  digest,
  registration,
} from './worker.mjs';

const out = import.meta.dir;
const mode = process.argv[2];
const roots = process.argv[3] ?? strict;
const manifest = JSON.parse(readFileSync(join(out, '../strict-conditions.json')));
const paths = new Map(),
  bytes = new Map(),
  tree = {};
for (const arm of ['A', 'B', 'C']) {
  const repo = join(roots, arm);
  const head = git(repo, 'rev-parse', 'HEAD').toString().trim();
  assert.equal(head, manifest.receipts.find((r) => r.arm === arm).commit);
  const all = treePaths(repo);
  tree[arm] = { repo, head, all, context: injections(repo, all) };
  for (const [p, entry] of all) {
    if (!allowed(p) || (entry.mode === '120000' && !['CLAUDE.md', 'GEMINI.md'].includes(p)))
      continue;
    const row = paths.get(p) ?? {};
    row[arm] = entry;
    paths.set(p, row);
  }
}
const file = (arm, p) => {
  const actual = p === 'CLAUDE.md' || p === 'GEMINI.md' ? 'AGENTS.md' : p;
  const key = paths.get(actual)?.[arm]?.oid;
  assert.ok(key, 'unavailable file ' + p);
  if (!bytes.has(key)) bytes.set(key, git(tree[arm].repo, 'cat-file', 'blob', key).toString());
  return bytes.get(key);
};
const taskHash = digest(registration.task + '\n' + registration.taskSuffix);
const expectedInit = {
  tools: ['Glob', 'Read'],
  skills: [],
  mcp_servers: [],
  slash_commands: [],
  agents: ['claude', 'Explore', 'general-purpose', 'Plan'],
  plugins: [
    'cc-plugin-agents-md',
    'cc-plugin-privacy',
    'cc-plugin-plugin-authoring',
    'cc-plugin-verbs',
  ],
  model: 'claude-sonnet-5-5',
  version: '2.1.339',
  permissionMode: 'default',
  additionalDirectories: [],
  serviceSandbox: false,
};
const publicId = (id) => digest('skill-reference-' + id).slice(0, 14);
function project(meta, events) {
  const arm = meta.arm,
    view = meta.view,
    calls = new Map(),
    completed = new Set(),
    observations = [];
  const init = events.find((e) => e.subtype === 'init'),
    end = events.at(-1);
  assert.equal(events.filter((e) => e.subtype === 'init').length, 1);
  assert.equal(meta.status, 0);
  assert.equal(end.type, 'result');
  assert.equal(end.subtype, 'success');
  assert.equal(end.is_error, false);
  assert.equal(end.subagent_stats.spawned, 0);
  assert.equal(meta.taskHash, taskHash);
  assert.equal(meta.head, tree[arm].head);
  assert.equal(view, init.cwd);
  assert.equal(view, init.original_cwd);
  const capabilities = {
    tools: init.tools,
    skills: init.skills,
    mcp_servers: init.mcp_servers,
    slash_commands: init.slash_commands,
    agents: init.agents,
    plugins: init.plugins.map((p) => p.name),
    model: init.model,
    version: init.claude_code_version,
    permissionMode: init.permissionMode,
    additionalDirectories: init.additional_directories,
    serviceSandbox: init.sandbox_enabled,
  };
  assert.deepEqual(capabilities, expectedInit);
  assert.ok(init.plugins.every((p) => p.path === 'builtin' && p.source === p.name + '@builtin'));
  assert.deepEqual(
    meta.injected,
    tree[arm].context.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
  );
  const named = (p) => {
    const r = relative(view, resolve(view, p));
    return r.startsWith('../') || isAbsolute(r) ? null : r;
  };
  for (const e of events) {
    assert.equal(e.session_id, init.session_id);
    if (e.type === 'system') {
      assert.ok(
        ['ui_invalidate', 'init', 'thinking_tokens', 'permission_denied'].includes(e.subtype),
      );
      if (e.subtype === 'ui_invalidate') assert.equal(e.event, 'ui.render');
      continue;
    }
    if (['rate_limit_event', 'result'].includes(e.type)) continue;
    assert.ok(['assistant', 'user'].includes(e.type));
    assert.ok(!e.parent_tool_use_id);
    for (const p of e.message.content) {
      if (e.type === 'assistant') {
        if (p.type === 'tool_use') {
          assert.ok(!calls.has(p.id));
          calls.set(p.id, p);
        } else assert.ok(['text', 'thinking', 'redacted_thinking'].includes(p.type));
        continue;
      }
      assert.equal(p.type, 'tool_result');
      const c = calls.get(p.tool_use_id);
      assert.ok(c && !completed.has(c.id));
      completed.add(c.id);
      const v = e.tool_use_result,
        i = c.input;
      if (p.is_error) {
        const msg = p.content;
        if (
          typeof msg === 'string' &&
          msg === 'File does not exist. Note: your current working directory is ' + view + '.'
        ) {
          const path = named(i.file_path);
          assert.ok(path !== null && !paths.get(path)?.[arm]);
          observations.push({
            tool: c.name,
            status: 'absent-from-projection',
            path,
            baselineEntry: tree[arm].all.has(path),
          });
          continue;
        }
        if (
          typeof msg === 'string' &&
          msg.endsWith(
            ' is outside ' +
              view +
              '; --restricted confines the file tools to the working directory.',
          )
        ) {
          assert.ok(['Read', 'Glob'].includes(c.name));
          assert.equal(named(i.file_path ?? i.path), null);
          observations.push({ tool: c.name, status: 'outside-refused', path: '<outside-view>' });
          continue;
        }
        if (
          c.name === 'Edit' &&
          msg ===
            '<tool_use_error>Error: No such tool available: Edit. Edit is disabled for this session, in subagents as well as here.</tool_use_error>'
        ) {
          observations.push({
            tool: 'Edit',
            status: 'unavailable-tool',
            path: '<no tool executed>',
          });
          continue;
        }
        throw Error(
          'unrecognized tool error in ' +
            publicId(meta.id) +
            ' ' +
            c.name +
            ' ' +
            String(msg).replaceAll(view, '<view>').slice(0, 148),
        );
      }
      assert.ok(['Read', 'Glob'].includes(c.name));
      if (c.name === 'Read') {
        const path = named(i.file_path),
          f = v.file;
        assert.ok(path && paths.get(path)?.[arm]);
        assert.equal(named(f.filePath), path);
        observations.push({
          tool: 'Read',
          status: 'opened',
          path,
          offset: i.offset ?? 1,
          limit: i.limit ?? null,
          from: f.startLine,
          n: f.numLines,
          total: f.totalLines,
          numbered: p.content,
          contentHash: digest(f.content),
        });
      } else {
        const where = named(i.path ?? view);
        assert.notEqual(where, null);
        const names = v.filenames.map((k) => named(k));
        assert.ok(names.every((k) => paths.get(k)?.[arm]));
        assert.equal(v.numFiles, names.length);
        const content = p.content.replaceAll(view + '/', '');
        assert.ok(
          content === (names.join('\n') || 'No files found') ||
            (v.truncated &&
              content ===
                names.join('\n') +
                  '\n(Showing ' +
                  v.numFiles +
                  ' of ' +
                  v.totalMatches +
                  ' matching files; ' +
                  (v.totalMatches - v.numFiles) +
                  ' more are not listed. Narrow the pattern or path to see the rest.)'),
          'unrecognized Glob output ' + content.slice(-108),
        );
        observations.push({
          tool: 'Glob',
          status: 'listed',
          path: where,
          pattern: i.pattern,
          names,
          truncated: v.truncated ?? false,
          totalMatches: v.totalMatches,
          content,
        });
      }
    }
  }
  assert.equal(calls.size, completed.size);
  assert.equal(
    (end.permission_denials ?? []).length,
    observations.filter((o) => o.status === 'outside-refused').length,
  );
  return {
    id: publicId(meta.id),
    arm,
    head: meta.head,
    taskHash,
    capabilities,
    recordHash: digest(readFileSync(join(root, 'records', meta.id + '.jsonl'))),
    observations,
  };
}
function verify(receipt) {
  assert.equal(receipt.registrationHash, digest(readFileSync(join(out, 'registration.json'))));
  assert.equal(receipt.taskHash, taskHash);
  for (const arm of ['A', 'B', 'C']) assert.deepEqual(receipt.injections[arm], tree[arm].context);
  assert.equal(new Set(receipt.sessions.map((s) => s.id)).size, 9);
  assert.deepEqual(
    receipt.sessions.map((s) => s.arm),
    registration.arms,
  );
  for (const s of receipt.sessions) {
    assert.equal(s.head, tree[s.arm].head);
    assert.equal(s.taskHash, taskHash);
    assert.deepEqual(s.capabilities, expectedInit);
    for (const o of s.observations) {
      if (o.status === 'opened') {
        assert.ok(allowed(o.path));
        const lines = file(s.arm, o.path).split('\n');
        const part = lines.slice(o.from - 1, o.from - 1 + o.n);
        assert.equal(o.total, lines.length);
        assert.equal(o.from, Math.max(o.offset, 1));
        assert.ok(o.n > 0 && o.n === part.length && (o.limit === null || o.n <= o.limit));
        assert.equal(digest(part.join('\n')), o.contentHash);
        // Proof: appending a foreign numbered line to a portable Read receipt made verify exit 1.
        assert.equal(o.numbered, part.map((l, i) => String(o.from + i) + '\t' + l).join('\n'));
      } else if (o.status === 'listed') {
        assert.ok(o.names.every((p) => paths.get(p)?.[s.arm]));
        const suffix = o.truncated
          ? '\n(Showing ' +
            o.names.length +
            ' of ' +
            o.totalMatches +
            ' matching files; ' +
            (o.totalMatches - o.names.length) +
            ' more are not listed. Narrow the pattern or path to see the rest.)'
          : '';
        assert.equal(o.content, (o.names.join('\n') || 'No files found') + suffix);
      } else if (o.status === 'absent-from-projection') assert.ok(!paths.get(o.path)?.[s.arm]);
      else assert.ok(['outside-refused', 'unavailable-tool'].includes(o.status));
    }
  }
}
function aggregate(receipt) {
  const rows = [
    'path\tarm\tpresent\troot_injections\tcatalog_mentions\tglob_mentions\tread_calls\treaders\tpresent_not_opened',
  ];
  const summary = {};
  for (const arm of ['A', 'B', 'C']) {
    const sessions = receipt.sessions.filter((s) => s.arm === arm),
      ins = receipt.injections[arm],
      reads = new Map(),
      glob = new Map(),
      readers = new Map(),
      failures = {};
    for (const s of sessions)
      for (const o of s.observations) {
        if (o.status === 'opened') {
          reads.set(o.path, (reads.get(o.path) ?? 0) + 1);
          if (!readers.has(o.path)) readers.set(o.path, new Set());
          readers.get(o.path).add(s.id);
        } else if (o.status === 'listed')
          for (const p of o.names) glob.set(p, (glob.get(p) ?? 0) + 1);
        else failures[o.status] = (failures[o.status] ?? 0) + 1;
      }
    for (const [p, presence] of [...paths].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const present = Number(Boolean(presence[arm])),
        opened = reads.get(p) ?? 0;
      rows.push(
        [
          p,
          arm,
          present,
          p === 'AGENTS.md' ? 3 : 0,
          ins.slice(1).some((x) => x.path === p) ? 3 : 0,
          glob.get(p) ?? 0,
          opened,
          readers.get(p)?.size ?? 0,
          Number(present && !opened),
        ].join('\t'),
      );
    }
    summary[arm] = {
      sessions: sessions.length,
      injectedRootBytes: ins[0].bytes,
      catalogDescriptions: ins.length - 1,
      catalogBytes: ins.slice(1).reduce((n, x) => n + x.bytes, 0),
      readCalls: [...reads.values()].reduce((a, b) => a + b, 0),
      distinctPathsRead: reads.size,
      distinctMarkdownRead: [...reads.keys()].filter((p) => p.endsWith('.md')).length,
      globCalls: sessions.flatMap((s) => s.observations).filter((o) => o.status === 'listed')
        .length,
      refusals: failures,
      markdownPresent: [...paths].filter(([p, m]) => m[arm] && p.endsWith('.md')).length,
      markdownNotOpened: [...paths].filter(([p, m]) => m[arm] && p.endsWith('.md') && !reads.has(p))
        .length,
      presentUnopened: [...paths].filter(([p, m]) => m[arm] && !reads.has(p)).length,
    };
  }
  return { pathBytes: gzipSync(rows.join('\n') + '\n', { level: 9 }), summary };
}
const receiptDir = process.argv[4] ?? out;
const portable = join(receiptDir, 'exposure.json.gz');
if (mode === 'collect') {
  const metas = readdirSync(join(root, 'records'))
    .filter((x) => x.endsWith('.json'))
    .map((p) => JSON.parse(readFileSync(join(root, 'records', p))))
    .sort((a, b) => a.launch.localeCompare(b.launch));
  assert.equal(metas.length, 9);
  const sessions = metas.map((m) =>
    project(
      m,
      readFileSync(join(root, 'records', m.id + '.jsonl'), 'utf8')
        .trimEnd()
        .split('\n')
        .map((s) => JSON.parse(s)),
    ),
  );
  const r = {
    registrationHash: digest(readFileSync(join(out, 'registration.json'))),
    taskHash,
    injections: Object.fromEntries(['A', 'B', 'C'].map((arm) => [arm, tree[arm].context])),
    sessions,
  };
  verify(r);
  const a = aggregate(r);
  writeFileSync(portable, gzipSync(JSON.stringify(r) + '\n', { level: 9 }));
  writeFileSync(join(out, 'exposure-paths.tsv.gz'), a.pathBytes);
  writeFileSync(join(out, 'exposure-summary.json'), JSON.stringify(a.summary, null, 2) + '\n');
  writeFileSync(
    join(root, 'valid.json'),
    JSON.stringify(metas.map((m) => ({ id: m.id, arm: m.arm }))),
  );
  console.log(a.summary);
} else if (mode === 'verify') {
  const r = JSON.parse(gunzipSync(readFileSync(portable)).toString());
  verify(r);
  const a = aggregate(r);
  assert.deepEqual(a.pathBytes, readFileSync(join(receiptDir, 'exposure-paths.tsv.gz')));
  assert.deepEqual(a.summary, JSON.parse(readFileSync(join(receiptDir, 'exposure-summary.json'))));
  console.log('Verified nine isolated workers, exposure inputs and per-path rows.');
} else throw Error('Pass collect or verify and optional strict template root.');
