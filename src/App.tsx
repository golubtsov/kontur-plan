'use client'
import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  LayoutGrid, FolderKanban, ChartNoAxesColumn, CircleHelp, Settings, Plus, X, Ellipsis, Printer,
  Box, CodeXml, Cpu, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Clock3, Check, WandSparkles, SlidersHorizontal,
  Trash2, Pencil, Pause, Play, CalendarDays, CircleCheck, Repeat2,
  BookOpen, Undo2, LockKeyhole, Layers, RotateCcw, Search
} from 'lucide-react'
import {
  type Project,type Task,type State,type Block,todayISO,add,dow,dayNum,monday,days,short,
  date,range,time,sum,spent,left,finished,progress,nextWorkday,seed,schedule,stamp,record,defer,config
} from './planner'
const categories=['3D-печать','Моделирование','Программирование','Электроника']
const icons=[Printer,Box,CodeXml,Cpu]
const colors=['#bb9aff','#79bbff','#57dfbd','#ffad70']
const ranks=['','Низкий','Средний','Высокий']
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('')
const openSource=(event:React.MouseEvent<HTMLAnchorElement>)=>{
  event.preventDefault()
  void openUrl(event.currentTarget.href).catch(()=>window.alert('Не удалось открыть источник.'))
}
const tone=(p:Project)=>({'--tone':colors[p.category]} as CSSProperties)
const blankTask=():Task=>({id:uid(),name:'',minutes:45,logs:[]})
const blankProject=():Project=>({id:uid(),name:'',category:0,priority:2,tasks:[blankTask()]})
const weekFor=(s:State,n:string)=>dow(n)>4||dow(n)===4&&s.projects.length&&s.projects.every(p=>p.example)&&s.projects.some(p=>p.tasks.some(t=>t.after===add(monday(n),7)))?add(monday(n),7):monday(n)
type Modal={kind:'project'|'settings'|'method'|'profile'|'auto'|'edit'|'block'|'remove'|'newTask'|'import',pid?:string,b?:Block,day?:string,imported?:State}
const pages=['Обзор','Проекты','Статистика']
const glyphs=[LayoutGrid,FolderKanban,ChartNoAxesColumn]
const cat=(p:Project)=>{const Icon=icons[p.category];return <span className="category"><Icon size={16}/>{categories[p.category]}</span>}
function Rank({p}:{p:Project}){return <span className={'rank r'+p.priority} role="img" aria-label={ranks[p.priority]+' приоритет'} title={ranks[p.priority]+' приоритет'}><i/><i/><i/></span>}
function Progress({p}:{p:Project}){
  return <div className="progress" title={"По времени выполнено "+time(sum(p.tasks.map(spent)))+" из "+time(sum(p.tasks.map(t=>t.minutes)))}><div className="row between"><span>{p.tasks.filter(t=>!left(t)).length} из {p.tasks.length} {p.tasks.length%10===1&&p.tasks.length%100!==11?'этапа':'этапов'}</span><b>{progress(p)}%</b></div>
    <div className="track"><i style={{width:progress(p)+'%'}}/></div></div>
}
function ModalFrame({children,close,wide=false}:{children:ReactNode,close:()=>void,wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[])
  return <dialog ref={ref} className={wide?'wide':''} aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="inside"><button aria-label="Закрыть" className="icon close" onClick={close}><X/></button>{children}</div>
  </dialog>
}
function Heading({children}:{children:ReactNode}){return <h2 id="dialog-title">{children}</h2>}
function ProjectCard({p,open,edit}:{p:Project,open:()=>void,edit:()=>void}){
  return <article className="project" style={tone(p)}>
    <button className="cardMain" onClick={open}>
      {cat(p)}<div className="drawing"><img alt="" src={'/project-'+p.category+'.svg'}/></div>
      <div className="projectName">{p.name}</div>
      <Progress p={p}/>
    </button>
    <button className="icon menu" title={'Изменить проект «'+p.name+'»'} aria-label={'Изменить проект «'+p.name+'»'} onClick={edit}><Ellipsis size={20}/></button>
    {(p.paused||finished(p))&&<span className="status">{finished(p)?'Готово':'На паузе'}</span>}
  </article>
}
function BlockCard({b,open,toggle}:{b:Block,open:()=>void,toggle:()=>void}){
  return <article style={tone(b.p)} className={'block'+(b.done?' done':'')}>
    <button className="blockbody" onClick={open}>
      <span className="tag" title={b.p.name}><i/><span>{b.p.name}</span></span>
      <span className="taskTitle">{b.t.name}</span>
      <span className="bottom"><Clock3 size={14}/>{time(b.amount)}
      {b.carry?<span className="carry" title="Перенесено с прошлого дня"><Repeat2 size={15}/></span>:b.amount!==b.t.minutes&&<span className="muted">из {time(b.t.minutes)}</span>}
      <Rank p={b.p}/></span>
    </button>
    <button className={'tick'+(b.done?' on':'')} onClick={toggle} aria-label={(b.done?'Отменить выполнение — ':'Выполнить — ')+b.t.name} title={b.done?'Отменить выполнение':'Отметить '+time(b.amount)+' сегодня'}>{b.done&&<Check size={14}/>}</button>
  </article>
}
function CalendarNav({start,now,move}:{start:string,now:string,move:(d:string)=>void}){
  return <div className="weeknav"><button className="icon" aria-label="Предыдущая неделя" onClick={()=>move(add(start,-7))}><ChevronLeft/></button>
    <button className="range" title="К текущей неделе" onClick={()=>move(monday(now))}>{range(start)}{start.slice(0,4)!==now.slice(0,4)?' '+start.slice(0,4):''}</button>
    <button className="icon" aria-label="Следующая неделя" onClick={()=>move(add(start,7))}><ChevronRight/></button>
  </div>
}
function Method({reserve,limit}:{reserve:number,limit:number}){
  return <>
    <Heading>Как устроен план</Heading>
    <div className="read">
      <h3>Ставь конкретные задачи</h3>
      <p>Для каждого проекта запиши действия в порядке выполнения. Например, «Измерить плату» и «Нарисовать эскиз». Перед началом недели проверь, что у каждого активного проекта есть следующий шаг.</p>
      <a href="https://gettingthingsdone.com/what-is-gtd/" onClick={openSource}>Дэвид Аллен · Getting Things Done</a>
      <h3>Планируй время блоками</h3>
      <p>Укажи, сколько минут займёт работа руками. Для 3D-печати сюда входят подготовка и проверка детали. Ожидание окончания печати можно учесть, назначив следующий этап на другой день.</p>
      <a href="https://www.timeblockplanner.com/" onClick={openSource}>Кэл Ньюпорт · The Time-Block Planner</a>
      <h3>Ограничь параллельную работу</h3>
      <p>Планировщик ограничивает число проектов в день. Сначала он рассматривает перенесённые и уже начатые этапы. Приоритет проекта даёт ему больше времени, а выполненная по плану часть освобождает место другим проектам.</p>
      <a href="https://kanbanguides.org/the-kanban-guide/2025.5/" onClick={openSource}>The Kanban Guide · Управление незавершённой работой</a>
      <h3>Твои настройки</h3>
      <p>Сейчас резерв на каждый рабочий день составляет {time(reserve)}, лимит проектов в день — {limit}. Это настраиваемые параметры приложения. Если осталось меньше 25 минут, планировщик старается не начинать длинный этап.</p>
      <p>Нажатие на квадрат записывает блок за сегодня по времени Барнаула. Нажми на саму задачу, чтобы отметить часть работы или изменить дату. Незавершённые этапы автоматически займут ближайшее свободное время, в том числе на следующей неделе.</p>
    </div>
  </>
}
function Statistics({s,blocks,start,now,nav,open,move}:{move:(d:string)=>void,s:State,blocks:Block[],start:string,now:string,nav:ReactNode,open:(p:Project)=>void}){
  const logs=blocks.filter(b=>b.done&&b.day>=start&&b.day<=add(start,6))
  const spentDay=Array.from({length:7},(_,i)=>sum(logs.filter(b=>b.day===add(start,i)).map(b=>b.amount)))
  const max=Math.max(...spentDay,...s.budgets,1)
  const count=s.projects.flatMap(p=>p.tasks).filter(t=>!left(t)&&t.logs.length&&t.logs.at(-1)!.day>=start&&t.logs.at(-1)!.day<=add(start,6)).length
  return <>
    <div className="row between section"><h1>Статистика</h1>{nav}</div>
    <div className="stats">
      <article className="panel"><h3>Время за неделю</h3><h1>{time(sum(spentDay))}</h1>
        <div className="chart">{spentDay.map((m,i)=><div className="barCol" key={i}><small>{m?time(m):'—'}</small><i style={{height:Math.max(2,m/max*140)}}/><small>{short[i]}</small></div>)}</div>
        <p>Завершено этапов за неделю — {count}</p>
      </article>
      <article className="panel"><h3>Время по проектам</h3>
        {s.projects.map(p=><button className="statRow" style={tone(p)} key={p.id} onClick={()=>open(p)}>
          <span className="tag"><i/>{p.name}</span><b>{time(sum(logs.filter(b=>b.p.id===p.id).map(b=>b.amount)))}</b>
        </button>)}{!s.projects.length&&<p>Здесь появятся твои проекты.</p>}
      </article>
    </div>
    <h2 className="spaced">История работы</h2>
    {!logs.length?<p>За эту неделю пока нет отметок о работе.</p>:logs.sort((a,b)=>b.day.localeCompare(a.day)).map(b=><button key={b.t.id+b.day} className="history" style={tone(b.p)} onClick={()=>open(b.p)}><small>{date(b.day)}</small><span>{b.t.name}</span><span className="tag" title={b.p.name}><i/><span>{b.p.name}</span></span><b>{time(b.amount)}</b></button>)}
    {start!==monday(now)&&<button className="textbutton" onClick={()=>move(monday(now))}>Текущая неделя</button>}
  </>
}
type Save=(s:State,message:string,focus?:string)=>void
function Editor({s,initial,save,cancel,remove,fresh}:{fresh:boolean,s:State,initial:Project,save:Save,cancel:()=>void,remove:()=>void}){
  const [p,set]=useState<Project>(initial)
  const updating=s.projects.some(x=>x.id===initial.id)
  const examples=s.projects.some(x=>x.example)
  const [clean,setClean]=useState(fresh&&examples)
  const [askTask,ask]=useState<string>()
  const [error,fail]=useState('')
  const patch=(next:Partial<Project>)=>{set({...p,...next});fail('')}
  const change=(t:Task,data:Partial<Task>)=>patch({tasks:p.tasks.map(z=>z.id===t.id?{...t,...data}:z)})
  const shift=(i:number,step:number)=>{const a=[...p.tasks];a.splice(i+step,0,...a.splice(i,1));patch({tasks:a})}
  const drop=(id:string)=>{patch({tasks:p.tasks.filter(t=>t.id!==id)});ask(undefined)}
  const submit=(event:React.FormEvent)=>{
    event.preventDefault()
    if(!p.name.trim())return fail('Укажи название проекта.')
    const rows=p.tasks.length===1&&!p.tasks[0].name.trim()&&!p.tasks[0].logs.length&&!updating?[]:p.tasks
    if(rows.some(t=>!t.name.trim()))return fail('Заполни название этапа или убери пустую строку.')
    if(rows.some(t=>!Number.isInteger(t.minutes)||t.minutes<Math.max(1,spent(t))||t.minutes>6000))return fail('Длительность должна быть не меньше уже отмеченного времени и не больше 6 000 минут.')
    const project={...p,example:false,name:p.name.trim(),tasks:rows.map(t=>({...t,name:t.name.trim()}))}
    const projects=updating?s.projects.map(x=>x.id===p.id?project:x):[project,...s.projects.filter(x=>!clean||!x.example)]
    const next={...s,projects}
    const now=todayISO()
    const first=schedule(next,now,add(now,90)).find(b=>!b.done&&b.p.id===project.id)
    save(next,(updating?'Изменения сохранены':'Проект добавлен')+(first?' · '+date(first.day):''),first?.day)
  }
  return <form onSubmit={submit}>
    <Heading>{updating?'Изменить проект':'Новый проект'}</Heading>
    <label>Название проекта<input autoFocus required maxLength={70} placeholder="Например, подставка для телефона" value={p.name} onChange={e=>patch({name:e.target.value})}/></label>
    <div className="fields">
      <label>Направление<select value={p.category} onChange={e=>patch({category:+e.target.value})}>{categories.map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>
      <label>Приоритет<select value={p.priority} onChange={e=>patch({priority:+e.target.value})}>{[3,2,1].map(i=><option key={i} value={i}>{ranks[i]}</option>)}</select></label>
    </div>
    <div className="row between spaced"><h3>Этапы</h3><small>{time(sum(p.tasks.map(t=>t.minutes)))}</small></div>
    <p className="hint">Планировщик соблюдает порядок этапов. Длительность укажи в минутах.</p>
    {p.tasks.map((t,i)=><React.Fragment key={t.id}>
      <div className="editorRow">
        <div className="sort"><button disabled={!i} type="button" aria-label="Переместить выше" onClick={()=>shift(i,-1)}><ChevronUp size={14}/></button><button disabled={i===p.tasks.length-1} type="button" aria-label="Переместить ниже" onClick={()=>shift(i,1)}><ChevronDown size={14}/></button></div>
        <input aria-label={'Название этапа '+(i+1)} placeholder={'Этап '+(i+1)} maxLength={100} value={t.name} onChange={e=>change(t,{name:e.target.value})}/>
        <div className="unit"><input aria-label={'Длительность этапа '+(i+1)} type="number" min={Math.max(1,spent(t))} max={6000} required value={t.minutes||''} onChange={e=>change(t,{minutes:Number(e.target.value)})}/><em>мин</em></div>
        <button type="button" aria-label="Удалить этап" className="icon" onClick={()=>spent(t)?ask(t.id):drop(t.id)}><X size={17}/></button>
      </div>
      {askTask===t.id?<div className="inlineAsk">Удалить этап и его историю?<button className="danger" type="button" onClick={()=>drop(t.id)}>Удалить</button><button type="button" onClick={()=>ask(undefined)}>Отмена</button></div>:spent(t)>0?<small className="indent">Отмечено {time(spent(t))}</small>:null}
    </React.Fragment>)}
    <button className="textbutton" type="button" onClick={()=>{patch({tasks:[...p.tasks,blankTask()]});requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('input[placeholder="Этап '+(p.tasks.length+1)+'"]')?.focus())}}><Plus/>Добавить этап</button>
    {!updating&&examples&&<label className="checkline"><input type="checkbox" checked={clean} onChange={e=>setClean(e.target.checked)}/>Убрать все примеры при создании проекта</label>}
    {updating&&p.example&&<p className="hint">Это пример. При сохранении он станет твоим проектом.</p>}
    {error&&<p className="danger" role="alert">{error}</p>}
    <div className="actions">{updating&&<button type="button" aria-label="Удалить проект" className="icon danger push" onClick={remove}><Trash2/></button>}
      <button className="secondary" type="button" onClick={cancel}>Отмена</button><button className="primary" type="submit">{updating?'Сохранить':'Создать проект'}</button>
    </div>
  </form>
}
function SettingsForm({s,save,auto,now,close}:{s:State,save:Save,auto:boolean,now:string,close:()=>void}){
  const [plan,setPlan]=useState<State>(s)
  const [custom,customize]=useState(new Set(s.budgets).size>1)
  const change=(v:Partial<State>)=>setPlan({...plan,...v})
  const possible=plan.budgets.some(m=>m>0)&&plan.budgets.every(m=>m===0||m>plan.reserve)&&plan.budgets.every(n=>Number.isInteger(n)&&n>=0&&n<=720)
  const cap=sum(plan.budgets.map(b=>Math.max(0,b-plan.reserve)))
  const preview=possible?schedule(plan,now,add(now,42)).filter(b=>!b.done):[]
  const start=preview.length?monday(preview[0].day):monday(now)
  const firstWeek=preview.filter(b=>b.day<=add(start,4))
  return <form onSubmit={e=>{e.preventDefault();if(possible)save(plan,auto?'План составлен':'Настройки сохранены',preview[0]?.day)}}>
    <Heading>{auto?'Автоплан':'Настройки плана'}</Heading>
    <p>{auto?'План обновляется при каждом изменении. Здесь можно пересчитать его с другими параметрами.':'Задай обычный график. Суббота и воскресенье останутся свободными.'}</p>
    <div className="row between spaced"><h3>Доступное время</h3><button className="link" type="button" onClick={()=>{if(custom)change({budgets:Array(5).fill(plan.budgets.find(x=>x>0)||120)});customize(!custom)}}>{custom?'Одинаково каждый день':'По дням недели'}</button></div>
    {custom?<div className="budgets">{plan.budgets.map((n,i)=><label key={i}>{short[i]}<input type="number" aria-label={days[i]} min="0" max="720" value={n||''} placeholder="0" onChange={e=>change({budgets:plan.budgets.map((b,j)=>i===j?Number(e.target.value):b)})}/></label>)}</div>:
      <label>Минут в будний день<input type="number" required min={1} max={720} value={plan.budgets[0]||''} onChange={e=>change({budgets:Array(5).fill(Number(e.target.value))})}/></label>}
    {custom&&<small>В минутах. Оставь 0 для выходного.</small>}
    <div className="fields"><label>Резерв на день<select value={plan.reserve} onChange={e=>change({reserve:+e.target.value})}>{[0,5,10,15,20,30,45,60].map(n=><option key={n} value={n}>{n?time(n):'Без резерва'}</option>)}</select></label>
      <label>Проектов в день<select value={plan.limit} onChange={e=>change({limit:+e.target.value})}>{[1,2,3,4].map(n=><option key={n} value={n}>До {n}</option>)}</select></label>
    </div>
    <div className="brief">{possible?<><b>На задачи — {time(cap)} из {time(sum(plan.budgets))} в неделю</b><p className="hint">{preview.length?range(start)+' · '+time(sum(firstWeek.map(b=>b.amount)))+' · блоков в плане — '+firstWeek.length:'Активных этапов на ближайшие недели нет.'}</p></>:<span className="danger">Выбери хотя бы один рабочий день. Его длительность должна превышать резерв.</span>}</div>
    <p className="hint">Расписание строится с сегодняшнего дня. Завершённые блоки и заданные вручную даты сохранятся. Часовой пояс — Барнаул.</p>
    <div className="actions"><button type="button" className="icon push" title="Стандартные настройки" aria-label="Стандартные настройки" onClick={()=>{change(config());customize(false)}}><RotateCcw/></button><button type="button" className="secondary" onClick={close}>Отмена</button><button disabled={!possible} className="primary">{auto?'Составить план':'Сохранить'}</button></div>
  </form>
}
function TaskModal({s,b,now,save,go}:{s:State,b:Block,now:string,save:Save,go:(m:Modal)=>void}){
  const [value,setValue]=useState(b.amount)
  const [day,setDay]=useState(nextWorkday(b.day<now?now:b.day,s.budgets))
  const handle=(action:string)=>{
    const data=structuredClone(s)
    if(action==='log'||action==='undo'){
      record(data,b.t.id,action==='log'?value:-b.amount,action==='log'?now:b.day)
      save(data,action==='log'?time(value)+' отмечено за сегодня':'Выполнение отменено')
    }else{
      const t=data.projects.find(p=>p.id===b.p.id)!.tasks.find(t=>t.id===b.t.id)!
      if(action==='move')defer(data,t.id,day)
      else delete t.after
      const actual=schedule(data,now,add(day,90)).find(a=>a.t.id===t.id&&!a.done)
      save(data,actual?'Ближайший блок — '+date(actual.day):'Дата изменена',actual?.day)
    }
  }
  return <div style={tone(b.p)}>
    <button className="tag textbutton topTag" onClick={()=>go({kind:'project',pid:b.p.id})}><i/>{b.p.name}</button>
    <Heading>{b.t.name}</Heading>
    <div className="row detailMeta"><CalendarDays/>{date(b.day)}<Clock3/>{time(b.amount)}<Rank p={b.p}/>{ranks[b.p.priority]}</div>
    <div className="brief">По этапу выполнено {time(spent(b.t))} из {time(b.t.minutes)}<div className="track"><i style={{width:spent(b.t)/b.t.minutes*100+'%'}}/></div></div>
    {b.done?<button className="secondary full" onClick={()=>handle('undo')}><Undo2/>Отменить выполнение блока</button>:<>
      <form onSubmit={e=>{e.preventDefault();handle('log')}}><label>Сколько минут сделано сегодня?
        <input required type="number" min={1} max={left(b.t)} value={value||''} onChange={e=>setValue(Number(e.target.value))}/></label>
        <button type="button" className="link" onClick={()=>setValue(left(b.t))}>Всё оставшееся время · {time(left(b.t))}</button>
        <button className="primary full" disabled={!value||value>left(b.t)}><Check/>Записать прогресс</button></form>
      <div className="rule"/>
      <h3>Перенести этап</h3>
      <p className="hint">Остаток этапа попадёт в первое свободное окно начиная с указанной даты, после предыдущих этапов.</p>
      <form className="inlineForm" onSubmit={e=>{e.preventDefault();handle('move')}}><input aria-label="Перенести на дату" type="date" value={day} required min={now} max={add(now,730)} onChange={e=>setDay(e.target.value)}/><button className="secondary">Перенести</button></form>
      {b.t.after&&<button className="textbutton" onClick={()=>handle('reset')}>Убрать ограничение с {date(b.t.after)}</button>}
    </>}
  </div>
}
function AddTask({day,s,go,save,now}:{day:string,s:State,go:(m:Modal)=>void,save:Save,now:string}){
  const available=s.projects.filter(p=>!p.paused)
  const [pid,pick]=useState(available[0]?.id)
  const [t,set]=useState(blankTask)
  const [first,place]=useState(true)
  if(!available.length)return <><Heading>Добавить этап</Heading><p>Для этапа нужен активный проект.</p><button className="primary full" onClick={()=>go({kind:'edit'})}><Plus/>Новый проект</button></>
  return <form onSubmit={e=>{
    e.preventDefault()
    if(!t.name.trim())return
    const next=structuredClone(s), p=next.projects.find(x=>x.id===pid)!
    p.example=false
    const i=p.tasks.findIndex(x=>left(x)>0)
    p.tasks.splice(first&&i!==-1?i:p.tasks.length,0,{...t,name:t.name.trim(),after:day})
    const actual=schedule(next,now,add(day,90)).find(b=>b.t.id===t.id)
    save(next,actual?'Этап добавлен на '+date(actual.day):'Этап добавлен в очередь',actual?.day)
  }}>
    <Heading>Добавить этап</Heading>
    <label>Проект<select value={pid} onChange={e=>pick(e.target.value)}>{available.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <label>Название этапа<input autoFocus required placeholder="Что нужно сделать?" maxLength={100} value={t.name} onChange={e=>set({...t,name:e.target.value})}/></label>
    <label>Длительность в минутах<input type="number" required min={1} max={6000} value={t.minutes||''} onChange={e=>set({...t,minutes:Number(e.target.value)})}/></label>
    <label className="checkline"><input type="checkbox" checked={first} onChange={e=>place(e.target.checked)}/>Поставить перед оставшимися этапами проекта</label>
    <p>Этап займёт ближайший свободный блок начиная с {date(day)}. План остальных задач обновится.</p>
    <button className="primary full" disabled={!t.name.trim()}>Добавить этап</button>
  </form>
}
function ProjectInfo({p,s,blocks,go,save,now}:{p:Project,s:State,blocks:Block[],go:(m:Modal)=>void,save:Save,now:string}){
  return <div style={tone(p)}>
    {cat(p)}<Heading>{p.name}</Heading>
    <div className="row detailMeta"><Rank p={p}/>{ranks[p.priority]} приоритет<Clock3/>Осталось {time(sum(p.tasks.map(left)))}</div>
    <Progress p={p}/>
    <h3 className="spaced">Этапы</h3>
    {p.tasks.map(t=>{
      const b=blocks.find(x=>x.t.id===t.id&&!x.done)
      const done=!left(t)
      return <div key={t.id} className="taskRow">
        <button className={'tick'+(done?' on':'')} aria-label={(done?'Вернуть в план — ':'Завершить этап — ')+t.name} onClick={()=>{
          const next=structuredClone(s)
          if(done)record(next,t.id,-t.logs.at(-1)!.min,t.logs.at(-1)!.day)
          else record(next,t.id,left(t),now)
          save(next,done?'Этап возвращён в план':'Этап выполнен')
        }}>{done&&<Check size={14}/>}</button>
        <button onClick={()=>go({kind:'block',b:b||{day:done?t.logs.at(-1)!.day:now,p,t,amount:done?t.logs.at(-1)!.min:left(t),done,offset:0}})}>
          <span>{t.name}</span><small>{done?'Выполнено':p.paused?'На паузе':b?date(b.day):t.after?'С '+date(t.after):'В очереди'}{spent(t)>0&&!done?' · готово '+time(spent(t)):''}</small>
        </button><small>{time(t.minutes)}</small>
      </div>
    })}
    {!p.tasks.length&&<p>Добавь первый этап через редактирование проекта.</p>}
    <div className="actions">
      <button className="icon danger push" aria-label="Удалить проект" onClick={()=>go({kind:'remove',pid:p.id})}><Trash2/></button>
      {!finished(p)&&<button className="secondary" onClick={()=>{
        const next=structuredClone(s);next.projects.find(x=>x.id===p.id)!.paused=!p.paused
        save(next,p.paused?'Проект возобновлён':'Проект на паузе')
      }}>{p.paused?<Play/>:<Pause/>}{p.paused?'Продолжить':'На паузу'}</button>}
      <button className="primary" onClick={()=>go({kind:'edit',pid:p.id})}><Pencil/>Изменить</button>
    </div>
  </div>
}
export default function Home(){
  const [s,setState]=useState<State>()
  const [version,setVersion]=useState(0)
  const [now,setNow]=useState('')
  const [start,move]=useState('')
  const [page,navigate]=useState(0)
  const [modal,setModal]=useState<Modal>()
  const [filter,setFilter]=useState('Все')
  const [search,setSearch]=useState('')
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [notice,notify]=useState<{msg:string,prev?:State,week?:string}>()
  const [showAll,expand]=useState(false)
  const close=()=>{if(!saving){setModal(undefined);setError('')}}
  const go=(m:Modal)=>{if(!saving){setModal(m);notify(undefined);setError('')}}
  useEffect(()=>{
    let active=true
    async function load(){
      try{
        const data=await invoke<{state:State|null,version:number,recovered:boolean}>('load_plan')
        const n=todayISO()
        const state=data.state||seed(n)
        if(active){
          setVersion(data.version);setNow(n);setState(state);move(weekFor(state,n))
          if(data.recovered)setError('План загружен из резервной копии.')
        }
      }catch{if(active)setError('Не удалось прочитать локальный план. Проверь файлы plan.json и plan.backup.json в папке приложения.')}
    }
    load()
    const check=()=>{if(active)setNow(n=>{const d=todayISO();return d!==n?d:n})}
    const ticker=setInterval(check,30000)
    window.addEventListener('focus',check)
    return ()=>{active=false;clearInterval(ticker);window.removeEventListener('focus',check)}
  },[])
  const prevDay=useRef('')
  useEffect(()=>{
    if(now&&prevDay.current&&monday(prevDay.current)!==monday(now)&&monday(prevDay.current)===start)move(monday(now))
    prevDay.current=now
  },[now,start])
  useEffect(()=>{if(notice){const t=setTimeout(()=>notify(undefined),5500);return()=>clearTimeout(t)}},[notice])
  const nav=(i:number)=>{navigate(i);setFilter('Все');setSearch('');window.scrollTo(0,0)}
  if(!s)return <div className="loading"><img width={36} alt="" src="/favicon.svg"/>{error?<><p>{error}</p><button className="primary" onClick={()=>location.reload()}>Повторить</button></>:<span>Загружаем проекты…</span>}</div>
  const save:Save=async(next,message,focus)=>{
    if(saving)return
    setError('');setSaving(true)
    try{
      const data=stamp(next,now)
      const savedVersion=await invoke<number>('save_plan',{version,state:data})
      setState(data);setVersion(savedVersion);setModal(undefined)
      notify({msg:message,prev:message==='Изменения отменены'?undefined:s,week:start})
      if(focus)move(monday(focus))
    }catch(e){setError(typeof e==='string'?e:'Не удалось сохранить локальный план.')}
    finally{setSaving(false)}
  }
  const importPlan=async(file:File)=>{
    try{
      if(file.size>8*1024*1024)throw Error('size')
      const data=JSON.parse(await file.text())
      const imported=stamp(data?.state??data,now)
      go({kind:'import',imported})
    }catch{setError('Не удалось импортировать файл. Выбери корректный JSON с планом до 8 МБ.')}
  }
  const exportPlan=async()=>{
    try{
      if(await invoke<boolean>('export_plan',{state:s})){
        close()
        notify({msg:'План экспортирован'})
      }
    }catch(e){setError(typeof e==='string'?e:'Не удалось экспортировать план.')}
  }
  const active=s.projects.filter(p=>!finished(p)&&!p.paused)
  const visible=page===0?active.slice(0,showAll?undefined:4):s.projects.filter(p=>p.name.toLowerCase().includes(search.trim().toLowerCase())&&
    (filter==='Все'||(filter==='На паузе'?p.paused&&!finished(p):filter==='Завершённые'?finished(p):!p.paused&&!finished(p))))
  const blocks=schedule(s,now,add(start>now?start:now,49))
  const workweek=Array.from({length:5},(_,i)=>add(start,i))
  const week=blocks.filter(b=>workweek.includes(b.day))
  const busy=sum(week.map(b=>b.amount))
  const budget=sum(s.budgets)
  const navWeek=<CalendarNav start={start} now={now} move={move}/>
  const p=s.projects.find(x=>x.id===modal?.pid)
  const examples=s.projects.filter(p=>p.example).length
  const nextBlock=blocks.find(b=>!b.done&&b.p.id===visible[0]?.id)
  const open=(p:Project)=>go({kind:'project',pid:p.id})
  const toggle=(b:Block)=>{
    const next=structuredClone(s)
    record(next,b.t.id,b.done?-b.amount:b.amount,b.done?b.day:now)
    save(next,b.done?'Выполнение отменено':time(b.amount)+' отмечено за сегодня')
  }
  const pausedCount=s.projects.filter(p=>p.paused).length
  const feedback=error?<div className="warning" role="alert">{error}</div>:null
  const firstFuture=blocks.find(b=>!b.done&&b.day>add(start,4))
  return <>
    <header><div className="wrap header">
      <button aria-label="Контур — обзор" className="brand" onClick={()=>nav(0)}><img src="/favicon.svg" alt=""/>Контур</button>
      <nav>{pages.map((name,i)=>{const Icon=glyphs[i];return <button key={name} aria-current={page===i?'page':undefined} className={page===i?'active':''} onClick={()=>nav(i)}><Icon/>{name}</button>})}</nav>
      <div className="tools"><button className="icon" title="Методика и источники" aria-label="Методика и источники" onClick={()=>go({kind:'method'})}><CircleHelp/></button>
        <button className="icon" title="Настройки" aria-label="Настройки" onClick={()=>go({kind:'settings'})}><Settings/></button>
        <button className="avatar" title="Мой профиль" aria-label="Мой профиль" onClick={()=>go({kind:'profile'})}><LockKeyhole/></button>
      </div>
    </div></header>
    <main className="wrap" aria-busy={saving}>
      {page===2?<Statistics s={s} blocks={blocks} start={start} now={now} nav={navWeek} open={open} move={move}/>:<>
        <div className="row between section">
          <div className="row title"><h1>{page?'Все проекты':'Мои проекты'}</h1><span className="count">{page?s.projects.length:active.length}</span>{examples>0&&<button className="sampleChip" title="Убрать примеры" onClick={()=>go({kind:'remove'})}>Примеры <X size={14}/></button>}</div>
          <button className="primary add" onClick={()=>go({kind:'edit'})}><Plus/>Новый проект</button>
        </div>
        {page===1&&<div className="filters"><div className="pills">{['Все','Активные','На паузе','Завершённые'].map(x=><button className={filter===x?'selected':''} key={x} onClick={()=>setFilter(x)}>{x}</button>)}</div><div className="search"><Search/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Поиск проектов"/></div></div>}
        {visible.length?<div className={'grid n'+visible.length}>{visible.map(p=><ProjectCard p={p} key={p.id} open={()=>open(p)} edit={()=>go({kind:'edit',pid:p.id})}/>)}
          {visible.length===1&&nextBlock&&!page&&<button className="singleNext" onClick={()=>go({kind:'block',b:nextBlock})} style={tone(nextBlock.p)}>
            <span className="category"><CircleCheck/>Следующий этап</span>
            <strong>{nextBlock.t.name}</strong><span className="row"><CalendarDays/>{date(nextBlock.day)}<Clock3/>{time(nextBlock.amount)}</span>
          </button>}</div>:
          <div className="empty"><Layers/><h3>{page===1&&s.projects.length?'Нет совпадений':s.projects.length?'Нет активных проектов':'Начни с первого проекта'}</h3><p>{page===1&&s.projects.length?'Измени строку поиска или фильтр.':s.projects.length?'Все проекты завершены или приостановлены.':'Добавь этапы и оцени длительность. План на неделю появится автоматически.'}</p>{!page&&s.projects.length>0&&<button className="secondary" onClick={()=>nav(1)}>Все проекты</button>}</div>}
        {!page&&(active.length>4||pausedCount>0)&&<div className="more">{active.length>4&&<button className="link" onClick={()=>expand(!showAll)}>{showAll?'Свернуть':'Показать все ('+active.length+')'}</button>}{pausedCount>0&&<button className="link" onClick={()=>{nav(1);setFilter('На паузе')}}>На паузе · {pausedCount}</button>}</div>}
        {!page&&<section className="week">
          <div className="row between weektop">
            <div className="row dateheading"><h2>План недели</h2>{navWeek}</div>
            <div className="row planActions">
              <button className="capacity" title="Изменить доступное время" onClick={()=>go({kind:'settings'})}><Clock3/>{new Set(s.budgets).size===1?time(s.budgets[0])+' в день':time(budget)+' в неделю'}<SlidersHorizontal/></button>
              <button className="auto" onClick={()=>go({kind:'auto'})}><WandSparkles/>Автоплан</button>
            </div>
          </div>
          <div className="calendar">{workweek.map((d,i)=>{
            const list=week.filter(b=>b.day===d),total=sum(list.map(b=>b.amount))
            return <div className={'day'+(d===now?' today':'')} key={d}>
              <div className="dayhead"><strong><span className="daylong">{days[i]}</span><span className="dayshort">{short[i]}</span> <span className="number">{dayNum(d)}</span></strong>
                {d===now?<span className="todaytag" title={time(total)}>Сегодня</span>:<span className="daytotal">{time(total)}</span>}
              </div>
              <div className="loadbar" aria-label={time(total)+' из '+time(s.budgets[i])} title={time(total)+' из '+time(s.budgets[i])}>
                {list.map((b,j)=><i key={j} style={{background:colors[b.p.category],width:100*b.amount/Math.max(total,s.budgets[i])+'%'}}/>)}
              </div>
              <div className="daily">{list.map((b,j)=><BlockCard key={b.t.id+'-'+j} b={b} open={()=>go({kind:'block',b})} toggle={()=>toggle(b)}/>)}</div>
              {!list.length&&<span className="free">{d<now?'Нет отметок':!s.budgets[i]?'Выходной':'Свободно'}</span>}
              {d>=now&&!!s.budgets[i]&&<button className="addTask" title={'Добавить этап на '+date(d)} aria-label={'Добавить этап на '+date(d)} onClick={()=>go({kind:'newTask',day:d})}><Plus/></button>}
            </div>
          })}</div>
          <div className="row summary"><span><CalendarDays/>В плане <b>{time(busy)} из {time(budget)}</b></span><span><CircleCheck/>Выполнено <b>{week.filter(b=>b.done).length} из {week.length}</b></span>
            {start!==monday(now)&&<button className="link" onClick={()=>move(monday(now))}>Текущая неделя</button>}
            {firstFuture&&(!week.length||start===monday(now))&&<button className="link" onClick={()=>move(monday(firstFuture.day))}>{week.length?'Дальше · '+date(firstFuture.day):'Ближайшие задачи'}</button>}
          </div>
        </section>}
      </>}
      <footer><button onClick={()=>go({kind:'method'})}><BookOpen/>Методика и источники</button>
        {examples>0&&<button onClick={()=>go({kind:'remove'})}><X/>Убрать примеры</button>}
        <span><LockKeyhole/>{saving?'Сохраняем…':version?'Сохранено на устройстве':'Локальный план'}</span>
      </footer>
    </main>
    {modal?<ModalFrame key={modal.kind} close={close} wide={modal.kind==='edit'}>
      {modal.kind==='method'&&<Method reserve={s.reserve} limit={s.limit}/>}
      {(modal.kind==='settings'||modal.kind==='auto')&&<SettingsForm auto={modal.kind==='auto'} s={s} save={save} close={close} now={now}/>}
      {modal.kind==='edit'&&<Editor fresh={version===0} s={s} save={save} initial={p||blankProject()} cancel={close} remove={()=>go({kind:'remove',pid:p?.id})}/>}
      {modal.kind==='project'&&p&&<ProjectInfo p={p} s={s} save={save} now={now} blocks={blocks} go={go}/>}
      {modal.kind==='block'&&modal.b&&<TaskModal b={modal.b} s={s} save={save} go={go} now={now}/>}
      {modal.kind==='newTask'&&modal.day&&<AddTask day={modal.day} s={s} now={now} save={save} go={go}/>}
      {modal.kind==='profile'&&<><Heading>Личное пространство</Heading>
        <p>Изменения сохраняются на этом устройстве. Для переноса плана на другой компьютер экспортируй его в JSON.</p>
        <div className="actions transfer">
          <label className="secondary">Импорт плана<input type="file" accept=".json,application/json" onChange={event=>{
            const file=event.currentTarget.files?.[0]
            event.currentTarget.value=''
            if(file)void importPlan(file)
          }}/></label>
          <button className="secondary" onClick={()=>void exportPlan()}>Экспорт плана</button>
        </div>
        <p>Часовой пояс — Барнаул. Время на неделю — {time(budget)}.</p>
        <button className="secondary full" onClick={()=>go({kind:'settings'})}><SlidersHorizontal/>Настроить расписание</button>
        {examples>0&&<button className="textbutton" onClick={()=>go({kind:'remove'})}>Убрать примеры</button>}</>}
      {modal.kind==='import'&&modal.imported&&<><Heading>Заменить текущий план?</Heading>
        <p>Проекты, история и настройки будут заменены данными из файла.</p>
        <div className="actions"><button className="secondary" onClick={()=>go({kind:'profile'})}>Отмена</button>
          <button className="primary" disabled={saving} onClick={()=>save(modal.imported!,'План импортирован',now)}>Импортировать</button></div></>}
      {modal.kind==='remove'&&<><Heading>{p?'Удалить проект?':'Убрать примеры?'}</Heading>
        <p>{p?'Проект «'+p.name+'», все его этапы и история выполнения будут удалены.':'Примеры проектов и отметки по ним будут удалены. Твои собственные проекты останутся.'}</p>
        <div className="actions"><button className="secondary" onClick={close}>Отмена</button><button className="delete" onClick={()=>save({...s,projects:s.projects.filter(x=>p?x.id!==p.id:!x.example)},p?'Проект удалён':'Примеры убраны',now)}>{p?'Удалить':'Убрать примеры'}</button></div></>}
      {feedback}
      {saving&&<div className="saving">Сохранение…</div>}
    </ModalFrame>:error?<div className="toast">{feedback}<button className="icon" aria-label="Закрыть" onClick={()=>setError('')}><X/></button></div>:notice&&<div className="toast" role="status"><CircleCheck/>{notice.msg}{notice.prev&&<button className="link" onClick={()=>save(notice.prev!,'Изменения отменены',notice.week)}>Отменить</button>}</div>}
  </>
}
