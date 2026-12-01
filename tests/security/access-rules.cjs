const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const {doc,getDocFromServer,setDoc,disableNetwork,enableNetwork}=require('firebase/firestore');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-dluca-safety',firestore:{host:'127.0.0.1',port:8189,rules:readFileSync(require('node:path').join(__dirname,'../../firestore.rules'),'utf8')}});
 let checks=0;
 try{
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   await setDoc(doc(db,'user_roles/owner'),{role:'owner'});
   await setDoc(doc(db,'user_roles/staff'),{role:'staff',employeeId:'e1'});
   await setDoc(doc(db,'app_data/employees'),{items:[{id:'e1',name:'Current roster'}]});
   await setDoc(doc(db,'ledgerEntries/current'),{amount:200});
   await setDoc(doc(db,'user_invites/invited@example.test'),{employeeId:'e1'});
  });
  const fresh=env.authenticatedContext('new',{email:'new@example.test',email_verified:true}).firestore();
  await assertSucceeds(getDocFromServer(doc(fresh,'user_roles/new')));checks++;
  await assertFails(setDoc(doc(fresh,'user_roles/new'),{role:'owner',email:'new@example.test'}));checks++;
  await assertFails(setDoc(doc(fresh,'app_data/employees'),{items:[]}));checks++;
  await assertFails(setDoc(doc(fresh,'ledgerEntries/current'),{amount:100}));checks++;
  const invited=env.authenticatedContext('invited',{email:'invited@example.test',email_verified:true}).firestore();
  await assertSucceeds(setDoc(doc(invited,'user_roles/invited'),{role:'staff',email:'invited@example.test',employeeId:'e1'}));checks++;
  const wrong=env.authenticatedContext('wrong',{email:'invited@example.test',email_verified:true}).firestore();
  await assertFails(setDoc(doc(wrong,'user_roles/wrong'),{role:'staff',email:'invited@example.test',employeeId:'other'}));checks++;
  const unverified=env.authenticatedContext('unverified',{email:'invited@example.test',email_verified:false}).firestore();
  await assertFails(setDoc(doc(unverified,'user_roles/unverified'),{role:'staff',email:'invited@example.test',employeeId:'e1'}));checks++;
  const staff=env.authenticatedContext('staff',{email:'staff@example.test',email_verified:true}).firestore();
  await assertFails(setDoc(doc(staff,'ledgerEntries/current'),{amount:100}));checks++;
  const owner=env.authenticatedContext('owner',{email:'owner@example.test',email_verified:true}).firestore();
  const live=await assertSucceeds(getDocFromServer(doc(owner,'ledgerEntries/current')));if(live.data().amount!==200)throw Error('Live sample overwritten');checks++;
  await disableNetwork(owner);
  await assert.rejects(getDocFromServer(doc(owner,'app_data/employees')),/offline/);checks++;
  await enableNetwork(owner);
  const roster=await getDocFromServer(doc(owner,'app_data/employees'));if(roster.data().items.length!==1)throw Error('Roster changed');checks++;
  await assertSucceeds(setDoc(doc(owner,'user_roles/managed'),{role:'staff',employeeId:'e1'}));checks++;
  // Exercise the actual production transaction helper against Firestore, with concurrent devices.
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,'app_data/employees'),{items:[{id:'e1',firstName:'Ada',rate:50,email:'old'},{id:'e2',firstName:'Ben',rate:40}]});
    await setDoc(doc(db,'app_data/staffRecords__meta'),{chunkCount:1,total:2});
    await setDoc(doc(db,'app_data/staffRecords__chunk_0'),{items:[{staff:'Ada',inDate:'2026-10-20',paidMinutes:100},{staff:'Ben',inDate:'2026-10-20',paidMinutes:100}]});
  });
  globalThis.__dlucaEmulatorSdk=require('firebase/firestore');globalThis.__dlucaEmulatorDb=owner;
  const {pathToFileURL}=require('node:url');
  const root=require('node:path').resolve(__dirname,'../../')+'/';
  const safetyUrl=pathToFileURL(root+'src/lib/writeSafety.js').href;
  let source=readFileSync(root+'src/lib/firestoreService.js','utf8')
   .replace("import { firestoreDb } from './firebase';",'const firestoreDb=globalThis.__dlucaEmulatorDb;')
   .replace("from './salesSync.js'", 'from '+JSON.stringify(pathToFileURL(root+'src/lib/salesSync.js').href))
   .replace("from './historyWindows'", 'from '+JSON.stringify(pathToFileURL(root+'src/lib/historyWindows.js').href))
   .replace("from './writeSafety'",'from '+JSON.stringify(safetyUrl))
   .replace(/import \{ ([^}]+) \} from 'firebase\/firestore';/,'const { $1 }=globalThis.__dlucaEmulatorSdk;');
  const service=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const safety=await import(safetyUrl);safety.setWriteSession({uid:'owner',ready:true});
  await Promise.all([
   service.updateSharedData('staffRecords',rows=>rows.map(row=>row.staff==='Ada'?{...row,paidMinutes:480}:row)),
   service.updateSharedData('staffRecords',rows=>rows.map(row=>row.staff==='Ben'?{...row,paidMinutes:500}:row)),
  ]);
  const attendance=await service.getFromFirestore('staffRecords');
  assert.equal(attendance.find(row=>row.staff==='Ada').paidMinutes,480);checks++;
  assert.equal(attendance.find(row=>row.staff==='Ben').paidMinutes,500);checks++;
  assert.equal((await getDocFromServer(doc(owner,'app_data/staffRecords__chunk_0'))).data().items[0].paidMinutes,100);checks++;
  assert.equal((await getDocFromServer(doc(staff,'app_data/attendance_e1'))).data().items[0].paidMinutes,480);checks++;
  const {mergeEmployees}=await import(pathToFileURL(root+'src/lib/sessionSafety.js').href);
  const base=(await getDocFromServer(doc(owner,'app_data/employees'))).data().items;
  await Promise.all([
    service.updateSharedData('employees',server=>mergeEmployees(base,base.map(row=>row.id==='e1'?{...row,rate:60}:row),server)),
    service.updateSharedData('employees',server=>mergeEmployees(base,base.map(row=>row.id==='e1'?{...row,email:'current'}:row),server)),
  ]);
  const employee=(await getDocFromServer(doc(owner,'app_data/employees'))).data().items[0];
  assert.equal(employee.rate,60);assert.equal(employee.email,'current');checks++;
  const result={passed:checks,productionWrites:0,project:'demo-dluca-safety',scenarios:['new email self-owner denied','new email shared writes denied','verified invite allowed','invalid invite denied','staff writes denied','offline server read rejected','current sample unchanged after reconnect','existing owner access preserved','concurrent attendance saves retain both devices','previous complete attendance generation retained','staff mirror updated atomically','concurrent employee field edits retained']};
  console.log(JSON.stringify(result));
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exitCode=1});
