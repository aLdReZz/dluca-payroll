import test from 'node:test'; import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
// Extensionless application imports are rewritten only for this Node harness.
import {readFile} from 'node:fs/promises';
const source = (await readFile(new URL('../src/lib/payrollRecords.js', import.meta.url), 'utf8')).replace("from './identityUtils.js'", 'from '+JSON.stringify(new URL('../src/lib/identityUtils.js', import.meta.url).href));
const {encodeSCMinutes,readSCMinutes,canonicalAttendanceNames} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('manual SC minutes remain linked after an employee rename', () => {
 const employee = {id:'e1',firstName:'Sample',lastName:'Employee'};
 const saved = encodeSCMinutes({Sample:480},[employee]); assert.deepEqual(saved,{e1:480});
 const renamed = {...employee,firstName:'Renamed'};
 assert.deepEqual(readSCMinutes([{date:'2026-10-20',minutes:saved}],[renamed]),{'2026-10-20':{Renamed:480}});
});
test('unmatched employee names and invalid minutes never silently import', () => {
 assert.throws(()=>encodeSCMinutes({Unknown:480},[]),/Match the employee/);
 assert.throws(()=>encodeSCMinutes({Sample:2000},[{id:'e1',firstName:'Sample'}]),/between/);
});

test('display-name changes keep attendance attached and recognize future CSV names', () => {
 const employee = {id:'e1',firstName:'Renamed',lastName:'Employee',attendanceKey:'Original'};
 const rows = canonicalAttendanceNames([{staff:'Renamed',inDate:'2026-10-20'},{staff:'Original',inDate:'2026-10-21'}],[employee]);
 assert.deepEqual(rows.map(row=>row.staff),['Original','Original']);
 assert.throws(()=>canonicalAttendanceNames([{staff:'Renamed'}],[employee,{id:'e2',firstName:'Renamed'}]),/More than one/);
});
