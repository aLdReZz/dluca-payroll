import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import safety from '../functions/dataSafety.cjs';
import { decodeBackupRows, readBackupText } from '../src/lib/backupCodec.js';
const context = { backup: safety.backupCurrent };
function fakeDatabase(fail=false){
 const values=new Map([
  ['app_data/employees',{items:[{id:'current-employee'}]}],
  ['app_data/staffRecords__meta',{chunkCount:1,total:1,generation:'current'}],
  ['app_data/staffRecords__g_current__chunk_0',{items:[{minutes:480}]}],
  ['app_data/staffRecords__chunk_0',{items:[{minutes:100}]}],
  ['app_data/transactions__meta',{chunkCount:0,total:0}],
  ['app_data/lineItems__meta',{chunkCount:0,total:0}],
  ['app_data/ledgerEntries',{items:[{id:'old',amount:100}]}],
  ['ledgerEntries/current',{amount:200}],
  ['accountSettings/Cash',{openingBalance:25}],
  ['reconciliations/r1',{statementBalance:225}],
 ]);
 const writes=[];
 const api = {values,writes,collection:name=>({
  get:async()=>{if(fail&&name==='ledgerEntries')throw Error('server unavailable');return{docs:[...values].filter(([key])=>key.startsWith(name+'/')).map(([key,value])=>({id:key.split('/')[1],data:()=>value}))}},
  doc:id=>({get:async()=>({exists:values.has(`${name}/${id}`),data:()=>values.get(`${name}/${id}`)}),create:async value=>writes.push({path:`${name}/${id}`,value}),set:async value=>writes.push({path:`${name}/${id}`,value})}),
 })};
 api.doc = path => api.collection(path.split('/')[0]).doc(path.split('/')[1]);
 return api;
}
test('nightly backup reads live collections, current attendance generation and balance settings',async()=>{
 const db=fakeDatabase();await context.backup(db);
 const index=db.writes.at(-1).value;
 assert.equal(index.version,4);assert.equal(Object.keys(index.sections).length,19);
 const section = key => decodeBackupRows(readBackupText(db.writes.filter(w=>w.path.includes(`__${key}__`)).map(w=>w.value),index.sections[key]),index.sections[key]);
 assert.equal(section('ledgerEntries')[0].amount,200);
 assert.equal(section('staffRecords')[0].minutes,480);
 assert.equal(index.sections.accountSettings.count,1);assert.equal(index.sections.reconciliations.count,1);
});
test('nightly backup fails closed on a server read failure instead of saving null data',async()=>{
 const db=fakeDatabase(true);await assert.rejects(context.backup(db),/unavailable/);
 // Streamed pieces are inert: never publish a successful index on a read failure.
 assert.ok(db.writes.every(write=>write.path.split('/')[1].includes('__')));
 assert.equal(db.values.get('ledgerEntries/current').amount,200);
});

test('nightly backup bounds chunk bytes for detailed accounting records', async () => {
 const db=fakeDatabase();
 for(let i=0;i<1000;i++) db.values.set(`ledgerEntries/large-${i}`, {amount:10,memo:'é'.repeat(500)});
 await context.backup(db);
 const chunks=db.writes.filter(write=>write.path.includes('__ledgerEntries__'));
 assert.ok(chunks.length>1);
 for(const chunk of chunks) assert.ok(Buffer.byteLength(chunk.value.payload,'utf8')<=250000);
 const info=db.writes.at(-1).value.sections.ledgerEntries;
 const rows=decodeBackupRows(readBackupText(chunks.map(c=>c.value),info),info);
 assert.equal(rows.length,1001);assert.equal(rows.find(row=>row.id==='large-999').memo,'é'.repeat(500));
});
