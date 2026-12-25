import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { blockCategoryName, categoryKey, dateAtNoon, localDay, type DayBlock, type DayCategory, type DaySnapshot } from './dayHistory'
import { time } from './planner'
import { categoryStyle } from './dayCategoryStyle'

import { dayMinute, dragInterval, intervalContains, minuteCell, minutesPerDay, moveDayDrag, normalizeInterval, startDayDrag, type DayDrag, type DayInterval } from './dayIntervals'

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
  categories: DayCategory[]
  viewingToday: boolean
  fact?: boolean
  controls: { editor: ReactNode, inspect: (block: DayBlock) => void, edit: (block: DayBlock) => void, selected?: DayBlock, select: (range: DayInterval) => void, disabled: boolean, selection?: DayInterval }
}

export default function DayChart({ snapshot, categories, viewingToday, fact, controls }: ChartProps) {
  const now = useLocalClock(viewingToday && !fact)
  const live = !fact && viewingToday && localDay(now) === snapshot.day
  const minute = now.getHours() * 60 + now.getMinutes()
  const schedule = snapshot.blocks.map(block => {
    const category = block.category && (categories.find(item => categoryKey(item.name) === categoryKey(block.category?.name ?? '')) ?? block.category)
    return { ...block, ...categoryStyle({ kind: block.kind, category }), categoryName: blockCategoryName(block), source: block }
  })
  const displayOrder = (schedule.at(-1)?.end ?? 0) > minutesPerDay
    ? [schedule[schedule.length - 1], ...schedule.slice(0, -1)]
    : schedule
  const blockAt = (value: number) => schedule.find(block => intervalContains(block, value))
  const active = live ? blockAt(minute) : undefined
  const marker = point(minute + now.getSeconds() / 60, 238)
  const drag = useRef<DayDrag | null>(null)
  const [dragPreview, setPreview] = useState<DayInterval>()
  const preview = drag.current ? dragPreview : controls.selection
  const [hover, setHover] = useState<number>()
  const hoveredBlock = hover === undefined ? undefined : blockAt(hover)
  const selectedBlock = schedule.find(block => block.source === controls.selected)
  const focusedBlock = hover === undefined ? selectedBlock : hoveredBlock
  const pointerMinute = (event: PointerEvent<SVGSVGElement>, captured = false) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) * 600 / rect.width - 300
    const y = (event.clientY - rect.top) * 600 / rect.height - 300
    const radius = Math.hypot(x, y)
    if ((!captured && (radius < 144 || radius > 255)) || radius < 20) return undefined
    return dayMinute(Math.atan2(x, -y) * minutesPerDay / (2 * Math.PI))
  }
  const startDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (controls.disabled || event.button !== 0 || !event.isPrimary) return
    const value = pointerMinute(event)
    if (value === undefined) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = startDayDrag(value, Boolean(fact))
    setPreview(undefined)
    setHover(value)
  }
  const moveDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (!event.isPrimary || controls.disabled) return
    const current = drag.current
    const value = pointerMinute(event, Boolean(current))
    setHover(value)
    if (value === undefined || !current) return
    drag.current = moveDayDrag(current, value)
    setPreview(dragInterval(drag.current, Boolean(fact)))
  }
  const finishDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return
    moveDrag(event)
    const current = drag.current
    drag.current = null
    setPreview(undefined)
    setHover(undefined)
    if (!current.moved) {
      const value = pointerMinute(event, true) ?? dayMinute(current.start)
      const existing = blockAt(value)
      if (existing) controls.inspect(existing.source)
      else controls.select(minuteCell(value))
    } else {
      const interval = dragInterval(current, Boolean(fact))
      if (interval) controls.select(normalizeInterval(interval))
    }
  }
  const cancelDrag = () => {
    drag.current = null
    setPreview(undefined)
    setHover(undefined)
  }

  return (
    <div className="day-layout">
      <div className="day-dial">
        <svg className="day-dial-chart" viewBox="0 0 600 600" aria-hidden="true"
          onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag}
          onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
          onPointerLeave={() => { if (!drag.current) setHover(undefined) }}>
          <circle cx="300" cy="300" r="237" className="day-dial-rim"/>
          <circle cx="300" cy="300" r="143" className="day-dial-core"/>
          {schedule.map(({ start, end, categoryName, color, Icon }) => {
            const icon = point((start + end) / 2, 191)
            const gap = Math.min(2, (end - start) / 8)
            return (
              <g key={start} color={color} className={`day-segment${start === active?.start ? ' is-current' : ''}${start === selectedBlock?.start ? ' is-selected' : ''}${start === hoveredBlock?.start && !preview ? ' is-hovered' : ''}`}>
                <path d={sector(start + gap, end - gap)}><title>{categoryName}</title></path>
                {end - start >= 40 && <Icon x={icon.x - 13} y={icon.y - 13} width={26} height={26}/>}
              </g>
            )
          })}
          {preview && <path className="day-selection" d={sector(preview.start + 0.5, preview.end - 0.5)}/>}
          {hover !== undefined && !hoveredBlock && !preview && <path className="day-selection-hover" d={sector(minuteCell(hover).start, minuteCell(hover).end)}/>}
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
          {preview ? <>
            <span>Выбранный интервал</span>
            <time className="day-archived-date">{clockTime(dayMinute(preview.start))} – {clockTime(dayMinute(preview.end))}</time>
            <small>{time(preview.end - preview.start)}</small>
          </> : focusedBlock ? <>
            <focusedBlock.Icon size={30} style={{ color: focusedBlock.color }} aria-hidden="true"/>
            <span className="day-dial-category" style={{ color: focusedBlock.color }}>{focusedBlock.categoryName}</span>
            <small>{clockTime(focusedBlock.start)} – {clockTime(focusedBlock.end)}</small>
          </> : hover !== undefined ? <>
            <span>Свободное время</span>
            <time>{clockTime(minuteCell(hover).start)}</time>
            <small>Протяни по кругу</small>
          </> : live ? <>
            <span>Сейчас</span>
            <time dateTime={clockTime(minute)}>{clockTime(minute)}</time>
            {active ? <>
              <span className="day-dial-activity" style={{ color: active.color }}><active.Icon aria-hidden="true"/>{active.categoryName}</span>
              <small>до {clockTime(active.end)}</small>
            </> : <small>Свободное время</small>}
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
              <h2>{active.categoryName}</h2>
              <span className="day-interval">{clockTime(active.start)} – {clockTime(active.end)}</span>
            </div>
          </div>
        </div>}
        <p className="day-edit-hint">Протяни по кругу, чтобы выбрать время. Нажми на сектор, чтобы посмотреть задачи.</p>
        {controls.editor}
        <div className="day-agenda">
          <h2>{fact ? "Записи за день" : "День целиком"}</h2>
          {!schedule.length && <p>{fact ? 'За этот день пока нет записей.' : 'На этот день пока ничего не запланировано.'}</p>}
          <ol>
            {displayOrder.map(block => (
              <li className="day-fact-row" key={block.start} aria-current={block === active ? 'true' : undefined} data-selected={block === selectedBlock || undefined}>
                <span className="day-activity-icon" style={{ color: block.color }}><block.Icon aria-hidden="true"/></span>
                <button className="day-agenda-category" type="button" disabled={controls.disabled} aria-pressed={block === selectedBlock} onClick={() => controls.inspect(block.source)}>{block.categoryName}</button>
                <span className="day-interval">{clockTime(block.start)} – {fact && block.end === minutesPerDay ? '24:00' : clockTime(block.end)}</span>
                <button className="icon" type="button" disabled={controls.disabled} aria-label={`Изменить: ${block.categoryName}, ${clockTime(block.start)}`} onClick={() => controls.edit(block.source)}><Pencil/></button>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  )
}
