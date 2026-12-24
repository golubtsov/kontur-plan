import { BedDouble, Box, BriefcaseBusiness, CircleDot, Dumbbell, House, Pencil, Trees, Utensils } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { dateAtNoon, localDay, type DayBlock, type DayKind, type DaySnapshot } from './dayHistory'
import { time } from './planner'

const minutesPerDay = 24 * 60

const activityStyle = {
  home: { color: '#e5b874', Icon: House },
  work: { color: '#b39aff', Icon: BriefcaseBusiness },
  lunch: { color: '#8ac9af', Icon: Utensils },
  sport: { color: '#ec8ca7', Icon: Dumbbell },
  walk: { color: '#86ca9d', Icon: Trees },
  personal: { color: '#bf9eff', Icon: Box },
  other: { color: '#b7b6c9', Icon: CircleDot },
  sleep: { color: '#9a9cee', Icon: BedDouble },
} satisfies Record<DayKind, { color: string, Icon: typeof House }>

const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })

export const clockTime = (minute: number) => {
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

function useLocalClock(enabled: boolean) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    const update = () => setNow(new Date())
    update()
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [enabled])
  return now
}

type ChartProps = {
  snapshot: DaySnapshot
  viewingToday: boolean
  fact?: { editor: ReactNode, edit: (block: DayBlock) => void }
}

export default function DayChart({ snapshot, viewingToday, fact }: ChartProps) {
  const now = useLocalClock(viewingToday && !fact)
  const live = !fact && viewingToday && localDay(now) === snapshot.day
  const minute = now.getHours() * 60 + now.getMinutes()
  const schedule = snapshot.blocks.map(block => ({ ...block, ...activityStyle[block.kind], source: block }))
  const displayOrder = (schedule.at(-1)?.end ?? 0) > minutesPerDay
    ? [schedule[schedule.length - 1], ...schedule.slice(0, -1)]
    : schedule
  const activeMinute = minute < (schedule[0]?.start ?? 0) ? minute + minutesPerDay : minute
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
            const gap = Math.min(2, (end - start) / 8)
            return (
              <g key={start} color={color} className={start === active?.start ? 'day-segment is-current' : 'day-segment'}>
                <path d={sector(start + gap, end - gap)}><title>{label}</title></path>
                {end - start >= 40 && <Icon x={icon.x - 13} y={icon.y - 13} width={26} height={26}/>}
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
            <span>{fact ? "Факт за день" : "Сохранённый день"}</span>
            <time className="day-archived-date" dateTime={snapshot.day}>{shortDate.format(dateAtNoon(snapshot.day))}</time>
            {fact && <small>Записано {time(schedule.reduce((sum, block) => sum + block.end - block.start, 0))}</small>}
          </>}
        </div>
      </div>

      <aside className="day-panel" aria-label={fact ? "Фактические занятия" : "Распорядок дня"}>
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
        {fact?.editor}
        <div className="day-agenda">
          <h2>{fact ? "Записи за день" : "День целиком"}</h2>
          {fact && !schedule.length && <p>За этот день пока нет записей.</p>}
          <ol>
            {displayOrder.map(block => (
              <li className={fact ? "day-fact-row" : undefined} key={block.start} aria-current={block === active ? 'true' : undefined}>
                <span className="day-activity-icon" style={{ color: block.color }}><block.Icon aria-hidden="true"/></span>
                <span>{block.label}</span>
                <span className="day-interval">{clockTime(block.start)} – {fact && block.end === minutesPerDay ? '24:00' : clockTime(block.end)}</span>
                {fact && <button className="icon" type="button" aria-label={`Изменить: ${block.label}, ${clockTime(block.start)}`} onClick={() => fact.edit(block.source)}><Pencil/></button>}
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  )
}
