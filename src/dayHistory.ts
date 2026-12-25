import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import type { DayInterval } from './dayIntervals'

export type DayKind = 'home' | 'work' | 'lunch' | 'sport' | 'walk' | 'personal' | 'sleep' | 'other'
export type DayAppearance = { icon: string, color: string }
export type DayCategory = { name: string, style: number, appearance?: DayAppearance }
export type DayBlock = DayInterval & { label: string, kind: DayKind, category?: DayCategory, tasks?: string[] }
export const dayKinds: Record<DayKind, string> = {
  home: 'Дом и быт',
  work: 'Работа',
  lunch: 'Обед',
  sport: 'Спорт',
  walk: 'Прогулка',
  personal: 'Личные проекты',
  sleep: 'Сон',
  other: 'Другое',
}

export const categoryKey = (name: string) => name.trim().toLowerCase()

export const blockCategoryName = (block: DayBlock) => block.category?.name ?? dayKinds[block.kind]

export function blockTasks(block: DayBlock): string[] {
  return block.tasks ?? (block.label.trim() !== blockCategoryName(block) ? [block.label] : [])
}

export type DaySnapshot = { day: string, blocks: DayBlock[] }

const dateFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const dateAtNoon = (day: string) => new Date(day + 'T12:00:00')
export const formatDay = (day: string) => dateFormat.format(dateAtNoon(day))

export function localDay(now: Date) {
  return [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

export function useDayHistory() {
  const [day, setDay] = useState(() => localDay(new Date()))
  const [capture, setCapture] = useState<{ day: string, snapshot?: DaySnapshot }>()
  const [attempt, retry] = useState(0)

  useEffect(() => {
    const update = () => setDay(localDay(new Date()))
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])

  useEffect(() => {
    let active = true
    setCapture(undefined)
    invoke<DaySnapshot>('capture_day', { day }).then(
      snapshot => { if (active) setCapture({ day, snapshot }) },
      () => { if (active) setCapture({ day }) },
    )
    return () => { active = false }
  }, [day, attempt])

  const current = capture?.day === day ? capture : undefined
  return {
    day,
    snapshot: current?.snapshot,
    captureFailed: Boolean(current && !current.snapshot),
    updateSnapshot: (snapshot: DaySnapshot) => setCapture(current => current?.day === snapshot.day ? { day: snapshot.day, snapshot } : current),
    retryCapture: () => retry(count => count + 1),
  }
}
