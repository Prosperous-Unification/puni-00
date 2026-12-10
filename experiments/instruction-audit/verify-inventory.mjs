import { allDesignLedgers, designLedgers, includesDesignClaim } from './design-ledgers.mjs';
import process from 'node:process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { deltaCapability } from './delta-path.mjs';
const args = process.argv.slice(2);
if (args.length > 2 || args.some((arg) => arg.startsWith('--')))
  throw Error('Usage: verify-inventory.mjs [inventory-folder] [review-folder]');
const [folder = import.meta.dir, reviewFolder = import.meta.dir] = args;
const rows = readFileSync(folder + '/files.tsv', 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((s) => s.split('\t'));
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const tree = execFileSync('git', ['ls-tree', '-rlz', baseline], { maxBuffer: 8e6 })
  .toString()
  .split('\0')
  .filter(Boolean);
if (rows.some((f) => f[1] !== 'baseline')) throw Error('Inventory contains nonbaseline inputs');
const expected = rows.map((f) => [f[3], f[4], f[5], f[2]].join('\t'));
const actual = tree.map((s) => s.replace(/^(\d+) blob (\w+) +(\d+)\t/, '$1\t$2\t$3\t'));
if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error('Git tree metadata differs');
for (const name of ['exposure-paths.tsv.gz', 'strict-exposure-paths.tsv.gz']) {
  const observed = gunzipSync(readFileSync(reviewFolder + '/' + name))
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
  // Proof: appending an absent local path or changing a path's snapshot failed before claim replay.
  if (
    observed.length !== rows.length ||
    rows.some(
      ([id, snapshot, path, , , , role], index) =>
        !observed[index].startsWith([id, snapshot, path, role, ''].join('\t')),
    )
  )
    throw Error('Exposure ledger differs from the Git baseline: ' + name);
}
function read(file) {
  return execFileSync('git', ['cat-file', 'blob', file[4]], { maxBuffer: 100e6 });
}
const claims = gunzipSync(readFileSync(folder + '/claims.tsv.gz'))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1);
const liveRows = readFileSync(reviewFolder + '/live-contract-claims.tsv', 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.split('\t'));
const liveReviews = new Map(liveRows.map((r) => [[r[0], r[4], r[5]].join(':'), r]));
if (liveReviews.size !== liveRows.length) throw Error('Duplicate live-contract review');
const deltaRows = gunzipSync(readFileSync(reviewFolder + '/delta-contract-claims.tsv.gz'))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.split('\t'));
const deltaReviews = new Map(deltaRows.map((review) => [review[0], review]));
if (deltaReviews.size !== deltaRows.length) throw Error('Duplicate delta-contract review');
function spanReviews(name) {
  const records = gunzipSync(readFileSync(reviewFolder + '/' + name))
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
  const entries = new Map(records.map((row) => [row.slice(0, 3).join(':'), row]));
  if (entries.size !== records.length) throw Error('Duplicate review in ' + name);
  return { entries, count: records.length };
}
const proposals = spanReviews('proposal-claims.tsv.gz');
const liveMechanics = spanReviews('live-contract-additional.tsv.gz');
const deltaCandidates = spanReviews('delta-additional.tsv.gz');
const baselineByPath = new Map(rows.filter((f) => f[1] === 'baseline').map((f) => [f[2], f]));
function reviewTable(name) {
  const raw = readFileSync(reviewFolder + '/' + name);
  return (name.endsWith('.gz') ? gunzipSync(raw) : raw)
    .toString()
    .replace(/\n$/, '')
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
}
// Proof: the last-reading lookup hid five architecture decisions behind overlapping evidence.
const aliasLedger = 'frontend-alias-claims.tsv';
const aliasRows = reviewTable(aliasLedger);
const auditPath = rows[Number(aliasRows[0][0]) - 1][2];
const inspected = execFileSync(
  process.execPath,
  [import.meta.dir + '/inspect-claims.mjs', auditPath],
  {
    encoding: 'utf8',
  },
)
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line));
const displayed = new Map(
  inspected.map((entry) => [entry.bytes.join(':'), entry.supplementalReadings]),
);
for (const [fileId, low, high, , , status, owner, rationale, classification] of aliasRows) {
  if (
    rows[Number(fileId) - 1][2] !== auditPath ||
    !displayed
      .get(low + ':' + high)
      ?.some(
        (reading) =>
          reading.ledger === aliasLedger &&
          reading.owner === owner &&
          reading.status === status &&
          reading.rationale === rationale &&
          reading.classification === classification,
      )
  )
    throw Error('Missing architecture reading at ' + low + ':' + high);
}
const designReviews = new Map();
for (const ledger of allDesignLedgers) {
  for (const row of reviewTable(ledger)) {
    const [id, start, end] = row;
    const owner = rows[Number(id) - 1];
    const key = [id, start, end].join(':');
    if (
      owner?.[1] !== 'baseline' ||
      !designLedgers.get(owner[2])?.includes(ledger) ||
      designReviews.has(key)
    )
      throw Error('Unexpected design review: ' + key);
    designReviews.set(key, row);
  }
}
const designCount = designReviews.size;
const decisionFiles = reviewTable('decision-records.tsv');
const decisionParagraphs = reviewTable('decision-paragraphs.tsv');
const decisionClaims = reviewTable('decision-claims.tsv');
let reviewedDecisionClaims = 0;
const decisions = rows.filter((f) => f[1] === 'baseline' && f[6] === 'decision-record');
if (decisions.length !== decisionFiles.length) throw Error('Decision record coverage differs');
let paragraphCount = 0;
for (const [i, f] of decisions.entries()) {
  const [id, path, size, spanCount, state, count, qualification, inspected, references] =
    decisionFiles[i];
  if (
    id !== f[0] ||
    path !== f[2] ||
    size !== f[5] ||
    spanCount !== f[8] ||
    !['proposed', 'accepted', 'superseded', 'recorded-without-status'].includes(state) ||
    !qualification
  )
    throw Error('Invalid decision record: ' + f[2]);
  for (const locator of inspected.split(' | ').filter((value) => value !== '-')) {
    const [ownerPath, ownerLine] = locator.split(':');
    const owner = baselineByPath.get(ownerPath);
    if (!owner || !read(owner).toString().split('\n')[Number(ownerLine) - 1]?.trim())
      throw Error('Invalid decision record owner: ' + locator);
  }
  for (const ref of references.split(' | ').filter((value) => value !== '-'))
    if (!baselineByPath.has(ref)) throw Error('Missing decision reference: ' + ref);
  const bytes = read(f);
  let position = 0,
    line = 1;
  for (let n = 0; n < Number(count); n++) {
    const [ownerId, from, to, low, high, labels] = decisionParagraphs[paragraphCount++];
    const gap = bytes.subarray(position, +from).toString();
    const body = bytes.subarray(+from, +to).toString();
    line += gap.split('\n').length - 1;
    if (
      id !== ownerId ||
      +from < position ||
      +to <= +from ||
      +to > bytes.length ||
      gap.trim() ||
      !body.trim() ||
      line !== +low ||
      line + body.split('\n').length - 1 !== +high ||
      !/^[RHJMUPX]+$/.test(labels) ||
      new Set(labels).size !== labels.length
    )
      throw Error('Invalid decision paragraph: ' + id + ':' + from);
    line = +high;
    position = +to;
  }
  if (bytes.subarray(position).toString().trim())
    throw Error('Unreviewed decision content: ' + path);
}
if (paragraphCount !== decisionParagraphs.length) throw Error('Unmatched decision paragraphs');
let cursor = 0,
  matches = 0,
  documents = 0;
const blocks = new Map();
for (const f of rows) {
  const [id, , , , , size, role, , spans] = f;
  const capability = f[1] === 'baseline' && deltaCapability(f[2]);
  if (role === 'other' || role === 'log' || role === 'alias') {
    if (+spans !== 0) throw Error(f[2] + ' unexpected claims');
    continue;
  }
  if (+spans > 0) documents++;
  const buf = read(f);
  if (+size !== buf.length) throw Error(f[2] + ' length');
  let position = 0,
    line = 1;
  for (let n = 0; n < Number(spans); n++) {
    const [fileId, l0, l1, start, end, code, , owner] = claims[cursor++].split('\t');
    if (fileId !== id || +start < position || +end <= +start || +end > buf.length)
      throw Error(f[2] + ' span order ' + start);
    const gap = buf.subarray(position, Number(start)).toString();
    // Proof: dropping the first AGENTS.md row and adjusting its count exposes uncovered heading bytes.
    if (gap.trim()) throw Error(f[2] + ' uncovered content ' + position + ' ' + start);
    line += gap.split('\n').length - 1;
    const body = buf.subarray(+start, +end).toString();
    const reviewedArtifact =
      f[1] !== 'baseline'
        ? undefined
        : /^openspec\/changes\/(?!archive\/)[^/]+\/[^/]*(?:proposal|intent)[^/]*\.md$/i.test(f[2])
          ? proposals
          : code === 'M' && /^openspec\/specs\/[^/]+\/spec\.md$/.test(f[2])
            ? liveMechanics
            : capability && (code === 'M' || code === 'J')
              ? deltaCandidates
              : undefined;
    if (reviewedArtifact) {
      const key = [id, start, end].join(':');
      const review = reviewedArtifact.entries.get(key);
      if (
        !review ||
        review.length !== (reviewedArtifact === deltaCandidates ? 10 : 9) ||
        (reviewedArtifact === deltaCandidates &&
          !'qualified proposed-oracle indexed'.split(' ').includes(review[9])) ||
        review[3] !== l0 ||
        review[4] !== l1 ||
        !['R', 'M', 'J', 'X', 'U', 'H'].includes(review[5]) ||
        !review[6] ||
        !review[8]
      )
        throw Error('Missing or invalid artifact review: ' + key);
      for (const locator of review[7].split(';').filter((value) => value && value !== '-')) {
        const [ownerPath, ownerLine] = locator.split(':');
        const ref = baselineByPath.get(ownerPath);
        if (!ref || !/^[0-9]+$/.test(ownerLine)) throw Error('Unknown artifact owner: ' + locator);
        if (!blocks.has(ref[0])) blocks.set(ref[0], read(ref).toString().split('\n'));
        if (!blocks.get(ref[0])[Number(ownerLine) - 1]?.trim())
          throw Error('Empty artifact owner: ' + locator);
      }
      reviewedArtifact.entries.delete(key);
    }
    if (code === 'U' && f[1] === 'baseline' && role === 'decision-record') {
      const review = decisionClaims[reviewedDecisionClaims++];
      if (
        !review ||
        review.slice(0, 6).join(':') !== [id, start, end, l0, l1, code].join(':') ||
        !/^[RHJMUPX]+$/.test(review[6]) ||
        new Set(review[6]).size !== review[6].length ||
        !['single-purpose-paragraph', 'individual-reading'].includes(review[7])
      )
        throw Error('Missing or invalid decision claim: ' + id + ':' + start);
      if (review[6] === 'R') {
        const [ownerPath, ownerLine] = review[8].split(':');
        const owner = baselineByPath.get(ownerPath);
        if (!owner || !read(owner).toString().split('\n')[Number(ownerLine) - 1]?.trim())
          throw Error('Missing source for a restated decision claim: ' + review[8]);
      }
    }
    if (f[1] === 'baseline' && includesDesignClaim(f[2], Number(start), Number(end))) {
      const key = [id, start, end].join(':');
      const review = designReviews.get(key);
      if (
        !review ||
        review.length !== 9 ||
        review[3] !== l0 ||
        review[4] !== l1 ||
        !['R', 'M', 'J', 'X', 'U', 'H'].includes(review[5]) ||
        !review[6] ||
        !review[8]
      )
        throw Error('Missing or invalid design review: ' + key);
      for (const locator of review[7].split(';')) {
        const [, ownerPath, number] = /^(.+):(\d+)$/.exec(locator) ?? [];
        const owner = baselineByPath.get(ownerPath);
        if (!owner) throw Error('Unknown design evidence owner: ' + locator);
        if (!blocks.has(owner[0])) blocks.set(owner[0], read(owner).toString().split('\n'));
        if (!blocks.get(owner[0])[Number(number) - 1]?.trim())
          throw Error('Missing design evidence line: ' + locator);
      }
      designReviews.delete(key);
    }
    if (code === 'U' && capability) {
      const key = id + ':' + start + '-' + end;
      const review = deltaReviews.get(key);
      // Proof: deleting the first delta review in a scratch copy failed on its original byte range.
      if (!review) throw Error('Missing delta-contract review: ' + key);
      const [
        ,
        lines,
        requirement,
        scenario,
        classification,
        status,
        locator,
        equalLiveSpan,
        reason,
      ] = review;
      if (
        lines !== l0 + '-' + l1 ||
        !['R', 'M', 'J', 'X', 'U'].includes(classification) ||
        !status ||
        !reason ||
        (classification === 'R' && !locator)
      )
        throw Error('Invalid delta-contract review: ' + key);
      if (!blocks.has(id)) blocks.set(id, buf.toString().split('\n'));
      const doc = blocks.get(id);
      for (const [anchor, pattern] of [
        [requirement, /^###\s+/],
        [scenario, /^####\s+/],
      ]) {
        if (anchor && (+anchor > +l0 || !pattern.test(doc[+anchor - 1])))
          throw Error('Invalid delta context: ' + key);
      }
      if (locator) {
        const [ownerPath, ownerLine] = locator.split(':');
        const owner = baselineByPath.get(ownerPath);
        if (!owner) throw Error('Missing delta owner: ' + locator);
        if (ownerLine) {
          if (!blocks.has(owner[0])) blocks.set(owner[0], read(owner).toString().split('\n'));
          if (!blocks.get(owner[0])[+ownerLine - 1]?.trim())
            throw Error('Missing delta owner line: ' + locator);
        }
      }
      if (equalLiveSpan) {
        const [liveId, from, to] = equalLiveSpan.split(/[:-]/);
        const live = rows[+liveId - 1];
        if (
          live[2] !== 'openspec/specs/' + capability + '/spec.md' ||
          !read(live).subarray(+from, +to).equals(buf.subarray(+start, +end))
        )
          throw Error('Unequal live/delta span: ' + key);
      }
      deltaReviews.delete(key);
    }
    if (code === 'U' && f[1] === 'baseline' && /^openspec\/specs\/[^/]+\/spec\.md$/.test(f[2])) {
      const key = [id, start, end].join(':');
      const review = liveReviews.get(key);
      if (!review) throw Error('Missing live-contract review: ' + key);
      const [, path, first, last, , , prior, classification, status, owners, claim, reason] =
        review;
      if (
        path !== f[2] ||
        first !== l0 ||
        last !== l1 ||
        prior !== code ||
        !['R', 'M', 'J', 'X'].includes(classification) ||
        !status ||
        !reason ||
        body.trim().replace(/\s+/g, ' ') !== claim
      )
        throw Error('Invalid live-contract review: ' + key);
      for (const locator of owners.split(' | ')) {
        const [ownerPath, ownerLine] = locator.split(':');
        const owner = baselineByPath.get(ownerPath);
        if (!owner || !/^\d+$/.test(ownerLine))
          throw Error('Invalid live-contract owner: ' + locator);
        if (!blocks.has(owner[0])) blocks.set(owner[0], read(owner).toString().split('\n'));
        if (!blocks.get(owner[0])[Number(ownerLine) - 1]?.trim())
          throw Error('Empty live-contract owner: ' + locator);
      }
      liveReviews.delete(key);
    }
    if (+l0 !== line || +l1 !== line + body.replace(/\n$/, '').split('\n').length - 1)
      throw Error(
        f[2] + ' invalid line range ' + JSON.stringify([line, l0, l1, body.slice(0, 120)]),
      );
    if (code === 'R') {
      const [ownerId, ownerLine] = owner.split(':');
      if (!blocks.has(ownerId))
        blocks.set(
          ownerId,
          read(rows[ownerId - 1])
            .toString()
            .split('\n'),
        );
      if (blocks.get(ownerId)[ownerLine - 1].trim() !== body.trim())
        throw Error(f[2] + ' source mismatch ' + owner);
      matches++;
    }
    line += body.split('\n').length - 1;
    position = +end;
  }
  if (buf.subarray(position).toString().trim()) throw Error(f[2] + ' uncovered suffix');
}
if (proposals.entries.size || liveMechanics.entries.size || deltaCandidates.entries.size)
  throw Error('Unmatched artifact reviews');
if (designReviews.size) throw Error('Unmatched design reviews');
if (cursor !== claims.length) throw Error('Unconsumed claims');
if (deltaReviews.size) throw Error('Unmatched delta-contract reviews');
if (liveReviews.size) throw Error('Unmatched live-contract reviews');
if (reviewedDecisionClaims !== decisionClaims.length) throw Error('Unmatched decision claims');
console.log(
  JSON.stringify({
    gitPaths: tree.length,
    documents,
    spans: cursor,
    scope: 'Git baseline',
    exactSourceMatches: matches,
    designReviews: designCount,
    proposalReviews: proposals.count,
    liveMechanicalReviews: liveMechanics.count,
    deltaCandidateReviews: deltaCandidates.count,
    liveContractReviews: liveRows.length,
    deltaContractReviews: deltaRows.length,
    decisionRecords: decisions.length,
    decisionParagraphs: paragraphCount,
    decisionClaims: reviewedDecisionClaims,
    allNonWhitespaceCovered: true,
  }),
);
