import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const origin='http://127.0.0.1:3121'
const token=randomBytes(32).toString('hex')
for(const enabled of [true,false]){
  const env={...process.env,HOST:'127.0.0.1',PORT:'3121',TG_PRESENTATION_TOKEN:token,NUXT_PUBLIC_TEMPORAL_GATEWAY_PRESENTATION:String(enabled),TG_PRESENTATION_ENABLED:String(enabled)}
  const child=spawn(process.execPath,['.output/server/index.mjs'],{env,stdio:'inherit'})
  const exited=once(child,'exit')
  try{
    let ready=false
    for(let i=0;i<100;i++){
      if(child.exitCode!==null)throw Error('Fixture server exited')
      try{const r=await fetch(origin+'/api/session',{signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break}}catch{}
      await delay(100)
    }
    assert(ready,'Fixture server did not start')
    const runner=spawn(process.execPath,['--test','tests/presentation.test.mjs'],{env,stdio:'inherit'})
    const [code]=await once(runner,'exit');assert.equal(code,0)
  }finally{child.kill();await exited}
}
