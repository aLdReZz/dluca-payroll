import { getEmployeeDisplayName, getEmployeeMatchKey } from './identityUtils.js';
const normalize = value => String(value).trim().toLowerCase();
// CSVs use names; storage uses employee IDs so a profile rename cannot detach
// historical service-charge minutes from the employee.
export function encodeSCMinutes(values, employees) {
  const out = {};
  for (const [name, minutes] of Object.entries(values)) {
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) throw new Error('Enter SC minutes between 0 and 1440.');
    if (name === '__ghost__') { out[name] = minutes; continue; }
    const matches = employees.filter(employee => [employee.id, getEmployeeDisplayName(employee), getEmployeeMatchKey(employee), employee.firstName, employee.nickname].some(value => normalize(value) === normalize(name)));
    if (matches.length !== 1) throw new Error(`Match the employee name “${name}” to one employee before importing. Current minutes were kept.`);
    out[String(matches[0].id)] = minutes;
  }
  return out;
}
export function readSCMinutes(rows, employees) {
  return Object.fromEntries(rows.map(row => [row.date, Object.fromEntries(Object.entries(row.minutes).map(([id, minutes]) => {
    const employee = employees.find(item => String(item.id) === id);
    return [employee ? getEmployeeMatchKey(employee) : id, minutes];
  }))]));
}

export function canonicalAttendanceNames(rows, employees) {
  return rows.map(row => {
    if (row._isSchedule || !row.staff) return row;
    const candidates = employees.filter(employee => [getEmployeeMatchKey(employee), getEmployeeDisplayName(employee), employee.firstName, employee.nickname]
      .some(name => name && normalize(name) === normalize(row.staff)));
    if (candidates.length > 1) throw new Error(`More than one employee matches “${row.staff}”. Resolve the duplicate names before importing attendance.`);
    return candidates.length === 1 ? { ...row, staff: getEmployeeMatchKey(candidates[0]) } : row;
  });
}
