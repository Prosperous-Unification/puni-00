import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type AnswerInput,
  type Artifact,
  type Decision,
  type DecisionActor,
  decisionAnswer,
  identifier,
  objectId,
  readRequest,
} from './records';

const requests = 'dash/workbench/requests';
const answers = 'dash/workbench/answers';
const maxArtifactBytes = 4 * 1024 * 1024;
const maxRecordBytes = 64 * 1024;

export interface WorkbenchRecordsConfig {
  readonly directory: string;
  readonly branch: string;
}

type AnswerResult =
  { kind: 'accepted'; decision: Decision } | { kind: 'not_found' | 'invalid_body' | 'conflict' };

type ArtifactResult = Pick<Artifact, 'id' | 'title' | 'format'> & { content: string };

export class GitWorkbenchRecords {
  private readonly ref: string;
  private readonly env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );

  constructor(
    private readonly config: WorkbenchRecordsConfig,
    private readonly clock: () => Date,
  ) {
    this.ref = `refs/heads/${config.branch}`;
  }

  async check(): Promise<void> {
    await this.text(['check-ref-format', this.ref]);
    if ((await this.text(['rev-parse', '--is-bare-repository'])).trim() !== 'true')
      throw new Error('Workbench records require a bare Git repository');
    await this.head();
  }

  async list(actor: DecisionActor): Promise<Decision[]> {
    const head = await this.head();
    const entries = await this.text(['ls-tree', '-z', '--name-only', head, `${requests}/`]);
    const decisions: Decision[] = [];
    for (const file of entries.split('\0')) {
      if (!file.startsWith(`${requests}/`) || !file.endsWith('.json')) continue;
      const id = file.slice(requests.length + 1, -5);
      if (!identifier.allows(id)) continue;
      const current = await this.readAt(head, actor, id);
      if (current !== null && current.answer === null) decisions.push(current);
    }
    return decisions;
  }

  async read(actor: DecisionActor, id: string): Promise<Decision | null> {
    return this.readAt(await this.head(), actor, id);
  }

  async readArtifact(
    actor: DecisionActor,
    id: string,
    requestVersion: string,
    artifactId: string,
  ): Promise<ArtifactResult | 'conflict' | null> {
    const head = await this.head();
    const current = await this.readAt(head, actor, id);
    if (current === null) return null;
    if (current.requestVersion !== requestVersion) return 'conflict';
    const selected = current.request.artifacts.find(({ id }) => id === artifactId);
    if (selected === undefined) return null;
    const ancestry = await this.git(['merge-base', '--is-ancestor', selected.commit, head]);
    if (ancestry.exitCode === 1) return null;
    if (ancestry.exitCode !== 0) throw new Error('Cannot verify workbench artifact revision');
    const oid = await this.fileAt(selected.commit, selected.path);
    if (oid === null) return null;
    const content = await this.blob(oid, maxArtifactBytes);
    return { id: selected.id, title: selected.title, format: selected.format, content };
  }

  async answer(actor: DecisionActor, id: string, input: AnswerInput): Promise<AnswerResult> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const head = await this.head();
      const current = await this.readAt(head, actor, id);
      if (current === null) return { kind: 'not_found' };
      if (current.requestVersion !== input.requestVersion) return { kind: 'conflict' };
      if (current.answer !== null) {
        const prior = current.answer;
        return prior.submissionId === input.submissionId &&
          prior.optionId === input.optionId &&
          prior.rationale === input.rationale
          ? { kind: 'accepted', decision: current }
          : { kind: 'conflict' };
      }
      if (
        !current.request.options.some(({ id }) => id === input.optionId) ||
        input.rationale.trim() === ''
      ) {
        return { kind: 'invalid_body' };
      }
      const answer = decisionAnswer.assert({
        ...input,
        version: 1,
        actorId: actor.accountId,
        answeredAt: this.clock().toISOString(),
      });
      if (await this.commitAnswer(head, id, answer))
        return { kind: 'accepted', decision: { ...current, answer } };
    }
    return { kind: 'conflict' };
  }

  private async readAt(head: string, actor: DecisionActor, id: string): Promise<Decision | null> {
    const requestVersion = await this.fileAt(head, `${requests}/${id}.json`);
    if (requestVersion === null) return null;
    const request = readRequest(await this.blob(requestVersion, maxRecordBytes), id);
    if (request.organizationId !== actor.organizationId || request.assigneeId !== actor.accountId)
      return null;
    const answerId = await this.fileAt(head, `${answers}/${id}.json`);
    const answer =
      answerId === null
        ? null
        : decisionAnswer.assert(JSON.parse(await this.blob(answerId, maxRecordBytes)));
    if (
      answer !== null &&
      (answer.requestVersion !== requestVersion ||
        answer.actorId !== request.assigneeId ||
        !request.options.some(({ id }) => id === answer.optionId))
    ) {
      throw new Error('Workbench answer does not match its request');
    }
    return { request, requestVersion, answer };
  }

  private async head(): Promise<string> {
    return objectId.assert(
      (await this.text(['rev-parse', '--verify', `${this.ref}^{commit}`])).trim(),
    );
  }

  private async fileAt(commit: string, path: string): Promise<string | null> {
    const line = await this.text(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', path]);
    const match = /^100(?:644|755) blob ([0-9a-f]+)\t[^\0]+\0$/u.exec(line);
    return match?.[1] === undefined ? null : objectId.assert(match[1]);
  }

  private async blob(oid: string, maximum: number): Promise<string> {
    const size = Number((await this.text(['cat-file', '-s', oid])).trim());
    if (!Number.isSafeInteger(size) || size < 0 || size > maximum)
      throw new Error('Workbench Git blob exceeds its size limit');
    return new TextDecoder('utf-8', { fatal: true }).decode(
      this.checked(await this.git(['cat-file', 'blob', oid])),
    );
  }

  private async commitAnswer(head: string, id: string, answer: typeof decisionAnswer.infer) {
    const folder = await mkdtemp(join(tmpdir(), 'wbs-workbench-'));
    const env = {
      GIT_INDEX_FILE: join(folder, 'index'),
      GIT_AUTHOR_NAME: 'PUNI Workbench',
      GIT_AUTHOR_EMAIL: 'workbench@puni.invalid',
      GIT_COMMITTER_NAME: 'PUNI Workbench',
      GIT_COMMITTER_EMAIL: 'workbench@puni.invalid',
    };
    try {
      const blob = (
        await this.text(
          ['hash-object', '-w', '--stdin'],
          env,
          JSON.stringify(answer, null, 2) + '\n',
        )
      ).trim();
      await this.text(['read-tree', head], env);
      await this.text(
        ['update-index', '--add', '--cacheinfo', `100644,${blob},${answers}/${id}.json`],
        env,
      );
      const tree = (await this.text(['write-tree'], env)).trim();
      const commit = (
        await this.text(
          ['commit-tree', tree, '-p', head, '-m', `Answer workbench decision ${id}`],
          env,
        )
      ).trim();
      const update = await this.git(['update-ref', this.ref, commit, head]);
      if (update.exitCode === 0) return true;
      if ((await this.head()) === head) this.checked(update);
      return false;
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  }

  private async text(args: string[], env?: Record<string, string>, stdin?: string) {
    return new TextDecoder().decode(this.checked(await this.git(args, env, stdin)));
  }

  private checked(result: { exitCode: number; output: ArrayBuffer }): ArrayBuffer {
    if (result.exitCode !== 0) throw new Error('Workbench Git operation failed');
    return result.output;
  }

  private async git(args: string[], env?: Record<string, string>, stdin?: string) {
    const child = Bun.spawn(
      ['git', '--no-replace-objects', `--git-dir=${this.config.directory}`, ...args],
      {
        env: { ...this.env, ...env },
        stdin: stdin === undefined ? 'ignore' : new Blob([stdin]),
        stdout: 'pipe',
        stderr: 'ignore',
      },
    );
    const [exitCode, output] = await Promise.all([
      child.exited,
      new Response(child.stdout).arrayBuffer(),
    ]);
    return { exitCode, output };
  }
}
