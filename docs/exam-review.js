'use strict'
let draft,layoutJob,layoutGeneration=0,compareOriginal=false
function layoutMessage(message) {
  $('proofStatus').textContent=message
  $('layoutStatus').textContent=message
}
function startLayout(input=source) {
  draft=null
  const generation=++layoutGeneration
  $('proofBody').hidden=true
  $('downloadPdf').disabled=true
  $('parts').replaceChildren()
  if(location.protocol==='file:') {
    layoutMessage('自动分区需要网页环境，请从站点打开试卷工具。')
    return
  }
  const report=msg=>{if(layoutGeneration===generation) layoutMessage(msg)}
  report('正在加载本机识别组件，首次约 37 MB…')
  // Serialize ONNX sessions and discard stale results when the user changes files.
  const previous=layoutJob
  layoutJob=(async()=>{
    try {
      if(previous) await previous
      if(generation!==layoutGeneration) return
      const scan=await nativeExam.recognize(input,report)
      if(generation!==layoutGeneration) return
      const next=examLayout(scan,input)
      report('正在排版…')
      await nativeExam.fonts()
      if(generation!==layoutGeneration) return
      draft=next
      renderParts()
      const count=next.rows.filter(r=>!r.keep).length
      report(next.rows.length?'已自动分区，隐藏 '+count+' 行疑似作答。'+(input===source?'当前使用原图，可在列表底部改用处理图。':'当前使用处理图。'):'未识别到文字，请更换清晰正向照片或手动补充。')
    } catch(error) {
      console.error(error)
      report('分区失败，请检查网络或更换浏览器，然后点击「自动分区」重试。')
    } finally {
      if(generation===layoutGeneration) layoutJob=null
    }
  })()
}
function refreshPaper() {
  const c=$('paperPreview')
  if(compareOriginal) {
    c.width=source.width;c.height=source.height
    const pen=c.getContext('2d')
    pen.drawImage(source,0,0)
    pen.scale(c.width/draft.w,c.height/draft.h)
    for(const row of draft.rows) for(const item of row.items) {
      pen.fillStyle=row.keep?'#0faa6733':'#ea345844'
      pen.strokeStyle=row.keep?'#078b48':'#c71f43'
      pen.fillRect(item.x-item.w/2,item.y-item.h/2,item.w,item.h)
      pen.strokeRect(item.x-item.w/2,item.y-item.h/2,item.w,item.h)
    }
  } else nativeExam.preview(draft,c)
  $('showPrint').setAttribute('aria-pressed',!compareOriginal)
  $('showSource').setAttribute('aria-pressed',compareOriginal)
}
const operators='+-−×÷=≠<>≤≥±%√/＋－＊＝*'
const tokenViews=new Map()
function chooseOperator(input,index) {
  const text=input.value
  if(input.disabled || !operators.includes(text[index])) return
  const selected=document.createElement('mark')
  selected.textContent=text[index]
  $('symbolContext').replaceChildren(text.slice(Math.max(0,index-14),index),selected,text.slice(index+1,index+15))
  const choices=$('operatorChoices')
  choices.replaceChildren()
  for(const sign of ['÷','×','−','+','=','≠','<','>','≤','≥','±','√']) {
    const button=document.createElement('button')
    button.textContent=sign
    button.disabled=sign===text[index]
    button.onclick=()=>{
      $('operatorPicker').close()
      input.setRangeText(sign,index,index+1,'end')
      compareOriginal=false
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.previousElementSibling.querySelector('[data-index="'+index+'"]')?.focus({preventScroll:true})
    }
    choices.append(button)
  }
  $('operatorPicker').showModal()
}
$('cancelSymbol').onclick=()=>$('operatorPicker').close()
function equationBar(input,bar) {
  const text=input.value
  bar.replaceChildren()
  if(input.disabled || !/\d/.test(text)) return
  let start=0
  for(let i=0;i<text.length;i++) {
    if(!operators.includes(text[i])) continue
    const button=document.createElement('button')
    button.dataset.index=i
    button.textContent=text[i]
    button.title='替换第 '+(i+1)+' 个字符'
    button.onclick=()=>chooseOperator(input,i)
    bar.append(text.slice(start,i),button)
    start=i+1
  }
  if(start) bar.append(text.slice(start))
}
$('paperPreview').onclick=e=>{
  if(compareOriginal) return
  const c=e.currentTarget,r=c.getBoundingClientRect()
  const x=(e.clientX-r.left)*c.width/r.width/2,y=(e.clientY-r.top)*c.height/r.height/2
  const target=c.symbols?.find(t=>Math.abs(t.x-x)<t.radius && Math.abs(t.y-y)<7)
  if(target) chooseOperator(tokenViews.get(target.item),target.index)
}
function renderParts() {
  tokenViews.clear()
  const parts=$('parts')
  parts.replaceChildren()
  for(const [index,row] of draft.rows.entries()) {
    const group=document.createElement('div'),label=document.createElement('label')
    const toggle=document.createElement('input')
    toggle.type='checkbox'
    toggle.checked=row.keep
    label.append(toggle,(index+1)+' · '+row.type)
    group.append(label)
    for(const item of row.items) {
      const input=document.createElement('input')
      input.type='text'
      input.value=item.text
      input.disabled=!row.keep
      input.setAttribute('aria-label',row.type+' '+(index+1))
      if(row.keep && (item.conf<.94 || /\d|[+×÷]/.test(item.text))) input.className='check'
      const bar=document.createElement('div')
      bar.className='formula'
      tokenViews.set(item,input)
      equationBar(input,bar)
      input.onselect=()=>{
        if(input.selectionEnd===input.selectionStart+1 && !$('operatorPicker').open)
          chooseOperator(input,input.selectionStart)
      }
      input.oninput=()=>{
        equationBar(input,bar)
        item.text=input.value
        input.className=''
        if(!compareOriginal) refreshPaper()
      }
      group.append(bar,input)
    }
    toggle.onchange=()=>{
      row.keep=toggle.checked
      group.querySelectorAll('input[type=text]').forEach(input=>{input.disabled=!row.keep;equationBar(input,input.previousElementSibling)})
      refreshPaper()
    }
    parts.append(group)
  }
  $('proofBody').hidden=false
  $('downloadPdf').disabled=false
  compareOriginal=false
  refreshPaper()
}
$('insertLine').onclick=()=>{
  const {rows,w,h}=draft
  const y=Math.min(h-10,Math.max(0,...rows.filter(r=>r.keep).map(r=>r.y))+40)
  rows.push({type:'补充',keep:true,y,items:[{x:w/2,y,w:w*.9,h:24,text:'',conf:1}]})
  renderParts()
  $('parts').lastChild.lastChild.focus()
}
$('rescan').onclick=()=>{
  if(!confirm('将用处理后的图重新分区，替换当前校对内容。继续吗？')) return
  if(pending) processSheet()
  const snapshot=document.createElement('canvas')
  snapshot.width=result.width;snapshot.height=result.height
  snapshot.getContext('2d').drawImage(result,0,0)
  startLayout(snapshot)
}
$('showPrint').onclick=()=>{compareOriginal=false;refreshPaper()}
$('showSource').onclick=()=>{compareOriginal=true;refreshPaper()}
$('save').onclick=$('autoLayout').onclick=()=>{
  if(!draft && !layoutJob) startLayout()
  $('proof').showModal()
}
$('closeProof').onclick=()=>$('proof').close()
$('downloadPdf').onclick=async()=>{
  const button=$('downloadPdf')
  button.disabled=true
  const current=draft
  $('proofStatus').textContent='正在生成可选中文字的 PDF…'
  try {
    const blob=await nativeExam.pdf(JSON.parse(JSON.stringify(current)))
    if(current!==draft) return
    const a=document.createElement('a')
    a.download=fileName+'-电子试卷.pdf'
    a.href=URL.createObjectURL(blob)
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    $('proofStatus').textContent='已生成电子试卷。修改文字后可重新下载。'
  } catch(e) {
    $('proofStatus').textContent='导出失败，请检查已勾选的文字和网络连接后重试。'
    console.error(e)
  } finally {if(current===draft) button.disabled=false}
}
