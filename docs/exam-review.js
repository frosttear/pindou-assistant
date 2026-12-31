'use strict'
let draft,scanController,paperView='print'
function layoutMessage(message) {
  $('proofStatus').textContent=message
  $('layoutStatus').textContent=message
}
function setScanning(active) {
  $('stopScan').hidden=!active
  $('skipClean').hidden=true
  $('closeProof').disabled=$('rescanOriginal').disabled=active
}
function resetLayout() {
  $('practiceDialog').close()
  $('scanDialog').close()
  $('cellPicker').close()
  pageEditor.clear()
  modelReview.reset()
  scanController?.abort()
  scanController=null
  draft=null
  showProof(false)
  clearReview()
  regionsMask=null
  $('proofBody').hidden=true
  $('downloadPdf').disabled=true
  $('parts').replaceChildren()
  setScanning(false)
  $('retryScan').hidden=true
}
function syncRegions() {
  if(questionFrame) return
  regionsMask=draft?cleanRegions(draft):null
  processSheet()
}
async function startLayout(input=source,keep=true,turn=0) {
  const version=scanController?.version || (draft?recentExams.snapshot():null)
  const previous=version?.draft,repair=input!==source
  // Flush the last keystroke before OCR. A reload mid-scan opens this
  // draft, and failed scans never displace its existing rollback slot.
  const checkpoint=previous && recentExams.save()
  resetLayout()
  if(turn) rotateSheet(turn)
  if(location.protocol==='file:') {
    layoutMessage('自动分区需要网页环境，请从站点打开试卷工具。')
    return
  }
  const controller=scanController=new AbortController()
  controller.version=version
  const {signal}=controller
  const started=Date.now()
  let stage='正在准备识别…',changed=started,timedOut=false
  const display=()=>{
    if(controller===scanController) layoutMessage((repair?'修补图 · ':'')+stage+' · 已用 '+Math.floor((Date.now()-started)/1000)+' 秒')
  }
  const ink=new AbortController()
  signal.addEventListener('abort',()=>ink.abort(),{once:true})
  const report=msg=>{
    if(controller!==scanController)return
    stage=msg;changed=Date.now();display()
  }
  showProof(true)
  setScanning(true)
  display()
  function restorePrevious(message) {
    restoreTurn(version.turn)
    strokes=version.strokes
    draft=previous
    syncRegions()
    renderParts()
    modelReview.restore()
    layoutMessage(message+'已保留上次校对和排版。')
  }
  const timer=setInterval(()=>{
    display()
    if(Date.now()-changed<=60000)return
    if(!$('skipClean').hidden) {
      ink.abort()
      report('擦除超时，继续用原图识别…')
    } else {timedOut=true;controller.abort()}
  },1000)
  try {
    if(checkpoint) await checkpoint
    if(signal.aborted) throw signal.reason
    const auto=input===source && checkDirection
    const erase=!repair && $('autoClean').checked
    $('skipClean').hidden=!erase
    $('skipClean').onclick=()=>ink.abort()
    ink.signal.addEventListener('abort',()=>{if(controller===scanController)$('skipClean').hidden=true},{once:true})
    const scan=await nativeExam.recognize(input,report,signal,auto?()=>rotateSheet(2):null,erase,ink.signal,()=>{if(controller===scanController)$('skipClean').hidden=true})
    if(auto && !signal.aborted) checkDirection=false
    if(signal.aborted) throw signal.reason
    report('合并分区并保护印刷内容…')
    const next=scan.words || scan.layout || examLayout(scan,input)
    if(scanController!==controller) return
    if(previous && !next.rows.some(row=>row.keep)) {
      restorePrevious('没有识别到可用内容。')
      return
    }
    // A repair may have erased a label, but sharing still uses the original.
    next.privacyBands=scan.privacyBands||identityBands(next.rows,next.h,next.w)
    if(previous && version.turn===sheetTurn) {
      const saved=[...(previous.privacyBands||[]),...identityBands(previous.rows,previous.h,previous.w)]
      for(const band of saved) {
        if(!next.privacyBands.some(([a,b,labels])=>a<=band[0] && b>=band[1] && (labels || !band[2]))) next.privacyBands.push(band)
      }
    }
    if(repair) {
      await saveRepairPhoto(next,input)
      if(signal.aborted)throw signal.reason
    }
    if(!scan.words) detectPictures(next,input,scan.ctx)
    else if(scan.ctx) examFormat.measure(next,scan.ctx.getImageData(0,0,next.w,next.h).data)
    next.recognizedAt=started
    examRescan.track(next)
    const inherit=previous && keep && version.turn===sheetTurn
    if(inherit && (previous.w!==next.w || previous.h!==next.h)) {
      restorePrevious('分区尺寸已变化，无法安全合并。可选择全新识别。')
      return
    }
    const summary=inherit?examRescan.inherit(previous,next):previous?'已全新识别。':''
    draft=next
    syncRegions()
    await nativeExam.fonts(report,signal)
    if(signal.aborted) throw signal.reason
    renderParts()
    const count=next.rows.filter(r=>!r.keep).length
    const hiddenCells=next.rows.reduce((sum,r)=>sum+r.items.filter(i=>i.cellBackup && !i.text).length,0)
    if(next.modelEdits) modelReview.restore()
    const origin=summary+(repair?'已用修补图识别。':next.cleanFailed?'擦除不可用，已用原图识别。':next.cleanMask?'已先擦除手写，请核对清洁版。':'')
    if(next.vocabulary) {
      const blanks=next.rows.filter(r=>r.type==='填空')
      const columns=[...new Set(blanks.map(r=>r.columns))].sort((a,b)=>a-b)
      const prompts=blanks.flatMap(r=>r.items)
      layoutMessage(origin+'单词卷 · '+columns.join('、')+' 栏，已识别 '+prompts.length+' 项，重绘填空线。请核对橙色提示及遗漏，切换到原版可查看照片。')
    } else layoutMessage(origin+(next.rows.length?'已识别 '+next.rows.length+' 行，隐藏 '+count+' 行疑似作答。'+(hiddenCells?'已清空 '+hiddenCells+' 个疑似手写单元格，可点选恢复。':''):'未识别到文字，请更换清晰正向照片或手动补充。'))
    if(version) recentExams.setBackup(version)
  } catch(error) {
    if(controller!==scanController) return
    if(!signal.aborted) console.error(error)
    const message=timedOut?'当前步骤已 60 秒没有进展。':signal.aborted?'已停止识别。':'识别失败，请检查网络后重试。'
    if(previous) restorePrevious(message)
    else {
      draft=null
      clearReview()
      $('retryScan').hidden=false
      layoutMessage(message)
    }
  } finally {
    clearInterval(timer)
    if(controller===scanController) {
      scanController=null
      setScanning(false)
      if(draft) {
        recentExams.save()
        if(draft!==previous) modelReview.run(!!previous && keep)
      }
    }
  }
}
$('stopScan').onclick=()=>scanController?.abort()
$('retryScan').onclick=()=>startLayout()
function refreshPaper(resize) {
  const c=$('paperPreview')
  $('showRepair').hidden=!(draft?.repairPhoto || draft?.cleanMask)
  $('showRepair').textContent=draft?.cleanMask?'清洁版':'修补图'
  if(paperView==='repair' && $('showRepair').hidden)paperView='print'
  if(['print','compare'].includes(paperView)) nativeExam.preview(draft,c,resize)
  else {
    c.width=source.width;c.height=source.height
    const pen=c.getContext('2d')
    const preview=paperView==='repair' && draft.cleanMask?result:null
    pen.drawImage(preview || (paperView==='original'?source:scanPhoto(draft)),0,0)
    if(paperView==='regions') drawRegions(pen,c)
  }
  $('whiteOption').hidden=paperView!=='repair' || !draft.cleanMask
  $('editModes').hidden=paperView!=='print'
  $('applyRegions').hidden=paperView!=='regions'
  $('applyRegions').textContent=usesRegionIndent(draft.layout)?'取消分区缩进':'按分区图缩进'
  compareSheets.update()
  c.style.cursor=['original','repair'].includes(paperView)?'':'pointer'
  pageEditor.highlight(c)
  for(const [id,view] of [['showPrint','print'],['showCompare','compare'],['showOriginal','original'],['showRepair','repair'],['showSource','regions']]) {
    $(id).setAttribute('aria-pressed',paperView===view)
  }
}
function regionBoxes(row) {
  if(row.answerCells) return row.answerCells
  // Show a single outline for stacked lines sharing a cell. Keep the
  // original items separate for picking and editing each line.
  const sourceIndex=draft?.rows.indexOf(row)
  const overrides=row.grids && draft?.layout?.groups?.find(g=>g.source===sourceIndex)?.borders
  if(row.grids && (overrides || row.grids.some(g=>g.cuts))) {
    const boxes=[]
    for(const [table,g] of row.grids.entries()) {
      const items=row.items.slice(g.offset,g.offset+g.count)
      if(g.top<g.ys[0] || (!g.cuts && !overrides)) {boxes.push(...items);continue}
      const cols=g.xs.length-1,above=[]
      for(const [k,item] of items.entries()) {
        const col=k%cols,prev=above[col]
        const hidden=i=>!!i.cellBackup && !i.text
        const i=Math.floor(k/cols)
        const visible=overrides?.[[table,'h',i,col].join(':')]??g.cuts?.[i-1]?.[col]
        if(prev && visible===false && hidden(prev)===hidden(item)) {
          const top=prev.y-prev.h/2
          prev.h=item.y+item.h/2-top
          prev.y=top+prev.h/2
        } else {
          above[col]={...item}
          boxes.push(above[col])
        }
      }
    }
    return boxes
  }
  return row.clip && !row.redraw?[row.clip]:row.items.flatMap((item,j)=>{
    if(!item.answer) return [item]
    const restored=draft?.layout?.hiddenRules?.[sourceIndex+':'+j]==='restore'
    return [item,restored?{...item.answer,restore:true}:item.answer]
  })
}
function drawRegions(pen,c) {
  pen.scale(c.width/draft.w,c.height/draft.h)
  for(const row of draft.rows) for(const item of regionBoxes(row)) {
    const keep=row.keep && (!item.isAnswer || item.restore) && !(item.cellBackup && !item.text)
    pen.fillStyle=keep?'#0faa6733':'#ea345844'
    pen.strokeStyle=keep?'#078b48':'#c71f43'
    pen.fillRect(item.x-item.w/2,item.y-item.h/2,item.w,item.h)
    pen.strokeRect(item.x-item.w/2,item.y-item.h/2,item.w,item.h)
  }
}
const operators='+-−×÷=≠<>≤≥±%✓√/＋－＊＝*'
const tokenViews=new Map()
function chooseOperator(input,index) {
  const text=input.value
  const char=text[index]
  if(input.disabled || !char) return
  const code=char.charCodeAt(0)
  const narrow=code>=0xff01 && code<=0xff5e?String.fromCharCode(code-0xfee0):char
  const widthPair=/^[!-~]$/.test(narrow)?[narrow,String.fromCharCode(narrow.charCodeAt(0)+0xfee0)]:[]
  const math=operators.includes(char)
  if(!math && !widthPair.length) return
  $('symbolTitle').textContent=math?'替换符号':'切换半角和全角'
  const selected=document.createElement('mark')
  selected.textContent=text[index]
  $('symbolContext').replaceChildren(text.slice(Math.max(0,index-14),index),selected,text.slice(index+1,index+15))
  const choices=$('operatorChoices')
  choices.replaceChildren()
  const signs=math?['÷','×','−','+','=','≠','<','>','≤','≥','±','✓','√']:[]
  for(const sign of new Set([...signs,...widthPair])) {
    const button=document.createElement('button')
    button.textContent=sign
    if(widthPair.includes(sign)) {
      const hint=document.createElement('small')
      hint.textContent=sign===narrow?'半角':'全角'
      if(!math || !signs.includes(sign)) button.append(hint)
    }
    button.disabled=sign===text[index]
    button.onclick=()=>{
      $('operatorPicker').close()
      input.setRangeText(sign,index,index+1,'end')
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
  if(input.disabled || !/[\d：:]/.test(text)) return
  let start=0
  for(let i=0;i<text.length;i++) {
    if(!operators.includes(text[i]) && !/[:：]/.test(text[i])) continue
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
// Use the same typeset rectangles at every zoom level. Rank actual hits
// before the touch allowance, then prefer the closest text baseline.
function paperTarget(canvas,x,y) {
  let hit,score=Infinity
  const slop=Math.min(12,6*canvas.width/(2*canvas.getBoundingClientRect().width))
  const targets=pageEditor.active?[...canvas.regions,...canvas.rules]:canvas.regions
  for(const r of targets||[]) {
    const dx=Math.max(0,r.x-x,x-r.x-r.width)
    const dy=Math.max(0,Math.abs(y-r.y)-r.size*.5)
    const gap=Math.hypot(dx,dy)
    if(gap>slop) continue
    const distance=gap+Math.abs(r.y-y)*.06
    if(distance<score) {hit=r;score=distance}
  }
  return hit
}
function locateField(target,focus=true) {
  if(!target) return
  const list=$('proofList')
  const group=draft.layout?.groups?.[target.id]
  const row=$('parts').children[group?.source??target.id]
  const field=tokenViews.get(target.item)||row
  if(!field) return
  list.querySelectorAll('.locatedField').forEach(el=>el.classList.remove('locatedField'))
  field.classList.add('locatedField')
  const position=field.getBoundingClientRect(),pane=list.getBoundingClientRect()
  list.scrollTop+=position.top-pane.top-Math.max(12,(pane.height-position.height)*.4)
  // Leave touch keyboards closed until the user taps the highlighted field.
  if(focus && field.matches('input') && matchMedia('(pointer:fine)').matches) field.focus({preventScroll:true})
}
// Only an explicit tap starts manual editing. Restoring a draft, moving
// a block or switching tabs can locate the same field without editing it.
function editReading(target,fraction=0) {
  const field=tokenViews.get(target.item)
  if(target.answerSide==null && !field?.matches(':disabled')) field?.editReading?.(fraction)
  locateField(target)
}
$('paperPreview').onclick=e=>{
  const c=e.currentTarget,r=c.getBoundingClientRect()
  if(paperView==='regions') {
    // Distances in CSS pixels keep small punctuation tappable at any zoom.
    const sx=r.width/draft.w,sy=r.height/draft.h
    const px=e.clientX-r.left,py=e.clientY-r.top
    let best=Infinity,hit=-1
    for(const [index,row] of draft.rows.entries()) for(const box of regionBoxes(row)) {
      const dx=Math.abs(px-box.x*sx),dy=Math.abs(py-box.y*sy)
      const gap=Math.hypot(Math.max(0,dx-box.w*sx/2),Math.max(0,dy-box.h*sy/2))
      if(gap>8) continue
      const score=gap+Math.hypot(dx,dy)*.0001
      if(score<best) {best=score;hit=index}
    }
    if(hit>=0 && draft.rows[hit].keep) {
      const x=px/sx,y=py/sy
      if(draft.rows[hit].grids) {
        const cell=draft.rows[hit].items.find(i=>Math.abs(i.x-x)<=i.w/2+2 && Math.abs(i.y-y)<=i.h/2+2)
        if(cell) locateField({item:cell})
        return
      }
      const item=draft.rows[hit].items.find(({answer:a})=>a && Math.abs(a.x-x)<=a.w/2 && Math.abs(a.y-y)<=a.h/2)
      if(item) {
        if(draft.layout?.hiddenRules?.[hit+':'+draft.rows[hit].items.indexOf(item)]==='restore') {
          layoutMessage('这段文字已还原。如需重新设为填空，请在调整版面里点选文字并恢复横线。')
          return
        }
        item.answer.restore=!item.answer.restore
        syncRegions();refreshPaper();recentExams.changed()
        return
      }
    }
    if(hit>=0) $('parts').children[hit].querySelector('input[type=checkbox]').click()
    return
  }
  if(!['print','compare'].includes(paperView)) return
  const x=(e.clientX-r.left)*c.width/r.width/2,y=(e.clientY-r.top)*c.height/r.height/2
  if(pageEditor.tapEdge(x,y)) return
  const region=paperTarget(c,x,y)
  if(region?.imageMarker && !pageEditor.active && paperView==='print') pageEditor.open()
  if(pageEditor.active) return pageEditor.pick(region)
  const target=c.symbols?.find(t=>Math.abs(t.x-x)<t.radius && Math.abs(t.y-y)<7)
  const field=tokenViews.get(region?.item)
  if(field?.dataset.cell) return editTableCell(region.item,region,target)
  if(target && tokenViews.has(target.item)) return chooseOperator(tokenViews.get(target.item),target.index)
  if(region) {
    pageEditor.pick(region)
    editReading(region,(x-region.x)/(region.width||1))
  }
}
// Align insertions and omissions so one missing character does not mark the rest of the line.
function readingDiff(first,second) {
  const a=Array.from(first),b=Array.from(second)
  const cost=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1))
  for(let j=0;j<=b.length;j++) cost[0][j]=j
  for(let i=1;i<=a.length;i++) {
    cost[i][0]=i
    for(let j=1;j<=b.length;j++) cost[i][j]=Math.min(cost[i-1][j]+1,cost[i][j-1]+1,
      cost[i-1][j-1]+Number(a[i-1]!==b[j-1]))
  }
  const pairs=[]
  let i=a.length,j=b.length
  while(i || j) {
    if(i && j && cost[i][j]===cost[i-1][j-1]+Number(a[i-1]!==b[j-1])) pairs.push([a[--i],b[--j]])
    else if(i && cost[i][j]===cost[i-1][j]+1) pairs.push([a[--i],null])
    else pairs.push([null,b[--j]])
  }
  return pairs.reverse()
}
function addReading(group,input,item) {
  const box=document.createElement('div'),note=document.createElement('small'),button=document.createElement('button')
  box.className='reading'
  const original=item.before || item.text
  const pairs=readingDiff(original,item.alternative)
  if(pairs.every(([a,b])=>a===b)) return
  for(const [side,label] of ['初次','复核'].entries()) {
    const line=document.createElement('div')
    line.append(label+'　')
    for(const pair of pairs) {
      const char=pair[side]
      if(pair[0]===pair[1]) line.append(char)
      else {
        const mark=document.createElement('mark')
        mark.textContent=char===null?'∅':/\s/.test(char)?'␣':char
        if(char===null) mark.title='此处缺字'
        line.append(mark)
      }
    }
    box.append(line)
  }
  function update() {
    const applied=input.value===item.alternative
    const target=applied?original:item.alternative
    const allowed=equalLengthCorrection(input.value,target) && input.value!==target
    note.textContent=applied?'已采用复核结果':input.value===original?'当前为初次识别':'当前文字已修改'
    if(!allowed && !applied) note.textContent+=' · 字数或受保护字符有差异，请手动核对'
    if(pairs.some(pair=>pair.includes(null))) note.textContent+=' · ∅ 表示缺位'
    if(pairs.some(([a,b])=>a!==b && /\s/.test((a||'')+(b||'')))) note.textContent+=' · ␣ 表示空格'
    button.textContent=applied?'恢复初次识别':'采用复核结果'
    button.hidden=!allowed
    button.disabled=input.disabled
    button.onclick=()=>{
      if(input.disabled || !equalLengthCorrection(input.value,target)) return
      input.value=target
      input.dispatchEvent(new Event('input',{bubbles:true}))
    }
  }
  box.append(note,button)
  group.append(box)
  input.addEventListener('input',update)
  group.querySelector('input[type=checkbox]').addEventListener('change',()=>queueMicrotask(update))
  update()
}
// Only edit a recognised prefix after an explicit click. A bare leading
// quantity or a decimal belongs to the question, not to its numbering.
function questionPrefix(text) {
  const match=text.match(/^\s*(?:(\d{1,4})(?:[.．](?!\d)|[、)）])|[（(【［\[](\d{1,4})[）)】］\]]|第(\d{1,4})题|([①-⑳]))[ \t　]*/)
  if(!match) return {number:'',body:text}
  const number=match[1] || match[2] || match[3] || String(match[4].charCodeAt(0)-0x245f)
  return {number,body:text.slice(match[0].length)}
}
function markerEditor(group,input,row,index) {
  const heading=row.type==='单元' || row.type==='标题' || (row.type==='大题' && !questionPrefix(input.value).number)
  const letter=row.letterList && examStructure.letterPrefix(row)?.letter
  const panel=document.createElement('details'),summary=document.createElement('summary')
  panel.className='marker'
  panel.hidden=input.disabled
  summary.textContent=heading?'标题括号':letter?'选项编号格式':'题号格式'
  const controls=document.createElement('div')
  const style=document.createElement('select'),number=document.createElement('input')
  const apply=document.createElement('button'),note=document.createElement('small')
  const formats=heading?['【#】','[#]','［#］','（#）','(#)']:
    ['#.','#．','#、','（#）','(#)','#)','#）','[#]','【#】',...(letter?[]:['第#题','①'])]
  style.setAttribute('aria-label',summary.textContent+' '+(index+1))
  style.add(new Option('保留当前格式',''))
  for(const pattern of formats) style.add(new Option(pattern.replace('#',heading?'标题':letter||'1'),pattern))
  style.add(new Option(heading?'无括号':'无题号','none'))
  number.type='number'
  number.min=1
  number.max=9999
  number.inputMode='numeric'
  number.placeholder='编号'
  number.setAttribute('aria-label','编号 '+(index+1))
  function update() {
    const pattern=style.value
    number.hidden=heading || !!letter || !pattern || pattern==='none'
    let result=input.value
    if(pattern && heading) {
      const body=input.value.replace(/^[【［\[（(]/,'').replace(/[】］\]）)]$/,'')
      result=pattern==='none'?body:pattern.replace('#',()=>body)
    } else if(pattern && letter) {
      const prefix=examStructure.letterPrefix(row)
      const body=input.value.slice(prefix?.offset||0)
      result=pattern==='none'?body:pattern.replace('#',prefix?.letter||letter)+(body?' '+body:'')
    } else if(pattern) {
      const {body}=questionPrefix(input.value)
      const n=number.valueAsNumber
      if(pattern==='none') result=body
      else if(!Number.isInteger(n) || n<1 || n>(pattern==='①'?20:9999)) {
        note.textContent=pattern==='①'?'请输入 1 到 20 的编号':'请输入题号'
        apply.disabled=true
        return
      } else {
        const prefix=pattern==='①'?String.fromCharCode(0x245f+n):pattern.replace('#',number.value)
        result=prefix+' '+body
      }
    }
    note.textContent=pattern?'预览　'+result.slice(0,36)+(result.length>36?'…':''):''
    apply.disabled=input.disabled || result===input.value
    apply.onclick=()=>{
      if(input.disabled) return
      input.value=result
      input.dispatchEvent(new Event('input',{bubbles:true}))
      panel.open=false
    }
  }
  function reset() {
    style.value=''
    number.value=heading?'':questionPrefix(input.value).number
    update()
  }
  apply.textContent='应用'
  style.onchange=number.oninput=update
  input.addEventListener('input',reset)
  controls.append(style,number,apply)
  panel.append(summary,controls,note)
  group.append(panel)
  reset()
}
function emphasisEditor(group,input,item) {
  if(!/[一-龥]/.test(item.text) && item.text) return
  const panel=document.createElement('details'),summary=document.createElement('summary')
  const list=document.createElement('div')
  panel.className='emphasisEditor'
  panel.append(summary,list)
  function update() {
    panel.hidden=!!examLanguage.useClip(item)
    const selected=new Set(item.emphasis?.map(m=>m.index))
    summary.textContent='字下加点'+(selected.size?' · '+Array.from(selected).sort((a,b)=>a-b).map(j=>item.text[j]).join(''):'')
    if(!panel.open) return
    list.replaceChildren()
    for(let j=0;j<item.text.length;j++) {
      const c=item.text[j]
      if(!/[一-龥]/.test(c)) {list.append(c);continue}
      const button=document.createElement('button')
      button.type='button'
      button.textContent=c
      button.setAttribute('aria-pressed',selected.has(j))
      button.onclick=()=>{
        if(input.disabled) return
        if(selected.has(j)) item.emphasis=item.emphasis.filter(m=>m.index!==j)
        else (item.emphasis??=[]).push({index:j})
        update()
        refreshPaper()
        recentExams.changed()
      }
      list.append(button)
    }
  }
  panel.ontoggle=update
  input.addEventListener('input',update)
  group.append(panel)
  update()
  return update
}
// The syllable buttons work without opening a phone keyboard. The same
// picker also follows the caret when editing a word or an inline reading.
$('parts').addEventListener('focusin',event=>{
  for(const panel of $('parts').querySelectorAll('.inlineTones:not([hidden])')) {
    if(!panel.contains(event.target) && event.target!==panel.field) panel.hidden=true
  }
})
function toneEditor(parent,input,{onChoose,visible=()=>true,inline=false,enable}={}) {
  const panel=document.createElement('section'),tokens=document.createElement('div'),choices=document.createElement('div')
  panel.className=inline?'toneEditor inlineTones':'toneEditor'
  tokens.className='toneTokens'
  choices.className='toneChoices'
  panel.append(tokens,choices)
  parent.append(panel)
  let readings=[],current=-1,composing=false,typed=false
  if(inline) {tokens.remove();panel.field=input}
  function show(index) {
    if(inline) panel.hidden=index<0 || !visible()
    if(current===index) return
    current=index
    for(const [j,button] of [...tokens.querySelectorAll('button')].entries())
      button.setAttribute('aria-expanded',j===index)
    choices.replaceChildren()
    const reading=readings[index]
    if(!reading) return
    reading.variants.forEach((value,j)=>{
      const button=document.createElement('button'),label=document.createElement('small')
      button.type='button'
      label.textContent=['一声','二声','三声','四声','轻声'][j]
      button.append(label,value)
      button.setAttribute('aria-pressed',value===reading.raw.normalize('NFC'))
      button.onclick=()=>{
        if(input.matches(':disabled') || input.value.slice(reading.start,reading.end)!==reading.raw) return
        input.setRangeText(value,reading.start,reading.end,'end')
        onChoose?.()
        input.dispatchEvent(new Event('input',{bubbles:true}))
        if(inline) {
          typed=false
          input.focus({preventScroll:true})
          panel.hidden=true
        } else show(index)
      }
      choices.append(button)
    })
  }
  if(!inline) input.editReading=fraction=>{
    if(!visible()) return
    // A single OCR box may contain several syllables. Select the one at
    // the tap, retaining the exact spaces on both sides of the edit.
    if(!readings.length) {
      input.focus({preventScroll:true})
      return
    }
    const at=fraction*input.value.length
    const distance=r=>Math.max(0,r.start-at,at-r.end)
    const reading=readings.reduce((a,b)=>distance(a)<=distance(b)?a:b)
    const index=readings.indexOf(reading)
    enable?.()
    input.setSelectionRange(reading.start,reading.end)
    show(index)
  }
  function follow() {
    if(document.activeElement!==input || composing) return
    const start=input.selectionStart,end=input.selectionEnd
    const manual=end>start
    if(inline && !manual && !typed) {show(-1);return}
    const index=readings.findIndex(r=>start>=r.start && end<=r.end && (!inline || manual || start>r.start))
    show(index)
    if(index>=0 && !panel.hidden) requestAnimationFrame(()=>{
      if(panel.hidden || document.activeElement!==input) return
      const list=$('proofList'),bottom=list.getBoundingClientRect().bottom
      const extra=panel.getBoundingClientRect().bottom-bottom+6
      if(extra>0) list.scrollTop+=Math.min(extra,Math.max(0,input.getBoundingClientRect().top-list.getBoundingClientRect().top))
    })
  }
  function update() {
    readings=examTypography.toneChoices(input.value)
    current=-1
    choices.replaceChildren()
    tokens.replaceChildren('选声调')
    panel.hidden=inline || !readings.length || !visible()
    if(!inline) for(const [index,reading] of readings.entries()) {
      const button=document.createElement('button')
      button.type='button'
      button.textContent=reading.raw
      button.setAttribute('aria-expanded','false')
      button.onclick=()=>{
        if(current!==index) enable?.()
        show(current===index?-1:index)
      }
      tokens.append(button)
    }
    if(document.activeElement===input) follow()
  }
  for(const event of ['focus','click','keyup','select','selectionchange']) input.addEventListener(event,follow)
  if(inline) input.addEventListener('blur',()=>{typed=false})
  input.addEventListener('compositionstart',()=>{composing=true;show(-1)})
  input.addEventListener('input',event=>{
    if(event.isComposing || composing) return
    typed=true
    update()
  })
  input.addEventListener('compositionend',()=>{composing=false;typed=true;update()})
  update()
  return update
}
function optionEditor(group,item,input) {
  const clip=item.phonetic
  if(!clip?.options) return
  const field=document.createElement('fieldset')
  field.className='phoneticOptions'
  const legend=document.createElement('legend')
  legend.textContent='勾选后用拼音文字替换对应原图'
  field.append(legend)
  const suggestions=[]
  for(const [i,o] of clip.options.entries()) {
    const row=document.createElement('div'),check=document.createElement('input'),value=document.createElement('input')
    check.type='checkbox'
    check.checked=o.use
    check.setAttribute('aria-label','替换第 '+(i+1)+' 个拼音')
    value.type='search'
    tokenViews.set(o,value)
    value.value=o.value
    value.placeholder='原图，点此补录'
    value.setAttribute('aria-label','第 '+(i+1)+' 个拼音')
    check.disabled=!o.value
    check.onchange=()=>{o.use=check.checked;refreshPaper();recentExams.changed()}
    value.oninput=()=>{
      o.value=value.value.normalize('NFC')
      check.disabled=!o.value.trim()
      check.checked=o.use=!check.disabled
      for(const update of suggestions) update()
      refreshPaper()
    }
    row.append(check,'选项 '+(i+1),value)
    field.append(row)
    toneEditor(field,value,{enable:()=>{
      if(!check.checked && !check.disabled) check.click()
    }})
    const alternatives=document.createElement('div')
    alternatives.className='toneEditor toneTokens'
    field.append(alternatives)
    suggestions.push(()=>{
      alternatives.replaceChildren()
      if(o.value.trim()) return
      const bases=new Set()
      for(const sibling of clip.options) {
        const [reading]=examTypography.toneChoices(sibling.value)
        if(!reading || bases.has(reading.variants[4])) continue
        bases.add(reading.variants[4])
        if(!alternatives.childElementCount) alternatives.append('参考同组选项补录')
        for(const text of reading.variants) {
          const button=document.createElement('button')
          button.type='button'
          button.textContent=text
          button.onclick=()=>{
            value.value=text
            value.dispatchEvent(new Event('input',{bubbles:true}))
          }
          alternatives.append(button)
        }
      }
    })
  }
  for(const update of suggestions) update()
  function update() {field.hidden=!examLanguage.useClip(item) || !!clip.keepTick;field.disabled=input.disabled}
  input.addEventListener('input',update)
  group.append(field)
  update()
  return update
}
function writeCell(input,value) {
  if(input.value===value || input.disabled) return
  input.value=value
  input.dispatchEvent(new Event('input',{bubbles:true}))
}
// Both the paper and the list resolve by item identity, even for empty
// cells or adjacent tables whose row and column labels are identical.
function editTableCell(item,region,symbol) {
  const input=tokenViews.get(item)
  if(!input?.dataset.cell || input.disabled || $('cellPicker').open) return
  const canvas=$('paperPreview')
  if(!region && ['print','compare'].includes(paperView)) {
    region=canvas.regions.find(r=>r.item===item)
    if(region) {
      const pane=canvas.parentElement,k=canvas.clientWidth*2/canvas.width
      pane.scrollTop=region.y*k-pane.clientHeight/2
      pane.scrollLeft=(region.x+region.width/2)*k-pane.clientWidth/2
    }
  }
  if(!pageEditor.active) {
    if(region) pageEditor.pick(region)
    locateField({item},false)
  }
  const dialog=$('cellPicker'),value=$('cellValue')
  $('cellTitle').textContent=input.dataset.cell
  value.value=input.value
  const backup=item.cellBackup
  $('clearCellValue').disabled=!input.value
  $('restoreCellValue').disabled=!backup || backup===input.value
  $('restoreCellValue').textContent=backup?'恢复 '+backup:'恢复'
  function apply(text) {
    dialog.close()
    writeCell(input,text)
  }
  $('cellForm').onsubmit=e=>{e.preventDefault();apply(value.value)}
  $('cancelCell').onclick=()=>dialog.close()
  $('clearCellValue').onclick=()=>apply('')
  $('restoreCellValue').onclick=()=>apply(backup)
  // Keep printed quantities by default. This opt-in action affects
  // numeric blanks only, never surrounding units or literal question marks.
  const digits=$('clearCellDigits')
  const blanked=text=>text.replace(/[（(]\s*[+＋−-]?[0-9０-９]+(?:[.．][0-9０-９]+)?\s*[）)]/g,'（　　）')
  digits.onclick=()=>{
    if(input.value) item.cellBackup=input.value
    apply(blanked(value.value))
  }
  const actions=$('cellSymbols')
  actions.replaceChildren()
  const indices=[]
  for(let i=0;i<input.value.length;i++) {
    if(operators.includes(input.value[i]) || /[:：]/.test(input.value[i])) indices.push(i)
  }
  if(symbol?.item===item && indices.includes(symbol.index)) {
    indices.splice(indices.indexOf(symbol.index),1)
    indices.unshift(symbol.index)
  }
  for(const index of indices) {
    const button=document.createElement('button')
    button.type='button'
    if(!actions.childElementCount) button.id='cellSymbol'
    button.textContent=(indices.length>1?'第 '+(index+1)+' 字 · ':'替换符号 ')+input.value[index]
    button.onclick=()=>{
      dialog.close()
      chooseOperator(input,index)
    }
    actions.append(button)
  }
  value.oninput=()=>{
    digits.hidden=blanked(value.value)===value.value
    actions.hidden=value.value!==input.value
  }
  value.oninput()
  dialog.showModal()
}
function cellControl(group,input,item,title,toggle) {
  input.dataset.cell=title
  input.inputMode='none'
  input.setAttribute('aria-haspopup','dialog')
  input.onclick=()=>editTableCell(item)
  input.onkeydown=e=>{
    if(e.key==='Enter' && !e.isComposing) {
      e.preventDefault()
      editTableCell(item)
    }
  }
  const line=document.createElement('div'),caption=document.createElement('small')
  line.className='cellControl'
  caption.textContent=title
  const button=document.createElement('button')
  button.type='button'
  const update=()=>{
    button.disabled=!toggle.checked || !(input.value || item.cellBackup)
    button.textContent=input.value || !item.cellBackup?'清空单元格':'恢复 '+item.cellBackup
    button.setAttribute('aria-label',title+' '+button.textContent)
  }
  button.onclick=()=>{
    writeCell(input,input.value?'':item.cellBackup)
    locateField({item})
  }
  toggle.addEventListener('change',update)
  update()
  line.append(caption,button)
  group.append(line)
  return update
}
function renderParts() {
  clearReview()
  tokenViews.clear()
  const parts=$('parts')
  const choiceAnswers=examStructure.choiceAnswers(draft.rows)
  parts.replaceChildren()
  for(const [index,row] of draft.rows.entries()) {
    const group=document.createElement('div'),label=document.createElement('label')
    const toggle=document.createElement('input')
    toggle.type='checkbox'
    toggle.checked=row.keep
    const detail=row.pair?(row.figure?'（竖式）':'（配图题）'):''
    label.append(toggle,(index+1)+' · '+(row.letterList?'字母选项':row.type)+detail)
    const indent=document.createElement('button')
    indent.type='button'
    indent.className='lineIndent'
    indent.textContent=row.clip && !row.redraw?'配图底色':'本行缩进'
    indent.hidden=!row.keep
    indent.onclick=()=>{
      const group=printableGroups(draft).find(r=>r.refs.some(([i])=>i===index))
      if(!group) return
      pageEditor.pick({id:group.id,item:row.items[0]})
      pageEditor.open()
    }
    group.append(indent,label)
    if(choiceAnswers.has(row)) {
      const option=document.createElement('label'),box=document.createElement('input')
      box.type='checkbox'
      box.checked=choiceAnswers.get(row).enabled
      option.append(box,'保留选择题答题括号，清空所选字母')
      box.onchange=()=>{
        row.choiceSlot=box.checked
        refreshPaper()
        recentExams.changed()
      }
      group.append(option)
    }
    if(row.clip) pictureControls(group,row)
    for(const item of row.clip && !row.redraw?[]:row.items) {
      const input=document.createElement('input')
      input.type='text'
      input.value=item.text
      input.disabled=!row.keep
      let updateCell
      let title=(row.letterList?'字母选项':row.type)+' '+(index+1)
      if(row.grids) {
        const position=row.items.indexOf(item)
        const table=row.grids.findIndex(g=>position<g.offset+g.count)+1
        const caption='表 '+table+' · '+item.label
        title+=' '+caption
        input.placeholder='空白'
        updateCell=cellControl(group,input,item,caption,toggle)
      }
      input.setAttribute('aria-label',title)
      if(row.keep && (item.alternative || item.conf<.94 || /\d|[+×÷]/.test(item.text))) input.className='check'
      const bar=document.createElement('div')
      bar.className='formula'
      tokenViews.set(item,input)
      equationBar(input,bar)
      const pronunciation=!!item.phonetic || row.type==='拼音选择' || row.type==='拼音填空'
      input.onselect=()=>{
        if(pronunciation && /[a-z]/i.test(input.value[input.selectionStart]||'')) return
        if(!input.dataset.cell && input.selectionEnd===input.selectionStart+1 && !$('operatorPicker').open)
          chooseOperator(input,input.selectionStart)
      }
      input.oninput=()=>{
        equationBar(input,bar)
        if(item.emphasis?.length && item.text.length!==input.value.length) {
          const old=item.text,next=input.value
          let start=0,end=0
          while(start<old.length && old[start]===next[start]) start++
          while(end<Math.min(old.length,next.length)-start && old.at(-1-end)===next.at(-1-end)) end++
          item.emphasis=item.emphasis.filter(m=>m.index<start || m.index>=old.length-end)
          for(const m of item.emphasis) if(m.index>=start) m.index+=next.length-old.length
        }
        const changedVisibility=row.grids && !!input.value!==!!item.text
        if(changedVisibility && !input.value) item.cellBackup=item.text
        item.text=input.value
        updateCell?.()
        if(changedVisibility) syncRegions()
        modelReview.highlight(item,input)
        input.className=''
        if(['print','compare'].includes(paperView) || changedVisibility && paperView==='regions') refreshPaper()
      }
      if(item.badges || item.phonetic?.check) {
        const label=document.createElement('label'),toggle=document.createElement('input')
        toggle.type='checkbox'
        toggle.checked=item.badges?!item.hideBadges:!item.phonetic.keepTick
        label.append(toggle,item.badges?'还原标签底纹和边框':'清理拼音上的手写对勾')
        toggle.onchange=()=>{
          if(item.badges) item.hideBadges=!toggle.checked
          else item.phonetic.keepTick=!toggle.checked
          updateOptions?.()
          refreshPaper()
        }
        group.append(label)
      }
      let enableReading
      if(item.phonetic) {
        const caption=document.createElement('label'),box=document.createElement('input')
        box.type='checkbox'
        box.checked=!examLanguage.useClip(item)
        caption.append(box,item.phonetic.options?'用下方整段文字替换全部选项和题面':'用下方文字替换原图拼音（请核对声调和空格）')
        box.onchange=()=>{
          item.asText=box.checked
          updateDots?.();updateOptions?.();updateTones?.()
          if(!box.checked) {
            input.value=item.phonetic.text
            input.dispatchEvent(new Event('input',{bubbles:true}))
          }
          refreshPaper()
        }
        enableReading=()=>{
          // Never replace a Chinese prompt and all of its options when
          // the user only tapped one reading or its surrounding label.
          if(!box.checked && !item.phonetic.options && !/[一-龥]/.test(input.value)) box.click()
        }
        input.addEventListener('input',()=>{box.checked=!examLanguage.useClip(item)})
        group.append(caption)
        if(item.phonetic.suggestion) {
          const use=document.createElement('button')
          use.type='button'
          use.textContent='采用拼音候选 '+item.phonetic.suggestion
          use.onclick=()=>{
            input.value=item.phonetic.suggestion
            item.asText=true
            input.dispatchEvent(new Event('input',{bubbles:true}))
          }
          group.append(use)
        }
      }
      const updateOptions=optionEditor(group,item,input)
      group.append(bar,input)
      const updateTones=toneEditor(group,input,{
        onChoose:()=>{if(item.phonetic) item.asText=true},
        visible:()=>!item.phonetic?.options || !examLanguage.useClip(item),
        inline:!pronunciation,enable:enableReading
      })
      const updateDots=emphasisEditor(group,input,item)
      modelReview.highlight(item,input)
      if(item===row.items[0] && ['单元','标题','题干','补充','大题'].includes(row.type)) {
        markerEditor(group,input,row,index)
      }
      if(item.alternative) addReading(group,input,item)
    }
    toggle.onchange=()=>{
      row.keep=toggle.checked
      indent.hidden=!row.keep
      const hidden=draft.rows.filter(r=>!r.keep).length
      layoutMessage('第 '+(index+1)+' 行已'+(row.keep?'恢复':'忽略')+'，共隐藏 '+hidden+' 行。点红框恢复，点绿框忽略。')
      const marker=group.querySelector('.marker')
      if(marker) marker.hidden=!row.keep
      syncRegions()
      group.querySelectorAll('fieldset').forEach(field=>field.disabled=!row.keep)
      group.querySelectorAll('input[type=text]').forEach(input=>{input.disabled=!row.keep;equationBar(input,input.previousElementSibling)})
      refreshPaper()
    }
    parts.append(group)
  }
  showProof(true)
  $('proofBody').hidden=false
  $('downloadPdf').disabled=modelReview.busy
  refreshPaper()
}
$('insertLine').onclick=()=>{
  const {rows,w,h}=draft
  const y=Math.min(h-10,Math.max(0,...rows.filter(r=>r.keep).map(r=>r.y))+40)
  rows.push({type:'补充',keep:true,y,items:[{x:w/2,y,w:w*.9,h:24,text:'',conf:1}]})
  if(draft.layout) draft.layout.groups.push(pageGroup(rows.at(-1),rows.length-1))
  renderParts()
  $('parts').lastChild.querySelector('input[type=text]').focus()
}
function chooseScan(repair) {
  if(!draft) return rescan(repair,true)
  $('scanTitle').textContent=repair?'用修补后的照片重新识别':'用原图重新识别'
  $('scanCleanOption').hidden=repair
  $('scanClean').checked=$('autoClean').checked
  $('keepScan').checked=true
  $('confirmScan').onclick=()=>{
    $('practiceDialog').close()
  $('scanDialog').close()
    if(!repair)$('autoClean').checked=$('scanClean').checked
    rescan(repair,$('keepScan').checked)
  }
  $('scanDialog').showModal()
}
$('cancelScan').onclick=()=>$('scanDialog').close()
$('rescanOriginal').onclick=()=>chooseScan(false)
$('rescan').onclick=()=>chooseScan(true)
function rescan(repair,keep) {
  if(!repair) return startLayout(source,keep)
  if(pending) processSheet()
  const snapshot=document.createElement('canvas')
  snapshot.width=result.width;snapshot.height=result.height
  snapshot.getContext('2d').drawImage(result,0,0)
  $('moreTools').open=false
  startLayout(snapshot,keep)
  $('proof').scrollIntoView({block:'nearest'})
}
function showProof(show,repair=false) {
  $('repairEntry').hidden=!show
  $('photoSettings').hidden=show
  $('photoActions').hidden=!repair
  $('returnProof').textContent=draft?'返回电子版':'用原图重试'
  $('photo').hidden=show
  $('proof').hidden=!show
  if(!show) resize(zoom)
}
$('showPrint').onclick=()=>{if(paperView!=='print') pageEditor.close('print')}
$('finishLayout').onclick=()=>{if(pageEditor.active) pageEditor.close('print')}
$('showCompare').onclick=()=>pageEditor.close('compare')
$('whitePaper').onchange=()=>{
  processSheet()
  refreshPaper()
}
$('showRepair').onclick=()=>pageEditor.close('repair')
$('showOriginal').onclick=()=>pageEditor.close('original')
$('showSource').onclick=()=>pageEditor.close('regions')
$('showLayout').onclick=()=>{if(!pageEditor.active) pageEditor.open()}
$('save').onclick=()=>{
  if(!draft && !scanController) startLayout()
  showProof(true)
  $('proof').scrollIntoView({block:'nearest'})
}
$('closeProof').onclick=()=>{
  showProof(false,true)
  $('photo').scrollIntoView({block:'start'})
}
$('returnProof').onclick=()=>{
  $('moreTools').open=false
  $('save').click()
  if(draft && paperView==='repair')refreshPaper()
}
$('downloadWord').onclick=()=>downloadPaper(false,true)
const syncWord=()=>{$('downloadWord').disabled=$('downloadPdf').disabled}
new MutationObserver(syncWord).observe($('downloadPdf'),{attributes:true,attributeFilter:['disabled']})
$('downloadPdf').onclick=()=>downloadPaper(false)
$('comparePdf').onclick=()=>downloadPaper(true)
function downloadExamBlob(blob,suffix,base=fileName) {
  const a=document.createElement('a')
  a.target='_blank'
  a.rel='noopener'
  a.download=base+suffix
  a.href=URL.createObjectURL(blob)
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function downloadPaper(compare,word=false) {
  const button=$('downloadPdf')
  if(button.disabled) return
  button.disabled=true
  const current=draft
  $('proofStatus').textContent=word?'正在生成可编辑的 Word 文档…':'正在生成可选中文字的 PDF…'
  try {
    const doc=structuredClone(current)
    if(current.repairPhoto)doc.repairPhoto=current.repairPhoto
    const blob=word?await examDocx(doc):await nativeExam.pdf(doc,compare?source:null)
    if(current!==draft) return
    const saved=await recentExams.save()
    if(current!==draft) return
    downloadExamBlob(blob,word?'-电子试卷.docx':compare?'-原版对照.pdf':'-电子试卷.pdf')
    $('proofStatus').textContent=word?'已生成 Word 文档。字体和分页可能随设备略有变化。':saved?'已生成 PDF，进度已保存到最近试卷。':'已生成电子试卷。修改文字后可重新下载。'
  } catch(e) {
    $('proofStatus').textContent='导出失败，请检查已勾选的文字和网络连接后重试。'
    console.error(e)
  } finally {if(current===draft) button.disabled=false}
}
