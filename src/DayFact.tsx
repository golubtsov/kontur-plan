import { invoke } from '@tauri-apps/api/core'
import { Plus, X, Pencil } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import DayChart, { clockTime } from './DayChart'
import { categoryAppearance, categoryColors, categoryIcons, categoryStyle, defaultAppearance } from './dayCategoryStyle'
import { intervalsOverlap, minutesPerDay, subtractInterval, type DayInterval } from './dayIntervals'
import { blockCategoryName, blockTasks, categoryKey, dayKinds, type DayAppearance, type DayBlock, type DayCategory, type DayKind, type DaySnapshot } from './dayHistory'

type Facts = { version: number, blocks: DayBlock[] }
type Editor = { existing?: DayBlock, tasks: string[], categoryName: string, newCategory?: string, appearance?: DayAppearance, start: string, end: string }
const blank: Editor = { tasks: [''], categoryName: dayKinds.other, start: '', end: '' }
const parseTime = (value: string) => {
  const [hour, minute] = value.split(':').map(Number)
  return 60 * hour + minute
}

function DayEditorDialog({ busy, close, children }: { busy: boolean, close: () => void, children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector('select')?.focus()
    return () => element.close()
  }, [])

  return <dialog ref={dialog} className="day-editor-dialog" aria-labelledby="day-editor-title"
    onCancel={event => { event.preventDefault(); if (!busy) close() }}
    onClick={event => { if (!busy && event.target === event.currentTarget) close() }}>
    <div className="inside">
      <button className="icon close" type="button" aria-label="Закрыть редактор" disabled={busy} onClick={close}><X/></button>
      {children}
    </div>
  </dialog>
}

function DayAppearancePicker({ appearance, disabled, change }: {
  appearance: DayAppearance, disabled: boolean, change: (appearance: DayAppearance) => void
}) {
  return <fieldset className="day-appearance-picker" disabled={disabled}>
    <legend>Иконка и цвет</legend>
    <div className="day-icon-grid" role="group" aria-label="Иконка категории">
      {categoryIcons.map(({ id, label, Icon }) => <button key={id} type="button" className="day-icon-choice"
        title={label} aria-label={label} aria-pressed={appearance.icon === id}
        onClick={() => change({ ...appearance, icon: id })}>
        <Icon aria-hidden="true" style={appearance.icon === id ? { color: appearance.color } : undefined}/>
      </button>)}
    </div>
    <div className="day-color-picker" role="group" aria-label="Цвет категории">
      {categoryColors.map(color => <button key={color} type="button" className="day-color-choice" aria-label={`Цвет ${color}`}
        aria-pressed={appearance.color.toLowerCase() === color} style={{ backgroundColor: color }}
        onClick={() => change({ ...appearance, color })}/>)}
      <label className="day-custom-color" title="Выбрать другой цвет">
        <input type="color" aria-label="Произвольный цвет" value={appearance.color}
          onChange={event => change({ ...appearance, color: event.target.value })}/>
      </label>
    </div>
  </fieldset>
}

function DayTaskFields({ tasks, disabled, change }: {
  tasks: string[], disabled: boolean, change: (tasks: string[]) => void
}) {
  const fields = useRef<Array<HTMLInputElement | null>>([])
  const nextFocus = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (nextFocus.current === null) return
    fields.current[nextFocus.current]?.focus()
    nextFocus.current = null
  }, [tasks])

  const addTask = () => {
    const last = tasks.length - 1
    if (last >= 0 && !tasks[last].trim()) {
      fields.current[last]?.focus()
      return
    }
    nextFocus.current = tasks.length
    change([...tasks, ''])
  }

  const finishTask = (index: number) => {
    const task = tasks[index].trim()
    if (!task) return
    const updated = tasks.map((item, position) => position === index ? task : item)
    if (index === tasks.length - 1 || updated[index + 1].trim()) updated.splice(index + 1, 0, '')
    nextFocus.current = index + 1
    change(updated)
  }

  return <fieldset className="day-task-fields" disabled={disabled}>
    <legend>Задачи</legend>
    {tasks.map((task, index) => <div className="day-task-field" key={index}>
      <input ref={element => { fields.current[index] = element }} aria-label={`Задача ${index + 1}`} maxLength={100}
        value={task} placeholder="Что нужно сделать?"
        onChange={event => change(tasks.map((item, position) => position === index ? event.target.value : item))}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          finishTask(index)
        }}/>
      <button className="icon" type="button" aria-label={`Убрать задачу ${index + 1}`}
        onClick={() => change(tasks.filter((_, position) => position !== index))}><X/></button>
    </div>)}
    <button className="link day-add-task" type="button" onClick={addTask}><Plus size={16}/>Добавить задачу</button>
  </fieldset>
}

export default function DayFact({ day, saved }: { day: string, saved: () => void }) {
  const [facts, setFacts] = useState<Facts>()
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

  return <DayEditor snapshot={{ day, blocks: facts.blocks }} viewingToday={false} fact
    save={async blocks => {
      const updated = await invoke<Facts>('save_day_facts', { day, version: facts.version, blocks })
      setFacts(updated)
      saved()
    }}/>
}

export function DayPlan({ snapshot, viewingToday, saved }: {
  snapshot: DaySnapshot, viewingToday: boolean, saved: (snapshot: DaySnapshot) => void
}) {
  return <DayEditor snapshot={snapshot} viewingToday={viewingToday} save={async blocks => {
    saved(await invoke<DaySnapshot>('save_day_plan', { day: snapshot.day, expected: snapshot.blocks, blocks }))
  }}/>
}

function DayEditor({ snapshot, viewingToday, fact = false, save }: {
  snapshot: DaySnapshot, viewingToday: boolean, fact?: boolean, save: (blocks: DayBlock[]) => Promise<void>
}) {
  const [editor, setEditor] = useState<Editor>()
  const [categories, setCategories] = useState<DayCategory[]>([])
  const [categoryLoading, setCategoryLoading] = useState(true)
  const [categoryLoadFailed, setCategoryLoadFailed] = useState(false)
  const [categoryAttempt, retryCategories] = useState(0)
  const [selectedStart, setSelectedStart] = useState<number>()
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const blocks = snapshot.blocks

  useEffect(() => {
    let active = true
    invoke<DayCategory[]>('load_day_categories').then(
      saved => {
        if (active) {
          setCategories(saved)
          setCategoryLoadFailed(false)
          setCategoryLoading(false)
        }
      },
      () => { if (active) { setCategoryLoadFailed(true); setCategoryLoading(false) } },
    )
    return () => { active = false }
  }, [categoryAttempt])

  const availableCategories = [...categories]
  for (const block of blocks) {
    if (block.category && !availableCategories.some(category => categoryKey(category.name) === categoryKey(block.category?.name ?? ''))) {
      availableCategories.push(block.category)
    }
  }

  const resolveCategory = async (value: string, appearance?: DayAppearance, overwrite = false): Promise<Pick<DayBlock, 'kind' | 'label' | 'category'>> => {
    const name = value.trim()
    if (!name) throw 'Введи название категории.'
    const key = categoryKey(name)
    const builtin = (Object.keys(dayKinds) as DayKind[]).find(kind => categoryKey(dayKinds[kind]) === key)
    if (builtin) return { kind: builtin, label: dayKinds[builtin] }
    let category = availableCategories.find(item => categoryKey(item.name) === key)
    if (!category || overwrite) {
      const created = await invoke<DayCategory>('save_day_category', {
        category: { name, style: category?.style ?? 0, appearance: appearance ?? defaultAppearance }, overwrite,
      })
      setCategories(current => current.some(item => categoryKey(item.name) === categoryKey(created.name))
        ? current.map(item => categoryKey(item.name) === categoryKey(created.name) ? created : item)
        : [...current, created])
      category = created
    }
    return { kind: 'other', label: category.name, category }
  }

  const selected = blocks.find(block => block.start === selectedStart)
  const detailsOpen = Boolean(selected && !editor)
  const dismissEditor = useCallback(() => {
    setEditor(undefined)
    setRemoving(false)
    setError('')
  }, [])
  const closeEditor = useCallback(() => {
    dismissEditor()
    setSelectedStart(undefined)
  }, [dismissEditor])

  useEffect(() => {
    if (!detailsOpen || busy) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return
      event.preventDefault()
      closeEditor()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detailsOpen, busy, closeEditor])

  const open = (block?: DayBlock, range?: DayInterval) => {
    if (busy) return
    setError('')
    setRemoving(false)
    if (selectedStart !== block?.start) setSelectedStart(undefined)
    const tasks = block ? blockTasks(block) : []
    setEditor(block ? {
      existing: block, tasks: tasks.length ? tasks : [''], categoryName: blockCategoryName(block),
      start: clockTime(block.start), end: clockTime(block.end),
    } : range ? { ...blank, start: clockTime(range.start), end: clockTime(range.end) } : blank)
  }

  const persist = async (buildBlocks: () => DayBlock[] | Promise<DayBlock[]>) => {
    setBusy(true)
    setError('')
    try {
      await save(await buildBlocks())
      closeEditor()
    } catch (failure) {
      setError(typeof failure === 'string' ? failure : 'Не удалось сохранить записи.')
    } finally {
      setBusy(false)
    }
  }

  const remaining = blocks.filter(block => block !== editor?.existing)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy || categoryLoading || !editor) return
    const start = parseTime(editor.start)
    const end = editor.end === '00:00' ? minutesPerDay : parseTime(editor.end)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start === end || (fact && end < start)) {
      setError('Укажи корректное начало и окончание занятия.')
      return
    }
    const interval = { start, end: end < start ? end + minutesPerDay : end }
    if (fact && remaining.some(block => intervalsOverlap(block, interval))) {
      setError('Занятия пересекаются по времени.')
      return
    }
    const next = fact ? remaining : remaining.flatMap(block => subtractInterval(block, interval))
    void persist(async () => {
      const category = await resolveCategory(editor.newCategory ?? editor.categoryName, editor.appearance, editor.newCategory === undefined && Boolean(editor.appearance))
      const tasks = editor.tasks.map(task => task.trim()).filter(Boolean)
      return [...next, { ...category, tasks, ...interval }]
    })
  }

  const saveCategoryAppearance = async () => {
    if (!editor || busy || categoryLoading || !editor.appearance) return
    setBusy(true)
    setError('')
    try {
      const category = await resolveCategory(editor.newCategory ?? editor.categoryName, editor.appearance, editor.newCategory === undefined)
      setEditor({ ...editor, categoryName: category.label, newCategory: undefined, appearance: undefined })
    } catch (failure) {
      setError(typeof failure === 'string' ? failure : 'Не удалось сохранить категорию.')
    } finally {
      setBusy(false)
    }
  }

  const categorySelection = editor && editor.newCategory === undefined
    ? availableCategories.find(category => categoryKey(category.name) === categoryKey(editor.categoryName))
    : undefined
  const selectedAppearance = editor && editor.newCategory === undefined
    ? categoryStyle({ kind: (Object.keys(dayKinds) as DayKind[]).find(kind => categoryKey(dayKinds[kind]) === categoryKey(editor.categoryName)) ?? 'other', category: categorySelection && (editor.appearance ? { ...categorySelection, appearance: editor.appearance } : categorySelection) })
    : undefined

  const dialog = editor ? (
    <DayEditorDialog busy={busy} close={dismissEditor}>
      <form key={editor.existing?.start ?? "new"} className="day-fact-form" onSubmit={submit}>
        <h2 id="day-editor-title">{editor.existing ? 'Изменить занятие' : fact ? 'Записать занятие' : 'Запланировать занятие'}</h2>
        <label>Категория
          <span className="day-category-select">
            {selectedAppearance && <selectedAppearance.Icon aria-hidden="true" style={{ color: selectedAppearance.color }}/>}
            <select disabled={busy || categoryLoading} value={editor.newCategory === undefined ? (categorySelection?.name ?? editor.categoryName) : ''}
              onChange={event => setEditor({ ...editor, categoryName: event.target.value || editor.categoryName, newCategory: event.target.value ? undefined : '', appearance: event.target.value ? undefined : defaultAppearance })}>
              <optgroup label="Основные категории">
                {Object.values(dayKinds).map(name => <option key={name} value={name}>{name}</option>)}
              </optgroup>
              {availableCategories.length > 0 && <optgroup label="Мои категории">
                {availableCategories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}
              </optgroup>}
              <option value="">+ Новая категория</option>
            </select>
          </span>
        </label>
        {editor.newCategory !== undefined && <div className="day-new-category">
          <input autoFocus aria-label="Название новой категории" disabled={busy || categoryLoading} maxLength={100}
            placeholder="Название категории" value={editor.newCategory}
            onChange={event => setEditor({ ...editor, newCategory: event.target.value })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (editor.newCategory?.trim()) void saveCategoryAppearance()
            }}/>
        </div>}
        {categorySelection && !editor.appearance && <button className="link day-change-appearance" type="button" disabled={busy || categoryLoading}
          onClick={() => setEditor({ ...editor, appearance: categoryAppearance(categorySelection) })}>Изменить иконку и цвет</button>}
        {editor.appearance && <>
          <DayAppearancePicker appearance={editor.appearance} disabled={busy || categoryLoading} change={appearance => setEditor({ ...editor, appearance })}/>
          <div className="day-appearance-actions">
            {editor.newCategory === undefined && <button type="button" className="link" disabled={busy} onClick={() => setEditor({ ...editor, appearance: undefined })}>Отмена</button>}
            <button type="button" className="secondary" disabled={busy || categoryLoading || (editor.newCategory !== undefined && !editor.newCategory.trim())}
              onClick={() => void saveCategoryAppearance()}>{editor.newCategory === undefined ? 'Сохранить оформление' : 'Добавить категорию'}</button>
          </div>
        </>}
        {categoryLoadFailed && <p role="alert">Не удалось загрузить сохранённые категории. <button className="link" type="button" disabled={busy || categoryLoading} onClick={() => { setCategoryLoading(true); retryCategories(attempt => attempt + 1) }}>Повторить</button></p>}
        <DayTaskFields tasks={editor.tasks} disabled={busy} change={tasks => setEditor({ ...editor, tasks })}/>
        <div className="day-fact-times">
          <label>Начало<input type="time" disabled={busy} required value={editor.start}
            onChange={event => setEditor({ ...editor, start: event.target.value })}/></label>
          <label>Окончание<input type="time" disabled={busy} required value={editor.end}
            onChange={event => setEditor({ ...editor, end: event.target.value })}/></label>
        </div>
        <small>{fact ? 'Окончание в 00:00 означает полночь следующего дня.' : 'Выбранный промежуток заменит пересекающиеся части плана.'}</small>
        {error && <p role="alert">{error}</p>}
        {removing ? (
          <div className="actions">
            <span>Удалить запись?</span>
            <button className="secondary" type="button" disabled={busy} onClick={() => setRemoving(false)}>Отмена</button>
            <button className="delete" type="button" disabled={busy} onClick={() => void persist(() => remaining)}>Удалить</button>
          </div>
        ) : (
          <div className="actions">
            {editor.existing && <button className="link" type="button" disabled={busy} onClick={() => setRemoving(true)}>Удалить</button>}
            <button className="secondary" type="button" disabled={busy} onClick={dismissEditor}>Отмена</button>
            <button className="primary" type="submit" disabled={busy || categoryLoading}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
          </div>
        )}
      </form>
    </DayEditorDialog>
  ) : null

  const panel = selected ? (
    <div className="day-current day-block-details">
      <div className="day-block-detail-heading">
        <h2>{blockCategoryName(selected)}</h2>
        <button className="icon" type="button" aria-label="Закрыть список задач" onClick={closeEditor}><X/></button>
      </div>
      <span className="day-interval">{clockTime(selected.start)} – {clockTime(selected.end)}</span>
      <h3>Задачи</h3>
      {blockTasks(selected).length ? <ul className="day-task-list">{blockTasks(selected).map((task, index) => <li key={index}>{task}</li>)}</ul> : <p>Пока нет задач.</p>}
      <button className="secondary" type="button" onClick={() => open(selected)}><Pencil size={16}/>Изменить</button>
    </div>
  ) : (
    <button className="primary" type="button" onClick={() => open()}><Plus/>{fact ? 'Записать занятие' : 'Добавить занятие'}</button>
  )

  const selectionStart = editor ? parseTime(editor.start) : NaN
  const selectionEnd = editor?.end === '00:00' ? minutesPerDay : editor ? parseTime(editor.end) : NaN
  const selection = Number.isFinite(selectionStart) && Number.isFinite(selectionEnd) && selectionStart !== selectionEnd && (!fact || selectionEnd > selectionStart)
    ? { start: selectionStart, end: selectionEnd < selectionStart ? selectionEnd + minutesPerDay : selectionEnd }
    : undefined
  return <>
    <DayChart snapshot={snapshot} categories={availableCategories} viewingToday={viewingToday} fact={fact}
      controls={{ editor: panel, inspect: block => { if (!busy) { closeEditor(); setSelectedStart(block.start) } }, edit: block => open(block), selected, select: range => open(undefined, range), disabled: busy, selection }}/>
    {dialog}
  </>
}
