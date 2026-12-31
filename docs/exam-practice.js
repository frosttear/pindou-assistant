'use strict'
// Build questions in edited reading order. Keep source references throughout:
// a printed row may span several OCR rows, or be only part of one.
const practiceSet=(()=>{
  const dialog=$('practiceDialog'),list=$('practiceList'),preview=$('practicePreview')
  const save=$('savePractice'),status=$('practiceStatus')
  const word=$('savePracticeWord')
  new MutationObserver(()=>{word.disabled=save.disabled}).observe(save,{attributes:true,attributeFilter:['disabled']})
  const choices=new WeakMap()
  const key=ref=>ref.join(':')
  const picture=r=>r.clip || r.figure || r.type==='示意图'
  function caption(row) {
    if(row.clip && !row.redraw) return '配图'
    const text=row.items.map(i=>i.text.trim()).join(' ').trim()
    const marker=examNumbers.resolved(row)
    const prefix=marker && !marker.raw?examNumbers.format(marker.style,marker.n):''
    return (row.type==='表格'?'表格　':'')+(prefix?prefix+' ':'')+(text||row.type)
  }
  function parts(doc,row) {
    const refs=row.refs.filter(([i,j])=>row.items.includes(doc.rows[i].items[j]))
    const separate=['算式','并列题','拼音填空','拼音选择','填空'].includes(row.type) &&
      !row.choiceBoxes && !row.pair && !row.clip && !row.grids
    if(separate && refs.length>1) return refs.map(ref=>{
      const [i,j]=ref
      return {row,refs:[ref],text:doc.rows[i].items[j].text}
    })
    return [{row,refs,text:caption(row)}]
  }
  function questions(doc) {
    const rows=printableGroups(doc).filter(r=>r.type!=='标题' && !identityLabel(r))
    // In particular, use the same neighbouring-number evidence as the PDF
    // for a prefix touching a quantity (e.g. a question followed by a price).
    nativeExam.numberPlan(rows,doc.h)
    const sections=[],result=[]
    for(const row of rows) {
      const marker=examNumbers.resolved(row)
      const style=marker?.style||''
      const plain=['continue','plain','letter'].includes(row.paragraph) || style==='none'
      const heading=!plain && (row.type==='大题' || row.type==='单元' || style.startsWith('cn'))
      if(heading || !sections.length) sections.push({heading:heading?row:null,body:[]})
      if(heading) continue
      const level=row.numbering?.prefixes[0]?.level
      const option=/^(letter|lower)/.test(style) || row.letterList || row.type==='选项'
      if(!plain && !option && (level!=null || row.manualMarker || row.paragraph==='main'))
        row.questionLevel=level??row.manualMarker?.level??0
      sections.at(-1).body.push(row)
    }
    for(const {heading,body} of sections) {
      const level=Math.min(...body.map(r=>r.questionLevel??Infinity))
      const groups=[]
      for(const row of body) {
        const last=groups.at(-1)
        if(row.questionLevel===level || !last) {
          const group=[]
          // An unnumbered illustration immediately above a question can
          // belong to it. Never detach a paired diagram from its caption.
          while(last?.length) {
            const pic=last.at(-1),before=last.at(-2)
            if(!picture(pic) || pic.pair || pic.manualMarker || pic.detectedMarker ||
              before && row.y-pic.y>=pic.y-before.y) break
            group.unshift(last.pop())
          }
          if(last && !last.length) groups.pop()
          groups.push(group)
        }
        groups.at(-1).push(row)
      }
      if(!groups.length && heading) groups.push([])
      for(const group of groups) {
        const shared=heading && Number.isFinite(level)
        if(heading && !shared) group.unshift(heading)
        const lead=group.find(r=>r.questionLevel===level) || group[0]
        const items=group.flatMap(r=>parts(doc,r))
        // Keep independent checkboxes for the shared stem and each diagram.
        // Selecting a numbered child also picks up its wrapped lines.
        const children=items.flatMap((p,i)=>p.row.questionLevel>level?[i]:[])
        const joined=lead.numbering?.prefixes.length>1
        if(children.length) {
          if(joined) children.unshift(items.findIndex(p=>p.row===lead))
          const stem=items.slice(0,children[0]).flatMap(p=>p.refs)
          for(const [i,start] of children.entries()) {
            const refs=items.slice(start,children[i+1]).flatMap(p=>p.refs)
            items[start].children=refs
            items[start].stem=stem
          }
        }
        let text=caption(lead)
        if(!text.replace(/^\s*\d+[.．、]\s*/,'') && items.length>1) text+=' '+items[1].text
        result.push({heading:shared?heading:null,items,text})
      }
    }
    return result
  }

  const source=$('practiceSource'),order=$('practiceOrder')
  let current,settings,sheets,selected,boxes,entries,output,page,revision=0,pending
  const controls={title:'practiceName',margin:'practiceMargin',direction:'practiceDirection',
    face:'practiceFace',size:'practiceSize',showSource:'practiceShowSource',space:'practiceGap'}

  function addSheet(id,doc,name,title,turn) {
    const state=id==='current'?settings:(settings.others[id]??={keys:[],scan:doc.recognizedAt})
    const groups=questions(doc)
    const sheet={id,current:id==='current',doc,name,title,turn,state,groups,crops:new Map()}
    for(const q of groups) q.refs=q.items.flatMap(p=>p.refs)
    sheets.push(sheet)
    source.add(new Option('',id))
    return sheet
  }
  function collect() {
    const result=[]
    let count=0
    for(const [i,sheet] of sheets.entries()) {
      const keys=new Set(sheet.state.keys)
      sheet.count=0
      for(const q of sheet.groups) {
        if(!q.refs.some(r=>keys.has(key(r)))) continue
        const id=sheet.id+'/'+key(q.refs[0])
        const selection=q.refs.map(key).filter(k=>keys.has(k)).join(',')
        const style=settings.styles[id]||{}
        result.push({id,sheet,q,keys,style,selection,edited:style.edits?.[selection]})
        sheet.count++
      }
      if(sheet.count) count++
      const name=sheet.title && sheets.some(s=>s!==sheet && s.title===sheet.title)?
        sheet.title+' · '+sheet.name:sheet.title||sheet.name
      source.options[i].text=(sheet.current?'当前卷 · ':'历史 '+i+' · ')+(sheet.count?'已选 '+sheet.count+' 题 · ':'')+name
    }
    $('practiceTotal').textContent=count+' 份卷 · '+result.length+' 题'
    const ranks=new Map(settings.order.map((id,i)=>[id,i]))
    return result.sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity))
  }
  function checkbox(parent,text,refs,stem=[]) {
    const label=document.createElement('label'),input=document.createElement('input')
    input.type='checkbox'
    const span=document.createElement('span')
    span.textContent=text
    label.append(input,span)
    parent.append(label)
    boxes.push({input,refs})
    input.onchange=()=>select(input.checked?refs.concat(stem):refs,input.checked)
  }
  function select(refs,checked,sheet=selected) {
    const keys=new Set(sheet.state.keys)
    for(const ref of refs) checked?keys.add(key(ref)):keys.delete(key(ref))
    sheet.state.keys=[...keys]
    update(true)
  }
  function spaceControl(entry) {
    const label=document.createElement('label'),input=document.createElement('select')
    label.className='question-space'
    label.append('题后留白',input)
    input.add(new Option('跟随默认',''))
    const options=[[0,'无留白'],[8,'紧凑'],[36,'标准'],[80,'宽松'],[150,'加大'],[240,'特大']]
    const {style,id}=entry
    if(style.space!=null && !options.some(([n])=>n===style.space)) options.push([style.space,'自定义'])
    for(const [n,name] of options) input.add(new Option(name+(n?' · '+(n*2.54/72).toFixed(1)+' cm':''),n))
    input.value=style.space??''
    input.onchange=()=>{
      settings.styles[id]=style
      if(input.value==='') delete style.space
      else style.space=Number(input.value)
      update(false,id)
    }
    return label
  }
  function checks() {
    const picked=new Map(entries.map(e=>[e.q,e]))
    for(const q of selected.groups) {
      const entry=picked.get(q)
      q.spaceSlot.replaceChildren(...(entry?[spaceControl(entry)]:[]))
    }
    const keys=new Set(selected.state.keys)
    for(const {input,refs} of boxes) {
      const count=refs.filter(r=>keys.has(key(r))).length
      input.checked=count===refs.length
      input.indeterminate=count>0 && !input.checked
    }
    $('practiceCount').textContent='已选 '+selected.count+' / '+selected.groups.length+' 题'
    $('practiceAll').disabled=!boxes.length || boxes.every(b=>b.input.checked)
    $('practiceClear').disabled=!selected.count
  }
  function showSheet(sheet) {
    selected=sheet
    boxes=[]
    list.replaceChildren()
    let previous
    for(const q of sheet.groups) {
      if(q.heading && q.heading!==previous) {
        const heading=document.createElement('h3')
        heading.textContent=caption(q.heading)
        list.append(heading)
      }
      previous=q.heading
      const card=document.createElement('div')
      checkbox(card,q.text,q.items.flatMap(p=>p.refs))
      if(q.items.length>1) {
        const details=document.createElement('details'),summary=document.createElement('summary')
        summary.textContent='细选 · '+q.items.length+' 项'
        details.append(summary)
        for(const part of q.items) checkbox(details,part.text,part.children||part.refs,part.stem)
        card.append(details)
      }
      q.spaceSlot=document.createElement('div')
      card.append(q.spaceSlot)
      list.append(card)
    }
    if(!boxes.length) list.textContent='本卷暂无可选题目，请先在文字校对中保留题干。'
    list.scrollTop=0
    checks()
  }
  source.onchange=()=>showSheet(sheets[source.selectedIndex])
  $('practiceAll').onclick=()=>select(boxes.flatMap(b=>b.refs),true)
  $('practiceClear').onclick=()=>select(boxes.flatMap(b=>b.refs),false)

  function editLayout(on) {
    $('practicePick').setAttribute('aria-pressed',!on)
    $('practiceLayout').setAttribute('aria-pressed',on)
    $('practiceChoose').hidden=on
    $('practiceSettings').hidden=!on
    if(on) renderOrder()
    else checks()
  }
  $('practicePick').onclick=()=>editLayout(false)
  $('practiceLayout').onclick=()=>editLayout(true)
  function editQuestion(entry) {
    if(!entry) return
    questionEditor.open(entry,settings,doc=>{
      const {id,style,selection}=entry
      // A last-row spacing change in the editor also sets the card value.
      const gap=practiceBook.lastGroup(doc)?.space
      if(gap!=null && gap!==doc.practiceDefaults?.space) style.space=gap
      settings.styles[id]=style
      style.edits??={}
      style.edits[selection]=doc
      update(true,id)
    })
  }
  preview.onclick=e=>{
    if(!output) return
    const rect=preview.getBoundingClientRect()
    const y=(e.clientY-rect.top)*output.practicePages[page].ph/rect.height
    editQuestion(entries.find(entry=>entry.page===page && y>=entry.top-2 && y<=entry.bottom+2))
  }
  function renderOrder() {
    order.replaceChildren()
    if(!entries.length) order.textContent='请先选题，再调整顺序和每题的排版。'
    for(const [index,entry] of entries.entries()) {
      const {id,q,sheet,style}=entry
      const card=document.createElement('div'),info=document.createElement('small')
      info.textContent=(index+1)+' · '+(sheet.title||sheet.name)
      const text=document.createElement('p')
      const edited=entry.edited?.rows.find(r=>r.keep && !r.practiceHeading && !r.clip && r.items.length)
      text.textContent=text.title=edited?edited.items.map(i=>i.text).join(' '):q.text
      const bar=document.createElement('div')
      bar.className='practice-tools'
      function button(name,action,disabled=false) {
        const btn=document.createElement('button')
        btn.textContent=name
        btn.disabled=disabled
        btn.onclick=action
        bar.append(btn)
      }
      function move(to) {
        const ids=entries.map(e=>e.id)
        ids.splice(index,1)
        ids.splice(to,0,id)
        settings.order=ids
        update(true,id)
        order.children[to].scrollIntoView({block:'nearest'})
      }
      button('编辑本题',()=>editQuestion(entry))
      button('上移',()=>move(index-1),index===0)
      button('下移',()=>move(index+1),index===entries.length-1)
      button('定位',()=>{if(output) draw(entry.page,entry.top)})
      button('移除',()=>select(q.refs,false,sheet))
      const details=document.createElement('details')
      details.innerHTML='<summary>本题排版</summary><label><input type="checkbox">本题另起一页</label><div class="practice-fields"></div>'
      function set(prop,value) {
        settings.styles[id]=style
        style[prop]=value
        update(false,id)
      }
      const split=details.querySelector('input')
      split.checked=!!style.pageBreak
      split.onchange=()=>set('pageBreak',split.checked)
      function field(name,prop,options,numeric=true) {
        const label=document.createElement('label'),input=document.createElement('select')
        label.append(name,input)
        details.lastChild.append(label)
        input.add(new Option('跟随整份',''))
        for(const [v,t] of options) input.add(new Option(t,v))
        input.value=style[prop]??''
        input.onchange=()=>set(prop,input.value===''?undefined:numeric?Number(input.value):input.value)
      }
      field('字号','size',[10,12,14,16,18].map(n=>[n,n+' pt']))
      field('字体','face',[['sans','黑体'],['serif','宋体'],['kai','楷体']],false)
      field('缩进','indent',[0,1,2,3,4].map(n=>[n,n+' 字']))
      if(entry.edited) {
        info.textContent+=' · 已编辑'
        const reset=document.createElement('button')
        reset.textContent='撤销本题校对和版面修改'
        reset.onclick=()=>{
          if(!confirm('恢复这道题在原卷中的文字和版面？')) return
          delete style.edits[entry.selection]
          update(true,id)
        }
        details.append(reset)
      }
      card.append(info,text,bar,spaceControl(entry),details)
      order.append(card)
    }
  }
  for(const [prop,id] of Object.entries(controls)) {
    const control=$(id)
    control[prop==='title'?'oninput':'onchange']=()=>{
      settings[prop]=prop==='showSource'?control.checked:
        typeof settings[prop]==='number'?Number(control.value):control.value
      update(false)
    }
  }
  async function draw(index,top) {
    const book=output
    if(!book) return
    const n=book.practicePages.length
    page=Math.max(0,Math.min(index,n-1))
    const layout=await nativeExam.sharePage(book,page)
    if(output!==book) return
    preview.width=Math.round(layout.pw*2)
    preview.height=Math.round(layout.ph*2)
    const c=preview.getContext('2d')
    c.scale(2,2)
    layout.draw(c)

    $('practicePages').hidden=n<2
    $('practicePrev').disabled=page===0
    $('practiceNext').disabled=page===n-1
    $('practicePage').textContent=(page+1)+' / '+n
    $('practiceZoom').disabled=preview.hidden=false
    if(top!=null) preview.parentElement.scrollTo(0,Math.max(0,top-25)*preview.clientWidth/layout.pw)
  }
  $('practicePrev').onclick=()=>draw(page-1,0)
  $('practiceNext').onclick=()=>draw(page+1,0)

  function update(recollect,focus,initial=false) {
    if(!initial) recentExams.changed()
    if(recollect) {
      entries=collect()
      checks()
      if(!$('practiceSettings').hidden) renderOrder()
    }
    const id=++revision
    const active=()=>id===revision && current===draft && dialog.open
    clearTimeout(pending)
    output=null
    save.disabled=true
    if(!entries.length) {
      $('practicePages').hidden=$('practiceZoom').disabled=preview.hidden=true
      status.textContent='勾选后可切换试卷继续添加。展开「细选」选择小题，点预览中的题目可改文字和版面。'
      return
    }
    status.textContent='正在排版…'
    pending=setTimeout(async()=>{
      try {
        const book=await practiceBook.build(entries,settings,active)
        if(!active()) return
        output=book
        const target=entries.find(e=>e.id===focus)
        await draw(target?.page??page,target?.top)
        if(!active()) return
        save.disabled=false
        status.textContent=''
      } catch(error) {
        if(!active()) return
        console.warn('错题集排版失败',error)
        preview.hidden=$('practicePages').hidden=true
        status.textContent='无法排版，请检查原卷、字体和所选内容。'
      }
    },70)
  }
  $('openPractice').onclick=async()=>{
    if(!draft || $('downloadPdf').disabled || dialog.open) return
    current=draft
    settings={title:'错题集',margin:current.layout?.margin||42,space:36,face:'',size:0,showSource:true,
      direction:current.layout?.direction||(current.w>current.h?'landscape':'portrait'),
      keys:[],others:{},styles:{},order:[],...choices.get(current)}
    choices.set(current,settings)
    for(const [prop,id] of Object.entries(controls)) {
      if(prop==='showSource') $(id).checked=settings[prop]
      else $(id).value=settings[prop]
    }
    const session=sheets=[]
    const notice=$('practiceNotice')
    notice.hidden=true
    output=null
    save.disabled=preview.hidden=$('practicePages').hidden=$('practiceZoom').disabled=true
    status.textContent='正在读取最近试卷…'
    page=0
    source.replaceChildren()
    const first=addSheet('current',structuredClone(current),$('name').textContent,recentExams.paperTitle(current))
    source.disabled=true
    entries=collect()
    showSheet(first)
    editLayout(false)
    zoom(false)
    dialog.showModal()
    preview.parentElement.scrollTo(0,0)
    let papers
    try {papers=await recentExams.practicePapers()} catch {recentExams.unavailable()}
    if(session!==sheets || !dialog.open || current!==draft) return
    // Item indices refer to one recognition run. A replaced sheet can have
    // identical row counts while the same indices now point at different text.
    let skipped=false
    if(papers) for(const [id,state] of Object.entries(settings.others)) {
      const saved=papers.find(p=>p.id===id)
      if(saved && saved.draft.recognizedAt===state.scan) continue
      if(state.keys.length) skipped=true
      delete settings.others[id]
      settings.order=settings.order.filter(k=>!k.startsWith(id+'/'))
      for(const k of Object.keys(settings.styles)) if(k.startsWith(id+'/')) delete settings.styles[k]
    }
    if(skipped || !papers) {
      notice.textContent=skipped?'部分历史卷已删除或重新识别，原选题已跳过，请核对并重新勾选。':'无法读取本机历史，仅显示当前卷。'
      notice.hidden=false
    }
    for(const {id,draft:doc,name,title,turn} of papers||[]) {
      restoreAnswerPositions(doc)
      addSheet(id,doc,name,title,turn)
    }
    source.disabled=sheets.length===1
    update(true,null,true)
  }
  function zoom(on) {
    $('practiceZoom').setAttribute('aria-pressed',on)
    $('practiceZoom').textContent=on?'适应宽度':'放大预览'
    preview.style.width=on?'180%':'100%'
  }
  $('practiceZoom').onclick=()=>zoom($('practiceZoom').getAttribute('aria-pressed')!=='true')
  $('closePractice').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    if(dialog.open) return
    revision++
    clearTimeout(pending)
    current=output=sheets=selected=entries=settings=boxes=null
    order.replaceChildren()
    list.replaceChildren()
    preview.width=preview.height=1
  }
  save.onclick=()=>download(false)
  word.onclick=()=>download(true)
  async function download(asWord) {
    if(!output || current!==draft || save.disabled) return
    const id=revision,doc=current,subset=output
    save.disabled=true
    const ext=asWord?'.docx':'.pdf'
    status.textContent=asWord?'正在生成 Word 文档…':'正在生成 PDF…'
    try {
      const blob=asWord?await examDocx(subset):await nativeExam.pdf(subset)
      if(id!==revision || doc!==draft || !dialog.open) return
      await recentExams.save()
      if(id!==revision || doc!==draft || !dialog.open) return
      if(sheets.slice(1).some(s=>s.count)) downloadExamBlob(blob,ext,settings.title.trim()||'错题集')
      else downloadExamBlob(blob,'-错题集'+ext)
      status.textContent=asWord?'错题集 Word 已生成，字体和分页可能随设备略有变化。':'错题集 PDF 已生成。'
    } catch {
      if(id===revision) status.textContent='生成失败，请检查网络后重试。'
    } finally {if(id===revision) save.disabled=false}
  }
  return {snapshot:doc=>choices.get(doc),restore:(doc,state)=>{if(state) choices.set(doc,state)}}
})()
