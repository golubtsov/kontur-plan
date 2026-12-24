import { invoke } from '@tauri-apps/api/core'
import { Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import DayChart, { clockTime } from './DayChart'
import type { DayBlock, DayKind } from './dayHistory'

const kinds: Record<DayKind, string> = {
  home: 'Дом и быт',
  work: 'Работа',
  lunch: 'Обед',
  sport: 'Спорт',
  walk: 'Прогулка',
  personal: 'Личные проекты',
  sleep: 'Сон',
  other: 'Другое',
}

type Facts = { version: number, blocks: DayBlock[] }
type Editor = { existing?: DayBlock, label: string, kind: DayKind, start: string, end: string }
const blank: Editor = { label: '', kind: 'other', start: '', end: '' }
const parseTime = (value: string) => {
  const [hour, minute] = value.split(':').map(Number)
  return 60 * hour + minute
}

export default function DayFact({ day, saved }: { day: string, saved: () => void }) {
  const [facts, setFacts] = useState<Facts>()
  const [editor, setEditor] = useState<Editor>()
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)

  useEffect(() => {
    let active = true
    invoke<Facts>('load_day_facts', { day }).then(
      data => { if (active) setFacts(data) },
      () => { if (active) setError('Не удалось прочитать записи за этот день.') },
    )
    return () => { active = false }
  }, [day, attempt])

  if (!facts) return error ? (
    <p role="alert">{error} <button className="link" onClick={() => { setError(''); retry(n => n + 1) }}>Повторить</button></p>
  ) : <p role="status">Загружаем записи…</p>

  const open = (block?: DayBlock) => {
    setError('')
    setRemoving(false)
    setEditor(block ? {
      existing: block, label: block.label, kind: block.kind,
      start: clockTime(block.start), end: clockTime(block.end),
    } : blank)
  }

  const persist = async (blocks: DayBlock[]) => {
    setBusy(true)
    setError('')
    try {
      const updated = await invoke<Facts>('save_day_facts', { day, version: facts.version, blocks })
      setFacts(updated)
      setEditor(undefined)
      setRemoving(false)
      saved()
    } catch (failure) {
      setError(typeof failure === 'string' ? failure : 'Не удалось сохранить записи.')
    } finally {
      setBusy(false)
    }
  }

  const remaining = facts.blocks.filter(block => block !== editor?.existing)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !editor) return
    const start = parseTime(editor.start)
    // As an end time, midnight belongs to the end of this date.
    const end = editor.end === '00:00' ? 1440 : parseTime(editor.end)
    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
      setError('Время окончания должно быть позже начала.')
      return
    }
    if (remaining.some(block => start < block.end && end > block.start)) {
      setError('Занятия пересекаются по времени.')
      return
    }
    void persist([...remaining, { start, end, label: editor.label.trim() || kinds[editor.kind], kind: editor.kind }])
  }

  const form = editor ? (
    <form key={editor.existing?.start ?? "new"} className="day-current day-fact-form" onSubmit={submit}>
      <h2>{editor.existing ? 'Изменить занятие' : 'Записать занятие'}</h2>
      <label>Название<input autoFocus disabled={busy} maxLength={100} value={editor.label} placeholder={kinds[editor.kind]}
        onChange={event => setEditor({ ...editor, label: event.target.value })}/></label>
      <label>Категория<select disabled={busy} value={editor.kind}
        onChange={event => setEditor({ ...editor, kind: event.target.value as DayKind })}>
        {Object.entries(kinds).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
      </select></label>
      <div className="day-fact-times">
        <label>Начало<input type="time" disabled={busy} required value={editor.start}
          onChange={event => setEditor({ ...editor, start: event.target.value })}/></label>
        <label>Окончание<input type="time" disabled={busy} required value={editor.end}
          onChange={event => setEditor({ ...editor, end: event.target.value })}/></label>
      </div>
      <small>Окончание в 00:00 означает полночь следующего дня.</small>
      {error && <p role="alert">{error}</p>}
      {removing ? (
        <div className="actions">
          <span>Удалить запись?</span>
          <button className="secondary" type="button" disabled={busy} onClick={() => setRemoving(false)}>Отмена</button>
          <button className="delete" type="button" disabled={busy} onClick={() => void persist(remaining)}>Удалить</button>
        </div>
      ) : (
        <div className="actions">
          {editor.existing && <button className="link" type="button" disabled={busy} onClick={() => setRemoving(true)}>Удалить</button>}
          <button className="secondary" type="button" disabled={busy} onClick={() => setEditor(undefined)}>Отмена</button>
          <button className="primary" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      )}
    </form>
  ) : (
    <button className="primary" type="button" onClick={() => open()}><Plus/>Записать занятие</button>
  )

  return <DayChart snapshot={{ day, blocks: facts.blocks }} viewingToday={false}
    fact={{ editor: form, edit: block => { if (!busy) open(block) } }}/>
}
