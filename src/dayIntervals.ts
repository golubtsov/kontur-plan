export const minutesPerDay = 24 * 60
export const minuteStep = 15
export type DayInterval = { start: number, end: number }

export const dayMinute = (value: number) => ((value % minutesPerDay) + minutesPerDay) % minutesPerDay
export const snapMinute = (value: number) => Math.round(value / minuteStep) * minuteStep

export function minuteCell(value: number): DayInterval {
  const start = Math.floor(dayMinute(value) / minuteStep) * minuteStep
  return { start, end: start + minuteStep }
}

export function intervalContains(interval: DayInterval, minute: number) {
  return (interval.start <= minute && minute < interval.end)
    || (interval.start <= minute + minutesPerDay && minute + minutesPerDay < interval.end)
}

function withinDate(interval: DayInterval): DayInterval[] {
  if (interval.end <= minutesPerDay) return [interval]
  return [{ start: 0, end: interval.end - minutesPerDay }, { start: interval.start, end: minutesPerDay }]
}

export function intervalsOverlap(first: DayInterval, second: DayInterval) {
  return withinDate(first).some(a => withinDate(second).some(b => a.start < b.end && b.start < a.end))
}

export function subtractInterval<T extends DayInterval>(block: T, removed: DayInterval): T[] {
  if (!intervalsOverlap(block, removed)) return [block]
  let pieces = withinDate(block).map(interval => ({ ...block, ...interval }))
  for (const cut of withinDate(removed)) {
    pieces = pieces.flatMap(piece => {
      if (piece.end <= cut.start || piece.start >= cut.end) return [piece]
      return [
        ...(piece.start < cut.start ? [{ ...piece, end: cut.start }] : []),
        ...(piece.end > cut.end ? [{ ...piece, start: cut.end }] : []),
      ]
    })
  }
  // The ends of the linear date are adjacent on the dial. Keep that remainder as one block.
  const first = pieces[0]
  const last = pieces.at(-1)
  if (pieces.length > 1 && first.start === 0 && last?.end === minutesPerDay) {
    return [...pieces.slice(1, -1), { ...block, start: last.start, end: minutesPerDay + first.end }]
  }
  return pieces
}

export type DayDrag = { start: number, end: number, last: number, moved: boolean }

export function startDayDrag(minute: number, fact: boolean): DayDrag {
  const snapped = snapMinute(minute)
  const start = fact ? snapped : dayMinute(snapped)
  return { start, end: start, last: dayMinute(snapped), moved: false }
}

export function moveDayDrag(drag: DayDrag, minute: number) {
  const last = dayMinute(snapMinute(minute))
  const halfDay = minutesPerDay / 2
  const delta = dayMinute(last - drag.last + halfDay) - halfDay
  return { ...drag, end: drag.end + delta, last, moved: drag.moved || delta !== 0 }
}

export function dragInterval(drag: DayDrag, fact: boolean): DayInterval | undefined {
  // Keep the unbounded pointer angle in the drag so reversing after an overshoot is accurate.
  const lower = fact ? 0 : drag.start - minutesPerDay + minuteStep
  const upper = fact ? minutesPerDay : drag.start + minutesPerDay - minuteStep
  const end = Math.max(lower, Math.min(upper, drag.end))
  if (end === drag.start) return undefined
  return { start: Math.min(drag.start, end), end: Math.max(drag.start, end) }
}

export function normalizeInterval(interval: DayInterval): DayInterval {
  const start = dayMinute(interval.start)
  return { start, end: start + interval.end - interval.start }
}
