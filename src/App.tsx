'use client'
import Day from './Day'
import { useDayHistory } from './dayHistory'
import Notes from './Notes'
import { invoke } from '@tauri-apps/api/core'
import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  CalendarDays, LayoutGrid, FolderKanban, StickyNote, Plus, X, Ellipsis, Printer, Box, CodeXml, Cpu,
  ChevronUp, ChevronDown, Check, Trash2, Pencil, Pause, Play,
  CircleCheck, LockKeyhole, Database, Layers, Search
} from 'lucide-react'
import {
  type Project, type Task, type State, type TaskStatus, type CardPlacement, todayISO, date, time, sum, spent,
  finished, completion, empty, taskStatus, withTaskStatuses, validateState, record, placeCard
} from './planner'
const categories=['3D-печать','Моделирование','Программирование','Электроника']
const icons=[Printer,Box,CodeXml,Cpu]
const colors=['#bb9aff','#79bbff','#57dfbd','#ffad70']
const ranks=['','Низкий','Средний','Высокий']
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('')
const tone=(p:Project)=>({'--tone':colors[p.category]} as CSSProperties)
const blankTask=():Task=>({id:uid(),name:'',minutes:45,logs:[],status:'todo'})
const blankProject=():Project=>({id:uid(),name:'',category:0,priority:2,tasks:[blankTask()]})
type Modal={kind:'project'|'profile'|'edit'|'task'|'remove'|'newTask'|'import',pid?:string,tid?:string,imported?:State}
const pages=['Доска','Проекты','Заметки','День']
const glyphs=[LayoutGrid,FolderKanban,StickyNote,CalendarDays]
const columns: {status:TaskStatus,label:string}[] = [
  {status:'todo',label:'Входящие'},
  {status:'in_progress',label:'В работе'},
  {status:'done',label:'Готово'}
]
const statusLabel=(status:TaskStatus)=>columns.find(column=>column.status===status)!.label
const cards=(s:State)=>{
  const list=[
    ...(s.standalone_tasks??[]).map(t=>({t,p:undefined as Project|undefined})),
    ...s.projects.flatMap(p=>p.tasks.map(t=>({t,p})))
  ]
  const order=new Map((s.board_order??[]).map((id,index)=>[id,index]))
  return list.map((card,index)=>({card,index})).sort((a,b)=>(order.get(a.card.t.id)??order.size+a.index)-(order.get(b.card.t.id)??order.size+b.index)).map(({card})=>card)
}
const cat=(p:Project)=>{const Icon=icons[p.category];return <span className="category"><Icon size={16}/>{categories[p.category]}</span>}
function Rank({p}:{p:Project}){return <span className={'rank r'+p.priority} role="img" aria-label={ranks[p.priority]+' приоритет'} title={ranks[p.priority]+' приоритет'}><i/><i/><i/></span>}
function Progress({p}:{p:Project}){
  const done=p.tasks.filter(t=>taskStatus(t)==='done').length
  return <div className="progress"><div className="row between"><span>{done} из {p.tasks.length} {p.tasks.length%10===1&&p.tasks.length%100!==11?'этапа':'этапов'}</span><b>{completion(p)}%</b></div>
    <div className="track"><i style={{width:completion(p)+'%'}}/></div></div>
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
      <div className="projectName">{p.name}</div>
      <div className="projectMeta">{cat(p)}{(p.paused||finished(p))&&<span className="status">{finished(p)?'Готово':'На паузе'}</span>}</div>
      <Progress p={p}/>
    </button>
    <button className="icon menu" title={'Изменить проект «'+p.name+'»'} aria-label={'Изменить проект «'+p.name+'»'} onClick={edit}><Ellipsis size={20}/></button>
  </article>
}
type Save=(s:State,message:string)=>void
type CardPointer={id:string,pointerId:number,startX:number,startY:number,offsetX:number,offsetY:number,width:number,active:boolean}
type CardPreview={id:string,x:number,y:number,width:number}
type BoardDrop={status:TaskStatus,placement:CardPlacement}
function Board({s,saving,open,move,add}:{s:State,saving:boolean,open:(id:string)=>void,move:(id:string,status:TaskStatus,placement?:CardPlacement)=>void,add:(name:string,projectId?:string)=>Promise<boolean>}){
  const [draft,setDraft]=useState('')
  const [filter,setFilter]=useState('all')
  const capture=useRef<HTMLInputElement>(null)
  const pointer=useRef<CardPointer|undefined>(undefined)
  const suppressClick=useRef<string|undefined>(undefined)
  const [preview,setPreview]=useState<CardPreview>()
  const [target,hover]=useState<BoardDrop>()
  const projects=s.projects.filter(p=>!p.paused)
  const project=projects.find(p=>filter==='project:'+p.id)
  const selection=project?'project:'+project.id:filter==='unassigned'?'unassigned':'all'
  const items=cards(s).filter(({p})=>!p?.paused&&(project?p?.id===project.id:selection==='unassigned'?!p:true))
  const dragged=items.find(({t})=>t.id===preview?.id)
  const dropAt=(x:number,y:number,id:string):BoardDrop|undefined=>{
    const element=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-board-status]')
    const status=columns.find(column=>column.status===element?.dataset.boardStatus)?.status
    if(!element||!status)return
    const candidates=Array.from(element.querySelectorAll<HTMLElement>('[data-card-id]')).filter(card=>card.dataset.cardId!==id)
    for(const candidate of candidates){
      const bounds=candidate.getBoundingClientRect()
      if(y<bounds.top+bounds.height/2)return {status,placement:{position:'before',anchor:candidate.dataset.cardId!}}
    }
    const last=candidates.at(-1)
    return {status,placement:last?{position:'after',anchor:last.dataset.cardId!}:{position:'end',anchor:''}}
  }
  const startDrag=(event:React.PointerEvent<HTMLButtonElement>,id:string)=>{
    if(saving||!event.isPrimary||event.button!==0)return
    suppressClick.current=undefined
    const bounds=event.currentTarget.getBoundingClientRect()
    pointer.current={id,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,offsetX:event.clientX-bounds.left,offsetY:event.clientY-bounds.top,width:bounds.width,active:false}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const updateDrag=(event:React.PointerEvent<HTMLButtonElement>)=>{
    const drag=pointer.current
    if(!drag||drag.pointerId!==event.pointerId)return
    if(!drag.active&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<6)return
    drag.active=true
    setPreview({id:drag.id,x:event.clientX-drag.offsetX,y:event.clientY-drag.offsetY,width:drag.width})
    hover(dropAt(event.clientX,event.clientY,drag.id))
  }
  const finishDrag=(event:React.PointerEvent<HTMLButtonElement>,drop:boolean)=>{
    const drag=pointer.current
    if(!drag||drag.pointerId!==event.pointerId)return
    pointer.current=undefined
    setPreview(undefined);hover(undefined)
    if(!drag.active)return
    suppressClick.current=drag.id
    const destination=drop?dropAt(event.clientX,event.clientY,drag.id):undefined
    if(destination&&!saving)move(drag.id,destination.status,destination.placement)
  }
  return <>
    <div className="row between section boardHeading"><h1>Доска</h1><select className="boardFilter" aria-label="Фильтр по проекту" value={selection} onChange={event=>setFilter(event.target.value)}>
      <option value="all">Все проекты</option><option value="unassigned">Без проекта</option>
      {projects.map(p=><option key={p.id} value={'project:'+p.id}>{p.name}</option>)}
    </select></div>
    <div className={'board'+(preview?' isDragging':'')}>{columns.map(({status,label},i)=>{
      const list=items.filter(({t})=>taskStatus(t)===status)
      return <section className={'boardColumn '+status+(target?.status===status?' dropTarget':'')} key={status} data-board-status={status}>
        <div className="columnHeading"><h2>{label}</h2><span>{list.length}</span></div>
        {i===0&&<form className="quickCapture" onSubmit={async event=>{event.preventDefault();if(draft.trim()&&await add(draft.trim(),project?.id))setDraft('');capture.current?.focus()}}><input ref={capture} aria-label={project?'Новый этап проекта':'Новая мысль'} placeholder={project?'Новый этап…':'Записать мысль…'} maxLength={100} value={draft} onChange={event=>setDraft(event.target.value)} readOnly={saving}/><button className="primary" aria-label="Добавить во входящие" title="Добавить во входящие" disabled={saving||!draft.trim()}><Plus/></button></form>}
        <div className="boardCards">{target?.status===status&&target.placement.position==='end'&&<div className="boardInsertionMarker"/>}{list.map(({t,p})=><article key={t.id} className={'boardCard'+(preview?.id===t.id?' dragging':'')+(target?.placement.anchor===t.id?' insert-'+target.placement.position:'')} data-card-id={t.id} style={p?tone(p):undefined}>
          <button className="boardCardBody" onPointerDown={event=>startDrag(event,t.id)} onPointerMove={updateDrag} onPointerUp={event=>finishDrag(event,true)} onPointerCancel={event=>finishDrag(event,false)} onLostPointerCapture={event=>finishDrag(event,false)} onClick={event=>{if(event.detail!==0&&suppressClick.current===t.id){suppressClick.current=undefined;return}open(t.id)}}>
            <span className="boardCardTitle">{t.name}</span>{p&&<span className="tag"><i/><span>{p.name}</span></span>}
          </button>
        </article>)}</div>
      </section>
    })}</div>
    {dragged&&preview&&<div className="boardCard dragPreview" aria-hidden="true" style={{...(dragged.p?tone(dragged.p):{}),left:preview.x,top:preview.y,width:preview.width}}>
      <div className="boardCardBody"><span className="boardCardTitle">{dragged.t.name}</span>{dragged.p&&<span className="tag"><i/><span>{dragged.p.name}</span></span>}</div>
    </div>}
  </>
}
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
    save(next,updating?'Изменения сохранены':'Проект добавлен')
  }
  return <form onSubmit={submit}>
    <Heading>{updating?'Изменить проект':'Новый проект'}</Heading>
    <label>Название проекта<input autoFocus required maxLength={70} placeholder="Например, подставка для телефона" value={p.name} onChange={e=>patch({name:e.target.value})}/></label>
    <div className="fields">
      <label>Направление<select value={p.category} onChange={e=>patch({category:+e.target.value})}>{categories.map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>
      <label>Приоритет<select value={p.priority} onChange={e=>patch({priority:+e.target.value})}>{[3,2,1].map(i=><option key={i} value={i}>{ranks[i]}</option>)}</select></label>
    </div>
    <div className="row between spaced"><h3>Этапы</h3><small>{time(sum(p.tasks.map(t=>t.minutes)))}</small></div>
    <p className="hint">Длительность укажи в минутах, если хочешь учитывать время.</p>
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
function CardForm({s,t,p,save,cancel,now}:{s:State,t?:Task,p?:Project,save:Save,cancel:()=>void,now:string}){
  const [name,setName]=useState(t?.name??'')
  const [pid,pick]=useState(p?.id??'')
  const [status,setStatus]=useState<TaskStatus>(t?taskStatus(t):'todo')
  const [minutes,setMinutes]=useState(t?.minutes??45)
  const [logged,log]=useState(0)
  const [confirmDelete,confirm]=useState(false)
  const detach=(next:State)=>{
    if(!t)return
    if(p){const source=next.projects.find(project=>project.id===p.id)!;source.tasks=source.tasks.filter(task=>task.id!==t.id)}
    else next.standalone_tasks=(next.standalone_tasks??[]).filter(task=>task.id!==t.id)
  }
  const submit=(event:React.FormEvent)=>{
    event.preventDefault()
    if(!name.trim()||minutes<Math.max(1,t?spent(t):0)||minutes>6000||!Number.isInteger(minutes))return
    const next=structuredClone(s)
    const task={...(t??blankTask()),name:name.trim(),status,minutes}
    if(t&&pid===(p?.id??'')){
      const list=p?next.projects.find(project=>project.id===p.id)!.tasks:next.standalone_tasks??[]
      list[list.findIndex(item=>item.id===t.id)]=task
    }else{
      detach(next)
      if(pid){const project=next.projects.find(project=>project.id===pid)!;project.example=false;project.tasks.push(task)}
      else (next.standalone_tasks??=[]).unshift(task)
    }
    if(!t)next.board_order=[task.id,...(next.board_order??[])]
    if(logged>0)record(next,task.id,logged,now)
    save(t&&taskStatus(t)!==status?placeCard(next,task.id,status,{position:'end',anchor:''}):next,t?'Карточка сохранена':'Карточка добавлена')
  }
  return <form onSubmit={submit}>
    <Heading>{t?'Карточка':'Новая карточка'}</Heading>
    <label>Название<input autoFocus required maxLength={100} placeholder="Что пришло в голову?" value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Проект<select value={pid} onChange={e=>pick(e.target.value)}><option value="">Без проекта</option>{s.projects.map(project=><option key={project.id} value={project.id}>{project.name}{project.paused?' · на паузе':''}</option>)}</select></label>
    {t&&<label>Статус<select value={status} onChange={e=>setStatus(e.target.value as TaskStatus)}>{columns.map(column=><option key={column.status} value={column.status}>{column.label}</option>)}</select></label>}
    {(t||pid)&&<details className="timeDetails"><summary>Учёт времени{t&&spent(t)>0?' · '+time(spent(t)):''}</summary>
      <label>Оценка, минут<input type="number" required min={Math.max(1,t?spent(t):0)} max={6000} value={minutes||''} onChange={e=>{setMinutes(Number(e.target.value));log(0)}}/></label>
      {minutes>(t?spent(t):0)&&<label>Записать работу сегодня, минут<input type="number" min={0} max={minutes-(t?spent(t):0)} value={logged||''} placeholder="0" onChange={e=>log(Number(e.target.value))}/></label>}
      {t?.logs.map(entry=><div className="row between timeEntry" key={entry.day}><small>{date(entry.day)}</small><small>{time(entry.min)}</small></div>)}
    </details>}
    {confirmDelete?<div className="inlineAsk"><span>Удалить карточку и историю?</span><button type="button" className="danger" onClick={()=>{const next=structuredClone(s);detach(next);save(next,'Карточка удалена')}}>Удалить</button><button type="button" onClick={()=>confirm(false)}>Отмена</button></div>:null}
    <div className="actions">{t&&<button type="button" aria-label="Удалить карточку" className="icon danger push" onClick={()=>confirm(true)}><Trash2/></button>}<button type="button" className="secondary" onClick={cancel}>Отмена</button><button className="primary" disabled={!name.trim()}>{t?'Сохранить':'Добавить'}</button></div>
  </form>
}
function ProjectInfo({p,s,go,save,move}:{p:Project,s:State,go:(m:Modal)=>void,save:Save,move:(id:string,status:TaskStatus)=>void}){
  return <div style={tone(p)}>
    {cat(p)}<Heading>{p.name}</Heading>
    <div className="row detailMeta"><Rank p={p}/>{ranks[p.priority]} приоритет</div>
    <Progress p={p}/>
    <h3 className="spaced">Этапы</h3>
    {p.tasks.map(t=>{
      const done=taskStatus(t)==='done'
      return <div key={t.id} className="taskRow">
        <button className={'tick'+(done?' on':'')} aria-label={(done?'Вернуть в работу — ':'Завершить этап — ')+t.name} onClick={()=>move(t.id,done?'in_progress':'done')}>{done&&<Check size={14}/>}</button>
        <button onClick={()=>go({kind:'task',tid:t.id})}><span>{t.name}</span><small>{statusLabel(taskStatus(t))}</small></button>
      </div>
    })}
    <button className="textbutton" onClick={()=>go({kind:'newTask',pid:p.id})}><Plus/>Добавить этап</button>
    <div className="actions">
      <button className="icon danger push" aria-label="Удалить проект" onClick={()=>go({kind:'remove',pid:p.id})}><Trash2/></button>
      {(!finished(p)||p.paused)&&<button className="secondary" onClick={()=>{
        const next=structuredClone(s);next.projects.find(x=>x.id===p.id)!.paused=!p.paused
        save(next,p.paused?'Проект возобновлён':'Проект на паузе')
      }}>{p.paused?<Play/>:<Pause/>}{p.paused?'Продолжить':'На паузу'}</button>}
      <button className="primary" onClick={()=>go({kind:'edit',pid:p.id})}><Pencil/>Изменить</button>
    </div>
  </div>
}
export default function Home(){
  const dayHistory=useDayHistory()
  const [s,setState]=useState<State>()
  const [version,setVersion]=useState(0)
  const [page,navigate]=useState(0)
  const [modal,setModal]=useState<Modal>()
  const [filter,setFilter]=useState('Все')
  const [search,setSearch]=useState('')
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [notice,notify]=useState<{msg:string,prev?:State}>()
  const close=()=>{if(!saving){setModal(undefined);setError('')}}
  const go=(m:Modal)=>{if(!saving){setModal(m);notify(undefined);setError('')}}
  useEffect(()=>{
    let active=true
    async function load(){
      try{
        const data=await invoke<{state:State|null,version:number,recovered:boolean}>('load_plan')
        if(active){
          setVersion(data.version);setState(withTaskStatuses(data.state??empty()))
          if(data.recovered)setError('План загружен из резервной копии.')
        }
      }catch{if(active)setError('Не удалось прочитать локальный план. Проверь файлы plan.json и plan.backup.json в папке приложения.')}
    }
    load()
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    if(!s||saving||modal)return
    let active=true
    let checking=false
    const refresh=async()=>{
      if(checking)return
      checking=true
      try{
        const data=await invoke<{state:State|null,version:number,recovered:boolean}>('load_plan')
        if(active&&data.version!==version){
          setState(withTaskStatuses(data.state??empty()));setVersion(data.version);notify(undefined)
          if(data.recovered)setError('План загружен из резервной копии.')
        }
      }catch(e){if(active)setError(typeof e==='string'?e:'Не удалось обновить локальный план.')}
      finally{checking=false}
    }
    const timer=setInterval(refresh,1800)
    window.addEventListener('focus',refresh)
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[s,saving,modal,version])
  useEffect(()=>{if(notice){const t=setTimeout(()=>notify(undefined),5500);return()=>clearTimeout(t)}},[notice])
  const nav=(i:number)=>{navigate(i);setFilter('Все');setSearch('');window.scrollTo(0,0)}
  if(!s)return <div className="loading"><img width={36} alt="" src="/favicon.svg"/>{error?<><p>{error}</p><button className="primary" onClick={()=>location.reload()}>Повторить</button></>:<span>Загружаем доску…</span>}</div>
  const save=async(next:State,message:string):Promise<boolean>=>{
    if(saving)return false
    setError('');setSaving(true)
    try{
      const data=validateState(next)
      const savedVersion=await invoke<number>('save_plan',{version,state:data})
      setState(data);setVersion(savedVersion);setModal(undefined)
      notify({msg:message,prev:message==='Изменения отменены'?undefined:s})
      return true
    }catch(e){setError(typeof e==='string'?e:'Не удалось сохранить локальный план.');return false}
    finally{setSaving(false)}
  }
  const importPlan=async(file:File)=>{
    try{
      if(file.size>8*1024*1024)throw Error('size')
      const data=JSON.parse(await file.text())
      const imported=validateState(data?.state??data)
      go({kind:'import',imported})
    }catch{setError('Не удалось импортировать файл. Выбери корректный JSON с планом до 8 МБ.')}
  }
  const exportPlan=async()=>{
    try{
      if(await invoke<boolean>('export_plan',{state:s})){
        close()
        notify({msg:'Доска экспортирована'})
      }
    }catch(e){setError(typeof e==='string'?e:'Не удалось экспортировать план.')}
  }
  const visible=s.projects.filter(p=>p.name.toLowerCase().includes(search.trim().toLowerCase())&&
    (filter==='Все'||(filter==='На паузе'?p.paused&&!finished(p):filter==='Завершённые'?finished(p):!p.paused&&!finished(p))))
  const p=s.projects.find(x=>x.id===modal?.pid)
  const selected=modal?.tid?cards(s).find(({t})=>t.id===modal.tid):undefined
  const examples=s.projects.filter(p=>p.example).length
  const moveCard=(id:string,status:TaskStatus,placement?:CardPlacement)=>{
    const card=cards(s).find(({t})=>t.id===id)
    if(!card||(!placement&&taskStatus(card.t)===status))return
    try{
      const next=placeCard(s,id,status,placement??{position:'end',anchor:''})
      save(next,taskStatus(card.t)===status?'Очередность изменена':'Перемещено: '+statusLabel(status))
    }catch(e){setError(typeof e==='string'?e:'Не удалось переместить карточку.')}
  }
  const addCard=async(name:string,projectId?:string)=>{
    const next=structuredClone(s)
    const card={...blankTask(),name}
    if(projectId){
      const project=next.projects.find(p=>p.id===projectId&&!p.paused)
      if(!project)return false
      project.example=false
      project.tasks.unshift(card)
    }else next.standalone_tasks=[card,...(next.standalone_tasks??[])]
    next.board_order=[card.id,...(next.board_order??[])]
    return save(next,'Карточка добавлена')
  }
  const feedback=error?<div className="warning" role="alert">{error}</div>:null
  return <>
    <header><div className="wrap header">
      <button aria-label="Контур — доска" className="brand" onClick={()=>nav(0)}><img src="/favicon.svg" alt=""/>Контур</button>
      <nav>{pages.map((name,i)=>{const Icon=glyphs[i];return <button key={name} aria-current={page===i?'page':undefined} className={page===i?'active':''} onClick={()=>nav(i)}><Icon/>{name}</button>})}</nav>
      <div className="tools"><button className="icon" title="Данные" aria-label="Данные" onClick={()=>go({kind:'profile'})}><Database/></button></div>
    </div></header>
    <main className="wrap" aria-busy={saving}>
      {page===0?<Board s={s} saving={saving} open={id=>go({kind:'task',tid:id})} move={moveCard} add={addCard}/>:page===2?<Notes/>:page===3?<Day history={dayHistory}/>:<>
        <div className="row between section">
          <div className="row title"><h1>Проекты</h1><span className="projectCount">{s.projects.length}</span></div>
          <button className="primary add" onClick={()=>go({kind:'edit'})}><Plus/>Новый проект</button>
        </div>
        <div className="filters"><div className="pills">{['Все','Активные','На паузе','Завершённые'].map(x=><button className={filter===x?'selected':''} key={x} onClick={()=>setFilter(x)}>{x}</button>)}</div><div className="search"><Search/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Поиск проектов"/></div></div>
        {visible.length?<div className="grid">{visible.map(p=><ProjectCard p={p} key={p.id} open={()=>go({kind:'project',pid:p.id})} edit={()=>go({kind:'edit',pid:p.id})}/>)}</div>:
          <div className="empty"><Layers/><h3>{s.projects.length?'Нет совпадений':'Начни с первого проекта'}</h3><p>{s.projects.length?'Измени строку поиска или фильтр.':'Объедини связанные карточки в проект.'}</p></div>}
      </>}
      <footer>{examples>0&&<button onClick={()=>go({kind:'remove'})}><X/>Убрать примеры</button>}
        <span><LockKeyhole/>{saving?'Сохраняем…':version?'Сохранено на устройстве':'Локальная доска'}</span>
      </footer>
    </main>
    {modal?<ModalFrame key={modal.kind+(modal.tid??modal.pid??'')} close={close} wide={modal.kind==='edit'}>
      {modal.kind==='edit'&&<Editor fresh={version===0} s={s} save={save} initial={p||blankProject()} cancel={close} remove={()=>go({kind:'remove',pid:p?.id})}/>}
      {modal.kind==='project'&&p&&<ProjectInfo p={p} s={s} save={save} move={moveCard} go={go}/>}
      {modal.kind==='task'&&selected&&<CardForm s={s} t={selected.t} p={selected.p} save={save} cancel={close} now={todayISO()}/>}
      {modal.kind==='newTask'&&<CardForm s={s} p={p} save={save} cancel={close} now={todayISO()}/>}
      {modal.kind==='profile'&&<><Heading>Данные доски</Heading>
        <p>Изменения сохраняются на этом устройстве. Для переноса на другой компьютер экспортируй доску в JSON.</p>
        <div className="actions transfer">
          <label className="secondary">Импорт<input type="file" accept=".json,application/json" onChange={event=>{
            const file=event.currentTarget.files?.[0]
            event.currentTarget.value=''
            if(file)void importPlan(file)
          }}/></label>
          <button className="secondary" onClick={()=>void exportPlan()}>Экспорт</button>
        </div>
        {examples>0&&<button className="textbutton" onClick={()=>go({kind:'remove'})}>Убрать примеры</button>}</>}
      {modal.kind==='import'&&modal.imported&&<><Heading>Заменить текущую доску?</Heading>
        <p>Карточки, проекты и история будут заменены данными из файла.</p>
        <div className="actions"><button className="secondary" onClick={()=>go({kind:'profile'})}>Отмена</button>
          <button className="primary" disabled={saving} onClick={()=>save(modal.imported!,'Доска импортирована')}>Импортировать</button></div></>}
      {modal.kind==='remove'&&<><Heading>{p?'Удалить проект?':'Убрать примеры?'}</Heading>
        <p>{p?'Проект «'+p.name+'», все его этапы и история выполнения будут удалены.':'Примеры проектов и отметки по ним будут удалены. Твои собственные карточки останутся.'}</p>
        <div className="actions"><button className="secondary" onClick={close}>Отмена</button><button className="delete" onClick={()=>save({...s,projects:s.projects.filter(x=>p?x.id!==p.id:!x.example)},p?'Проект удалён':'Примеры убраны')}>{p?'Удалить':'Убрать примеры'}</button></div></>}
      {feedback}
      {saving&&<div className="saving">Сохранение…</div>}
    </ModalFrame>:error?<div className="toast">{feedback}<button className="icon" aria-label="Закрыть" onClick={()=>setError('')}><X/></button></div>:notice&&<div className="toast" role="status"><CircleCheck/>{notice.msg}{notice.prev&&<button className="link" onClick={()=>save(notice.prev!,'Изменения отменены')}>Отменить</button>}</div>}
  </>
}
