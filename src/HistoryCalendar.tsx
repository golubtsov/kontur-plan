import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { add, dayNum, dow, short } from './planner'
import { formatDay } from './dayHistory'

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthStart = (day: string) => day.slice(0, 8) + '01'

function shiftMonth(month: string, offset: number) {
  const date = new Date(month + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 10)
}

type Props = {
  dates: string[]
  selected: string
  today: string
  choose: (day: string) => void
  close: () => void
}

export default function HistoryCalendar({ dates, selected, today, choose, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [month, setMonth] = useState(() => monthStart(selected))
  const saved = new Set(dates)
  const available = [today, ...dates].sort()
  const firstMonth = monthStart(available[0])
  const lastMonth = monthStart(available[available.length - 1])
  const nextMonth = shiftMonth(month, 1)
  const monthLength = dayNum(add(nextMonth, -1))

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  const closeCalendar = () => {
    dialog.current?.close()
    close()
  }
  const selectDay = (day: string) => {
    choose(day)
    closeCalendar()
  }

  return (
    <dialog
      ref={dialog}
      className="day-calendar"
      aria-labelledby="history-title"
      onCancel={event => { event.preventDefault(); closeCalendar() }}
    >
      <div className="inside">
        <button className="icon close" type="button" aria-label="Закрыть календарь" onClick={closeCalendar}><X/></button>
        <h2 id="history-title">История</h2>
        <div className="day-calendar-nav">
          <button className="icon" type="button" aria-label="Предыдущий месяц" disabled={month <= firstMonth}
            onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft/></button>
          <strong aria-live="polite">{monthFormat.format(new Date(month + 'T00:00:00Z'))}</strong>
          <button className="icon" type="button" aria-label="Следующий месяц" disabled={month >= lastMonth}
            onClick={() => setMonth(nextMonth)}><ChevronRight/></button>
        </div>
        <div className="day-calendar-grid">
          {short.map(label => <span key={label} className="day-calendar-weekday" aria-hidden="true">{label}</span>)}
          {Array.from({ length: dow(month) }, (_, index) => <span key={'space-' + index} aria-hidden="true"/>)}
          {Array.from({ length: monthLength }, (_, index) => {
            const day = add(month, index)
            return (
              <button key={day} type="button" className={saved.has(day) ? 'day-calendar-saved' : undefined}
                aria-label={formatDay(day)} aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
                disabled={day !== today && !saved.has(day)} onClick={() => selectDay(day)}>
                {index + 1}
              </button>
            )
          })}
        </div>
        <div className="day-calendar-footer">
          <span>Точка отмечает сохранённый день</span>
          <button type="button" className="link" onClick={() => selectDay(today)}>Сегодня</button>
        </div>
      </div>
    </dialog>
  )
}
