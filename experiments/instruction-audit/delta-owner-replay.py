"""Exercise original and revised dependency contracts against isolated source and local fixtures."""
import argparse
from collections import Counter
import csv
import gzip
import json
from pathlib import Path
import os
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
DECODER = '63f2a26b22f9f016f9a79fc39c665f30376ec1cd'
TEST = 'apps/wbs/be-01/src/controller/scim-dependency-client.controller.db.test.ts'
SERVICE = 'libs/wbs/application/core/src/service/scim.feature.ts'
SPEC = 'openspec/changes/cross-project-dependencies/specs/cross-project-dependencies/spec.md'
CSS = 'libs/shared/adapters/ui-core-01/src/vocabulary.css'
BROWSER = 'apps/wbs/fe-01/src/lib/http.ts'

def stage(cwd, rev, paths):
    with tempfile.TemporaryFile() as archive:
        subprocess.run(['git','-C',REPO,'archive',rev,*paths],stdout=archive,check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as tree:
            tree.extractall(cwd,filter='data')
    (cwd/'node_modules').symlink_to(REPO/'node_modules',target_is_directory=True)

def exercise(bun, live):
    with tempfile.TemporaryDirectory(prefix='puni-delta-owner-') as temp:
        temp=Path(temp)
        now, old = temp/'now', temp/'decoder'
        now.mkdir()
        old.mkdir()
        common=['libs','package.json','tsconfig.base.json']
        stage(now,BASE,['apps/wbs','openspec/config.yaml','openspec/schemas','openspec/specs','openspec/changes/cross-project-dependencies/specs',*common])
        stage(old,DECODER,['apps/wbs/fe-01/tsconfig.json','apps/wbs/fe-01/tsconfig.app.json',BROWSER,*common])
        def run(cwd,*args,code=0,contains=()):
            done=subprocess.run([bun,*args],cwd=cwd,text=True,capture_output=True,
                                env={**os.environ,"OPENSPEC_TELEMETRY":"0","NO_COLOR":"1"})
            if done.returncode!=code or not all(s in done.stdout+done.stderr for s in contains):
                raise RuntimeError(f'Unexpected outcome {done.returncode}, {args[:2]}\n{done.stderr[-1500:]}')
            return done.stdout
        run(now,'--version',contains=['1.4.4'])
        cli=str(REPO/'node_modules/@fission-ai/openspec/bin/openspec.js')
        run(now,cli,'--version',contains=['1.14.3'])
        def diagnostics():
            [entry]=json.loads(run(now,cli,'validate','cross-project-dependencies','--json'))['items']
            if not entry['valid'] or any(x['level'] not in {'INFO','WARNING'} for x in entry['issues']):raise ValueError('Unexpected diagnostics')
            return entry['issues']
        original=diagnostics()
        prod=now/SERVICE
        source=prod.read_text()
        block='    const resourceRefusal = request.admitResource();\n    if (resourceRefusal !== null) return resourceRefusal;\n'
        stageQuota='    const admitted = this.deps.admission.admit(token.tokenId);'
        if source.count(block)!=1 or source.count(stageQuota)!=1:raise ValueError('Ambiguous reorder')
        prod.write_text(source.replace(block,'').replace(stageQuota,block+stageQuota))
        run(now,'test','./'+TEST,contains=['1 pass'])
        run(now,'test','./apps/wbs/be-01/src/controller/scim-authentication.controller.db.test.ts',
            '-t','answers the 301st request',contains=['1 pass'])
        subprocess.run(['git','apply','-'],cwd=now,check=True,input=gzip.decompress((HERE/'delta-owner-corrections.patch.gz').read_bytes()))
        run(now,'test','./'+TEST,code=1,contains=['Expected: 429','Received: 409'])
        prod.write_text(source)
        run(now,'test','./'+TEST,contains=['1 pass','329 expect() calls'])
        if live and any((now/p).read_bytes()!=(REPO/p).read_bytes() for p in (TEST,SPEC,CSS)):
            raise ValueError('Unexpected live candidate')
        if diagnostics()!=original:raise ValueError('Delta diagnostics changed')
        probe="""
          import assert from 'node:assert/strict';
          import {listTeams,readPasswordSession} from './libs/wbs/domain/contracts/src/index';
          import {browserClient} from './apps/wbs/fe-01/src/lib/http';
          globalThis.location = {origin:'http://fixture.test'};
          const headers=[];
          globalThis.fetch = async (_url,init) => {
            headers.push(new Headers(init.headers).get('X-WBS-Dependency-Semantics'));
            return Response.json({error:'client_dependency_incompatible',required:'cross-project-dependencies-v1'},{status:409});
          };
          const client=browserClient([listTeams,readPasswordSession]);
          const refusal=await client.getApiTeams({});
          assert.equal(refusal.failure.code,'dependency_incompatible');
          await client.getApiAuthMe({});
          assert.deepEqual(headers, [process.argv[1]==='current'?'cross-project-dependencies-v1':null,null]);
        """
        run(old,'-e',probe,'historic')
        run(now,'-e',probe,'current')
        transport=now/BROWSER
        current=transport.read_text()
        token='      DEPENDENCY_SEMANTICS,'
        if current.count(token)!=1:raise ValueError('Browser opt-in is ambiguous')
        transport.write_text(current.replace(token,'      undefined,'))
        run(now,'-e',probe,'current',code=1,contains=['AssertionError','cross-project-dependencies-v1'])
        transport.write_text(current)
        run(now,'-e',probe,'current')
        # Real push, writer adapter and FIFO. The only substituted dependency is the physical Bun sink.
        accounting="""
          import assert from 'node:assert/strict';
          import { Elysia } from 'elysia';
          import { internalController } from './apps/wbs/gw-01/src/controller/internal.controller';
          import { SocketDelivery } from './apps/wbs/gw-01/src/service/delivery';
          import { GatewayMetrics } from './apps/wbs/gw-01/src/service/gateway-metrics';
          import { SubscriptionMap } from './apps/wbs/gw-01/src/service/subscription-map';
          import { socketWriter } from './apps/wbs/gw-01/src/service/socket-writer';
          import { systemTimers } from './libs/wbs/adapters/runtime-portable/src';
          const topic='project:11111111-1111-4111-8111-111111111111';
          const metrics=new GatewayMetrics(), subs=new SubscriptionMap();
          const app=new Elysia().use(internalController({secret:'test',metrics,subs}));
          const writes=[];
          for(const answer of [-1,0]){
            const sink=socketWriter({send(){writes.push(answer);return answer}},metrics);
            subs.subscribe(topic,new SocketDelivery({admit:async()=>'admitted',write:sink.send,
              signal:new AbortController().signal,timers:systemTimers,capacity:2,deadlineMs:1000,onRetired() {}}));
          }
          const response=await app.handle(new Request('http://localhost/internal/push',{method:'POST',
            headers:{'x-internal-auth':'test','content-type':'application/json'},
            body:JSON.stringify({subscription:topic,seq:10,message:{text:'fixture'}})}));
          assert.equal(response.status,202);
          assert.deepEqual(await response.json(),{delivered_to_sockets:1});
          assert.deepEqual(writes,[-1,0]);
          assert.equal(metrics.counters.messageFanoutTotal,1);
          assert.equal(metrics.counters.backpressuredFramesTotal,1);
          assert.equal(metrics.counters.droppedFramesTotal,1);
        """
        run(now,'-e',accounting)
        controller=now/'apps/wbs/gw-01/src/controller/internal.controller.ts'
        push=controller.read_text()
        accepted="outcome === 'sent' || outcome === 'backpressured'"
        if push.count(accepted)!=1:raise ValueError('Ambiguous push counter fault')
        for corrupt in ["outcome === 'sent'", "outcome !== null"]:
            controller.write_text(push.replace(accepted,corrupt))
            run(now,'-e',accounting,code=1,contains=['AssertionError','delivered_to_sockets'])
        controller.write_text(push)
        run(now,'-e',accounting)
        print(f'SCIM reversed ordering: both former checks pass, revision fails 429/409, restored 329 assertions. '
              f'Browser protected/exempt headers: historic [null,null]; current [v1,null]; omission rejected, restoration passed. '
              f'Push counted one accepted physical result, rejected both under/overcounts, and recovered. OpenSpec accepted both revisions with identical diagnostics {dict(Counter(x["level"] for x in original))}.')

def verify_ranges():
    artifact=json.loads(gzip.decompress((HERE/'delta-owner-assertions.json.gz').read_bytes()))
    marks={tuple(step['range']):step for scenario in artifact['scenarios'] for step in scenario['steps'] if 'status' in step}
    with (HERE/'files.tsv').open() as file:
        [file_id]=[r['file_id'] for r in csv.DictReader(file,delimiter='\t') if r['snapshot']=='baseline' and r['path']==SPEC]
    source=subprocess.check_output(['git','-C',REPO,'show',BASE+':'+SPEC])
    matched={interval:[] for interval in marks}
    by_line={step['line']:interval for interval,step in marks.items()}
    with gzip.open(HERE/'claims.tsv.gz','rt') as claims:
        for row in csv.DictReader(claims,delimiter='\t'):
            if row['file_id']!=file_id: continue
            interval=by_line.get(int(row['start_line']))
            if interval is not None:
                matched[interval].append((int(row['start_byte']),int(row['end_byte']),row['class']))
    classes=Counter()
    for (start,end),spans in matched.items():
        cursor=start
        for first,last,grade in sorted(spans):
            if not cursor<=first<last<=end or source[cursor:first].strip():raise ValueError('Invalid original span')
            cursor=last
            classes[grade]+=1
        if cursor!=end:raise ValueError('Missing original outcome range')
    print(f'{len(matched)} outcome steps cover {sum(classes.values())} original spans in file {file_id}: {dict(classes)}')


if __name__=='__main__':
    command=argparse.ArgumentParser(description=__doc__)
    command.add_argument('--bun',required=True)
    command.add_argument('--check-live',action='store_true')
    args=command.parse_args()
    bun=str(Path(args.bun).resolve())
    subprocess.run([bun,HERE/'delta-owner-assertions.mjs','--verify'],check=True)
    verify_ranges()
    exercise(bun,args.check_live)
