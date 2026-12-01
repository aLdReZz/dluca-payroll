// Small, dependency-free helpers used by the application shell. Keeping them
// separate prevents date/report utilities from entering the startup bundle.
export function uid(prefix = '') {
  const core = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  return prefix ? `${prefix}-${core}` : core;
}

export function getEmployeeDisplayName(emp) {
  if (!emp) return '';
  const first = emp.firstName || emp.name || '';
  const last = emp.lastName || '';
  return last ? `${first} ${last}` : first;
}

export function getEmployeeMatchKey(emp) {
  if (!emp) return '';
  return emp.attendanceKey || emp.nickname || emp.firstName || emp.name || '';
}
