// Sample POS data for the dashboard preview — never used by the real app.
import { format, subDays } from 'date-fns'

const ITEMS = [
  ['Spanish Latte', 160, 45], ['Iced Americano', 130, 30], ['Carbonara', 320, 110], ['Clubhouse', 280, 95],
  ['Matcha Latte', 170, 55], ['Chicken Pesto', 340, 120], ['Croissant', 110, 35], ['Cheesecake', 190, 70],
]
const PAY = ['Cash', 'GCash', 'Card', 'Cash', 'GCash']

let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647

const transactions = []
const lineItems = []
const now = new Date()
for (let d = 0; d < 60; d++) {
  const day = subDays(now, d)
  const count = 25 + Math.floor(rnd() * 30)
  for (let i = 0; i < count; i++) {
    const id = `tx-${d}-${i}`
    const hour = 8 + Math.floor(rnd() * 13)
    let total = 0, cost = 0
    const n = 1 + Math.floor(rnd() * 4)
    for (let k = 0; k < n; k++) {
      const [item, price, c] = ITEMS[Math.floor(rnd() * ITEMS.length)]
      const qty = 1 + Math.floor(rnd() * 2)
      total += price * qty; cost += c * qty
      lineItems.push({ txId: id, date: format(day, 'd MMM yyyy'), item, quantity: qty, grossPrice: price * qty })
    }
    const service = Math.round(total * 0.05)
    transactions.push({
      id, date: format(day, 'd MMM yyyy'), time: `${hour % 12 || 12}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}${hour >= 12 ? 'pm' : 'am'}`,
      total: total + service, totalCost: cost, serviceAmount: service,
      type: rnd() > 0.4 ? 'dineIn' : 'takeOut', paymentType: PAY[Math.floor(rnd() * PAY.length)],
    })
  }
}

export const AppProvider = ({ children }) => children

// ─── Staff, schedules and clock-ins (Attendance / Payroll preview) ───
import { useSyncExternalStore } from 'react'
import { startOfWeek, addDays } from 'date-fns'

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const STAFF = [['Yuri', 'Barista', 53.12], ['Anthony', 'Barista', 50], ['Jorieza', 'Server', 53], ['Jiee', 'Server', 50],
  ['Randy', 'Kitchen Staff', 50], ['Donnel', 'Kitchen Staff', 53], ['Lance', 'Assistant Baker', 50], ['Paul', 'Sanitation Staff', 50]]
const employees = STAFF.map(([firstName, role, rate], i) => {
  const schedule = Object.fromEntries(DAY.map((d, k) => [d, (k + i) % 7 === 6 ? { isOff: true, in: '', out: '' } : { isOff: false, in: '8:00 AM', out: '5:00 PM' }]))
  return { id: String(i + 1), firstName, lastName: '', role, rate, schedule, email: '', scEnabled: true, scStartDate: '', holidayDays: {},
    rateHistory: [{ rate, effectiveDate: '2026-01-01', note: 'Starting rate' }] }
})
// Sample paid leave: Yuri is on paid leave on Monday of the current week.
employees[0].leaveDays = { [format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd')]: 'paid' }
const staffRecords = []
const today = new Date()
const from = addDays(startOfWeek(today, { weekStartsOn: 1 }), -21)
for (let d = from; d <= today; d = addDays(d, 1)) {
  const dayName = DAY[(d.getDay() + 6) % 7]
  for (const emp of employees) {
    if (emp.schedule[dayName].isOff || rnd() < 0.06) continue // off or absent
    const late = rnd() < 0.18 ? 10 + Math.floor(rnd() * 25) : Math.floor(rnd() * 5)
    staffRecords.push({ staff: emp.firstName, inDate: format(d, 'yyyy-MM-dd'), outDate: format(d, 'yyyy-MM-dd'),
      inTime: `8:${String(late).padStart(2, '0')} AM`, outTime: `5:${String(Math.floor(rnd() * 20)).padStart(2, '0')} PM` })
  }
}

let shared = { sharedDateStart: '', sharedDateEnd: '' }
const subs = new Set()
const setShared = (patch) => { shared = { ...shared, ...patch }; subs.forEach(f => f()) }
const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }
const noop = () => {}
const asyncNoop = async () => {}

export function useAppFull() {
  const s = useSyncExternalStore(subscribe, () => shared)
  return {
    transactions, lineItems, txLoading: false,
    employees, activeEmployees: employees, staffRecords,
    otApprovals: {}, lateForgivenKeys: [], holidays: {}, scManualMinutes: {},
    ...s,
    setSharedDateStart: (v) => setShared({ sharedDateStart: v }),
    setSharedDateEnd: (v) => setShared({ sharedDateEnd: v }),
    getWeekSchedule: (emp) => emp?.schedule || {},
    setSCDistribution: noop, saveSCMinutes: asyncNoop, publishPayslips: asyncNoop,
    importStaff: noop, importLegacyAttendance: noop, clearStaffData: noop, updateStaffRecord: noop,
    saveWeekSchedule: noop, upsertEmployee: noop, reorderEmployees: noop, setEmployeeActive: noop, setEmployeeLeaveDays: noop,
    addHoliday: noop, removeHoliday: noop,
  }
}

export const useApp = useAppFull
