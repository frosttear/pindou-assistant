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
function lineSettings(row,line) {
  return {...row,...row.lineIndents?.[line]}
}
const pageEditor=(()=>{
  const history=[]
  let current=0,selectedItem,selectedLine=0
  const panel=$('pageEditor'),tools=$('blockTools')
  function mode(active) {
    panel.hidden=!active
    $('proofList').hidden=active
    $('showLayout').setAttribute('aria-pressed',active)
    $('paperPreview').classList.toggle('selectBlock',active)
  }
  function init() {
    if(!draft.layout) draft.layout={groups:draft.rows.map(pageGroup),margin:42,direction:''}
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
    const region=c.regions?.find(r=>r.id===current && r.item===selectedItem) || c.regions?.find(r=>r.id===current)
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
    $('paperStyle').value=draft.layout.style||''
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
    if(!active) {tools.textContent='请先在文字校对中勾选要排版的内容。';refreshPaper();return}
    const bands=new Map()
    active.items.forEach((item,i)=>{
      const line=visualLine(active,item,i)
      if(!bands.has(line)) bands.set(line,item)
      if(item===selectedItem || item.phonetic?.options?.includes(selectedItem)) selectedLine=line
    })
    if(!bands.has(selectedLine)) selectedLine=bands.keys().next().value??0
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
      const chooser=select('调整行',Array.from(bands.keys(),n=>[n,'第 '+(n+1)+' 行']),selectedLine,()=>{})
      chooser.querySelector('select').onchange=e=>{
        selectedItem=bands.get(Number(e.target.value))
        draw()
      }
      positions.push(chooser)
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
      positions.push(select('对齐方式',[['',align?'自动 · '+align:'自动'],['left','左对齐'],['center','居中'],['right','右对齐']],group.align||'',v=>group.align=v))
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
        group.refs.forEach(([i,j],pos)=>{
          select(draft.rows[i].items[j].text.slice(0,18)||'空白',group.refs.map((_,k)=>[k,'位置 '+(k+1)]),pos,v=>{
            group.refs.splice(Number(v),0,group.refs.splice(pos,1)[0])
            group.grid=count
          })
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
  $('applyRegions').onclick=()=>{
    init()
    const preview=()=>pageEditor.close('print')
    if(draft.layout.style!=='regions') edit(()=>draft.layout.style='regions',preview)
    else {preview();recentExams.changed()}
    layoutMessage('分区排版保留题目位置和答题留白。可在「调整版面」顶部切换排版方式。')
  }
  $('paperStyle').onchange=e=>edit(()=>draft.layout.style=e.target.value)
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
        const rect=[r.x-2,r.y-r.size*.65,r.width+4,r.size*1.3]
        pen.fillRect(...rect);pen.strokeRect(...rect)
      }
      pen.restore()
    }
  }
})()
