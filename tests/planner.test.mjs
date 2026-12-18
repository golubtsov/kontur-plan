import { readFile } from 'node:fs/promises'
import { initSync } from '../src/generated/kontur_core.js'
initSync({ module: await readFile(new URL('../src/generated/kontur_core_bg.wasm', import.meta.url)) })
import test from 'node:test'
import assert from 'node:assert/strict'
import {add,monday,dow,dayNum,empty,seed,schedule,stamp,record,left,progress,spent,defer,nextWorkday,range,sum} from '../src/planner.ts'

const fri = '2026-12-18', mon='2026-12-21'
const project=(id,priority,...mins)=>({id,name:id,priority,category:0,tasks:mins.map((minutes,i)=>({id:id+i,name:id+i,minutes,logs:[]}))})
const setup=(...projects)=>({...empty(),projects})
const plan=(s,day=mon,n=6)=>schedule(s,day,add(day,n)).filter(b=>!b.done)
const mins=(s,day=mon,n=6)=>plan(s,day,n).map(b=>b.amount)

test('Default example for Friday covers the next five weekdays with 10 blocks',()=>{
  const s=seed(fri)
  const next=plan(s,fri,7)
  assert.equal(next.length,10)
  assert.deepEqual([...new Set(next.map(b=>b.day))],[0,1,2,3,4].map(i=>add(mon,i)))
  assert.equal(sum(next.map(b=>b.amount)),510)
})
test('Long stages split without creating weekend sessions',()=>{
  const s=setup(project('A',2,250))
  assert.deepEqual(mins(s,fri),[105,105,40])
  assert.deepEqual(plan(s,fri).map(b=>b.day),[fri,mon,add(mon,1)])
})
test('Partial work rolls from Friday to Monday automatically and does not duplicate',()=>{
  let s=setup(project('A',3,60,120))
  record(s,'A0',60,fri);record(s,'A1',20,fri)
  s=stamp(s,fri)
  assert.deepEqual(mins(s,fri),[25,75])
  const copy=JSON.parse(JSON.stringify(s))
  assert.equal(progress(copy.projects[0]),44)
  assert.deepEqual(mins(copy,mon),[100])
  assert.equal(plan(copy,mon)[0].carry,true)
  assert.deepEqual(mins(stamp(copy,mon),mon),[100])
  assert.equal(100+sum(schedule(s,mon,mon).filter(x=>x.done).map(b=>b.amount)),180)
})
test('An overdue task precedes a new high priority task',()=>{
  const s=stamp(setup(project('A',1,60)),fri)
  s.projects.unshift(project('B',3,45))
  assert.equal(plan(s)[0].t.id,'A0')
  assert.equal(plan(s)[1].t.id,'B0')
})
test('Manual transfer observes stage order and limits',()=>{
  const s=setup(project('A',2,60,120))
  record(s,'A0',60,fri);record(s,'A1',20,fri)
  defer(s,'A1',mon)
  s.budgets.fill(75)
  assert.deepEqual(mins(s,fri),[60,40])
  assert.deepEqual(plan(s,fri).map(b=>b.day),[mon,add(mon,1)])
  assert.ok(!plan(s,fri,0).length)
})
test('Dates never let a later stage bypass its predecessor',()=>{
  const s=setup(project('A',2,60,45))
  defer(s,'A0',add(mon,4))
  defer(s,'A1',mon)
  assert.deepEqual(plan(s).map(b=>[b.t.id,b.day]),[['A0',add(mon,4)],['A1',add(mon,4)]])
})
test('Higher priority goes first, paused projects never enter, two projects per day',()=>{
  const s=setup(project('A',1,15),project('B',3,15),project('C',2,15),project('D',3,30))
  s.projects[3].paused=true
  assert.deepEqual(plan(s,mon,0).map(b=>b.p.id),['B','C'])
  s.limit=1
  assert.deepEqual(plan(s,mon,0).map(b=>b.p.id),['B'])
  assert.equal(plan(s).length,3)
})
test('Today counts logged work even for a paused project',()=>{
  const s=setup(project('A',2,60),project('B',2,90))
  record(s,'A0',60,mon)
  s.projects[0].paused=true
  assert.deepEqual(mins(s),[45,45])
  s.limit=1
  assert.deepEqual(plan(s,mon,0),[])
})
test('Off days and year changes',()=>{
  const s=setup(project('X',3,60))
  s.budgets=[0,0,0,120,0]
  assert.equal(nextWorkday('2026-12-31',s.budgets),'2027-01-07')
  assert.equal(plan(s,'2027-01-01')[0].day,'2027-01-07')
  assert.equal(range(monday('2027-01-01')),'28 декабря – 1 января')
})
test('Mark complete and undo preserve previous sessions',()=>{
  const s=setup(project('A',3,80))
  record(s,'A0',40,fri); record(s,'A0',60,mon)
  assert.equal(progress(s.projects[0]),100)
  assert.deepEqual(mins(s),[])
  record(s,'A0',-40,mon)
  assert.equal(spent(s.projects[0].tasks[0]),40)
  assert.deepEqual(mins(s),[40])
})
test('Across combinations of budgets, reserve, limits and priorities, allocation stays valid',()=>{
  for(let i=0;i<120;i++){
    const s=setup(...Array.from({length:5},(_,j)=>project('P'+j+'_',1+(j+i)%3,1+(j*27+i)%181,7+i,30)))
    s.budgets=[0,30+2*i,90,50+i,120]
    s.reserve=i%3*10;s.limit=i%4+1
    const out=plan(s,mon,365)
    const assigned=new Map()
    for(const b of out){
      assert.ok(dow(b.day)<5&&b.day>=mon&&b.amount>0)
      assert.ok(b.offset=== (assigned.get(b.t.id)||0))
      assigned.set(b.t.id,b.offset+b.amount)
      const ix=b.p.tasks.indexOf(b.t)
      if(ix>0)assert.equal(assigned.get(b.p.tasks[ix-1].id),b.p.tasks[ix-1].minutes)
    }
    for(const t of s.projects.flatMap(p=>p.tasks))assert.equal(assigned.get(t.id),left(t))
    for(const d of new Set(out.map(b=>b.day))){
      const daily=out.filter(b=>b.day===d)
      assert.ok(sum(daily.map(b=>b.amount))<=s.budgets[dow(d)]-s.reserve)
      assert.ok(new Set(daily.map(b=>b.p.id)).size<=s.limit)
    }
  }
})
