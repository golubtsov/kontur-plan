import { invoke } from '@tauri-apps/api/core'
import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus, X, Trash2, Pencil } from 'lucide-react'

type Position = { x:number, y:number }
type Note = { id:string, version:number, markdown:string, position:Position }
type NotesSnapshot = { version:number, notes:Note[] }
type EditingNote = Pick<Note,'id'|'version'|'markdown'>
type Drag = { id:string, pointerId:number, startX:number, startY:number, offsetX:number, offsetY:number, active:boolean }
const noteWidth=210, noteHeight=145
const clamp=(value:number)=>Math.round(Math.max(0,Math.min(100000,value)))
const noteColor=(id:string)=>Array.from(id).reduce((sum,ch)=>sum+ch.charCodeAt(0),0)%3
const noteTitle=(markdown:string)=>markdown.split('\n').find(line=>line.trim())?.replace(/^\s*#+\s*/, '').trim()||'Заметка'

function inline(text:string):ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g).map((part,i)=>{
    if(part.startsWith('`')&&part.endsWith('`'))return <code key={i}>{part.slice(1,-1)}</code>
    if((part.startsWith('**')&&part.endsWith('**'))||(part.startsWith('__')&&part.endsWith('__')))return <strong key={i}>{part.slice(2,-2)}</strong>
    if((part.startsWith('*')&&part.endsWith('*'))||(part.startsWith('_')&&part.endsWith('_')))return <em key={i}>{part.slice(1,-1)}</em>
    return part
  })
}

// Render the supported Markdown as React elements. Note content never becomes raw HTML.
function Markdown({text}:{text:string}){
  const lines=text.replace(/\r\n/g,'\n').split('\n')
  const blocks:ReactNode[]=[]
  const listPattern=/^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/
  const headingPattern=/^\s*(#{1,6})\s+(.+)$/
  const isBlock=(line:string)=>headingPattern.test(line)||listPattern.test(line)||/^\s*```/.test(line)||/^\s*>/.test(line)
  for(let i=0;i<lines.length;){
    const line=lines[i], key=i
    if(!line.trim()){i++;continue}
    const heading=line.match(headingPattern)
    if(heading){blocks.push(React.createElement(`h${heading[1].length}`,{key},inline(heading[2])));i++;continue}
    if(/^\s*```/.test(line)){
      const code:string[]=[];i++
      while(i<lines.length&&!/^\s*```/.test(lines[i]))code.push(lines[i++])
      if(i<lines.length)i++
      blocks.push(<pre key={key}><code>{code.join('\n')}</code></pre>);continue
    }
    const list=line.match(listPattern)
    if(list){
      const ordered=!!list[2], items:ReactNode[]=[]
      while(i<lines.length){
        const match=lines[i].match(listPattern)
        if(!match||!!match[2]!==ordered)break
        const task=match[3].match(/^\[([ xX])\]\s*(.*)$/)
        items.push(<li key={i}>{task?<><span className="markdownCheck">{task[1].toLowerCase()==='x'?'☑':'☐'}</span>{inline(task[2])}</>:inline(match[3])}</li>);i++
      }
      blocks.push(ordered?<ol key={key} start={Number(list[2])}>{items}</ol>:<ul key={key}>{items}</ul>);continue
    }
    if(/^\s*>/.test(line)){
      const quote:string[]=[]
      while(i<lines.length&&/^\s*>/.test(lines[i]))quote.push(lines[i++].replace(/^\s*>\s?/,''))
      blocks.push(<blockquote key={key}>{inline(quote.join('\n'))}</blockquote>);continue
    }
    const paragraph=[line];i++
    while(i<lines.length&&lines[i].trim()&&!isBlock(lines[i]))paragraph.push(lines[i++])
    blocks.push(<p key={key}>{inline(paragraph.join('\n'))}</p>)
  }
  return <div className="noteMarkdown">{blocks}</div>
}

function NoteEditor({note,saving,error,save,remove,close}:{note:EditingNote,saving:boolean,error:string,save:(text:string)=>Promise<boolean>,remove:()=>Promise<boolean>,close:()=>void}){
  const [text,setText]=useState(note.markdown)
  const [confirmDelete,confirm]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const textarea=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{const element=dialog.current!;element.showModal();return()=>element.close()},[])
  const insert=(value:string)=>{
    const input=textarea.current
    if(!input)return
    const start=input.selectionStart,end=input.selectionEnd
    setText(text.slice(0,start)+value+text.slice(end))
    requestAnimationFrame(()=>{input.focus();input.setSelectionRange(start+value.length,start+value.length)})
  }
  const submit=()=>{if(!saving&&text.trim())void save(text)}
  return <dialog className="noteEditorDialog" ref={dialog} aria-labelledby="note-editor-title" onCancel={event=>{event.preventDefault();if(!saving)close()}}>
    <div className="inside">
      <div className="row between"><h2 id="note-editor-title">{note.version?'Редактировать заметку':'Новая заметка'}</h2><button className="icon" aria-label="Закрыть" onClick={close} disabled={saving}><X/></button></div>
      <div className="noteToolbar row">
        <button type="button" className="secondary" disabled={saving} onClick={()=>insert('# ')} title="Заголовок">H1</button>
        <button type="button" className="secondary" disabled={saving} onClick={()=>insert('- ')} title="Список">•</button>
        <button type="button" className="secondary" disabled={saving} onClick={()=>insert('- [ ] ')} title="Список дел">☐</button>
      </div>
      <div className="noteEditorGrid">
        <div><label htmlFor="note-markdown">Markdown</label><textarea id="note-markdown" ref={textarea} autoFocus readOnly={saving} value={text} placeholder={'# Заголовок\n\n- Первый пункт\n- Второй пункт'} onChange={event=>setText(event.target.value)} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.key==='s'){event.preventDefault();submit()}}}/></div>
        <div><div className="notePreviewLabel">Предпросмотр</div><div className="notePaper noteEditorPreview"><Markdown text={text}/></div></div>
      </div>
      {error&&<p className="warning" role="alert">{error}</p>}
      {confirmDelete&&<div className="row noteDeleteConfirm"><span>Удалить заметку?</span><button className="delete" onClick={()=>void remove()} disabled={saving}>Удалить</button><button className="secondary" onClick={()=>confirm(false)}>Отмена</button></div>}
      <div className="actions">
        {!!note.version&&<button className="icon danger push" aria-label="Удалить заметку" onClick={()=>confirm(true)} disabled={saving}><Trash2/></button>}
        <button className="secondary" onClick={close} disabled={saving}>Отмена</button>
        <button className="primary" disabled={saving||!text.trim()} onClick={submit}>{saving?'Сохраняем…':'Сохранить'}</button>
      </div>
    </div>
  </dialog>
}

export default function Notes(){
  const [snapshot,setSnapshot]=useState<NotesSnapshot>()
  const [editing,setEditing]=useState<EditingNote>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [preview,setPreview]=useState<{id:string,position:Position}>()
  const canvas=useRef<HTMLDivElement>(null)
  const viewport=useRef<HTMLDivElement>(null)
  const pointer=useRef<Drag|undefined>(undefined)
  const suppressed=useRef<string|undefined>(undefined)
  const pending=useRef(false)
  const generation=useRef(0)
  const mounted=useRef(true)
  useEffect(()=>{
    mounted.current=true
    let checking=false
    const refresh=async()=>{
      if(checking||pending.current||pointer.current)return
      checking=true
      const started=generation.current
      try{
        const data=await invoke<NotesSnapshot>('load_notes')
        if(mounted.current&&!pending.current&&!pointer.current&&started===generation.current)setSnapshot(current=>!current||data.version!==current.version?data:current)
      }catch(e){if(mounted.current&&started===generation.current)setError(typeof e==='string'?e:'Не удалось загрузить заметки.')}
      finally{checking=false}
    }
    void refresh()
    const timer=setInterval(refresh,1800)
    window.addEventListener('focus',refresh)
    return ()=>{mounted.current=false;clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[])
  const update=async(command:string,args:Record<string,unknown>)=>{
    if(pending.current)return false
    generation.current++;pending.current=true;setBusy(true);setError('')
    try{
      const data=await invoke<NotesSnapshot>(command,args)
      if(mounted.current)setSnapshot(data)
      return true
    }catch(e){if(mounted.current)setError(typeof e==='string'?e:'Не удалось сохранить заметку.');return false}
    finally{pending.current=false;if(mounted.current)setBusy(false)}
  }
  const open=(note?:Note)=>{if(!pending.current){setError('');setEditing(note??{id:crypto.randomUUID(),version:0,markdown:''})}}
  const close=()=>{if(!pending.current){setEditing(undefined);setError('')}}
  const save=async(text:string)=>{
    if(!editing)return false
    const ok=await update('save_note',{id:editing.id,version:editing.version,markdown:text})
    if(ok)setEditing(undefined)
    return ok
  }
  const remove=async()=>{
    if(!editing)return false
    const ok=await update('delete_note',{id:editing.id,version:editing.version})
    if(ok)setEditing(undefined)
    return ok
  }
  const start=(event:React.PointerEvent<HTMLElement>,note:Note)=>{
    if(pending.current||!event.isPrimary||event.button!==0)return
    suppressed.current=undefined
    const bounds=event.currentTarget.getBoundingClientRect()
    pointer.current={id:note.id,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,offsetX:event.clientX-bounds.left,offsetY:event.clientY-bounds.top,active:false}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const positionAt=(event:React.PointerEvent<HTMLElement>,drag:Drag):Position=>{
    const bounds=canvas.current!.getBoundingClientRect()
    return {x:clamp(event.clientX-bounds.left-drag.offsetX),y:clamp(event.clientY-bounds.top-drag.offsetY)}
  }
  const track=(event:React.PointerEvent<HTMLElement>)=>{
    const drag=pointer.current
    if(!drag||drag.pointerId!==event.pointerId)return
    if(!drag.active&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<6)return
    drag.active=true
    const port=viewport.current!,bounds=port.getBoundingClientRect()
    if(event.clientX<bounds.left+24)port.scrollLeft-=10
    else if(event.clientX>bounds.right-24)port.scrollLeft+=10
    if(event.clientY<bounds.top+24)port.scrollTop-=10
    else if(event.clientY>bounds.bottom-24)port.scrollTop+=10
    setPreview({id:drag.id,position:positionAt(event,drag)})
  }
  const finish=async(event:React.PointerEvent<HTMLElement>,commit:boolean)=>{
    const drag=pointer.current
    if(!drag||drag.pointerId!==event.pointerId)return
    pointer.current=undefined
    if(!drag.active){setPreview(undefined);return}
    suppressed.current=drag.id
    if(commit){
      const position=positionAt(event,drag)
      setPreview({id:drag.id,position})
      await update('move_note',{id:drag.id,...position})
    }
    setPreview(undefined)
  }
  const notes=snapshot?.notes??[]
  const width=Math.max(0,...notes.map(note=>note.position.x+noteWidth+16),preview?preview.position.x+noteWidth+16:0)
  const height=Math.max(0,...notes.map(note=>note.position.y+noteHeight+16),preview?preview.position.y+noteHeight+16:0)
  return <section className="notesSection" aria-busy={busy}>
    <div className="row between section"><div className="row"><h1>Заметки</h1><span className="projectCount">{notes.length}</span></div><button className="primary" onClick={()=>open()}><Plus/>Новая заметка</button></div>
    {!snapshot&&!error?<p>Загружаем заметки…</p>:<div className="notesViewport" ref={viewport}>
      <div className="notesCanvas" ref={canvas} style={{width,height}}>
        {!notes.length&&<button className="notePaper noteEmpty" onClick={()=>open()}><Plus size={25}/><span>Новая заметка</span></button>}
        {notes.map((note,i)=>{
          const moving=preview?.id===note.id,position=moving?preview.position:note.position
          return <article key={note.id} role="button" tabIndex={0} aria-label={'Открыть заметку: '+noteTitle(note.markdown)} className={'notePaper noteCard paperColor'+noteColor(note.id)+(moving?' noteMoving':'')} style={{left:position.x,top:position.y,zIndex:moving?notes.length+1:notes.length-i}}
            onPointerDown={event=>start(event,note)} onPointerMove={track} onPointerUp={event=>void finish(event,true)} onPointerCancel={event=>void finish(event,false)} onLostPointerCapture={event=>void finish(event,false)}
            onClick={event=>{if(event.detail!==0&&suppressed.current===note.id){suppressed.current=undefined;return}open(note)}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open(note)}}}>
            <Markdown text={note.markdown}/><Pencil className="noteEditIcon" size={14}/>
          </article>
        })}
      </div>
    </div>}
    {!editing&&error&&<div className="row warning" role="alert">{error}<button className="icon" aria-label="Закрыть ошибку" onClick={()=>setError('')}><X/></button></div>}
    {editing&&<NoteEditor key={editing.id} note={editing} saving={busy} error={error} close={close} save={save} remove={remove}/>}
  </section>
}
