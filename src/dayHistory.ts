import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'

export type DayKind = 'home' | 'work' | 'lunch' | 'sport' | 'walk' | 'personal' | 'sleep'
export type DayBlock = { start: number, end: number, label: string, kind: DayKind }
export type DaySnapshot = { day: string, blocks: DayBlock[] }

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
    retryCapture: () => retry(count => count + 1),
  }
}
