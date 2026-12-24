import { BedDouble, Box, BriefcaseBusiness, CalendarDays, Dumbbell, House, Trees, Utensils } from 'lucide-react'
import { useEffect, useState } from 'react'
import './day.css'

const minutesPerDay = 24 * 60

const activities = [
  { start: 6 * 60, label: 'Дом и быт', color: '#e5b874', Icon: House },
  { start: 8 * 60, label: 'Работа', color: '#b39aff', Icon: BriefcaseBusiness },
  { start: 12 * 60, label: 'Обед', color: '#8ac9af', Icon: Utensils },
  { start: 13 * 60, label: 'Работа', color: '#b39aff', Icon: BriefcaseBusiness },
  { start: 17 * 60, label: 'Спорт', color: '#ec8ca7', Icon: Dumbbell },
  { start: 18 * 60, label: 'Прогулка', color: '#86ca9d', Icon: Trees },
  { start: 20 * 60, label: 'Личные проекты', color: '#bf9eff', Icon: Box },
  { start: 22 * 60, label: 'Сон', color: '#9a9cee', Icon: BedDouble },
]

const schedule = activities.map((activity, index) => ({
  ...activity,
  end: activities[index + 1]?.start ?? minutesPerDay + activities[0].start,
}))
const displayOrder = [schedule[schedule.length - 1], ...schedule.slice(0, -1)]
const today = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })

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

export default function Day() {
  const now = useLocalClock()
  const minute = now.getHours() * 60 + now.getMinutes()
  const activeMinute = minute < schedule[0].start ? minute + minutesPerDay : minute
  const active = schedule.find(block => activeMinute >= block.start && activeMinute < block.end)!
  const marker = point(minute + now.getSeconds() / 60, 238)

  return (
    <section className="day-view" aria-labelledby="day-title">
      <div className="day-heading">
        <h1 id="day-title">День</h1>
        <span className="day-date"><CalendarDays aria-hidden="true" size={17}/>{today.format(now)}</span>
      </div>

      <div className="day-layout">
        <div className="day-dial">
          <svg className="day-dial-chart" viewBox="0 0 600 600" aria-hidden="true">
            <circle cx="300" cy="300" r="237" className="day-dial-rim"/>
            <circle cx="300" cy="300" r="143" className="day-dial-core"/>
            {schedule.map(({ start, end, label, color, Icon }) => {
              const icon = point((start + end) / 2, 191)
              return (
                <g key={start} color={color} className={start === active.start ? 'day-segment is-current' : 'day-segment'}>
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
            <circle className="day-marker-halo" cx={marker.x} cy={marker.y} r="13" />
            <circle className="day-marker" cx={marker.x} cy={marker.y} r="7" />
          </svg>
          <div className="day-dial-readout">
            <span>Сейчас</span>
            <time dateTime={clockTime(minute)}>{clockTime(minute)}</time>
            <span className="day-dial-activity" style={{ color: active.color }}><active.Icon aria-hidden="true"/>{active.label}</span>
            <small>до {clockTime(active.end)}</small>
          </div>
        </div>

        <aside className="day-panel" aria-label="Распорядок дня">
          <div className="day-current">
            <span className="day-current-label">Текущий блок</span>
            <div className="day-current-detail">
              <span className="day-activity-icon" style={{ color: active.color }}><active.Icon aria-hidden="true"/></span>
              <div>
                <h2>{active.label}</h2>
                <span className="day-interval">{clockTime(active.start)} – {clockTime(active.end)}</span>
              </div>
            </div>
          </div>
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
    </section>
  )
}
