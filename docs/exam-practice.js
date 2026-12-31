'use strict'
// Build questions in edited reading order. Keep source references throughout:
// a printed row may span several OCR rows, or be only part of one.
const practiceSet=(()=>{
  const dialog=$('practiceDialog'),list=$('practiceList'),preview=$('practicePreview')
  const save=$('savePractice'),status=$('practiceStatus'),gap=$('practiceGap')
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
  function paper(doc,questions,keys,space) {
    const copy=structuredClone(doc)
    const plan=copy.layout?.groups || copy.rows.map(pageGroup)
    const index=copy.rows.length
    const title={type:'标题',keep:true,y:0,items:[{text:'错题集',manual:true,x:doc.w/2,y:0,w:90,h:24,conf:1}]}
    copy.rows.push(title)
    const groups=[{...pageGroup(title,index),size:18,weight:'bold',align:'center',space:12}]
    copy.layout={...copy.layout,groups}
    let previous
    function add(row,refs) {
      const g={...plan[row.id],refs}
      if(refs.length<row.items.length && row.columns) g.grid=Math.min(refs.length,row.grid||row.columns)
      if(row.questionLevel===0 && !g.paragraph && /^\s*\d+[.．]\d/.test(row.items[0].text)) g.paragraph='main'
      // Spaces in the source can span entire omitted questions.
      g.space??=row.workSpace?96:0
      groups.push(g)
    }
    for(const q of questions) {
      const selected=new Map()
      for(const part of q.items) {
        const refs=part.refs.filter(ref=>keys.has(key(ref)))
        if(!refs.length) continue
        if(!selected.has(part.row)) selected.set(part.row,[])
        selected.get(part.row).push(...refs)
      }
      if(!selected.size) continue
      if(q.heading && q.heading!==previous) add(q.heading,q.heading.refs)
      previous=q.heading
      for(const [row,refs] of selected) add(row,refs)
      groups.at(-1).space=Math.max(space,groups.at(-1).space)
    }
    return copy
  }

  let current,questionsList,boxes,revision=0,output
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
  function select(refs,checked) {
    const state=choices.get(current),keys=new Set(state.keys)
    for(const ref of refs) checked?keys.add(key(ref)):keys.delete(key(ref))
    state.keys=[...keys]
    state.space=Number(gap.value)
    recentExams.changed()
    update()
  }
  async function update() {
    const id=++revision,doc=current,state=choices.get(doc),keys=new Set(state.keys)
    const n=questionsList.filter(q=>q.items.some(p=>p.refs.some(r=>keys.has(key(r))))).length
    for(const {input,refs} of boxes) {
      const count=refs.filter(r=>keys.has(key(r))).length
      input.checked=count===refs.length
      input.indeterminate=count>0 && !input.checked
    }
    $('practiceCount').textContent='已选 '+n+' / '+questionsList.length+' 题'
    $('practiceAll').disabled=!boxes.length || boxes.every(b=>b.input.checked)
    $('practiceClear').disabled=!n
    $('practiceZoom').disabled=save.disabled=preview.hidden=true
    output=null
    status.textContent=n?'正在排版…':questionsList.length?'勾选题目后可预览错题集。':'暂无可选题目，请先在文字校对中保留题干。'
    if(!n) return
    try {
      const subset=paper(doc,questionsList,keys,state.space)
      const layout=await nativeExam.sharePage(subset)
      if(id!==revision || doc!==draft || !dialog.open) return
      preview.width=Math.round(layout.pw*2)
      preview.height=Math.round(layout.ph*2)
      const c=preview.getContext('2d')
      c.scale(2,2)
      layout.draw(c)
      output=subset
      $('practiceZoom').disabled=save.disabled=preview.hidden=false
      status.textContent=''
    } catch {
      if(id===revision) status.textContent='无法排版，请检查字体加载和所选内容。'
    }
  }
  $('openPractice').onclick=()=>{
    if(!draft || $('downloadPdf').disabled) return
    current=draft
    questionsList=questions(current)
    boxes=[]
    if(!choices.has(current)) choices.set(current,{keys:[],space:36})
    gap.value=choices.get(current).space
    list.replaceChildren()
    let previous
    for(const q of questionsList) {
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
      list.append(card)
    }
    zoom(false)
    dialog.showModal()
    list.scrollTop=0
    update()
  }
  $('practiceAll').onclick=()=>select(boxes.flatMap(b=>b.refs),true)
  $('practiceClear').onclick=()=>select(boxes.flatMap(b=>b.refs),false)
  gap.onchange=()=>select([],false)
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
    current=output=questionsList=boxes=null
    list.replaceChildren()
    preview.width=preview.height=1
  }
  save.onclick=async()=>{
    if(!output || current!==draft || save.disabled) return
    const id=revision,doc=current,subset=output
    save.disabled=true
    status.textContent='正在生成 PDF…'
    try {
      const blob=await nativeExam.pdf(subset)
      if(id!==revision || doc!==draft || !dialog.open) return
      await recentExams.save()
      if(id!==revision || doc!==draft || !dialog.open) return
      downloadExamBlob(blob,'-错题集.pdf')
      status.textContent='错题集 PDF 已生成。'
    } catch {
      if(id===revision) status.textContent='生成失败，请检查网络后重试。'
    } finally {if(id===revision) save.disabled=false}
  }
  return {snapshot:doc=>choices.get(doc),restore:(doc,state)=>{if(state) choices.set(doc,state)}}
})()
