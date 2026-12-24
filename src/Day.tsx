import { BedDouble, Box, BriefcaseBusiness, CalendarDays, Dumbbell, House, Trees, Utensils } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { localDay, type DayKind, type DaySnapshot, type useDayHistory } from './dayHistory'
import './day.css'

const minutesPerDay = 24 * 60

const activityStyle = {
  home: { color: '#e5b874', Icon: House },
  work: { color: '#b39aff', Icon: BriefcaseBusiness },
  lunch: { color: '#8ac9af', Icon: Utensils },
  sport: { color: '#ec8ca7', Icon: Dumbbell },
  walk: { color: '#86ca9d', Icon: Trees },
  personal: { color: '#bf9eff', Icon: Box },
  sleep: { color: '#9a9cee', Icon: BedDouble },
} satisfies Record<DayKind, { color: string, Icon: typeof House }>

const dateFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })
const dateAtNoon = (day: string) => new Date(day + 'T12:00:00')

const clockTime = (minute: number) => {
  const hour = Math.floor(minute / 60) % 24
  return [hour, Math.floor(minute) % 60].map(part => String(part).padStart(2, '0')).join(':')
}

function point(minute: number, radius: number) {
  const radians = minute * 2 * Math.PI / minutesPerDay
  return { x: 300 + Math.sin(radians) * radius, y: 300 - Math.cos(radians) * radius }
}

function sector(start: number, end: number) {
  const outside = 236
  const inside = 144
  const a = point(start, outside)
  const b = point(end, outside)
  const c = point(end, inside)
  const d = point(start, inside)
  const large = end - start > minutesPerDay / 2 ? 1 : 0
  return `M ${a.x} ${a.y} A ${outside} ${outside} 0 ${large} 1 ${b.x} ${b.y}
    L ${c.x} ${c.y} A ${inside} ${inside} 0 ${large} 0 ${d.x} ${d.y} Z`
}

function useLocalClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  return now
}

export default function Day({ history }: { history: ReturnType<typeof useDayHistory> }) {
  const [selected, select] = useState('')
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
  const dayDate = dateAtNoon(day)
  const dateLabel = dateFormat.format(dayDate)

  return (
    <section className="day-view" aria-labelledby="day-title">
      <div className="day-heading">
        <h1 id="day-title">День</h1>
        <div className="day-controls">
          <span className="day-date"><CalendarDays aria-hidden="true" size={17}/><time dateTime={day}>{dateLabel}</time></span>
          <label className="day-history">
            <span>История</span>
            <select value={viewingToday ? '' : selected} onChange={event => select(event.target.value)}>
              <option value="">Сегодня</option>
              {dates.filter(date => date !== history.day).map(date => (
                <option key={date} value={date}>{dateFormat.format(dateAtNoon(date))}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {listFailed && <p role="alert">Не удалось открыть список дней. <button className="link" onClick={() => retry(n => n + 1)}>Повторить</button></p>}
      {snapshot ? <DayChart snapshot={snapshot} viewingToday={viewingToday}/> : failed ? (
        <p role="alert">
          {viewingToday ? 'Не удалось сохранить сегодняшний распорядок.' : 'Не удалось открыть сохранённый день.'}{' '}
          <button className="link" onClick={viewingToday ? history.retryCapture : () => retry(n => n + 1)}>Повторить</button>
        </p>
      ) : <p role="status">{snapshot === null ? 'Для этой даты нет сохранённого распорядка.' : 'Загружаем распорядок…'}</p>}
      {viewingToday && snapshot && !listFailed && dates.every(date => date === history.day) &&
        <p className="day-history-empty">Прошлые дни появятся здесь после сохранения распорядка в другие даты.</p>}
    </section>
  )
}

function DayChart({ snapshot, viewingToday }: { snapshot: DaySnapshot, viewingToday: boolean }) {
  const now = useLocalClock()
  const live = viewingToday && localDay(now) === snapshot.day
  const minute = now.getHours() * 60 + now.getMinutes()
  const schedule = snapshot.blocks.map(block => ({ ...block, ...activityStyle[block.kind] }))
  const displayOrder = schedule[schedule.length - 1].end > minutesPerDay
    ? [schedule[schedule.length - 1], ...schedule.slice(0, -1)]
    : schedule
  const activeMinute = minute < schedule[0].start ? minute + minutesPerDay : minute
  const active = live ? schedule.find(block => activeMinute >= block.start && activeMinute < block.end) : undefined
  const marker = point(minute + now.getSeconds() / 60, 238)

  return (
      <div className="day-layout">
        <div className="day-dial">
          <svg className="day-dial-chart" viewBox="0 0 600 600" aria-hidden="true">
            <circle cx="300" cy="300" r="237" className="day-dial-rim"/>
            <circle cx="300" cy="300" r="143" className="day-dial-core"/>
            {schedule.map(({ start, end, label, color, Icon }) => {
              const icon = point((start + end) / 2, 191)
              return (
                <g key={start} color={color} className={start === active?.start ? 'day-segment is-current' : 'day-segment'}>
                  <path d={sector(start + 2, end - 2)} />
                  <Icon x={icon.x - 13} y={icon.y - 13} width={26} height={26}>
                    <title>{label}</title>
                  </Icon>
                </g>
              )
            })}
            {Array.from({ length: 24 }, (_, hour) => {
              const tickStart = point(hour * 60, 244)
              const tickEnd = point(hour * 60, hour % 6 === 0 ? 253 : 249)
              const label = point(hour * 60, 274)
              return (
                <g key={hour} className={hour % 6 === 0 ? 'day-hour is-major' : 'day-hour'}>
                  <line x1={tickStart.x} y1={tickStart.y} x2={tickEnd.x} y2={tickEnd.y} />
                  <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central">{String(hour).padStart(2, '0')}</text>
                </g>
              )
            })}
            {live && <>
              <circle className="day-marker-halo" cx={marker.x} cy={marker.y} r="13" />
              <circle className="day-marker" cx={marker.x} cy={marker.y} r="7" />
            </>}
          </svg>
          <div className="day-dial-readout">
            {active ? <>
              <span>Сейчас</span>
              <time dateTime={clockTime(minute)}>{clockTime(minute)}</time>
              <span className="day-dial-activity" style={{ color: active.color }}><active.Icon aria-hidden="true"/>{active.label}</span>
              <small>до {clockTime(active.end)}</small>
            </> : <>
              <span>Сохранённый день</span>
              <time className="day-archived-date" dateTime={snapshot.day}>{shortDate.format(dateAtNoon(snapshot.day))}</time>
            </>}
          </div>
        </div>

        <aside className="day-panel" aria-label="Распорядок дня">
          {active && <div className="day-current">
            <span className="day-current-label">Текущий блок</span>
            <div className="day-current-detail">
              <span className="day-activity-icon" style={{ color: active.color }}><active.Icon aria-hidden="true"/></span>
              <div>
                <h2>{active.label}</h2>
                <span className="day-interval">{clockTime(active.start)} – {clockTime(active.end)}</span>
              </div>
            </div>
          </div>}
          <div className="day-agenda">
            <h2>День целиком</h2>
            <ol>
              {displayOrder.map(block => (
                <li key={block.start} aria-current={block === active ? 'true' : undefined}>
                  <span className="day-activity-icon" style={{ color: block.color }}><block.Icon aria-hidden="true"/></span>
                  <span>{block.label}</span>
                  <span className="day-interval">{clockTime(block.start)} – {clockTime(block.end)}</span>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
  )
}
