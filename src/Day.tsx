import { CalendarDays } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import HistoryCalendar from './HistoryCalendar'
import DayFact, { DayPlan } from './DayFact'
import { formatDay, type DaySnapshot, type useDayHistory } from './dayHistory'
import './day.css'

export default function Day({ history }: { history: ReturnType<typeof useDayHistory> }) {
  const [selected, select] = useState('')
  const [view, setView] = useState<'plan' | 'fact'>('plan')
  const [calendarOpen, openCalendar] = useState(false)
  const [dates, setDates] = useState<string[]>([])
  const [listFailed, setListFailed] = useState(false)
  const [archived, setArchived] = useState<{ day: string, snapshot: DaySnapshot | null }>()
  const [loadFailed, setLoadFailed] = useState('')
  const [attempt, retry] = useState(0)
  const day = selected || history.day
  const viewingToday = day === history.day

  useEffect(() => {
    let active = true
    setListFailed(false)
    invoke<string[]>('list_days').then(
      days => { if (active) setDates(days) },
      () => { if (active) setListFailed(true) },
    )
    return () => { active = false }
  }, [history.day, history.snapshot, attempt])

  useEffect(() => {
    if (viewingToday) return
    let active = true
    setArchived(undefined)
    setLoadFailed('')
    invoke<DaySnapshot | null>('load_day', { day }).then(
      snapshot => { if (active) setArchived({ day, snapshot }) },
      () => { if (active) setLoadFailed(day) },
    )
    return () => { active = false }
  }, [day, viewingToday, attempt])

  const snapshot = viewingToday ? history.snapshot : archived?.day === day ? archived.snapshot : undefined
  const failed = viewingToday ? history.captureFailed : loadFailed === day
  const dateLabel = formatDay(day)

  return (
    <section className="day-view" aria-labelledby="day-title">
      <div className="day-heading">
        <h1 id="day-title">День</h1>
        <div className="day-switch" role="group" aria-label="Распорядок дня">
          <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>План</button>
          <button type="button" aria-pressed={view === 'fact'} onClick={() => setView('fact')}>Факт</button>
        </div>
        <div className="day-controls">
          <span className="day-date"><CalendarDays aria-hidden="true" size={17}/><time dateTime={day}>{dateLabel}</time></span>
          <button className="secondary day-history" type="button" aria-haspopup="dialog" onClick={() => openCalendar(true)}>
            <CalendarDays aria-hidden="true" size={17}/>История
          </button>
        </div>
      </div>
      {calendarOpen && <HistoryCalendar dates={dates} selected={day} today={history.day}
        choose={date => select(date === history.day ? '' : date)}
        close={() => openCalendar(false)}/>}
      {listFailed && <p role="alert">Не удалось открыть список дней. <button className="link" onClick={() => retry(n => n + 1)}>Повторить</button></p>}
      {view === 'fact' ? <DayFact key={day} day={day} saved={() => setDates(old => old.includes(day) ? old : [...old, day])}/> :
        snapshot ? <DayPlan key={day} snapshot={snapshot} viewingToday={viewingToday} saved={updated => {
          if (viewingToday) history.updateSnapshot(updated)
          else setArchived(current => current?.day === day ? { day, snapshot: updated } : current)
        }}/> : failed ? (
        <p role="alert">
          {viewingToday ? 'Не удалось сохранить сегодняшний распорядок.' : 'Не удалось открыть сохранённый день.'}{' '}
          <button className="link" onClick={viewingToday ? history.retryCapture : () => retry(n => n + 1)}>Повторить</button>
        </p>
      ) : <p role="status">{snapshot === null ? 'Для этой даты нет сохранённого распорядка.' : 'Загружаем распорядок…'}</p>}
    </section>
  )
}
