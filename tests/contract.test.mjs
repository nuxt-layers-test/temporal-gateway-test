import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Gateway,resourceReference } from '../fixtures/gateway.mjs';
import { normaliseError } from '@nuxt-layers/error-normalisation';
import { openLedger } from '../fixtures/ledger.mjs';
const context={scope:{owner:'acceptance',tenant:'a',resource:'one'},revision:1,operationId:'op-1',correlation:'cor-1'};
const command={kind:'start',handler:'acceptanceWorkflow',queue:'queue',payloadRef:'opaque',timeoutMs:30000};
const make=(provider,ledger,allow=true)=>new Gateway(provider,{ledger,authorise:async c=>allow&&c.scope.tenant==='a',now:()=>null,diagnostic(){throw Error('optional sink unavailable');}},{acceptanceWorkflow:['queue']},['finish']);
test('public exports, tenant scope and persisted receipt across fresh Gateway and ledger instances',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-contract-'));
  let calls=0;
  const provider={async execute(){calls++;return {};},async observe(){return {status:'RUNNING'};},async readiness(){},async close(){}};
  let ledger=openLedger(join(dir,'owner.sqlite'));
  try{
    let gateway=make(provider,ledger);
    assert.equal((await gateway.execute(context,command)).disposition,'accepted');
    await gateway.close();ledger.close();ledger=openLedger(join(dir,'owner.sqlite'));
    gateway=make(provider,ledger);
    assert.equal((await gateway.execute(context,command)).disposition,'accepted');
    assert.equal(calls,1);
    assert.equal((await gateway.execute(context,{...command,payloadRef:'changed'})).code,'conflict');
    assert.equal((await gateway.execute({...context,scope:{...context.scope,tenant:'b'}},command)).code,'forbidden');
    assert.equal((await gateway.reconcile({...context,scope:{...context.scope,tenant:'b'}},'execution')).state,'denied');
    assert.notEqual(resourceReference(context.scope,'execution'),resourceReference({...context.scope,tenant:'b'},'execution'));
    assert.equal((await gateway.reconcile(context,'execution')).observedAt,null);
    await gateway.close();
  }finally{ledger.close();await rm(dir,{recursive:true,force:true});}
});
test('uncertain provider result is durable, redacted and not automatically replayed',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-unknown-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  let calls=0;
  const provider={async execute(){calls++;throw Error('confidential-provider-payload');},async observe(){return null;},async readiness(){},async close(){}};
  try{
    const gateway=make(provider,ledger);
    const r=await gateway.execute(context,command);
    assert.equal(r.disposition,'unknown');
    assert(!JSON.stringify(r).includes('confidential'));
    assert.equal((await gateway.execute(context,command)).disposition,'unknown');
    assert.equal((await gateway.execute({...context,operationId:'op-2'},command)).code,'conflict');
    assert.equal(calls,1);
    assert.equal((await gateway.reconcile(context,'execution')).state,'absent');
    await gateway.close();
  }finally{ledger.close();await rm(dir,{recursive:true,force:true});}
});

test('host-composed Error Normalisation preserves unknown provider outcomes and does not authorise retry',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tg-normalisation-'));
  const ledger=openLedger(join(dir,'owner.sqlite'));
  const diagnostics=[];
  const catalogue={schemaVersion:1,source:'temporal-gateway',revision:'1',definitions:[
    {inputCode:'uncertain',code:'temporal.uncertain',category:'unavailable',messageKey:'temporal.uncertain',retry:'unknown',severity:'warning'}
  ]};
  const provider={async execute(){throw Error('private-provider-details');},async observe(){return null;},async readiness(){},async close(){}};
  const gateway=new Gateway(provider,{
    ledger,authorise:async()=>true,now:()=>null,
    diagnostic(fact){
      const mapped=normaliseError(undefined,fact.code,catalogue,{outcome:fact.disposition==='unknown'?'uncertain':'unknown',correlation:fact.correlation},{diagnostic:true,correlation:true});
      diagnostics.push(mapped.diagnostic);
    }
  },{acceptanceWorkflow:['queue']},[]);
  try{
    const receipt=await gateway.execute(context,command);
    assert.equal(receipt.disposition,'unknown');
    assert.equal(diagnostics.length,1);
    assert.equal(diagnostics[0].code,'temporal.uncertain');
    assert.equal(diagnostics[0].outcome,'uncertain');
    assert.equal(diagnostics[0].retry,'unknown');
    assert.equal(diagnostics[0].correlation,context.correlation);
    assert(!JSON.stringify(diagnostics).includes('private-provider-details'));
    await gateway.close();
  }finally{ledger.close();await rm(dir,{recursive:true,force:true});}
});
