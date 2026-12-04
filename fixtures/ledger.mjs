import { DatabaseSync } from 'node:sqlite';
import { resourceReference } from './gateway.mjs';

// Durable, independent ACCEPTANCE fixture; not a production ledger.
export function openLedger(path){
  const db=new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS claims(scope TEXT NOT NULL, operation TEXT NOT NULL, revision INTEGER NOT NULL, fingerprint TEXT NOT NULL, receipt TEXT, PRIMARY KEY(scope,operation));");
  const scope=c=>resourceReference(c.scope,'execution');
  const get=db.prepare('SELECT * FROM claims WHERE scope=? AND operation=?');
  const put=db.prepare('INSERT INTO claims(scope,operation,revision,fingerprint) VALUES(?,?,?,?)');
  const blocked=db.prepare("SELECT 1 FROM claims WHERE scope=? AND (revision>? OR receipt IS NULL OR json_extract(receipt,'$.disposition')='unknown') LIMIT 1");
  return {
    async claim(c,f){
      db.exec('BEGIN IMMEDIATE');
      try{
        const s=scope(c), p=get.get(s,c.operationId);
        let result;
        if(p) result=p.fingerprint!==f?{state:'conflict'}:p.receipt?{state:'recorded',receipt:JSON.parse(p.receipt)}:{state:'pending'};
        else if(blocked.get(s,c.revision))result={state:'conflict'};
        else{put.run(s,c.operationId,c.revision,f);result={state:'claimed'};}
        db.exec('COMMIT');return result;
      }catch(e){db.exec('ROLLBACK');throw e;}
    },
    async record(c,f,receipt){
      const x=db.prepare('UPDATE claims SET receipt=? WHERE scope=? AND operation=? AND fingerprint=? AND receipt IS NULL').run(JSON.stringify(receipt),scope(c),c.operationId,f);
      if(x.changes!==1)throw Error('Claim missing or already recorded');
    },
    close(){db.close();}
  };
}
