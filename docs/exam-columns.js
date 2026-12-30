'use strict'
// Layout stores references, never copies of OCR text. Physical coordinates,
// masks and correction controls stay in source order even after reflow.
function pageGroup(row,index) {
  return {source:index,refs:row.items.map((_,i)=>[index,i])}
}
function printableGroups(doc) {
  const plan=doc.layout?.groups || doc.rows.map(pageGroup)
  const clips=doc.rows.filter(row=>row.keep && row.clip && !row.redraw).map(row=>row.clip)
  return plan.map((group,id)=>{
    const base=doc.rows[group.source]
    const items=group.refs.filter(([i])=>doc.rows[i].keep).map(([i,j])=>doc.rows[i].items[j])
      .filter(i=>base.clip || base.grids || i.manual || !clips.some(c=>
        Math.abs(i.x-c.x)<c.w/2 && Math.abs(i.y-c.y)<c.h/2 && i.w<c.w*1.25))
    return {...base,...group,id,items}
  }).filter(row=>(row.grids || row.clip)?row.items.length:row.items.some(i=>i.text.trim()))
}
// Wrapped columns and the lines beside a figure share a layout group.
function visualLine(row,item,i) {
  const count=row.grid || row.columns
  if(count) return Math.floor((row.grid?i:item.col??i)/count)
  return row.pair && !row.figure && !row.clip?item.baseline||0:0
}
// A generated answer line has its own geometry, but still belongs to
// the same question and follows its column when the page is reflowed.
function hasAnswerLine(row) {
  return row.answerLine==='parentheses' || row.type==='拼音填空' // older drafts
}
const answerLine=line=>'answer:'+line
const isAnswerLine=line=>String(line).startsWith('answer:')
function restoreAnswerPositions(doc) {
  const layout=doc.layout
  if(!layout || layout.answerMoves) return
  layout.answerMoves={}
  for(const group of layout.groups) {
    if(!hasAnswerLine(doc.rows[group.source])) continue
    for(const ref of group.refs) {
      const key=ref.join(':')
      if(layout.itemMoves?.[key]) layout.answerMoves[key]=layout.itemMoves[key]
    }
    for(const name of ['lineMoves','lineIndents']) {
      for(const [line,value] of Object.entries(group[name]||{})) {
        if(!isAnswerLine(line)) group[name][answerLine(line)]=name==='lineMoves'?value:{...value}
      }
    }
  }
}
function lineSettings(row,line) {
  return {...row,...row.lineIndents?.[line]}
}
// Drafts saved by v33 used a whole-page style for this action.
function usesRegionIndent(layout) {
  return layout?.regionIndent??(layout?.style==='regions')
}
const pageEditor=(()=>{
  const history=[]
  let current=0,selectedItem,selectedLine=0,selectedSide
  const panel=$('pageEditor'),tools=$('blockTools')
  const paper=$('paperPreview'),bar=$('moveTools')
  let whole=false,browse=false,selection,drag,frame,suppressClick=false
  function owns(item,part) {
    return item===part || item?.phonetic?.options?.includes(part)
  }
  function selectedUnit(region) {
    return owns(selection?.item,region.item) && region.answerSide===selectedSide
  }
  function moving(region) {
    return region.id===current && (region.line??0)===selectedLine && (whole || selectedUnit(region))
  }
  function itemOffsets() {
    if(isAnswerLine(selectedLine)) return selectedSide===1?draft.layout.rightAnswerMoves:draft.layout.answerMoves
    return draft.layout.itemMoves??={}
  }
  function offset() {
    if(!selection) return 0
    return (whole?selection.group.lineMoves?.[selectedLine]:itemOffsets()[selection.key])||0
  }
  function setOffset(value) {
    const moves=whole?(selection.group.lineMoves??={}):itemOffsets()
    const key=whole?selectedLine:selection.key
    if(value) moves[key]=value
    else delete moves[key]
  }
  function updateMoveTools() {
    $('moveItem').setAttribute('aria-pressed',!browse && !whole)
    $('moveLine').setAttribute('aria-pressed',!browse && whole)
    $('panSheet').setAttribute('aria-pressed',browse)
    paper.classList.toggle('browseSheet',browse)
    $('moveAmount').textContent=offset()+' pt'
    $('resetMove').disabled=browse || !offset()
    $('moveLeft').disabled=$('moveRight').disabled=browse || !selection
  }
  function limits() {
    const regions=paper.regions.filter(moving),start=offset()
    if(!regions.length) return {min:start,max:start}
    return {min:Math.min(start,Math.ceil(start+4-Math.min(...regions.map(r=>r.x)))),
      max:Math.max(start,Math.floor(start+paper.width/2-4-Math.max(...regions.map(r=>r.x+r.width))))}
  }
  function nudge(delta) {
    if(!selection) return
    const {min,max}=limits()
    const next=delta?Math.max(min,Math.min(max,offset()+delta)):0
    if(next!==offset()) edit(()=>setOffset(next),()=>draw(false))
  }
  $('moveLeft').onclick=()=>nudge(-2)
  $('moveRight').onclick=()=>nudge(2)
  $('resetMove').onclick=()=>nudge(0)
  for(const id of ['moveItem','moveLine','panSheet']) $(id).onclick=()=>{
    if(drag) return
    whole=id==='moveLine'
    browse=id==='panSheet'
    draw(false)
  }
  // Keep pointer coordinates in PDF points. Preview intermediate changes
  // once per frame and commit one history entry on release.
  paper.addEventListener('pointerdown',e=>{
    suppressClick=false
    if(panel.hidden || browse || !e.isPrimary || e.button!==0 || drag) return
    const box=paper.getBoundingClientRect(),scale=paper.width/(2*box.width)
    const target=paperTarget(paper,(e.clientX-box.left)*scale,(e.clientY-box.top)*paper.height/(2*box.height))
    if(!target?.item) return
    paper.setPointerCapture(e.pointerId)
    drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,scale,target}
  })
  paper.addEventListener('pointermove',e=>{
    if(!drag || drag.pointer!==e.pointerId) return
    const dx=e.clientX-drag.x
    if(!drag.started) {
      if(Math.abs(dx)<4 || Math.abs(dx)<Math.abs(e.clientY-drag.y)) return
      pageEditor.pick(drag.target)
      if(!selection) {drag=null;return}
      Object.assign(drag,limits(),{started:true,start:offset()})
      paper.classList.add('dragging')
    }
    drag.next=Math.max(drag.min,Math.min(drag.max,drag.start+Math.round(dx*drag.scale)))
    if(!frame) frame=requestAnimationFrame(()=>{
      frame=null
      if(!drag?.started) return
      setOffset(drag.next)
      updateMoveTools()
      refreshPaper()
    })
  })
  function endMove(e) {
    if(!drag || drag.pointer!==e.pointerId) return
    const move=drag
    drag=null
    if(!move.started) return
    cancelAnimationFrame(frame)
    frame=null
    paper.classList.remove('dragging')
    suppressClick=true
    setOffset(move.start)
    if(e.type==='pointerup' && move.next!==move.start) edit(()=>setOffset(move.next),()=>draw(false))
    else {updateMoveTools();refreshPaper()}
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) paper.addEventListener(event,endMove)
  paper.addEventListener('click',e=>{
    if(!suppressClick) return
    suppressClick=false
    e.stopImmediatePropagation()
  },true)
  function mode(active) {
    bar.hidden=!active
    if(!active) {browse=false;paper.classList.remove('browseSheet')}
    panel.hidden=!active
    $('proofList').hidden=active
    $('finishLayout').setAttribute('aria-pressed',!active)
    $('showLayout').setAttribute('aria-pressed',active)
    $('paperPreview').classList.toggle('selectBlock',active)
  }
  function init() {
    if(!draft.layout) draft.layout={groups:draft.rows.map(pageGroup),margin:42,direction:''}
    restoreAnswerPositions(draft)
    // Before v38 both glyphs shared the same saved horizontal offset.
    draft.layout.rightAnswerMoves??={...draft.layout.answerMoves}
    // Text correction can append supplemental rows between editing sessions.
    const seen=new Set(draft.layout.groups.flatMap(g=>g.refs.map(ref=>ref[0])))
    draft.rows.forEach((r,i)=>{if(!seen.has(i)) draft.layout.groups.push(pageGroup(r,i))})
  }
  function edit(action,redraw=draw) {
    history.push({layout:JSON.stringify(draft.layout),current})
    if(history.length>50) history.shift()
    action()
    redraw()
    recentExams.changed()
  }
  function button(title,action,disabled=false) {
    const b=document.createElement('button')
    b.textContent=title;b.disabled=disabled
    b.onclick=()=>edit(action)
    tools.append(b)
  }
  function select(title,list,value,change) {
    const label=document.createElement('label'),el=document.createElement('select')
    label.append(title,el)
    for(const [id,name] of list) el.add(new Option(name,id))
    el.value=value
    el.onchange=()=>edit(()=>change(el.value))
    tools.append(label)
    return label
  }
  function showBlock() {
    const block=$('pageBlock')
    panel.scrollTop+=block.getBoundingClientRect().top-panel.getBoundingClientRect().top-10
  }
  function reveal() {
    const c=$('paperPreview'),scroll=c.parentElement
    const region=c.regions?.find(r=>r.id===current && (r.line??0)===selectedLine && selectedUnit(r)) || c.regions?.find(r=>r.id===current)
    if(!region) return
    const ratio=c.clientWidth*2/c.width
    scroll.scrollTop=c.offsetTop+region.y*ratio-scroll.clientHeight/2
    scroll.scrollLeft=(region.x+region.width/2)*ratio-scroll.clientWidth/2
  }
  $('paperScale').onchange=e=>{
    $('paperPreview').style.width=e.target.value+'%'
    if(paperView==='compare') compareSheets.zoom()
    if(!panel.hidden) reveal()
  }
  function draw(center=true) {
    init()
    const {groups,margin,direction}=draft.layout
    const rows=printableGroups(draft)
    const active=rows.find(r=>r.id===current) || rows[0]
    current=active?.id??0
    $('paperMargin').value=margin
    $('paperDirection').value=direction
    $('paperStyle').value=draft.layout.style==='regions'?'':draft.layout.style||''
    $('regionIndent').checked=usesRegionIndent(draft.layout)
    const kinds=new Set(rows.map(r=>{
      const n=r.grid || r.columns || (r.choiceBoxes?r.items.length:0)
      return (n>1?n+' 栏':'')+examStructure.label(r)
    }))
    $('detectedLayout').textContent=kinds.size?'当前版式有'+[...kinds].join('、')+'。':''
    $('undoPage').disabled=!history.length
    $('pageBlock').replaceChildren(...rows.map((r,i)=>new Option(
      (i+1)+' · '+examStructure.label(r)+'　'+r.items.map(v=>v.text).join('  ').slice(0,42),r.id)))
    $('pageBlock').value=current
    const positions=[]
    tools.replaceChildren()
    selection=null
    if(!active) {updateMoveTools();tools.textContent='请先在文字校对中勾选要排版的内容。';refreshPaper();return}
    const bands=new Map()
    active.items.forEach((item,i)=>{
      const line=visualLine(active,item,i)
      if(!bands.has(line)) bands.set(line,item)
      if(hasAnswerLine(active) && !bands.has(answerLine(line))) bands.set(answerLine(line),item)
      if(owns(item,selectedItem)) selectedLine=hasAnswerLine(active) && isAnswerLine(selectedLine)?answerLine(line):line
    })
    if(!bands.has(selectedLine)) selectedLine=bands.keys().next().value??0
    if(!isAnswerLine(selectedLine)) selectedSide=undefined
    if(!active.clip && !active.figure && !active.grids && !['表格','示意图'].includes(active.type)) {
      const item=active.items.find(i=>owns(i,selectedItem))||bands.get(selectedLine)
      const ref=active.refs.find(([i,j])=>draft.rows[i].items[j]===item)
      if(ref) selection={group:groups[current],key:ref.join(':'),item}
    }
    updateMoveTools()
    refreshPaper()
    Object.assign(active,$('paperPreview').formats.get(current))
    const index=rows.indexOf(active),group=groups[current],next=rows[index+1]
    function move(n) {
      const dest=rows[index+n].id
      groups.splice(dest,0,groups.splice(current,1)[0])
      current=dest
    }
    button('上移',()=>move(-1),index===0)
    button('下移',()=>move(1),!next)
    const flexible=r=>r && !r.clip && !r.pair && !['表格','示意图'].includes(r.type)
    if(['题干','补充'].includes(active.type) && !active.grid && !active.columns) {
      if(active.items.length>1) select('分段空格',[['','按原图'],[0,'紧凑'],[.5,'半字'],[1,'一字'],[2,'两字'],[4,'四字']],group.wordGap??'',v=>{
        if(v==='') delete group.wordGap
        else group.wordGap=Number(v)
      })
      select('序号段落',[['','自动'],['main','一级题号'],['sub','二级小题'],['letter','字母选项'],['continue','接上段正文'],['plain','普通段落']],
        group.paragraph||'',v=>{group.paragraph=v;if(v) delete group.align})
    }
    if(['标题','题干','大题','单元','补充'].includes(active.type) && !active.grid) {
      select('字体',[['',active.autoFace?'自动 · '+({kai:'楷体',serif:'宋体',sans:'黑体'}[active.autoFace]):'自动'],['sans','黑体'],['serif','宋体'],['kai','楷体']],group.face||'',v=>group.face=v)
      select('字重',[['',active.autoBold?'自动 · 加粗':'自动'],['normal','常规'],['bold','加粗']],group.weight||'',v=>group.weight=v)
    }
    const multi=bands.size>1
    if(multi) {
      if(hasAnswerLine(active)) {
        const hint=document.createElement('p')
        hint.className='selectedBand'
        const prompt=active.type==='拼音填空'?'拼音行':'提示行'
        const answer=whole?'括号行':selectedSide===1?'右括号':'左括号'
        hint.textContent='已选'+(isAnswerLine(selectedLine)?answer:prompt)+' · 点预览切换'
        positions.push(hint)
      } else {
        const chooser=select('调整行',Array.from(bands.keys(),n=>[n,'第 '+(n+1)+' 行']),selectedLine,()=>{})
        chooser.querySelector('select').onchange=e=>{
          selectedItem=bands.get(Number(e.target.value))
          draw()
        }
        positions.push(chooser)
      }
    }
    function spacing(title,key,auto,min=0) {
      const choices=Array.from({length:17-min*2},(_,i)=>min+i/2)
      const hint=auto!=null?'自动 · '+Math.round(auto*10)/10+' 字':'自动'
      const separate=multi && key!=='hanging'
      const settings=separate?lineSettings(group,selectedLine):group
      positions.push(select(title,[['',hint],...choices.map(n=>[n,n+' 字'])],settings[key]??'',v=>{
        let dest=group
        if(separate) {
          group.lineIndents??={}
          dest=group.lineIndents[selectedLine]??={}
        }
        if(v==='') delete dest[key]
        else dest[key]=Number(v)
      }))
    }
    spacing('左缩进','indent',active.autoIndent)
    spacing('右缩进','rightIndent',active.autoRight)
    if(active.numbered) spacing('编号到正文','hanging',null,1)
    if(flexible(active)) {
      const count=active.grid || active.columns || (['算式','信息栏'].includes(active.type)?active.items.length:1)
      const choices=Array.from({length:Math.max(8,count)},(_,i)=>[i+1,(i+1)+' 栏'])
      select('每行栏数',[['','自动 · '+count+' 栏'],...choices],group.grid||'',v=>group.grid=Number(v))
      const align={left:'左对齐',right:'右对齐',center:'居中'}[active.autoAlign]
      const split=hasAnswerLine(active)
      const settings=split?lineSettings(group,selectedLine):group
      positions.push(select('对齐方式',[['',align?'自动 · '+align:'自动'],['left','左对齐'],['center','居中'],['right','右对齐']],settings.align||'',v=>{
        if(!split) group.align=v
        else {
          group.lineIndents??={}
          const line=group.lineIndents[selectedLine]??={}
          line.align=v
        }
      }))
      const compatible=flexible(next) && !!next.choiceBoxes===!!active.choiceBoxes &&
        (next.type==='填空')===(active.type==='填空')
      button('合并下一行',()=>{
        group.refs.push(...groups[next.id].refs)
        group.grid=group.refs.length
        groups.splice(next.id,1)
      },!compatible)
      if(group.refs.length>1) {
        button('拆成独立行',()=>{
          groups.splice(current,1,...group.refs.map(ref=>({...group,source:ref[0],grid:1,refs:[ref]})))
        })
      }
    }
    if(active.clip && !active.redraw) select('配图大小',[[.75,'75%'],[1,'100%'],[1.25,'125%'],[1.5,'150%']],group.pictureScale||1,v=>group.pictureScale=Number(v))
    else select('字号',[['',active.autoSize?'自动 · '+active.autoSize+' pt':'自动'],[9,'9 pt'],[11,'11 pt'],[12,'12 pt'],[14,'14 pt'],[16,'16 pt'],[18,'18 pt'],[22,'22 pt'],[26,'26 pt'],[30,'30 pt']],group.size||'',v=>group.size=Number(v))
    select('下方留白',[['','自动'],[0,'无'],[24,'小'],[48,'中'],[96,'大'],[144,'特大']],group.space??'',v=>{
      if(v==='') delete group.space
      else group.space=Number(v)
    })
    const supplement=document.createElement('input')
    supplement.placeholder='输入漏识别的文字或算式'
    supplement.setAttribute('aria-label','补充内容')
    tools.append(supplement)
    const add=inline=>{
      const text=supplement.value.trim()
      if(!text) {supplement.focus();return}
      edit(()=>{
        const i=draft.rows.length
        const item={text,x:draft.w/2,y:active.y,w:0,h:0,conf:1,manual:true}
        draft.rows.push({type:'补充',keep:true,y:active.y,items:[item],bounds:[]})
        history.at(-1).added=i
        if(inline) {
          group.refs.push([i,0])
          group.grid=group.refs.length
        } else groups.splice(++current,0,pageGroup(draft.rows[i],i))
        renderParts()
      })
    }
    for(const [title,inline] of [['补到本行',true],['在下方新增',false]]) {
      if(inline && !flexible(active)) continue
      const b=document.createElement('button')
      b.textContent=title
      b.onclick=()=>add(inline)
      tools.append(b)
    }
    tools.prepend(...positions)
    if(center) reveal()
  }
  $('paperMargin').onchange=e=>edit(()=>draft.layout.margin=Number(e.target.value))
  $('paperDirection').onchange=e=>edit(()=>draft.layout.direction=e.target.value)
  function setRegionIndent(enabled) {
    if(draft.layout.style==='regions') draft.layout.style=''
    draft.layout.regionIndent=enabled
  }
  $('regionIndent').onchange=e=>edit(()=>setRegionIndent(e.target.checked))
  $('applyRegions').onclick=()=>{
    init()
    const enabled=!usesRegionIndent(draft.layout)
    edit(()=>setRegionIndent(enabled),()=>pageEditor.close('print'))
    layoutMessage('分区缩进只参考文字行的左边缘，手动缩进优先。可在「调整版面」中开关。')
  }
  $('paperStyle').onchange=e=>edit(()=>{
    setRegionIndent(usesRegionIndent(draft.layout))
    draft.layout.style=e.target.value
  })
  $('pageBlock').onchange=e=>{current=Number(e.target.value);selectedItem=null;selectedLine=0;draw()}
  $('undoPage').onclick=()=>{
    const prev=history.pop()
    if(!prev) return
    if(prev.added!=null) {
      draft.rows[prev.added].keep=false
      renderParts()
    }
    draft.layout=JSON.parse(prev.layout)
    current=prev.current
    draw()
    recentExams.changed()
  }
  $('resetPage').onclick=()=>edit(()=>{delete draft.layout;current=0})
  return {
    get active(){return !panel.hidden},
    clear(){
      paperView='print'
      history.length=0
      selection=null;whole=false;browse=false
      current=0;selectedItem=null;selectedLine=0
      mode(false)
      $('paperScale').value='100'
      $('paperPreview').style.width='100%'
    },
    open(){
      paperView='print';mode(true);draw()
      if(selectedItem) showBlock()
      else panel.scrollTop=0
    },
    close(view){
      const editing=!panel.hidden
      const scroll=$('paperPreview').parentElement
      const fraction=scroll.scrollTop/(scroll.scrollHeight-scroll.clientHeight||1)
      mode(false)
      paperView=view
      refreshPaper()
      scroll.scrollTop=fraction*(scroll.scrollHeight-scroll.clientHeight)
      if(editing && ['print','compare'].includes(view)) {
        const regions=$('paperPreview').regions.filter(r=>r.id===current)
        locateField(regions.find(r=>r.item===selectedItem)||regions[0])
      }
    },
    pick(target){
      if(!target) return
      current=target.id
      selectedLine=target.line??0
      selectedItem=target.item
      selectedSide=target.answerSide
      if(panel.hidden) return
      draw(false)
      showBlock()
    },
    highlight(canvas){
      if(panel.hidden) return
      const pen=canvas.getContext('2d')
      pen.save()
      pen.setTransform(2,0,0,2,0,0)
      pen.fillStyle='#794cff22'
      pen.strokeStyle='#794cff'
      for(const r of canvas.regions) if(r.id===current && (r.line??0)===selectedLine) {
        const focus=selection && moving(r)
        pen.fillStyle=focus?'#794cff38':'#794cff0d'
        pen.strokeStyle=focus || !selection?'#794cff':'#794cff44'
        const rect=[r.x-2,r.y-r.size*.65,r.width+4,r.size*1.3]
        pen.fillRect(...rect);pen.strokeRect(...rect)
      }
      pen.restore()
    }
  }
})()
