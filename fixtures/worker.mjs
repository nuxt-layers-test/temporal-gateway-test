import { fileURLToPath } from 'node:url';
import { DesktopWorker } from './gateway.mjs';
const queue=process.argv[2];
const owner=process.env.TG_OWNER;
const directory=process.env.TG_WORKER_DIR;
if(!queue || !owner || !directory || !process.send)throw Error('Worker fixture requires scoped configuration and IPC');
const worker=new DesktopWorker({owner,directory,role:'Worker',timeoutMs:10000},{
  queue,build:'acceptance-v1',workflowsPath:fileURLToPath(new URL('./workflows.mjs',import.meta.url)),concurrency:2,drainMs:10000
});
await worker.start();
if(worker.state!=='polling')throw Error('Worker did not enter polling state');
process.on('message',async message=>{
  if(message!=='stop')return;
  const state=await worker.drain();
  process.send?.({state},()=>process.exit(state==='stopped'?0:1));
});
process.send({state:'polling'});
