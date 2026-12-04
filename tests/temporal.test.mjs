import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fork, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client,Connection } from '@temporalio/client';
import { Gateway,desktopProvider,resourceReference } from '../fixtures/gateway.mjs';
import { qualifiedClock } from '../fixtures/clock.ts';
import { performance } from 'node:perf_hooks';
import { openLedger } from '../fixtures/ledger.mjs';

const owner=process.env.TG_OWNER;
const writerDir=process.env.TG_WRITER_DIR,readerDir=process.env.TG_READER_DIR,workerDir=process.env.TG_WORKER_DIR;
if(owner!=='temporal-gateway-test'||!writerDir||!readerDir||!workerDir)throw Error('Provision dedicated temporal-gateway-test Reader, Writer and Worker credentials; no shared namespace');
const config=(directory,role)=>({owner,directory,role,timeoutMs:10000,clock:qualifiedClock});
async function requiredInstant(){
  const instant=await qualifiedClock.now();
  assert(instant,'Current infrastructure UTC qualification required by Clock; check infrastructure UTC status');
  return instant;
}
await requiredInstant();
const key='tg-'+randomUUID();
const queue=key;
const scope=resource=>({owner:'acceptance',tenant:'fixture',resource:key+'-'+resource});
const ctx=(resource,op,revision=1)=>({scope:scope(resource),revision,operationId:key+'-'+op,correlation:key});
const start={kind:'start',handler:'acceptanceWorkflow',queue,payloadRef:'fixture-ref',timeoutMs:180000};
const deadline=async(fn,label,ms=45000)=>{
  const end=performance.now()+ms;
  while(performance.now()<end){if(await fn())return;await sleep(250);}
  throw Error('Timed out: '+label);
};
async function bounded(promise,ms,label){
  let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out: '+label)),ms);})]);}
  finally{clearTimeout(timer);}
}
function launch(mode='normal'){
  const child=fork(fileURLToPath(new URL('../fixtures/worker.mjs',import.meta.url)),[queue,mode],{stdio:['ignore','inherit','inherit','ipc']});
  const exited=once(child,'exit');void exited.catch(()=>{});
  const ready=bounded(Promise.race([once(child,'message').then(([m])=>assert.equal(m.state,'polling')),exited.then(()=>{throw Error('Worker exited before polling');})]),45000,'worker polling');
  void ready.catch(()=>{});
  return {child,exited,ready};
}
async function stop(w,crash=false){
  if(!w||w.child.exitCode!==null||w.child.signalCode!==null)return;
  if(crash)assert(w.child.kill('SIGKILL'));else w.child.send('stop');
  const [code]=await bounded(w.exited,20000,'worker exit');
  if(crash)assert.notEqual(code,0);else assert.equal(code,0);
}
// Independent read-only provider probe. Used only to prove checkpoint and
// completion, never to dispatch or replace Gateway commands.
async function probe(fn,directory=readerDir){
  const read=n=>readFile(join(directory,n));
  const [ca,crt,key,token]=await Promise.all([read('ca.crt'),read('client.crt'),read('client.key'),read('token.jwt')]);
  const c=Connection.lazy({address:'127.0.0.1:7233',tls:{serverRootCACertificate:ca,serverNameOverride:'temporal',clientCertPair:{crt,key}},metadata:{authorization:'Bearer '+token.toString().trim()},connectTimeout:10000});
  try{return await c.withDeadline(Date.parse(await requiredInstant())+10000,()=>fn(new Client({connection:c,namespace:'nl-'+owner})));}finally{await c.close();}
}
test('secured Temporal: dispatch, persisted workflow checkpoint, worker crash/restart, signal, cancellation, schedule and lost acknowledgement', {timeout:240000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-acceptance-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const provider=desktopProvider(config(writerDir,'Writer'));
  const ports={ledger,authorise:async c=>c.scope.tenant==='fixture',now:qualifiedClock.now};
  const gateway=new Gateway(provider,ports,{acceptanceWorkflow:[queue]},['finish']);
  const reader=desktopProvider(config(readerDir,'Reader'));
  const readGateway=new Gateway(reader,ports,{acceptanceWorkflow:[queue]},['finish']);
  let first,second, scheduleCreated=false, uncertain, cancellable, main;
  try{
    assert.equal((await gateway.readiness()).state,'ready');
    assert.equal((await readGateway.readiness()).state,'ready');
    const mismatch=desktopProvider(config(readerDir,'Writer'));
    try{assert.equal((await new Gateway(mismatch,ports,{},[]).readiness()).state,'degraded');}finally{await mismatch.close();}
    first=launch();await first.ready;
    const c=ctx('main','start');
    main=await gateway.execute(c,start);
    assert.equal(main.disposition,'accepted');assert(main.runId);
    assert.deepEqual(await gateway.execute(c,start),main);
    await deadline(async()=>probe(async client=>{
      const h=await client.workflow.getHandle(main.reference,main.runId).fetchHistory();
      return h.events?.some(e=>e.workflowTaskCompletedEventAttributes);
    }),'durable workflow task checkpoint');
    await stop(first,true);
    second=launch();await second.ready;
    assert.equal((await gateway.execute(ctx('main','finish'),{kind:'signal',signal:'finish',runId:main.runId,payloadRef:'fixture-ref'})).disposition,'accepted');
    await deadline(async()=> (await readGateway.reconcile(c,'execution',main.runId)).status==='COMPLETED','recovered technical completion');
    assert.equal(await probe(client=>client.workflow.getHandle(main.reference,main.runId).result()),'matched');
    const cancelContext=ctx('cancel','cancel-start');
    cancellable=await gateway.execute(cancelContext,start);
    assert.equal(cancellable.disposition,'accepted');assert(cancellable.runId);
    assert.equal((await gateway.execute(ctx('cancel','cancel'),{kind:'cancel',runId:cancellable.runId})).disposition,'accepted');
    await deadline(async()=> (await readGateway.reconcile(cancelContext,'execution',cancellable.runId)).status==='CANCELLED','observed cancellation');
    const schedule={kind:'schedule-create',handler:start.handler,queue,payloadRef:start.payloadRef,timeoutMs:30000,intervalMs:86400000,catchupMs:10000};
    const sc=ctx('schedule','create');
    const created=await gateway.execute(sc,schedule);scheduleCreated=created.disposition!=='rejected';
    assert.equal(created.disposition,'accepted');
    assert.equal((await readGateway.reconcile(sc,'schedule')).status,'paused');
    assert.equal((await gateway.execute(ctx('schedule','update',2),{...schedule,kind:'schedule-update',intervalMs:172800000})).disposition,'accepted');
    assert.equal((await gateway.execute(ctx('schedule','resume',2),{kind:'schedule-resume'})).disposition,'accepted');
    assert.equal((await readGateway.reconcile(sc,'schedule')).status,'active');
    assert.equal((await gateway.execute(ctx('schedule','pause',2),{kind:'schedule-pause'})).disposition,'accepted');
    assert.equal((await gateway.execute(ctx('schedule','delete',2),{kind:'schedule-delete'})).disposition,'accepted');
    assert.equal((await readGateway.reconcile(sc,'schedule')).state,'absent');scheduleCreated=false;
    // Inject a lost acknowledgement AFTER a genuine provider acceptance.
    let calls=0;
    const lost=new Gateway({...provider,async execute(ref,op){calls++;uncertain=await provider.execute(ref,op);throw Error('simulated lost acknowledgement');}},ports,{acceptanceWorkflow:[queue]},['finish']);
    const uc=ctx('unknown','unknown');
    assert.equal((await lost.execute(uc,start)).disposition,'unknown');
    assert.equal((await lost.execute(uc,start)).disposition,'unknown');
    assert.equal(calls,1);
    assert.equal((await readGateway.reconcile(uc,'execution',uncertain.runId)).state,'observed');
    assert.equal((await gateway.execute({...ctx('denied','denied'),scope:{...scope('denied'),tenant:'other'}},start)).code,'forbidden');
    await stop(second);
  }finally{
    // Fixture cleanup only, via the public provider adapter. No domain data.
    for(const [resource,receipt] of [['main',main],['cancel',cancellable],['unknown',uncertain]]){
      if(receipt?.runId)await provider.execute(resourceReference(scope(resource),'execution'),{kind:'cancel',runId:receipt.runId}).catch(()=>{});
    }
    if(scheduleCreated)await provider.execute(resourceReference(scope('schedule'),'schedule'),{kind:'schedule-delete'}).catch(()=>{});
    for(const w of [first,second])if(w&&w.child.exitCode===null&&w.child.signalCode===null){w.child.kill('SIGKILL');await bounded(w.exited,10000,'cleanup').catch(()=>{});}
    await gateway.close();await readGateway.close();ledger.close();await rm(dir,{recursive:true,force:true});
  }
});

test('secured Temporal: active activity heartbeat survives forced worker termination and recovers on attempt two',{timeout:180000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-heartbeat-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const provider=desktopProvider(config(writerDir,'Writer'));
  const gateway=new Gateway(provider,{ledger,authorise:async c=>c.scope.tenant==='fixture',now:qualifiedClock.now},{heartbeatWorkflow:[queue]},[]);
  const context=ctx('heartbeat','heartbeat-start');
  let first,replacement,receipt;
  try{
    first=launch('first');await first.ready;
    receipt=await gateway.execute(context,{...start,handler:'heartbeatWorkflow',payloadRef:'checkpoint-ref'});
    assert.equal(receipt.disposition,'accepted');assert(receipt.runId);
    await deadline(async()=>probe(async client=>{
      const d=await client.workflowService.describeWorkflowExecution({namespace:'nl-'+owner,execution:{workflowId:receipt.reference,runId:receipt.runId}});
      const activity=d.pendingActivities?.find(a=>a.attempt===1);
      const payload=activity?.heartbeatDetails?.payloads?.[0];
      return !!payload?.data && JSON.parse(Buffer.from(payload.data).toString('utf8'))==='checkpoint-ref';
    }),'provider-persisted attempt-one heartbeat');
    assert.equal(first.child.exitCode,null);
    await stop(first,true);
    replacement=launch('replacement');await replacement.ready;
    await deadline(async()=> (await gateway.reconcile(context,'execution',receipt.runId)).status==='COMPLETED','recovered activity completion',90000);
    const observed=await probe(async client=>{
      const handle=client.workflow.getHandle(receipt.reference,receipt.runId);
      return {result:await handle.result(),history:await handle.fetchHistory()};
    });
    assert.equal(observed.result,'recovered:checkpoint-ref');
    assert.equal(observed.history.events?.filter(e=>e.activityTaskCompletedEventAttributes).length,1);
    await stop(replacement);
  }finally{
    if(receipt?.runId)await provider.execute(receipt.reference,{kind:'cancel',runId:receipt.runId}).catch(()=>{});
    for(const w of [first,replacement])if(w&&w.child.exitCode===null&&w.child.signalCode===null){w.child.kill('SIGKILL');await bounded(w.exited,10000,'cleanup').catch(()=>{});}
    await gateway.close();ledger.close();await rm(dir,{recursive:true,force:true});
  }
});

test('secured Temporal provider enforces Reader write denial and cross-namespace isolation',{timeout:60000},async()=>{
  const reference=resourceReference(scope('security-denial'),'execution');
  const provider=desktopProvider(config(writerDir,'Writer'));
  function permissionDenied(error){
    const visited=new Set();
    for(let e=error;e&&typeof e==='object'&&!visited.has(e);e=e.cause){
      visited.add(e);
      if(e.code===7)return true;
    }
    return false;
  }
  try{
    await probe(async client=>{
      await client.workflowService.describeNamespace({namespace:'nl-'+owner});
      await assert.rejects(
        ()=>client.workflow.start('acceptanceWorkflow',{workflowId:reference,taskQueue:queue,args:['security-fixture'],workflowExecutionTimeout:30000}),
        permissionDenied,'Reader must receive explicit provider PERMISSION_DENIED');
      await assert.rejects(
        ()=>client.workflowService.describeWorkflowExecution({namespace:'default',execution:{workflowId:reference}}),
        permissionDenied,'Cross-namespace access must receive explicit provider PERMISSION_DENIED');
    });
    assert.equal(await provider.observe(reference,'execution'),null,'Denied write must not create execution');
  }finally{
    // If the negative check unexpectedly created a fixture, cancel only that fixture.
    try {
      const observation=await provider.observe(reference,'execution');
      if(observation?.runId&&observation.status==='RUNNING')await provider.execute(reference,{kind:'cancel',runId:observation.runId});
    }finally{await provider.close();}
  }
});

test('secured Temporal: provider outage and restart preserve the original execution',{
  timeout:240000,skip:process.env.TG_ACCEPT_TEMPORAL_RESTART!=='yes'?'Explicit local restart approval required':false
},async()=>{
  const run=promisify(execFile);
  const docker=async(...args)=>(await run('docker',args,{timeout:60000,windowsHide:true})).stdout.trim();
  assert(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT,'Explicit Docker host/context override not permitted');
  assert.equal(await docker('context','show'),'desktop-linux');
  assert.match(await docker('info','--format','{{.OperatingSystem}}'),/Docker Desktop/);
  const ids=(await docker('ps','-q','--filter','label=com.docker.compose.project=nuxt-layers-development','--filter','label=com.docker.compose.service=temporal')).split(/\s+/).filter(Boolean);
  assert.equal(ids.length,1,'Exactly one running development Temporal service required');
  const container=ids[0];
  assert.match(container,/^[a-f0-9]{12,64}$/);
  const dir=await mkdtemp(join(tmpdir(),'tg-restart-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const provider=desktopProvider(config(writerDir,'Writer'));
  const gateway=new Gateway(provider,{ledger,authorise:async c=>c.scope.tenant==='fixture',now:qualifiedClock.now},{acceptanceWorkflow:[queue]},['finish']);
  const context=ctx('restart','restart-start');
  let receipt,worker,restoreRequired=false;
  try{
    assert.equal((await gateway.readiness()).state,'ready');
    worker=launch();await worker.ready;
    receipt=await gateway.execute(context,{...start,timeoutMs:300000});
    assert.equal(receipt.disposition,'accepted');assert(receipt.runId);
    await deadline(async()=>probe(async client=>{
      const history=await client.workflow.getHandle(receipt.reference,receipt.runId).fetchHistory();
      return history.events?.some(e=>e.workflowTaskCompletedEventAttributes);
    }),'persisted pre-outage workflow checkpoint');
    await stop(worker);
    restoreRequired=true;
    await docker('stop','--time','10',container);
    assert.equal(await docker('inspect','--format','{{.State.Running}}',container),'false');
    assert.equal((await gateway.readiness()).state,'degraded');
    assert.equal((await gateway.reconcile(context,'execution',receipt.runId)).state,'unknown');
    await docker('start',container);
    restoreRequired=false;
    await deadline(async()=> (await gateway.readiness()).state==='ready','authenticated provider recovery',90000);
    const observation=await gateway.reconcile(context,'execution',receipt.runId);
    assert.equal(observation.state,'observed');assert.equal(observation.runId,receipt.runId);assert.equal(observation.status,'RUNNING');
    worker=launch();await worker.ready;
    assert.equal((await gateway.execute(ctx('restart','restart-finish'),{kind:'signal',signal:'finish',runId:receipt.runId,payloadRef:'fixture-ref'})).disposition,'accepted');
    await deadline(async()=> (await gateway.reconcile(context,'execution',receipt.runId)).status==='COMPLETED','same execution completed after provider restart');
    assert.equal(await probe(client=>client.workflow.getHandle(receipt.reference,receipt.runId).result()),'matched');
    await stop(worker);
  }finally{
    try{
      if(restoreRequired)await docker('start',container);
      if(receipt?.runId)await provider.execute(receipt.reference,{kind:'cancel',runId:receipt.runId}).catch(()=>{});
    }finally{
      if(worker&&worker.child.exitCode===null&&worker.child.signalCode===null){worker.child.kill('SIGKILL');await bounded(worker.exited,10000,'cleanup').catch(()=>{});}
      await gateway.close();ledger.close();await rm(dir,{recursive:true,force:true});
    }
  }
});

test('secured Temporal: schedule timing and overlap, read-only queue and bounded inventory projections',{timeout:120000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-operations-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const provider=desktopProvider(config(writerDir,'Writer'));
  const reader=desktopProvider(config(readerDir,'Reader'));
  const gateway=new Gateway(provider,{ledger,authorise:async c=>c.scope.tenant==='fixture',now:qualifiedClock.now},{acceptanceWorkflow:[queue]},['finish']);
  const ec=ctx('operations','operations-start'),sc=ctx('operations-schedule','operations-schedule-create');
  const schedule={kind:'schedule-create',handler:start.handler,queue,payloadRef:'fixture-ref',timeoutMs:30000,intervalMs:60000,catchupMs:10000,offsetMs:10000,startAt:'2040-01-01T00:00:00.000Z',endAt:'2040-01-02T00:00:00.000Z',overlap:'BUFFER_ONE'};
  let worker,execution,scheduleReceipt;
  try{
    worker=launch();await worker.ready;
    await deadline(async()=>{
      const q=await reader.inspectQueue(queue);
      return q.state==='observed' && q.workflowPollers>0 && q.activityPollers>0;
    },'provider-observed workflow and activity pollers');
    assert.equal((await provider.inspectQueue(queue)).state,'unknown');
    assert.equal((await provider.inventory()).state,'unknown');
    execution=await gateway.execute(ec,start);assert.equal(execution.disposition,'accepted');
    scheduleReceipt=await gateway.execute(sc,schedule);assert.equal(scheduleReceipt.disposition,'accepted');
    const description=await probe(client=>client.schedule.getHandle(scheduleReceipt.reference).describe());
    assert.equal(description.state.paused,true);
    assert.equal(description.spec.intervals[0].every,60000);
    assert.equal(description.spec.intervals[0].offset,10000);
    assert.equal(description.spec.startAt.toISOString(),schedule.startAt);
    assert.equal(description.spec.endAt.toISOString(),schedule.endAt);
    assert.equal(description.policies.overlap,'BUFFER_ONE');
    assert.equal(description.policies.catchupWindow,10000);
    const updated=await gateway.execute(ctx('operations-schedule','operations-schedule-update',2),{...schedule,kind:'schedule-update',offsetMs:20000,overlap:'SKIP'});
    assert.equal(updated.disposition,'accepted');
    const updatedDescription=await probe(client=>client.schedule.getHandle(scheduleReceipt.reference).describe());
    assert.equal(updatedDescription.spec.intervals[0].offset,20000);
    assert.equal(updatedDescription.policies.overlap,'SKIP');
    assert.equal(updatedDescription.state.paused,true);
    await deadline(async()=>{
      const view=await reader.inventory();
      if(view.state!=='observed')return false;
      assert.equal(view.coverage,'first-page-only');
      assert(view.executions.length<=50&&view.schedules.length<=50);
      assert(!JSON.stringify(view).includes('fixture-ref'));
      return view.executions.some(e=>e.reference===execution.reference&&e.status==='RUNNING')&&view.schedules.some(s=>s.reference===scheduleReceipt.reference&&s.status==='paused');
    },'redacted provider inventory');
    assert.equal((await gateway.execute(ctx('operations','operations-finish'),{kind:'signal',signal:'finish',runId:execution.runId,payloadRef:'fixture-ref'})).disposition,'accepted');
    await deadline(async()=> (await gateway.reconcile(ec,'execution',execution.runId)).status==='COMPLETED','fixture execution completed');
    assert.equal((await gateway.execute(ctx('operations-schedule','operations-schedule-delete',2),{kind:'schedule-delete'})).disposition,'accepted');
    scheduleReceipt=null;
    await stop(worker);
  }finally{
    if(execution?.runId)await provider.execute(execution.reference,{kind:'cancel',runId:execution.runId}).catch(()=>{});
    if(scheduleReceipt?.disposition!=='rejected'&&scheduleReceipt?.reference)await provider.execute(scheduleReceipt.reference,{kind:'schedule-delete'}).catch(()=>{});
    if(worker&&worker.child.exitCode===null&&worker.child.signalCode===null){worker.child.kill('SIGKILL');await bounded(worker.exited,10000,'cleanup').catch(()=>{});}
    await gateway.close();await reader.close();ledger.close();await rm(dir,{recursive:true,force:true});
  }
});

test('secured Temporal: infrastructure token renewal is loaded by a live worker and authenticated clients',{
  timeout:180000,skip:process.env.TG_ACCEPT_CREDENTIAL_RENEWAL!=='yes'?'Explicit local token-maintenance restart approval required':false
},async()=>{
  const run=promisify(execFile);
  const docker=async(...args)=>(await run('docker',args,{timeout:60000,windowsHide:true})).stdout.trim();
  assert(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT);
  assert.equal(await docker('context','show'),'desktop-linux');
  assert.match(await docker('info','--format','{{.OperatingSystem}}'),/Docker Desktop/);
  const ids=(await docker('ps','-q','--filter','label=com.docker.compose.project=nuxt-layers-maintenance','--filter','label=com.docker.compose.service=temporal-token-renewal')).split(/\s+/).filter(Boolean);
  assert.equal(ids.length,1,'Running Docker-owned token renewal service required');
  assert.match(ids[0],/^[a-f0-9]{12,64}$/);
  const dir=await mkdtemp(join(tmpdir(),'tg-renewal-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const provider=desktopProvider(config(writerDir,'Writer'));
  const reader=desktopProvider(config(readerDir,'Reader'));
  const gateway=new Gateway(provider,{ledger,authorise:async c=>c.scope.tenant==='fixture',now:qualifiedClock.now},{acceptanceWorkflow:[queue]},['finish']);
  const context=ctx('renewal','renewal-start');
  let worker,receipt;
  async function generation(){
    const next=once(worker.child,'message');
    worker.child.send('status');
    const [state]=await bounded(next,5000,'worker credential observation');
    assert.equal(state.state,'polling');
    return state.credentialGeneration;
  }
  const directories=[readerDir,writerDir,workerDir];
  const digest=async directory=>{
    const {createHash}=await import('node:crypto');
    return createHash('sha256').update(await readFile(join(directory,'token.jwt'))).digest('hex');
  };
  try{
    worker=launch();await worker.ready;
    const initialGeneration=await generation();assert.equal(initialGeneration,1);
    receipt=await gateway.execute(context,{...start,timeoutMs:180000});assert.equal(receipt.disposition,'accepted');
    await deadline(async()=>probe(async client=>(await client.workflow.getHandle(receipt.reference,receipt.runId).fetchHistory()).events?.some(e=>e.workflowTaskCompletedEventAttributes)),'pre-renewal workflow checkpoint');
    const before=await Promise.all(directories.map(digest));
    // Infrastructure owns issuance; restart only the renewal service, not Temporal.
    await docker('restart','--time','10',ids[0]);
    await deadline(async()=>{
      const after=await Promise.all(directories.map(digest));
      return after.every((hash,i)=>hash!==before[i]);
    },'all scoped token files renewed',60000);
    await deadline(async()=> (await generation())>initialGeneration,'running worker applied changed token',65000);
    assert.equal((await gateway.readiness()).state,'ready');
    await reader.readiness();
    await probe(client=>client.workflowService.describeNamespace({namespace:'nl-'+owner}),workerDir);
    assert.equal((await gateway.execute(ctx('renewal','renewal-finish'),{kind:'signal',signal:'finish',runId:receipt.runId,payloadRef:'fixture-ref'})).disposition,'accepted');
    await deadline(async()=> (await gateway.reconcile(context,'execution',receipt.runId)).status==='COMPLETED','live worker completes after credential renewal');
    assert.equal(await probe(client=>client.workflow.getHandle(receipt.reference,receipt.runId).result()),'matched');
    await stop(worker);
  }finally{
    if(receipt?.runId)await provider.execute(receipt.reference,{kind:'cancel',runId:receipt.runId}).catch(()=>{});
    if(worker&&worker.child.exitCode===null&&worker.child.signalCode===null){worker.child.kill('SIGKILL');await bounded(worker.exited,10000,'cleanup').catch(()=>{});}
    await gateway.close();await reader.close();ledger.close();await rm(dir,{recursive:true,force:true});
  }
});


test('secured Temporal: provider access fails closed without a qualified Clock or with an expired token according to Clock',{timeout:30000},async()=>{
  const valid=desktopProvider(config(readerDir,'Reader'));
  try{await valid.readiness();}finally{await valid.close();}
  for(const clock of [{now:async()=>null},{now:async()=>{throw Error('private clock failure');}},{now:async()=>'2026-02-30T00:00:00.000Z'},{now:async()=>'2099-01-01T00:00:00.000Z'}]){
    const reader=desktopProvider({...config(readerDir,'Reader'),clock});
    const gateway=new Gateway(reader,{authorise:async()=>true,ledger:{async claim(){throw Error('No writes');},async record(){throw Error('No writes');}},now:clock.now},{},[]);
    try{
      assert.equal((await gateway.readiness()).state,'degraded');
      assert.equal((await gateway.reconcile(ctx('clock-denied','observe'),'execution')).state,'unknown');
      assert.equal((await reader.inventory()).state,'unknown');
    }finally{await gateway.close();}
  }
});
