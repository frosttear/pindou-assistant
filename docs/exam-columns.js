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
    const row={...base,...group,id,items}
    if(base.clip && group.crop) row.clip=group.crop
    return row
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
    if(selection?.picture) return region.id===current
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
    if(selection.picture) return paper.formats.get(current)?.imageRange?.value||0
    return (whole?selection.group.lineMoves?.[selectedLine]:itemOffsets()[selection.key])||0
  }
  function setOffset(value) {
    if(selection.picture) {
      if(value) selection.group.pictureMove=value
      else delete selection.group.pictureMove
      return
    }
    const moves=whole?(selection.group.lineMoves??={}):itemOffsets()
    const key=whole?selectedLine:selection.key
    if(value) moves[key]=value
    else delete moves[key]
  }
  function updateMoveTools() {
    $('moveItem').setAttribute('aria-pressed',!browse && !whole)
    $('moveLine').setAttribute('aria-pressed',!browse && whole)
    $('panSheet').hidden=$('paperScale').value==='100'
    $('panSheet').setAttribute('aria-pressed',browse)
    paper.classList.toggle('browseSheet',browse)
    $('moveAmount').textContent=+offset().toFixed(1)+' pt'
    $('resetMove').disabled=browse || !offset()
    $('moveLeft').disabled=$('moveRight').disabled=browse || !selection
  }
  function geometry() {
    return [...paper.regions.filter(r=>!r.imageMarker),...paper.rules]
  }
  $('snapMove').onclick=()=>{
    const b=$('snapMove')
    b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true')
  }
  document.addEventListener('keydown',e=>{
    if(panel.hidden || $('proof').hidden || $('proofBody').hidden || browse || drag || !selection ||
       e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
       e.target.isContentEditable || e.target.closest('input,textarea,select,dialog') ||
       !['ArrowLeft','ArrowRight'].includes(e.key)) return
    e.preventDefault()
    nudge(e.key==='ArrowLeft'?-1:1)
  })
  function selectedRule() {
    return selection && paper.rules.find(r=>r.id===current && selectedUnit(r))
  }
  function setWidth(value) {
    const widths=draft.layout.ruleWidths??={}
    if(value==null) delete widths[selection.key]
    else widths[selection.key]=value
  }
  function lineControls(rule) {
    const key=selection.key,answer=selection.item.answer
    const cancelled=draft.layout.hiddenRules?.[key]
    if(!rule && !cancelled) return
    const row=document.createElement('div')
    row.className='ruleAction'
    function option(title,value) {
      const button=document.createElement('button')
      button.textContent=title
      button.onclick=()=>edit(()=>{
        const hidden=draft.layout.hiddenRules??={}
        if(value) hidden[key]=value
        else delete hidden[key]
      },()=>{draw(false);if(answer && raw) syncRegions()})
      row.append(button)
    }
    if(cancelled) option('恢复横线',null)
    else {
      option('取消横线','hide')
      if(answer?.text) option('取消横线并还原「'+answer.text+'」','restore')
    }
    tools.prepend(row)
  }
  function activeCell() {
    const cells=paper.regions.filter(r=>r.id===current && r.sides)
    return cells.find(r=>r.item===selectedItem)||cells[0]
  }
  function toggleEdge(edge) {
    const cell=paper.regions.find(r=>r.item===selectedItem && r.sides?.includes(edge)) ||
      paper.regions.find(r=>r.sides?.includes(edge))
    if(!cell) return
    current=edge.id
    selectedItem=cell.item
    selectedLine=0
    const group=draft.layout.groups[current]
    edit(()=>{
      const overrides=group.borders??={}
      if(edge.visible===edge.original) overrides[edge.key]=!edge.visible
      else delete overrides[edge.key]
    },()=>draw(false))
  }
  function borderControls(active,group) {
    const cell=activeCell()
    if(!cell) return
    const box=document.createElement('div'),title=document.createElement('strong')
    box.className='borderTools'
    title.textContent='表格线 · '+(active.grids.length>1?'表 '+(cell.table+1)+' · ':'')+cell.item.label
    const reset=document.createElement('button')
    reset.textContent='恢复原表格线'
    reset.disabled=!Object.keys(group.borders||{}).length
    reset.onclick=()=>edit(()=>{delete group.borders},()=>draw(false))
    const content=document.createElement('button')
    content.textContent='编辑单元格'
    content.onclick=()=>editTableCell(cell.item,cell)
    box.append(title,content,reset)
    const buttons=document.createElement('div')
    cell.sides.forEach((edge,index)=>{
      const b=document.createElement('button')
      b.textContent=(edge.visible?'隐藏':'补画')+'上右下左'[index]+'边线'
      b.classList.toggle('missingEdge',!edge.visible)
      b.onclick=()=>toggleEdge(edge)
      buttons.append(b)
    })
    const hint=document.createElement('small')
    hint.textContent='点选单元格调整四边，也可直接点实线隐藏、点虚线补回。'
    box.append(buttons,hint)
    tools.prepend(box)
  }
  function ruleControls(rule) {
    const row=document.createElement('div'),label=document.createElement('label')
    const spin=document.createElement('div'),input=document.createElement('input')
    row.className='ruleLength'
    spin.className='ruleSpin'
    label.htmlFor=input.id='ruleWidth'
    label.textContent='横线长度（pt）'
    input.type='number'
    input.inputMode='decimal'
    input.min=Math.min(4,rule.auto)
    input.max=rule.max
    // Measured lengths can be fractional. Step from the actual width
    // without snapping it to an integer or replacing the focused input.
    input.step='any'
    let width=rule.width
    function sync() {
      input.value=+width.toFixed(1)
      minus.disabled=width<=+input.min
      plus.disabled=width>=rule.max
      reset.disabled=!draft.layout.ruleWidths?.[selection.key]
    }
    function change(value) {
      const next=Math.max(+input.min,Math.min(rule.max,value))
      if(!Number.isFinite(next) || next===width) return sync()
      edit(()=>setWidth(next),()=>{
        width=next
        sync()
        $('undoPage').disabled=false
        refreshPaper()
      })
    }
    function stepButton(text,name,delta) {
      const b=document.createElement('button')
      b.textContent=text
      b.setAttribute('aria-label',name+' 1 pt')
      b.onclick=()=>change(width+delta)
      return b
    }
    const minus=stepButton('−','缩短横线',-1),plus=stepButton('+','加长横线',1)
    input.onchange=()=>change(input.valueAsNumber)
    input.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','Enter'].includes(e.key)) return
      e.preventDefault()
      const base=input.value===String(+width.toFixed(1))?width:input.valueAsNumber
      change(base+(e.key==='Enter'?0:e.key==='ArrowUp'?1:-1))
    }
    const reset=document.createElement('button')
    reset.textContent='恢复自动长度'
    reset.onclick=()=>edit(()=>setWidth(null),()=>draw(false))
    sync()
    spin.append(minus,input,plus)
    row.append(label,spin)
    tools.prepend(row,reset)
  }
  // Compare like anchors in page coordinates, with a zoom-independent
  // capture radius. Freeze the reference geometry for the whole gesture.
  function beginMove() {
    const rule=drag.resize && selectedRule()
    const movingParts=geometry().filter(moving)
    const left=Math.min(...movingParts.map(r=>r.x))
    const right=Math.max(...movingParts.map(r=>r.x+r.width))
    const anchors=rule?[rule.x+rule.width]:[left,(left+right)/2,right]
    const guides=anchors.map(()=>[])
    for(const r of geometry()) {
      if(moving(r) || (r.id===current && r.line===selectedLine)) continue
      if(rule) guides[0].push(r.x+r.width)
      else {
        guides[0].push(r.x)
        guides[1].push(r.x+r.width/2)
        guides[2].push(r.x+r.width)
      }
    }
    const range=rule?{min:Math.min(4,rule.auto),max:rule.max}:limits()
    Object.assign(drag,range,{started:true,anchors,guides,start:rule?rule.width:offset(),
      original:rule?draft.layout.ruleWidths?.[selection.key]:offset(),apply:rule?setWidth:setOffset})
  }
  function position(dx,alt) {
    const d=drag
    const raw=Math.max(d.min,Math.min(d.max,d.start+Math.round(dx*d.scale)))
    d.next=raw
    d.guide=d.anchors[0]+raw-d.start
    d.snapped=false
    if(alt || $('snapMove').getAttribute('aria-pressed')!=='true') return
    let best=Math.min(6,4*d.scale)
    d.anchors.forEach((anchor,i)=>{
      for(const x of d.guides[i]) {
        const next=d.start+x-anchor
        if(next<d.min || next>d.max || Math.abs(next-raw)>=best) continue
        best=Math.abs(next-raw)
        d.next=next
        d.guide=x
        d.snapped=true
      }
    })
  }
  function limits() {
    if(selection?.picture) return paper.formats.get(current)?.imageRange || {min:0,max:0}
    const regions=geometry().filter(moving),start=offset()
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
    if(panel.hidden || !e.isPrimary || e.button!==0 || drag) return
    if(browse) {
      if(e.pointerType==='touch') return // native scrolling and pinch zoom
      paper.setPointerCapture(e.pointerId)
      const pane=paper.parentElement
      drag={pointer:e.pointerId,pane,x:e.clientX+pane.scrollLeft,y:e.clientY+pane.scrollTop}
      return
    }
    const box=paper.getBoundingClientRect(),scale=paper.width/(2*box.width)
    const x=(e.clientX-box.left)*scale,y=(e.clientY-box.top)*paper.height/(2*box.height)
    const handle=!whole && paper.rules.find(r=>Math.hypot(r.x+r.width-x,r.y-y)<Math.min(12,7*scale))
    const target=handle || paperTarget(paper,x,y)
    if(!target?.item || target.imageMarker) return
    paper.setPointerCapture(e.pointerId)
    drag={resize:!!handle,pointer:e.pointerId,x:e.clientX,y:e.clientY,scale,target}
  })
  paper.addEventListener('pointermove',e=>{
    if(!drag || drag.pointer!==e.pointerId) return
    if(drag.pane) return drag.pane.scrollTo(drag.x-e.clientX,drag.y-e.clientY)
    const dx=e.clientX-drag.x
    if(!drag.started) {
      if(Math.abs(dx)<4 || Math.abs(dx)<Math.abs(e.clientY-drag.y)) return
      pageEditor.pick(drag.target)
      if(!selection) {drag=null;return}
      beginMove()
      paper.classList.add('dragging')
    }
    position(dx,e.altKey)
    if(!frame) frame=requestAnimationFrame(()=>{
      frame=null
      if(!drag?.started) return
      drag.apply(drag.next)
      if(drag.resize && $('ruleWidth')) $('ruleWidth').value=+drag.next.toFixed(1)
      refreshPaper()
      updateMoveTools()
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
    move.apply(move.original)
    if(e.type==='pointerup' && move.next!==move.start) edit(()=>move.apply(move.next),()=>draw(false))
    else draw(false)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) paper.addEventListener(event,endMove)
  paper.addEventListener('click',e=>{
    if(!browse && !suppressClick) return
    suppressClick=false
    e.stopImmediatePropagation()
  },true)
  // Real handles can opt out of touch scrolling without blocking vertical
  // swipes over the rest of the sheet. All dimensions stay in PDF points.
  const outline=document.createElement('div')
  outline.className='imageOutline'
  outline.hidden=true
  paper.after(outline)
  const pictureRegion=()=>paper.regions?.find(r=>r.id===current && r.image)
  function placeCorners() {
    const r=!panel.hidden && !browse && selection?.picture && pictureRegion()
    outline.hidden=!r
    if(!r) return
    const scale=2*paper.clientWidth/paper.width
    Object.assign(outline.style,{left:paper.offsetLeft+r.x*scale+'px',
      top:paper.offsetTop+(r.y-r.size/2)*scale+'px',width:r.width*scale+'px',height:r.size*scale+'px'})
    outline.style.setProperty('--grip',Math.max(16,Math.min(30,Math.min(r.width,r.size)*scale))+'px')
  }
  new ResizeObserver(placeCorners).observe(paper)
  function startCorner(e,west,north) {
    const r=pictureRegion()
    if(!r || drag || browse || !e.isPrimary || e.button!==0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const box=paper.getBoundingClientRect()
    drag={corner:true,pointer:e.pointerId,group:selection.group,r,west,north,
      scale:paper.width/2/box.width,x:e.clientX,y:e.clientY,
      fixedX:r.x+(west?r.width:0),fixedY:r.y+(north?1:-1)*r.size/2}
  }
  function moveCorner(e) {
    if(!drag?.corner || drag.pointer!==e.pointerId) return
    const {r,group,west,north,scale,fixedX,fixedY}=drag
    const dx=(e.clientX-drag.x)*(west?-1:1),dy=(e.clientY-drag.y)*(north?-1:1)
    if(!drag.started && Math.hypot(dx,dy)<3) return
    drag.started=true
    const {width:w,size:h,image:{sx,sy,maxX,maxY}}=r
    const minX=Math.min(1,14/w)*sx,minY=Math.min(1,14/h)*sy
    let px=Math.max(minX,Math.min(maxX,sx*(1+dx*scale/w)))
    let py=Math.max(minY,Math.min(maxY,sy*(1+dy*scale/h)))
    if(!group.freeAspect) {
      // Project the gesture onto the image diagonal. Single-axis drags
      // also work on very wide or tall illustrations.
      const change=dx===0?dy/h:dy===0?dx/w:(dx*w+dy*h)/(w*w+h*h)
      px=py=Math.max(Math.max(minX,minY),Math.min(maxX,maxY,sx*(1+change*scale)))
    }
    drag.next={id:current,west,north,fixedX,fixedY,pictureScale:px,pictureScaleY:py}
    if(!frame) frame=requestAnimationFrame(()=>{
      frame=null
      if(!drag?.corner) return
      refreshPaper(drag.next)
      updateMoveTools()
      outline.dataset.size=sizeLabel(px,py)
    })
  }
  function endCorner(e) {
    if(!drag?.corner || drag.pointer!==e.pointerId) return
    const {group,next}=drag
    drag=null
    cancelAnimationFrame(frame)
    frame=null
    delete outline.dataset.size
    if(!next) return
    if(e.type!=='pointerup' || selection?.group!==group) {
      refreshPaper()
      updateMoveTools()
      return
    }
    // Resolve the final anchors after text reflow. No temporary size is
    // written to history; cancellation and undo restore the whole gesture.
    refreshPaper(next)
    const {value,dy}=paper.formats.get(current).imageRange
    edit(()=>{
      group.pictureScale=next.pictureScale
      if(group.freeAspect) group.pictureScaleY=next.pictureScaleY
      group.pictureMove=value
      group.pictureDy=dy
    },()=>draw(false))
  }
  for(const [dir,title] of [['nw','左上'],['ne','右上'],['sw','左下'],['se','右下']]) {
    const grip=document.createElement('button')
    grip.type='button'
    grip.className='pictureCorner '+dir
    grip.setAttribute('aria-label',title+'角缩放配图')
    grip.onpointerdown=e=>startCorner(e,dir.endsWith('w'),dir.startsWith('n'))
    grip.onpointermove=moveCorner
    grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=endCorner
    outline.append(grip)
  }
  function sizeLabel(x,y) {
    const pct=v=>Math.round(v*100)+'%'
    return pct(x)+(x===y?'':' × '+pct(y))
  }
  function sizeControls(group) {
    const box=document.createElement('div'),label=document.createElement('label')
    const lock=document.createElement('input')
    box.className='pictureSize'
    lock.type='checkbox'
    lock.checked=!group.freeAspect
    lock.onchange=()=>edit(()=>{
      group.freeAspect=!lock.checked
      delete group.pictureScaleY
    },()=>draw(false))
    label.append(lock,'保持原图比例')
    const image=pictureRegion().image
    const choices=[.5,.75,1,1.25,1.5,2].filter(n=>n<=Math.min(image.maxX,image.maxY))
      .map(n=>[n,sizeLabel(n,n)])
    let value=image.sx
    if(image.sx!==image.sy || !choices.some(([n])=>n===value)) {
      value='custom'
      choices.push([value,'自定义 · '+sizeLabel(image.sx,image.sy)])
    }
    const preset=select('配图大小',choices,value,v=>{
      group.pictureScale=Number(v)
      delete group.pictureScaleY
      delete group.pictureDy
    })
    const hint=document.createElement('small')
    hint.textContent='拖动四角缩放，拖动图片中间左右移动。'
    const crop=document.createElement('button')
    crop.id='cropPicture'
    crop.textContent='裁剪配图'
    crop.onclick=()=>openPictureCrop(draft,draft.rows[group.source].clip,group.crop,clip=>edit(()=>{
      if(clip) group.crop=clip
      else delete group.crop
    },()=>draw(false)))
    const actions=document.createElement('div')
    actions.append(label,crop,extraPictureButton(draft.rows[group.source]))
    box.append(preset,actions,hint)
    return box
  }
  function mode(active) {
    if(!active) outline.hidden=true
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
  function pictureControlsForLayout(group) {
    const box=document.createElement('div')
    box.className='pictureTone'
    const color=document.createElement('input'),range=document.createElement('input')
    color.type='color'
    color.setAttribute('aria-label','配图底色')
    range.type='range'
    range.min=0;range.max=150;range.step=1
    range.setAttribute('aria-label','去底强度')
    const title=document.createElement('label'),scale=document.createElement('label')
    const value=document.createElement('span'),hint=document.createElement('small')
    const auto=document.createElement('button'),original=document.createElement('button')
    auto.textContent='自动白底'
    original.textContent='保留原图'
    hint.textContent='调低可保留浅灰细节，超过 100% 可减弱阴影。'
    title.append('配图底色',color)
    scale.append('去底强度',value,range)
    const head=document.createElement('div')
    head.append(title,auto,original)
    box.append(head,scale,hint)
    function sync(tone) {
      const {strength=100,color:tint='#ffffff'}=tone||{}
      range.value=strength
      color.value=tint
      value.textContent=strength+'%'
      auto.setAttribute('aria-pressed',strength===100 && tint==='#ffffff')
      original.setAttribute('aria-pressed',strength===0)
    }
    function set(tone) {
      if(tone) group.pictureTone=tone
      else delete group.pictureTone
    }
    function commit(tone) {
      sync(tone)
      edit(()=>set(tone),()=>{
        refreshPaper()
        $('undoPage').disabled=false
      })
    }
    function read(e) {
      return {strength:e.target===color && !+range.value?100:+range.value,color:color.value}
    }
    // Live preview is transient. One slider gesture creates one undo step.
    range.oninput=color.oninput=e=>{
      const before=group.pictureTone,tone=read(e)
      sync(tone)
      set(tone)
      try {refreshPaper()} finally {set(before)}
    }
    range.onchange=color.onchange=e=>commit(read(e))
    auto.onclick=()=>commit()
    original.onclick=()=>commit({strength:0,color:color.value})
    sync(group.pictureTone)
    return box
  }
  function numberControls(row,group,previous) {
    const current=examNumbers.resolved(row)
    const box=document.createElement('details'),caption=document.createElement('summary')
    box.className='layoutMarker'
    const describe=m=>m.raw || examNumbers.format(m.style,m.n)
    const active=current && describe(current)
    caption.textContent='标题序号 · '+(active||'添加')+(row.manualMarker?'（手动）':row.detectedMarker?'（模型复核）':'')
    box.append(caption)
    function field(title,values) {
      const label=document.createElement('label'),el=document.createElement(values?'select':'input')
      label.append(title,el)
      if(values) for(const [k,v] of values) el.add(new Option(v,k))
      box.append(label)
      return el
    }
    const level=field('标题层级',[[0,'一级'],[1,'二级'],[2,'三级'],[3,'四级']])
    const style=field('编号样式',Object.entries(examNumbers.formats).map(([k,[v]])=>[k,v]))
    const number=field('序号值')
    const choices=[...previous].reverse().map(examNumbers.resolved).filter(m=>examNumbers.formats[m?.style])
    style.value=examNumbers.formats[current?.style]?current.style:choices[0]?.style || 'number'
    level.value=current?.level??examNumbers.level(style.value,row.paragraph)
    number.type='number';number.min=1;number.inputMode='numeric'
    function suggest() {
      const last=choices.find(m=>m.style===style.value)
      const next=current?.n || (last?.n||0)+1
      number.value=next<=examNumbers.formats[style.value][1]?next:1
    }
    suggest()
    const apply=document.createElement('button'),clear=document.createElement('button'),reset=document.createElement('button')
    function update() {
      const value=examNumbers.format(style.value,number.valueAsNumber)
      number.max=examNumbers.formats[style.value][1]
      apply.textContent=value?'应用 '+value:'请输入 1–'+number.max
      apply.disabled=!value
    }
    apply.onclick=()=>edit(()=>{
      group.manualMarker={style:style.value,n:number.valueAsNumber,level:Number(level.value)}
    })
    clear.textContent='无编号'
    clear.disabled=!active
    clear.onclick=()=>edit(()=>{group.manualMarker={style:'none'}})
    reset.textContent='恢复自动'
    reset.disabled=!row.manualMarker
    reset.onclick=()=>edit(()=>{delete group.manualMarker})
    style.onchange=()=>{suggest();update()}
    number.oninput=update
    box.append(apply,clear,reset)
    update()
    return box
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
    if(!panel.hidden) {
      if(e.target.value==='100' && browse) {browse=false;draw(false)}
      else updateMoveTools()
      reveal()
    }
  }
  function draw(center=true) {
    init()
    const {groups,margin,direction}=draft.layout
    const rows=printableGroups(draft)
    const active=rows.find(r=>r.id===current) || rows[0]
    current=active?.id??0
    $('paperMargin').value=margin
    $('numberSpacing').value=draft.layout.numberSpacing||''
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
    if(active.clip || active.figure || active.type==='示意图') {
      selection={group:groups[current],picture:true,item:active.items[0]}
    } else if(!active.grids && active.type!=='表格') {
      const item=active.items.find(i=>owns(i,selectedItem))||bands.get(selectedLine)
      const ref=active.refs.find(([i,j])=>draft.rows[i].items[j]===item)
      if(ref) selection={group:groups[current],key:ref.join(':'),item}
    }
    refreshPaper()
    updateMoveTools()
    Object.assign(active,$('paperPreview').formats.get(current))
    const index=rows.indexOf(active),group=groups[current],next=rows[index+1]
    function move(n) {
      const dest=rows[index+n].id
      groups.splice(dest,0,groups.splice(current,1)[0])
      current=dest
    }
    if(['题干','大题','补充'].includes(active.type) && !active.grid && !active.columns) {
      positions.push(numberControls(active,group,rows.slice(0,index)))
    }
    button('上移',()=>move(-1),index===0)
    button('下移',()=>move(1),!next)
    const flexible=r=>r && !r.clip && !r.pair && !['表格','示意图'].includes(r.type)
    if(['题干','补充'].includes(active.type) && !active.grid && !active.columns) {
      if(active.items.length>1) select('分段空格',[['','按原图'],[0,'紧凑'],[.5,'半字'],[1,'一字'],[2,'两字'],[4,'四字']],group.wordGap??'',v=>{
        if(v==='') delete group.wordGap
        else group.wordGap=Number(v)
      })
      if(!group.manualMarker) select('序号段落',[['','自动'],['main','一级题号'],['sub','二级小题'],['third','三级小题'],['fourth','四级小题'],['letter','字母选项'],['continue','接上段正文'],['plain','普通段落']],
        group.paragraph||'',v=>{group.paragraph=v;if(v) delete group.align})
    }
    if(active.type==='信息栏') positions.push(select('信息栏格式',[['','自动'],['brackets','括号'],['lines','下划线']],
      group.headerStyle||'',v=>group.headerStyle=v))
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
    if(active.clip && !active.redraw) {
      positions.unshift(sizeControls(group),pictureControlsForLayout(group))
    } else {
      // Typography follows the printable text, including reflowed grids.
      select('字体',[['',active.autoFace?'自动 · '+({kai:'楷体',serif:'宋体',sans:'黑体'}[active.autoFace]):'自动'],['sans','黑体'],['serif','宋体'],['kai','楷体']],group.face||'',v=>group.face=v)
      select('字重',[['',active.autoBold?'自动 · 加粗':'自动'],['normal','常规'],['bold','加粗']],group.weight||'',v=>group.weight=v)
      select('字号',[['',active.autoSize?'自动 · '+active.autoSize+' pt':'自动'],[9,'9 pt'],[11,'11 pt'],[12,'12 pt'],[14,'14 pt'],[16,'16 pt'],[18,'18 pt'],[22,'22 pt'],[26,'26 pt'],[30,'30 pt']],group.size||'',v=>group.size=Number(v))
      const original=active.items.filter(examLanguage.useClip)
      if(original.length) {
        const note=document.createElement('p'),correct=document.createElement('button')
        note.textContent='原图片段转成文字后才能换字体。'
        correct.textContent='校对拼音'
        correct.onclick=()=>{
          const item=original.includes(selection?.item)?selection.item:original[0]
          const options=item.phonetic.keepTick?null:item.phonetic.options
          const target=options?.includes(selectedItem)?selectedItem:options?.find(o=>!o.use)||item
          pageEditor.close('print')
          editReading({id:active.id,item:target})
        }
        note.append(correct)
        tools.append(note)
      }
    }
    if(selection?.picture) positions.unshift(numberControls(active,group,rows.slice(0,index)))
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
    const rule=selectedRule()
    if(rule) ruleControls(rule)
    if(selection && !selection.picture) lineControls(rule)
    if(active.grids) borderControls(active,group)
    if(center) reveal()
  }
  $('paperMargin').onchange=e=>edit(()=>draft.layout.margin=Number(e.target.value))
  $('numberSpacing').onchange=e=>edit(()=>draft.layout.numberSpacing=e.target.value)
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
    const oldRules=draft.layout.hiddenRules
    draft.layout=JSON.parse(prev.layout)
    if(raw && JSON.stringify(oldRules)!==JSON.stringify(draft.layout.hiddenRules)) syncRegions()
    current=prev.current
    draw()
    recentExams.changed()
  }
  $('resetPage').onclick=()=>edit(()=>{
    const changed=draft.layout.hiddenRules
    delete draft.layout
    current=0
    if(changed && raw) syncRegions()
  })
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
    tapEdge(x,y){
      if(panel.hidden || browse) return false
      // Keep the centre of a small cell available for ordinary selection.
      const radius=Math.min(4.5,4*paper.width/(2*paper.getBoundingClientRect().width))
      let best,dist=radius
      for(const e of paper.edges||[]) {
        if(e.id!==current) continue
        const gap=Math.hypot(Math.max(e.x-x,0,x-e.endX),Math.max(e.y-y,0,y-e.endY))
        if(gap<dist) {best=e;dist=gap}
      }
      if(!best) return false
      toggleEdge(best)
      showBlock()
      return true
    },
    pick(target){
      if(!target) return
      current=target.id
      selectedLine=target.line??0
      selectedItem=target.item
      selectedSide=target.answerSide
      if(panel.hidden) return
      draw(false)
      if(target.imageMarker) tools.querySelector('.layoutMarker').open=true
      showBlock()
    },
    highlight(canvas){
      placeCorners()
      if(panel.hidden) return
      const pen=canvas.getContext('2d')
      pen.save()
      pen.setTransform(2,0,0,2,0,0)
      const cell=activeCell()
      if(cell) {
        pen.fillStyle='#794cff26'
        pen.fillRect(cell.x,cell.y-cell.size/2,cell.width,cell.size)
        if(!browse) {
          pen.strokeStyle='#794cff'
          pen.lineWidth=1.3
          for(const edge of canvas.edges) if(edge.id===current && !edge.visible) {
            pen.setLineDash([4,3])
            pen.beginPath()
            pen.moveTo(edge.x,edge.y)
            pen.lineTo(edge.endX,edge.endY)
            pen.stroke()
          }
        }
        pen.restore()
        return
      }
      pen.fillStyle='#794cff22'
      pen.strokeStyle='#794cff'
      for(const r of canvas.regions) if(r.id===current && (r.line??0)===selectedLine) {
        if(r.image && !browse) continue
        const focus=selection && moving(r)
        pen.fillStyle=focus?'#794cff38':'#794cff0d'
        pen.strokeStyle=focus || !selection?'#794cff':'#794cff44'
        const rect=[r.x-2,r.y-r.size*.65,r.width+4,r.size*1.3]
        if(!selection?.picture) pen.fillRect(...rect)
        pen.strokeRect(...rect)
      }
      const scale=canvas.width/(2*(canvas.getBoundingClientRect().width||canvas.width))
      const rule=selectedRule()
      if(rule && !whole && !browse) {
        pen.fillStyle='#7044e8'
        pen.fillRect(rule.x,rule.y-scale,rule.width,2*scale)
        pen.beginPath()
        pen.arc(rule.x+rule.width,rule.y,4*scale,0,Math.PI*2)
        pen.fill()
      }
      if(drag?.started && Number.isFinite(drag.guide)) {
        pen.strokeStyle=drag.snapped?'#008575':'#7044e8'
        pen.lineWidth=scale*(drag.snapped?1.6:1)
        if(!drag.snapped) pen.setLineDash([4*scale,3*scale])
        pen.beginPath()
        pen.moveTo(drag.guide,0)
        pen.lineTo(drag.guide,canvas.height/2)
        pen.stroke()
      }
      pen.restore()
    }
  }
})()
