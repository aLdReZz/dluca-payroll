import test from 'node:test'; import assert from 'node:assert/strict'; import vm from 'node:vm'; import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../src/context/AppContext.jsx',import.meta.url),'utf8');
function harness(name, fail=false) {
 const marker = name==='importStaff'?'  function updateStaffRecord':'  function clearStaffData';
 const body=source.slice(source.indexOf(`  async function ${name}(`),source.indexOf(marker,source.indexOf(`  async function ${name}(`)));
 const original=[{staff:'Sample',inDate:'2026-10-01',paidMinutes:480,manuallyEdited:true}];
 let local=structuredClone(original),server=structuredClone(original),ack;
 const gate=new Promise(resolve=>ack=resolve);
 const incoming=[{staff:'Sample',inDate:'2026-10-01',paidMinutes:100},{staff:'Sample',inDate:'2026-10-02',paidMinutes:300}];
 const fn=vm.runInNewContext(`(${body})`,{Set,Map,employees:[],user:null,parseStaffCSV:()=>incoming,parseLegacyAttendanceCSV:()=>({staffRecords:incoming,scheduleEntries:[]}),canonicalAttendanceNames:rows=>rows,
  dirtyStaffKeysRef:{current:new Set()},forceFullStaffWriteRef:{current:false},staffRecordKey:r=>r._schedKey||`${r.staff}_${r.inDate}`,trackSave:p=>p,
  attendanceWindow:{start:'2026-10-01',end:'2026-10-31'},filterAttendanceWindow:rows=>rows,
  updateSharedData:async (_key,mutate)=>{await gate;if(fail)throw Error('injected server failure');const next=mutate(structuredClone(server));server=next;return next;},setStaffRecords:mutate=>local=mutate(local)});
 return{run:()=>fn([]),ack,local:()=>structuredClone(local),server:()=>structuredClone(server),original};
}
for(const name of ['importStaff','importLegacyAttendance']){
 test(`${name} waits for acknowledgment and preserves manual corrections`,async()=>{
  const h=harness(name),pending=h.run();assert.deepEqual(h.local(),h.original);h.ack();const result=await pending;
  assert.equal(h.server()[0].paidMinutes,480);assert.equal(h.local().length,2);assert.equal(result.added??result.addedRecords,1);
 });
 test(`${name} reports a failed server save without replacing the local records`,async()=>{
  const h=harness(name,true),pending=h.run();h.ack();await assert.rejects(pending,/injected/);assert.deepEqual(h.local(),h.original);assert.deepEqual(h.server(),h.original);
 });
}
