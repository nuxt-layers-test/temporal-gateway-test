import { condition, defineSignal, setHandler } from '@temporalio/workflow';
const finish=defineSignal('finish');
export async function acceptanceWorkflow(reference){
  let received;
  setHandler(finish,value=>{received=value;});
  await condition(()=>received!==undefined);
  return reference===received?'matched':'mismatch';
}
