import { condition, defineSignal, setHandler, proxyActivities } from '@temporalio/workflow';
const finish=defineSignal('finish');
export async function acceptanceWorkflow(reference){
  let received;
  setHandler(finish,value=>{received=value;});
  await condition(()=>received!==undefined);
  return reference===received?'matched':'mismatch';
}

const { crashCheckpoint }=proxyActivities({startToCloseTimeout:'60 seconds',heartbeatTimeout:'10 seconds',retry:{maximumAttempts:2,initialInterval:'1 second'}});
export async function heartbeatWorkflow(reference){
  return crashCheckpoint(reference);
}
