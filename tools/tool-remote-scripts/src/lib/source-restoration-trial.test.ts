import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

const source = new URL('../..', import.meta.url).pathname;
const selector = 'PUNI_SOURCE_RESTORATION_PROFILE';
const trial = 'source-qualification-trial-v1';

function createEnvironment(selection?: string) {
  const environment: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '0' };
  delete environment['PUNI_SOURCE_RESTORATION_PROFILE'];
  if (selection !== undefined) environment[selector] = selection;
  return environment;
}

for (const selection of [undefined, trial, '', 'unknown', trial + ' '])
  test(`real profile import admits only the closed selector ${JSON.stringify(selection)}`, async () => {
    const program = `
const profile=await import(${JSON.stringify(join(source, 'src/fixtures/participant-restoration-profile.ts'))});
console.log(JSON.stringify({source:profile.readRestorationProfile('ready'),policy:profile.readRestorationProfile('policy-ready'),early:profile.captureRestorationDeadline('ready')}));
`;
    const child = Bun.spawn([process.execPath, '-e', program], {
      cwd: source,
      env: createEnvironment(selection),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(child.signalCode).toBeNull();
    if (selection !== undefined && selection !== trial) {
      expect(exit).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain('source restoration profile selector unknown');
    } else {
      expect(exit).toBe(0);
      expect(stderr).toBe('');
      expect(JSON.parse(stdout)).toEqual({
        source: {
          group: 'source',
          operationMs: selection === trial ? 465000 : 300000,
          modelMs: selection === trial ? 495000 : 300000,
          abortMs: selection === trial ? 505000 : 310000,
          parentMs: selection === trial ? 525000 : 320000,
        },
        policy: {
          group: 'policy',
          operationMs: 465000,
          modelMs: 495000,
          abortMs: 505000,
          parentMs: 525000,
        },
      });
    }
  });

for (const selection of [undefined, trial])
  test(`actual parent pins ${selection ?? 'default'} across peer environment substitution`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'source-trial-parent-'));
    try {
      for (const folder of ['src/lib', 'src/fixtures', 'test'])
        await mkdir(join(directory, folder), { recursive: true });
      for (const name of [
        'src/lib/dependency-source-restoration-parent.ts',
        'src/fixtures/participant-restoration-profile.ts',
        'src/fixtures/participant-source-restoration-cases.ts',
      ])
        await copyFile(join(source, name), join(directory, name));
      const peer = await readFile(
        join(source, 'src/fixtures/product-readiness-byte-transport.ts'),
        'utf8',
      );
      await writeFile(
        join(directory, 'src/fixtures/product-readiness-byte-transport.ts'),
        peer.replace(
          'const identity = await lstat(path, { bigint: true });',
          `const identity = await lstat(path, { bigint: true }); process.env['${selector}']='substituted-after-peer';`,
        ),
      );
      const expected = {
        operationMs: selection === trial ? 465000 : 300000,
        modelMs: selection === trial ? 495000 : 300000,
        abortMs: selection === trial ? 505000 : 310000,
        parentMs: selection === trial ? 525000 : 320000,
      };
      await writeFile(
        join(directory, 'test/dependency-source-restoration-model-child.test.ts'),
        `import {expect,test} from 'bun:test';import {readRestorationProfile} from '../src/fixtures/participant-restoration-profile';test('source restoration retains original gateway authority through ready',()=>{expect(readRestorationProfile('ready')).toEqual({group:'source',...${JSON.stringify(expected)}});expect(process.env['${selector}']).toBe(${selection === undefined ? 'undefined' : JSON.stringify(selection)});});`,
      );
      await writeFile(
        join(directory, 'parent.test.ts'),
        `
import * as testing from 'bun:test';
const actualTest=testing.test;const registrations=[];
const observer=testing.spyOn(testing,'test').mockImplementation((...args)=>{registrations.push(args);});
const {registerRestorationParent,runRestorationParentCase}=await import('./src/lib/dependency-source-restoration-parent');
const {INHERITED_SOURCE_CASES}=await import('./src/fixtures/participant-source-restoration-cases');
registerRestorationParent('source',INHERITED_SOURCE_CASES);observer.mockRestore();
actualTest('pinned original parent',async()=>{
 testing.expect(registrations).toHaveLength(23);testing.expect(registrations.map(args=>args[2])).toEqual(Array(23).fill(${String(expected.parentMs)}));
 const commands=[];const timers=[];const spawn=Bun.spawn;const timeout=AbortSignal.timeout;
 const spawning=testing.spyOn(Bun,'spawn').mockImplementation((...args)=>{commands.push(args);return spawn(...args);});
 const timing=testing.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{timers.push(ms);return timeout(ms);});
 try {await runRestorationParentCase(INHERITED_SOURCE_CASES[0]);} finally {spawning.mockRestore();timing.mockRestore();}
 testing.expect(commands).toHaveLength(1);testing.expect(commands[0][0].at(-1)).toBe('--timeout=${String(expected.modelMs)}');testing.expect(timers).toEqual([${String(expected.abortMs)}]);
});
`,
      );
      const child = Bun.spawn([process.execPath, 'test', 'parent.test.ts'], {
        cwd: directory,
        env: createEnvironment(selection),
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [exit, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(child.signalCode).toBeNull();
      if (exit !== 0) throw Error('actual parent trial failed: ' + stderr);
      expect(stdout).toMatch(/^bun test/);
      expect(stderr).toContain('(pass) pinned original parent');
      expect(stderr).toContain('SOURCE_RESTORATION_INNER_CUSTODY:');
    } finally {
      await rm(directory, { recursive: true });
    }
  });

for (const boundary of ['parent', 'fixture'] as const)
  test(`malformed selector refuses before actual ${boundary} acquisition`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'source-selector-refusal-'));
    try {
      const path = join(directory, 'refusal.test.ts');
      await writeFile(
        path,
        `
import {expect,mock,test} from 'bun:test';
let acquisitions=0;
mock.module(${JSON.stringify(join(source, 'src/fixtures/product-readiness-byte-transport.ts'))},()=>({createReadinessByteTransportFixture:async()=>{acquisitions++;throw Error('unexpected peer');},assertReadinessByteTransportFixture:async()=>{throw Error('unexpected transport admission');}}));
mock.module(${JSON.stringify(join(source, 'src/fixtures/dependency-participant-restoration.ts'))},()=>({participantActivationFixture:async()=>{acquisitions++;throw Error('unexpected fixture');}}));
test('original entry refuses before acquisition',async()=>{
 let refusal;
 try {
 ${boundary === 'parent' ? `const {runRestorationParentCase}=await import(${JSON.stringify(join(source, 'src/lib/dependency-source-restoration-parent.ts'))});await runRestorationParentCase({kind:'ready',name:'source restoration retains original gateway authority through ready'});` : `const {withParticipantSourceRestoration}=await import(${JSON.stringify(join(source, 'src/fixtures/participant-source-restoration.ts'))});await withParticipantSourceRestoration(async()=>{throw Error('unexpected action');});`}
 } catch(cause){refusal=cause;}
 expect(refusal instanceof Error ? refusal.message : null).toBe('source restoration profile selector unknown');expect(acquisitions).toBe(0);
});
`,
      );
      const child = Bun.spawn([process.execPath, 'test', path], {
        cwd: source,
        env: createEnvironment('malformed'),
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [exit, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(child.signalCode).toBeNull();
      if (exit !== 0) throw Error('original admission failed: ' + stderr);
      expect(stdout).toMatch(/^bun test/);
      expect(stderr).toContain('(pass) original entry refuses before acquisition');
    } finally {
      await rm(directory, { recursive: true });
    }
  });
