// node scripts/renewals.test.mjs: self-check for the cycles in app/utils/renewals.ts, shared by Renewals and Budget's bills
import assert from 'node:assert/strict'
import { cycleStart, cycleText, equivalent, nextRenewal, occurrenceBefore, perMonthOf } from '../app/utils/renewals.ts'

const on = d => new Date(`${d}T09:00`)
assert.equal(nextRenewal('2026-01-31', 'monthly', on('2026-02-10')), '2026-02-28')
assert.equal(nextRenewal('2026-01-01', 'halfyearly', on('2026-03-01')), '2026-07-01')
assert.equal(nextRenewal('2026-12-01', 'daily', on('2026-12-15')), '2026-12-15')
assert.equal(nextRenewal('2026-12-01', 'custom', on('2026-12-15'), 10), '2026-12-21')
assert.equal(nextRenewal('2026-12-01', 'once', on('2026-12-15')), '2026-12-01')
assert.equal(occurrenceBefore('2026-12-01', 'custom', '2026-12-21', 10), '2026-12-11')
assert.equal(cycleStart('2026-12-21', 'custom', '2026-12-21', 10), '2026-12-11')
assert.equal(cycleStart('2026-12-15', 'daily', '2026-12-15'), '2026-12-14')
assert.equal(cycleText('custom', 10), 'Every 10 days')
assert.equal(cycleText('monthly'), 'Every month')
assert.ok(Math.abs(perMonthOf('custom', 7) - perMonthOf('weekly')) < 0.05)
assert.equal(equivalent(12, 'yearly', 'month'), 1)
console.log('renewals: all checks passed')
