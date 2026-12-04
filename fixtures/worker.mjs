import { fileURLToPath } from 'node:url';
import { qualifiedClock } from './clock.ts';
import { DesktopWorker } from './gateway.mjs';
const queue=process.argv[2];
const mode=process.argv[3]??'normal';
const owner=process.env.TG_OWNER;
const directory=process.env.TG_WORKER_DIR;
if(!queue || !owner || !directory || !process.send)throw Error('Worker fixture requires scoped configuration and IPC');
const worker=new DesktopWorker({owner,directory,role:'Worker',timeoutMs:10000,clock:qualifiedClock},{
  queue,build:'acceptance-v1',workflowsPath:fileURLToPath(new URL('./workflows.mjs',import.meta.url)),concurrency:2,drainMs:10000,
  activities:{
    async crashCheckpoint(context,value){
      if(mode==='first' && context.attempt===1){
        context.heartbeat(value);
        await new Promise(resolve=>setTimeout(resolve,45000));
        throw Error('Expected forced termination before activity completion');
      }
      if(mode!=='replacement' || context.attempt!==2 || context.heartbeatDetails!==value)
        throw Error('Expected second attempt with durable heartbeat checkpoint');
      return 'recovered:'+value;
    }
  }
});
await worker.start();
if(worker.state!=='polling')throw Error('Worker did not enter polling state');
process.on('message',async message=>{
  if(message==='status'){process.send?.({state:worker.state,credentialGeneration:worker.credentialGeneration});return;}
  if(message!=='stop')return;
  const state=await worker.drain();
  process.send?.({state},()=>process.exit(state==='stopped'?0:1));
});
process.send({state:'polling'});
