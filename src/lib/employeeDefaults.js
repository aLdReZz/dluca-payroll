// Older employees may predate saved rate history. Normalize that single starting
// row deterministically: reading/reconnecting is not a new rate-history event.
// The timestamp identifies this synthetic row at its existing effective date;
// existing stored histories (including their actual timestamps) are untouched.
export function employeeRateHistory(employee) {
  return employee.rateHistory || [{
    rate: employee.rate || 0,
    effectiveDate: '2026-01-01',
    note: 'Starting rate',
    createdAt: '2026-01-01T00:00:00.000Z',
  }];
}
