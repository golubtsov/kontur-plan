import test from 'node:test'
import assert from 'node:assert/strict'
import { dragInterval, intervalContains, intervalsOverlap, minuteCell, moveDayDrag, normalizeInterval, startDayDrag, subtractInterval } from '../src/dayIntervals.ts'

const sleep = { start: 1320, end: 1800, kind: 'sleep', tasks: ['Сон'] }

test('Clicking free time just before midnight selects the last cell of that date', () => {
  assert.deepEqual(minuteCell(1439.8), { start: 1425, end: 1440 })
  assert.deepEqual(minuteCell(.2), { start: 0, end: 15 })
})

test('An overnight plan selection remains a single circular interval', () => {
  let drag = startDayDrag(1410, false)
  for (const minute of [1425, 0, 15, 30]) drag = moveDayDrag(drag, minute)
  const interval = normalizeInterval(dragInterval(drag, false))
  assert.deepEqual(interval, { start: 1410, end: 1470 })
  assert.equal(intervalContains(interval, 0), true)
  assert.equal(intervalContains(interval, 30), false)
  assert.equal(intervalsOverlap(interval, { start: 15, end: 30 }), true)
  assert.equal(intervalsOverlap(interval, { start: 30, end: 60 }), false)
})

test('Fact drag can start at the last midnight boundary and move backward', () => {
  let drag = startDayDrag(1438, true)
  drag = moveDayDrag(drag, 1425)
  assert.deepEqual(normalizeInterval(dragInterval(drag, true)), { start: 1425, end: 1440 })
})

test('Reversing after overshooting midnight restores the actual fact endpoint', () => {
  let drag = startDayDrag(1380, true)
  for (const minute of [1410, 0, 30, 60]) drag = moveDayDrag(drag, minute)
  assert.deepEqual(dragInterval(drag, true), { start: 1380, end: 1440 })
  for (const minute of [30, 0, 1425]) drag = moveDayDrag(drag, minute)
  assert.deepEqual(dragInterval(drag, true), { start: 1380, end: 1425 })
})

test('Editing an unrelated block does not split a midnight-spanning block', () => {
  assert.deepEqual(subtractInterval(sleep, { start: 480, end: 600 }), [sleep])
})

test('Replacing part of a midnight-spanning block preserves its contiguous remainder', () => {
  assert.deepEqual(subtractInterval(sleep, { start: 300, end: 420 }), [{ ...sleep, end: 1740 }])
  assert.deepEqual(subtractInterval(sleep, { start: 1410, end: 1470 }), [
    { ...sleep, start: 30, end: 360 },
    { ...sleep, start: 1320, end: 1410 },
  ])
  assert.deepEqual(subtractInterval({ ...sleep, start: 0, end: 1440 }, { start: 480, end: 600 }), [
    { ...sleep, start: 600, end: 1920 },
  ])
})
