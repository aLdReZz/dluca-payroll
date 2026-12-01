import { eachDayOfInterval, format } from 'date-fns';
import { getEmployeeDisplayName } from './utils.js';

// Capture values at the click: later roster, date or schedule changes cannot alter the PNG.
export function buildScheduleExport(activeEmployees, selectedIds, start, end, getWeekSchedule) {
  const selected = selectedIds === null ? null : new Set(selectedIds);
  const employees = activeEmployees.filter(emp => !selected || selected.has(emp.id));
  const days = eachDayOfInterval({ start, end });
  const suffix = selectedIds?.length === 1 ? employees[0]?.firstName || '' : '';
  return {
    title: `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`,
    filename: `Schedule-${suffix ? suffix + '-' : ''}${format(start, 'MMM-d')}-${format(end, 'MMM-d-yyyy')}.png`,
    days,
    rows: employees.map(emp => {
      const schedule = getWeekSchedule(emp, format(start, 'yyyy-MM-dd'));
      return { id: emp.id, name: getEmployeeDisplayName(emp), cells: Object.fromEntries(days.map(day => {
        const s = schedule?.[format(day, 'EEE')];
        return [format(day, 'yyyy-MM-dd'), !s || s.isOff || !s.in ? 'OFF' : `${s.in} – ${s.out}`];
      })) };
    }),
  };
}

export async function captureSchedulePng(element, filename, capture, isCurrent = () => true, download = downloadPng) {
  let canvas;
  try {
    if (!element || !isCurrent()) return;
    canvas = await capture(element, { backgroundColor: '#ffffff', scale: 2 });
    if (!isCurrent()) return;
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not create schedule PNG. Please retry.')), 'image/png'));
    if (isCurrent()) download(blob, filename);
  } finally {
    // Release the large pixel buffer on success, failure or navigation away.
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}

function downloadPng(blob, filename) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
  } finally {
    // Let the browser consume the click before releasing its short-lived blob URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
