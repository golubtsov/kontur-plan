import { defer_task, record_work, schedule_plan, stamp_plan, validate_plan, place_card } from './generated/kontur_core.js'

export type Entry = {day:string, min:number}
export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type Task = {id:string, name:string, minutes:number, logs:Entry[], after?:string, status?:TaskStatus}
export type Project = {id:string, name:string, category:number, priority:number, tasks:Task[], example?:boolean, paused?:boolean}
export type State = {projects:Project[], standalone_tasks?:Task[], board_order?:string[], budgets:number[], reserve:number, limit:number, scheduled:Record<string,string>}
export type CardPlacement = {position:'before'|'after',anchor:string}|{position:'end',anchor:''}
export type Block = {day:string,p:Project,t:Task,amount:number,done:boolean,offset:number,carry?:boolean}
export const days=['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье']
export const short=['Пн','Вт','Ср','Чт','Пт','Сб','Вс']
export const months='января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')
export function todayISO(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Barnaul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
  return ['year','month','day'].map(t=>parts.find(p=>p.type===t)?.value).join('-')
}
export const add=(s:string,n:number)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
export const dow=(s:string)=>(new Date(s+'T00:00:00Z').getUTCDay()+6)%7
export const monday=(s:string)=>add(s,-dow(s))
export const dayNum=(s:string)=>Number(s.slice(8))
export const month=(s:string)=>months[Number(s.slice(5,7))-1]
export const date=(s:string)=>dayNum(s)+' '+month(s)
export function range(start:string,end=add(start,4)){
  return (month(start)===month(end)?dayNum(start):date(start))+' – '+date(end)
}
export const time=(m:number)=>m>=60?Math.floor(m/60)+' ч'+(m%60?' '+m%60+' мин':''):m+' мин'
export const sum=(a:number[])=>a.reduce((s,n)=>s+n,0)
export const spent=(t:Task)=>sum(t.logs.map(l=>l.min))
export const left=(t:Task)=>t.minutes-spent(t)
export const taskStatus=(t:Task):TaskStatus=>t.status??(left(t)===0?'done':spent(t)>0?'in_progress':'todo')
export const finished=(p:Project)=>p.tasks.length>0&&p.tasks.every(t=>taskStatus(t)==='done')
export const completion=(p:Project)=>p.tasks.length?Math.floor(100*p.tasks.filter(t=>taskStatus(t)==='done').length/p.tasks.length):0
export function withTaskStatuses(s:State):State {
  const normalize=(t:Task):Task=>({...t,status:taskStatus(t)})
  return {...s,projects:s.projects.map(p=>({...p,tasks:p.tasks.map(normalize)})),standalone_tasks:(s.standalone_tasks??[]).map(normalize)}
}
export function validateState(value:unknown):State {
  return withTaskStatuses(JSON.parse(validate_plan(JSON.stringify(value))))
}
export function placeCard(state:State,id:string,status:TaskStatus,placement:CardPlacement):State {
  return withTaskStatuses(JSON.parse(place_card(JSON.stringify(state),id,status,placement.position,placement.anchor)))
}
export const progress=(p:Project)=>p.tasks.length?Math.floor(100*sum(p.tasks.map(spent))/sum(p.tasks.map(t=>t.minutes))):0
export const nextWorkday=(day:string,budgets:number[])=>{
  for(let d=1;d<=7;d++)if(budgets[dow(add(day,d))])return add(day,d)
  return add(day,1)
}
export const config=()=>({budgets:[120,120,120,120,120],reserve:15,limit:2})
export const empty=():State=>({...config(),projects:[],scheduled:{}})
export function seed(now:string):State {
  const s=empty()
  const start=dow(now)>=4?add(monday(now),7):monday(now)
  const example=(i:number,name:string,priority:number,done:number,items:[string,number][]):Project=>({
    id:'p'+i,name,category:i,priority,example:true,tasks:items.map(([n,m],j)=>({
      id:'t'+i+'_'+j,name:n,minutes:m,
      logs:j<done?[{day:add(start,-7+i),min:m}]:[],
      ...(j===done&&start>now?{after:start}:{})
    }))
  })
  s.projects=[
    example(0,'Органайзер Gridfinity',3,3,[['Замерить ящик',30],['Подобрать модули',45],['Скачать модели',30],['Настроить слайсер',45],['Напечатать тестовый модуль',60],['Проверить посадку',30],['Собрать органайзер',60]]),
    example(1,'Корпус для датчика',2,2,[['Снять размеры платы',30],['Разметить разъёмы',30],['Построить эскиз',60],['Сделать вырезы',45],['Добавить крепления',60],['Экспортировать STL',15]]),
    example(2,'Менеджер файлов',3,1,[['Создать проект на Rust',60],['Вывести дерево папок',60],['Добавить навигацию',60],['Настроить горячие клавиши',45],['Проверить поиск',45]]),
    example(3,'Часы на ESP32',2,2,[['Выбрать дисплей',45],['Собрать макет',45],['Подключить дисплей',45],['Настроить Wi-Fi',45],['Получить время по NTP',60],['Спаять плату',60],['Проверить питание',30],['Установить корпус',30]])
  ]
  return stamp(s,now)
}
type ScheduledBlock = Omit<Block, 'p' | 't'> & { project: number, task: number }

export function schedule(state: State, now: string, through: string): Block[] {
  const blocks: ScheduledBlock[] = JSON.parse(schedule_plan(JSON.stringify(state), now, through))
  return blocks.map(({ project, task, ...block }) => {
    const p = state.projects[project]
    return { ...block, p, t: p.tasks[task] }
  })
}

export function stamp(state: State, now: string): State {
  return JSON.parse(stamp_plan(JSON.stringify(state), now))
}

export function record(state: State, id: string, amount: number, day: string) {
  Object.assign(state, JSON.parse(record_work(JSON.stringify(state), id, amount, day)))
}

export function defer(state: State, id: string, day: string) {
  Object.assign(state, JSON.parse(defer_task(JSON.stringify(state), id, day)))
}
