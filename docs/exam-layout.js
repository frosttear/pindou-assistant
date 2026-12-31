'use strict'
const mathHeading=(l,w)=>l.x-l.w/2<w*.32 &&
  /^(?:[一二三四五六七八九十百]+[、.．]|\d{1,2}、)\s*(?:口算|笔算|竖式|递等式|脱式|计算|填空|判断|选择|解答|应用题|解决问题)/.test(l.text)
const mathLeft=l=>l.x-l.w/2
const mathMedian=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]
function calculationSections(lines,w) {
  const heads=lines.filter(l=>mathHeading(l,w))
  return heads.map((head,i)=>{
    const oral=/口算/.test(head.text)
    const work=/笔算|竖式|递等式|脱式/.test(head.text)
    if(!oral && !work) return
    const items=lines.filter(l=>l.y>head.y && l.y<(heads[i+1]?.y??Infinity) &&
      /^\s*[（(\[\d]/.test(l.text) && /\d\s*[+＋×÷−-]/.test(l.text) &&
      !/[一-龥]/.test(l.text) && (!oral || /[=＝]/.test(l.text)))
    if(items.length<2) return
    const height=mathMedian(items.map(l=>l.h))
    const clusters=[]
    for(const item of items.slice().sort((a,b)=>mathLeft(a)-mathLeft(b))) {
      if(!clusters.length || mathLeft(item)-mathLeft(clusters.at(-1)[0])>height*1.5) clusters.push([])
      clusters.at(-1).push(item)
    }
    const xs=clusters.map(c=>mathMedian(c.map(mathLeft)))
    if(xs.length<2 || xs.some((x,j)=>j && x-xs[j-1]<height*2.4)) return
    return {items,height,xs,oral,head}
  }).filter(Boolean)
}

// A long detection can cover several questions. Only replace it when each
// crop at the other rows' column starts independently reads as an expression.
async function splitCalculations(lines,w,read,progress) {
  for(const {oral,items,xs,height} of calculationSections(lines,w)) {
    if(!oral) continue
    for(const box of items) {
      const start=mathLeft(box)
      const anchors=xs.filter(x=>x>=start-height && x<start+box.w-2*height)
      if(anchors.length<2) continue
      progress('按栏复核口算题…')
      const parts=[]
      for(const [j,x] of anchors.entries()) {
        const left=Math.max(0,x-3),right=Math.min(anchors[j+1] || start+box.w,x+box.w)
        const pitch=j?x-anchors[j-1]:anchors[1]-x
        const crop={x:(left+right)/2,y:box.y+(x+pitch/2-box.x)*box.slope,
          w:right-left,h:Math.min(box.h,height*1.14),slope:box.slope}
        let result=await read(crop,false)
        if(!/^\d+(?:[+＋×÷−-]\d+)+[=＝]/.test(result.text)) {
          const width=Math.min(crop.w,pitch*.82)
          result=await read({...crop,x:left+width/2,w:width},false)
        }
        if(!/^\d+(?:[+＋×÷−-]\d+)+[=＝]/.test(result.text) || result.conf<.45) break
        parts.push({...crop,...result})
      }
      if(parts.length===anchors.length) lines.splice(lines.indexOf(box),1,...parts)
    }
  }
  lines.sort((a,b)=>a.y-b.y)
}

// Follow adjacent columns, allowing camera tilt. One question per column
// per row prevents the next line of calculations from being folded into it.
function calculationRows(lines,w) {
  const grouped=new Map()
  for(const {items,xs,height,oral,head} of calculationSections(lines,w)) {
    const bands=[]
    for(const [col,x] of xs.entries()) {
      const column=items.filter(i=>xs.reduce((a,b)=>Math.abs(b-mathLeft(i))<Math.abs(a-mathLeft(i))?b:a)===x)
      // Match the upper prompt first. A partial final row must not move
      // the first prompt in a later column into the preceding row.
      for(const item of column.sort((a,b)=>a.y-b.y)) {
        let best=Infinity,band
        for(const candidate of bands) {
          const prev=candidate.items.at(-1)
          const dy=Math.abs(item.y-prev.y)
          if(prev.col>=col || dy>height*.62+(x-xs[prev.col])*.045) continue
          if(dy<best) {best=dy;band=candidate}
        }
        if(!band) {
          const pattern=oral?'口算':/竖式|笔算/.test(head.text)?'竖式计算':'分步计算'
          band={type:'算式',pattern,columns:xs.length,workSpace:!oral,items:[],y:item.y}
          bands.push(band)
        }
        band.items.push({...item,col})
        grouped.set(item,band)
      }
    }
    // Short, isolated calculations directly under a full problem row
    // are often intermediate steps. Leave them to the normal answer filter.
    if(!oral) for(const item of items) {
      const band=grouped.get(item)
      if(band.items.length===1 && bands.some(other=>other.items.length>1 &&
        other.items.some(p=>p.col===band.items[0].col && item.y>p.y && item.y-p.y<height*1.5))) grouped.delete(item)
    }
    if(/口算|笔算|竖式/.test(head.text)) {
      for(const row of bands) for(const item of row.items) clearEquationAnswer(item)
    }
  }
  return grouped
}
function clearEquationAnswer(item) {
  const match=item.text.match(/^(.+?[=＝])([^=＝]*)$/)
  if(match && !/[+＋×÷−-]/.test(match[2])) {
    item.text=match[1]
    delete item.alternative
  }
}

// OCR often separates the two ends of a blank. Preserve whitespace facing
// the inside of a parenthesis, including a closing fragment on a new line.
function trimReading(text) {
  if(!/^\s*[）)]/.test(text)) text=text.trimStart()
  if(!/[（(]\s*$/.test(text)) text=text.trimEnd()
  return text
}
function blankFragment(text) {
  return /[（(）)]/.test(text) && /^[\s（(）)。，、,.！？!?；;：:]+$/.test(text)
}

// Estimate punctuation advance from the characters on either side. The
// ink of a full-width Chinese colon is often at the left of its cell.
function readingWidths(text,positions=[]) {
  const han=c=>!!c && /[一-龥]/.test(c)
  const steps=[]
  if(positions.length===text.length) for(let i=1;i<text.length;i++) {
    if(han(text[i-1]) && han(text[i]) && positions[i]>positions[i-1]) steps.push(positions[i]-positions[i-1])
  }
  const pitch=mathMedian(steps)
  return text.replace(/[:：;；!！?？,，]/g,(mark,i)=>{
    const a=text[i-1],b=text[i+1]
    const narrow=mark.normalize('NFKC'),wide=String.fromCharCode(narrow.charCodeAt(0)+0xfee0)
    if(a && b && /[0-9A-Za-z]/.test(a) && /[0-9A-Za-z]/.test(b)) return narrow
    if(!han(a) && !han(b)) return mark
    if(han(a) && han(b) && steps.length>=3) {
      const span=(positions[i+1]-positions[i-1])/pitch
      if(span>1.12 && span<1.58) return narrow
      if(span>=1.78 && span<2.3) return wide
    }
    // Keep explicit spaces, English labels and numeric lists intact.
    if(han(a) && (!b || /[一-龥“‘「（【”’」）】]/.test(b) || narrow===':' && !/\s/.test(b))) return wide
    return mark
  })
}

// Only rebuild recognised labels. A missing closing bracket is common
// when the handwriting touches the printed arc. Never copy the value.
function examHeaderFields(text) {
  const compact=text.replace(/班\s+级|姓\s+名|学\s+号/g,s=>s.replace(/\s/g,''))
  const fields=[...compact.matchAll(/(班级|姓名|学号)([^]*?)(?=班级|姓名|学号|$)/g)]
  const brackets=fields.some(m=>/[（(）)]/.test(m[2]))
  return fields.map(([,label,tail])=>{
    const colon=tail.match(/^\s*[:：]/)?.[0]||''
    const paired=/[（(）)]/.test(tail) || brackets && !colon && !/[_＿]{2}/.test(tail)
    return label+colon+(paired?'（　　　）':' __________')
  })
}

function headerText(item,row) {
  const style=row.headerStyle
  // Old drafts still have the raw heading even when the field was
  // converted to underscores. Leave freeform edits alone.
  const fields=examHeaderFields(row.text||'')
  let text=item.text
  if(!style && fields.length && text===fields.map(f=>f.replace(/（　　　）/,' __________')).join('     ')) {
    text=fields.join('     ')
  }
  if(!style) return text
  return text.replace(/(班级|姓名|学号)([:：]?)(?: *[_＿]{2,}| *[（(]\s*[）)])/g,
    (_,label,colon)=>label+colon+(style==='brackets'?'（　　　）':' __________'))
}

// Only interpret a quoted mark as a tick in a marking instruction. Keep
// radicals in mathematical expressions and quoted symbols in explanations.
function instructionTicks(rows) {
  for(const [index,row] of rows.entries()) {
    if(!row.keep || !['题干','大题'].includes(row.type)) continue
    const following=rows.slice(index+1,index+3)
    const boxes=following.length===2 && following.every(r=>r.choiceBoxes)
    const text=row.items.map(i=>i.text).join('')
    if(/根号|平方根|根式/.test(text) || !/画|打|勾|用|标|划|选择/.test(text) && !boxes) continue
    for(const [i,item] of row.items.entries()) {
      const prev=row.items[i-1]
      if(prev && /[“"]$/.test(prev.text) && /^["“]?[✓✔√][”"]/.test(item.text)) {
        item.text=item.text.replace(/^["“]?[✓✔√]/,'✓')
      }
      item.text=item.text.replace(/([“"‘「])\s*[√✔]\s*([”"’」])/g,'$1✓$2')
      if(boxes) item.text=item.text.replace(/((?:画|打|划|标上)\s*)[“"]\s*[“”"](?=[。．.!！]?\s*$)/,'$1“✓”')
    }
    row.text=row.items.map(i=>i.text).join('')
  }
}

// A printed square in prose is part of the instruction. Use the measured
// sides and OCR centres to place it without converting the row to arithmetic.
function promptSquare(row,x,y,side) {
  if(!/[一-龥]{2}/.test(row.text) || row.grids || row.choiceBoxes)return false
  const items=row.items
  const at=items.find(i=>x>=mathLeft(i)-3 && x<=i.x+i.w/2+3)
  const inside=at && at.w>side*1.6
  if(!inside && !items.some(i=>mathLeft(i)>x) && !/[填画打勾选写]|方框/.test(row.text))return false
  if(!items.some(i=>i.h>=side*.55 && i.h<=side*2.8))return false
  const context=/[填画打勾选写]|方框|[□☐]/.test(row.text)
  if(at) {
    const s=at.text
    const positions=at.positions?.length===s.length?at.positions:null
    const center=j=>positions?positions[j]:mathLeft(at)+at.w*(j+.5)/s.length
    let j=0
    while(j<s.length && center(j)<x)j++
    const nearest=j===s.length || j && x-center(j-1)<center(j)-x?j-1:j
    if(nearest>=0 && Math.abs(center(nearest)-x)<side*.65 && /[□☐口囗ロ]/.test(s[nearest])) {
      if(context && !/人口|入口|出口|口算|路口|开口|一口|几口/.test(s.slice(Math.max(0,nearest-1),nearest+2))) {
        at.text=s.slice(0,nearest)+'□'+s.slice(nearest+1)
      }
      return true
    }
    // Do not turn the enclosed strokes in 日、田、回 etc. into new symbols.
    if(!positions || !context || !j || j===s.length ||
      x-center(j-1)<side*.55 || center(j)-x<side*.55 ||
      center(j)-center(j-1)<side*1.45 || /[□☐]/.test(s.slice(j-1,j+1)))return true
    at.text=s.slice(0,j)+'□'+s.slice(j)
    positions.splice(j,0,x)
    return true
  }
  if(!context || items.some(i=>Math.abs(i.x-x)<side*.7))return true
  const left=items.filter(i=>i.x<x).at(-1),right=items.find(i=>i.x>x)
  if(!left || x-left.x-left.w/2>side*2 || right && mathLeft(right)-x>side*2)return true
  const item={x,y,w:side,h:side,text:'□',conf:1,positions:[x],slope:0}
  items.splice(items.indexOf(left)+1,0,item)
  row.bounds.push({x,y,w:side,h:side})
  return true
}

function instructionSquares(rows) {
  for(const row of rows) {
    if(!row.keep || !['题干','大题'].includes(row.type))continue
    // The border may touch a character and disappear from the contour pass.
    // Restrict text-only recovery to explicit marking instructions.
    const text=row.items.map(i=>i.text).join('')
    const offsets=[]
    for(const m of text.matchAll(/在([口囗ロ☐]?)(?:里|内|中)(?=(?:画|打|划|标上)\s*[“"‘「]?[✓✔√×✗])/g))offsets.push(m.index+1)
    let start=0
    for(const item of row.items) {
      const end=start+item.text.length
      for(const i of offsets.filter(k=>k>=start && k<end).reverse()){
        const j=i-start
        item.text=item.text.slice(0,j)+'□'+item.text.slice(j).replace(/^[口囗ロ☐]/,'')
        if(item.positions && item.positions.length!==item.text.length)delete item.positions
      }
      start=end
    }
    row.text=row.items.map(i=>i.text).join('')
  }
}

// Group by physical row before deciding which small fragments are answers.
// Coordinates are always relative to the current scan, never to a template.
function examLayout({lines,w,h,ctx,grids=[]},canvas,cleaned=false) {
  const rows=[]
  const data=ctx.getImageData(0,0,w,h).data
  const dark=(x,y)=>data[4*(Math.round(y)*w+Math.round(x))]<156
  const figures=printedExamples(lines,w,dark)
  lines=lines.filter(i=>!figures.some(f=>f.items.includes(i)))
  const section=l=>mathHeading(l,w)
  const calculations=calculationRows(lines,w)
  const equation=l=>/^\d+(?:[+＋×÷−-]\d+)+[=＝]/.test(l.text)
  const drills=lines.filter(section).length>=2 && lines.filter(equation).length>=4
  // The heading can share a baseline with the name field or with working
  // from the preceding question. Keep its original box separate.
  for(const item of lines) {
    const band=calculations.get(item)
    if(band) {
      if(!rows.includes(band)) rows.push(band)
      continue
    }
    if(section(item)) {
      rows.push({y:item.y,items:[item],type:'大题'})
      continue
    }
    const row=rows.at(-1)
    if(!row || row.type || Math.abs(item.y-row.y)>Math.min(16,item.h*.44)) rows.push({y:item.y,items:[item]})
    else row.items.push(item)
  }
  if(cleaned) for(const row of rows.slice()) {
    if(row.type || row.items.length!==2)continue
    const [prompt,note]=row.items.slice().sort((a,b)=>a.x-b.x)
    if(!examHandwriting.faintNote(prompt,note,canvas,w,h))continue
    row.items=[prompt]
    row.y=prompt.y
    rows.splice(rows.indexOf(row)+1,0,{y:note.y,items:[note],type:'答题区'})
  }
  const graphics=[]
  // Long horizontal edges above and below a set of aligned cells identify
  // a table. Project near-vertical edges through all its rows to find columns.
  // Reserve grid borders before looking for blanks. A long border may be
  // detected as several short, offset segments on a tilted photograph.
  const frames=grids.flatMap(row=>row.grids||[])
  const border=(l,r,y)=>frames.some(({xs,ys,slope=0})=>{
    const a=Math.max(l,xs[0]),b=Math.min(r,xs.at(-1))
    if(b-a<(r-l)*.6) return false
    const at=y-slope*(a+b-xs[0]-xs.at(-1))/2
    return ys.some(v=>Math.abs(v-at)<=5)
  })
  const rules=[],shortRules=[]
  for(let y=1;y<h-1;y++) {
    let from=-1,end=-1
    for(let x=0;x<w;x++) {
      if(dark(x,y) || dark(x,y+1) || dark(x,y-1)) {
        if(from<0) from=x
        end=x
      }
      if(from>=0 && (x-end>4 || x===w-1)) {
        if(end-from>w*.09 && border(from,end,y)) {from=-1;continue}
        if(end-from>w*.09) shortRules.push({from,end,y})
        if(end-from>w*.32) {
          const prev=rules.at(-1)
          if(prev && y-prev.last<=3) {
            prev.last=y
            if(end-from>prev.end-prev.from) Object.assign(prev,{from,end,y})
          } else rules.push({from,end,y,last:y})
        }
        from=-1
      }
    }
  }
  for(const row of rows) {
    row.bounds=row.items.map(({x,y,w,h})=>({x,y,w,h}))
    row.items.sort((a,b)=>a.x-b.x)
    // A detached colon after a Chinese label can be narrower than a
    // character. Check proximity so a neighbouring column stays separate.
    for(let j=1;j<row.items.length;j++) {
      const prev=row.items[j-1],item=row.items[j]
      if(item.text!==':' || !/[一-龥]$/.test(prev.text)) continue
      const gap=mathLeft(item)-prev.x-prev.w/2
      if(gap>=-prev.h*.35 && gap<prev.h*.55) item.text='：'
    }
    row.text=row.items.map(i=>i.text).join('')
    row.left=Math.min(...row.items.map(i=>i.x-i.w/2))
    row.width=Math.max(...row.items.map(i=>i.x+i.w/2))-row.left
    row.conf=Math.max(...row.items.map(i=>i.conf))
  }
  const tables=[]
  for(let i=0;i<rules.length-1;i++) {
    const a=rules[i],b=rules[i+1]
    if(b.y-a.y<20 || b.y-a.y>95) continue
    const cells=rows.filter(r=>r.y>a.y+4 && r.y<b.y-4)
    if(cells.length!==1 || cells[0].items.length<2) continue
    let table=tables.at(-1)
    if(!table || table.bottom!==a) {
      table={top:a,bottom:b,rows:[],rules:[a]}
      tables.push(table)
    }
    table.rows.push(cells[0])
    table.rules.push(b)
    table.bottom=b
  }
  for(const table of tables) {
    const t=table.top.y,b=table.bottom.y
    const cols=[]
    for(let x=3;x<w-3;x++) {
      let hits=0
      for(let y=t;y<=b;y++) if(dark(x,y)||dark(x-1,y)||dark(x+1,y)||dark(x-2,y)||dark(x+2,y)) hits++
      if(hits<(b-t)*.82) continue
      if(cols.length && x-cols.at(-1).x<16) {
        if(cols.at(-1).hits<hits) cols[cols.length-1]={x,hits}
      } else cols.push({x,hits})
    }
    if(cols.length<3) continue
    for(const {x} of cols) graphics.push([x,t,x,b])
    for(const rule of table.rules) {
      const first=cols.find(c=>c.x>=rule.from-12)||cols[0]
      graphics.push([first.x,rule.y,cols.at(-1).x,rule.y])
    }
    for(const row of table.rows) {
      row.type='表格'
      const grouped=[]
      for(let j=1;j<cols.length;j++) {
        const l=cols[j-1].x,r=cols[j].x
        const cell=row.items.filter(item=>item.x>l && item.x<=r)
        if(!cell.length) continue
        const text=cell.map(i=>i.text).join('').replace(/[（(][\s?？.．\d]{0,8}[）)]/g,'（　　）')
        grouped.push({text,x:(l+r)/2,y:row.y,w:r-l-12,h:24,conf:Math.min(...cell.map(i=>i.conf))})
      }
      row.items=grouped
    }
  }

  examLanguage.detect(rows,w,h,dark)
  examStructure.detect(rows,w,shortRules)
  for(const list of examStructure.letterLists(rows)) for(const {row,prefix} of list) {
    row.letterList=true
    if(!prefix) continue
    const first=row.items[0],start=first.x-first.w/2
    const positions=row.items.flatMap(i=>i.positions||[])
    const center=positions[prefix.offset]
    if(center!=null && positions.length===row.text.length) row.labelWidth=center-start
  }
  separateBlanks(rows,w,h,data,border)
  for(const row of rows) if(row.letterList) row.type='题干'
  for(const row of rows) for(const item of row.items) {
    examEmphasis.detect(item,w,h,data)
    examTypography.remember(item)
  }

  // Faint or tilted rules may not survive thresholding. Two matching
  // rows with several aligned cell centers can still define the grid.
  for(let j=1;j<rows.length;j++) {
    const a=rows[j-1],b=rows[j]
    if(a.type || b.type || a.items.length<3 || a.items.length!==b.items.length ||
      b.y-a.y>65 || b.y-a.y<20 || a.width<w*.46 ||
      !a.items.every((v,k)=>Math.abs(v.x-b.items[k].x)<w*.03)) continue
    const gap=(b.y-a.y)/2
    const centers=a.items.map((v,k)=>(v.x+b.items[k].x)/2)
    const borders=centers.slice(1).map((x,k)=>(x+centers[k])/2)
    borders.unshift(Math.max(0,centers[0]*2-borders[0]))
    borders.push(Math.min(w,centers.at(-1)*2-borders.at(-1)))
    for(const x of borders) graphics.push([x,a.y-gap,x,b.y+gap])
    for(const y of [a.y-gap,a.y+gap,b.y+gap]) graphics.push([borders[0],y,borders.at(-1),y])
    for(const row of [a,b]) {
      row.type='表格'
      row.items.forEach((item,k)=>{
        item.x=(borders[k]+borders[k+1])/2
        item.w=borders[k+1]-borders[k]-8
        item.text=item.text.replace(/[（(][\s?？.．\d]{0,8}[）)]/g,'（　　）')
      })
    }
  }

  // Distance labels above a row of place names describe a route. Retain
  // the labels as type and redraw the route as a connected vector diagram.
  for(let i=0;i<rows.length-1;i++) {
    const a=rows[i],b=rows[i+1]
    if(a.type || a.items.filter(item=>/\d\s*(m|米|km)$/i.test(item.text)).length<2 ||
       b.items.length<3 || b.y-a.y>70) continue
    a.type=b.type='示意图'
    const stops=b.items.filter(item=>/[\u3400-\u9fff]/.test(item.text))
    if(stops.length<2) continue
    const y=(a.y+b.y)/2
    graphics.push([stops[0].x,y,stops.at(-1).x,y])
    for(const s of stops) graphics.push([s.x,y-5,s.x,y+5])
  }

  // Find repeated answer squares separately from OCR (which may read 口).
  const cw=760,ch=Math.round(h*cw/w)
  const sample=document.createElement('canvas')
  sample.width=cw;sample.height=ch
  const c=sample.getContext('2d')
  c.drawImage(canvas,0,0,cw,ch)
  const p=c.getImageData(0,0,cw,ch).data
  const d=new Uint8Array(cw*ch)
  for(let y=0;y<ch;y++) for(let x=0;x<cw;x++) {
    const k=y*cw+x
    let peak=0
    for(let j=Math.max(0,x-12);j<=Math.min(cw-1,x+12);j++) peak=Math.max(peak,p[(y*cw+j)*4+1])
    d[k]=Math.max(0,255*(peak-p[k*4+1])/(peak||1)-7)
  }
  const {boxes}=sheetChecks(d,cw,ch,new Int32Array(d.length),new Uint8Array(d.length))
  const choices=[]
  for(const box of boxes) {
    const x=(box.left+box.right)*w/(2*cw),y=(box.top+box.bottom)*h/(2*ch)
    const row=rows.find(r=>Math.abs(r.y-y)<15)
    if(row && (!row.type || row.type==='题干' || row.type==='大题') &&
       promptSquare(row,x,y,(box.right-box.left)*w/cw)) {
      row.text=row.items.map(i=>i.text).join('')
      continue
    }
    if(!row || row.type || !row.items.some(i=>i.x<x && i.w>40)) continue
    // Enclosed strokes in the middle of Chinese text can look like a
    // checkbox. A real answer box should be outside the printed prompt.
    if(row.items.some(i=>/[一-龥]{2}/.test(i.text) && x>mathLeft(i) && x<i.x+i.w/2-i.h*.6)) continue
    choices.push({row,x})
  }
  for(const row of rows) {
    if(row.type || /[一-龥]{3}/.test(row.text) || !row.items.some(i=>/\d.+\d/.test(i.text))) continue
    for(const item of row.items) if(/^[口□☐]$/.test(item.text) && item.w<40 &&
      !choices.some(q=>q.row===row && Math.abs(q.x-item.x)<25)) choices.push({row,x:item.x})
  }
  // Complete a repeated checkbox column when an intersecting tick broke a side.
  for(const {row,x} of choices.slice()) {
    for(const other of rows) {
      if(other===row || Math.abs(row.y-other.y)>50 || other.type || /[一-龥]{3}/u.test(other.text) ||
        !other.items.some(i=>/[0-9]/.test(i.text) && i.w>45 && Math.abs(i.x+i.w/2-x)<80)) continue
      if(!choices.some(q=>q.row===other && Math.abs(q.x-x)<25)) choices.push({row:other,x})
    }
  }
  for(const {row,x} of choices) {
    row.type='算式'
    row.choiceBoxes=true
    row.items=row.items.filter(i=>Math.abs(i.x-x)>16 || i.w>38)
    const r=9
    graphics.push([x-r,row.y-r,x+r,row.y-r],[x+r,row.y-r,x+r,row.y+r],
      [x+r,row.y+r,x-r,row.y+r],[x-r,row.y+r,x-r,row.y-r])
    for(const item of row.items) if(item.x<x && item.x+item.w/2>x-r-3) {
      const left=item.x-item.w/2
      item.w=x-r-5-left;item.x=left+item.w/2
    }
  }
  if(drills) {
    let practice=false
    for(const row of rows) {
      if(row.type==='大题') practice=/口算|笔算|竖式/.test(row.text)
      if(!practice || row.type) continue
      const examples=row.items.filter(equation)
      if(!examples.length) continue
      row.type='算式'
      row.items=row.items.filter(item=>!/^\d+$/.test(item.text))
      for(const item of examples) clearEquationAnswer(item)
    }
  }
  const header=rows.find(r=>r.y<h*.32 && examHeaderFields(r.text).length)
  const first=rows.find(r=>r.left<w*.22 && r.width>w*.22 && r.conf>.7 && r.y>(header?.y||0))
  const structured=rows.filter(r=>r.left<w*.22 && r.width>w*.47 && /[\u3400-\u9fff]{3}/.test(r.text)).length>=3
  let previous
  for(const row of rows) {
    const {text,conf,left,width,y}=row
    const chinese=(text.match(/[\u3400-\u9fff]/g)||[]).length
    const continuation=previous && previous.type==='题干' && y-previous.y<55 && left<w*.24
    const probableAnswer=structured && (/(^|[，。\d=])答[：:他可展]/.test(text) || /^[=＝]/.test(text) ||
      (row.items.length>1 && row.items.some(i=>/^[=＝]|^答[：:]/.test(i.text))) ||
      (row.items.length>1 && row.items.some(i=>i.conf<.74) && /[=:]/.test(text)) ||
      (/^[二(（]\d/.test(text) && /[=分]/.test(text)) || (conf<.91 && width>w*.4 && left>w*.16))
    if(row===header) {
      row.type='信息栏'
      row.items=[{x:w/2,y,w:w*.62,h:24,text:examHeaderFields(text).join('     '),conf:1}]
    } else if(!row.type) {
      if(blankFragment(text)) row.type='题干'
      else if(y<(header?.y||first?.y||0) && y>h*.025 && chinese>=2 && conf>.68) row.type='标题'
      else if(/^\d{1,2}[.．、]/.test(text) && left<w*.22 && chinese>=4) row.type='题干'
      else if(previous?.type==='题干' && !probableAnswer && !/^答[：:]/.test(text) && y-previous.y<52 && left<w*.3 &&
        conf>.9 && chinese>=3 && /[，。？（）、]/.test(text)) row.type='题干'
      else if(probableAnswer || /^答[：:]/.test(text) || y<h*.02) row.type='答题区'
      else if(!structured && conf>.63) row.type='题干'
      else if(left<w*.24 && chinese>=3 && (width>w*.45 || continuation || conf>.88 && width>w*.19)) row.type='题干'
      else if(row.items.length>=2 && row.items.filter(i=>/\d.+\d/.test(i.text) && i.conf>.85).length>=2) row.type='算式'
      else row.type='答题区'
    }
    if(row.type==='题干' && row.items.length>1) row.items=row.items.filter(i=>i.phonetic || i.conf>.54 || i.text.length>1 || /^[：:□☐]$/.test(i.text) || blankFragment(i.text))
    row.keep=row.type!=='答题区'
    for(const i of row.items) {
      if(!row.columns) i.y=row.y

    }
    previous=row
  }
  instructionTicks(rows)
  instructionSquares(rows)
  // Equalize title and header width independently of camera perspective.
  for(const row of rows) if(row.type==='标题' && row.items.length===1) {
    row.items[0].x=w/2
    row.items[0].w=Math.max(row.items[0].w,w*.52)
  }
  rows.push(...figures)
  for(const grid of grids) {
    const number=rows.find(r=>grid.y-r.y>=0 && grid.y-r.y<42 && r.left<grid.left && /^\d{1,3}[.．、]$/.test(r.text))
    if(number) {number.type='题干';number.keep=true}
    rows.push(grid)
  }
  rows.sort((a,b)=>a.y-b.y)
  const doc={w,h,rows:rows.filter(r=>r.items.length),graphics}
  examFormat.measure(doc,data)
  return doc
}

// Use source-relative OCR bounds for the photo. PDF columns and centered
// headings have a different geometry, so keep the original line boxes.
function buildRegionMask(doc,canvas) {
  const {w,h,rows}=doc
  if(!rows.length) return null
  const mask=new Uint8Array(w*h)
  function rect(x,y,width,height,value) {
    const l=Math.max(0,Math.floor(x-width/2)),r=Math.min(w,Math.ceil(x+width/2))
    const b=Math.min(h,Math.ceil(y+height/2))
    for(let j=Math.max(0,Math.floor(y-height/2));j<b;j++) mask.fill(value,j*w+l,j*w+r)
  }
  if(doc.vocabulary) {
    const rules=[]
    mask.fill(2)
    for(const row of rows) if(row.keep) for(const item of row.items) {
      if(row.type==='填空') {
        const left=item.x-item.w/2
        const right=left+item.w-(item.ruled?3:0)
        rect((left+right)/2,item.y,right-left,item.h,1)
        rules.push([right,item.y+item.h*.35,item.end])
      } else if(row.type==='信息栏') {
        const x=item.x-item.w/2
        rect(x+31,item.y,66,34,1)
        rules.push([x+70,item.y+12,x+w*.23])
      } else rect(item.x,item.y,item.w+6,item.h+3,1)
    }
    return {w,h,mask,rules}
  }
  // A cropped construction can leave fragments of a compass arc just
  // outside the working span. Mark this gutter before the other regions
  // so text, restored answers and neighbouring diagrams take priority.
  if(doc.cleanMask)for(const {keep,clip} of rows) {
    if(!keep || !clip?.geometry || clip.original)continue
    rect(clip.x,clip.y,clip.w+w*.034,clip.h+w*.034,4)
  }
  const cells=[]
  // Clean answer strokes first. A printed question at an overlapping
  // boundary takes priority, even when its OCR box is slightly tilted.
  for(const [index,row] of rows.entries()) if(!row.keep) {
    const next=rows[index+1]
    for(const item of row.bounds||row.items) {
      rect(item.x,item.y,item.w+40,item.h+32,2)
      if(next && !next.keep && next.y-row.y<120) {
        // Cover isolated strokes that the text detector missed between answers.
        const left=Math.min(item.x-item.w/2,next.left)
        const right=Math.max(item.x+item.w/2,next.left+next.width)
        rect((left+right)/2,(row.y+next.y)/2,right-left+24,next.y-row.y,2)
      }
    }
  }
  for(const row of rows) if(row.keep) {
    if(doc.cleanMask && row.clip?.geometry && !row.clip.original)continue
    const items=row.bounds||row.items
    for(const item of row.items) for(const mark of item.emphasis||[]) {
      if(mark.x!=null) rect(mark.x,mark.y,mark.size+3,mark.size+3,1)
    }
    if(row.type==='表格' || row.type==='示意图') {
      const left=Math.min(...items.map(i=>i.x-i.w/2))
      const right=Math.max(...items.map(i=>i.x+i.w/2))
      const diagram=row.type==='示意图'
      rect((left+right)/2,row.y,right-left+(diagram?300:92),diagram?66:46,1)
      if(!diagram) cells.push(...row.items.filter(i=>i.text.includes('（　　）')))
    }
    for(const item of items) {
      const extra=row.type==='题干'?32:row.type==='算式'?100:10
      // 3 protects a recognised prompt from an overlapping guessed name
      // field. Keep checkbox removal and explicit answer masks independent.
      const prompt=row.type==='题干' || row.type==='大题'
      rect(item.x,item.y,item.w+extra,row.type==='题干'?Math.min(27,item.h+4):item.h+5,prompt?3:1)
    }
  }
  if(cells.length) {
    const sample=document.createElement('canvas')
    sample.width=w;sample.height=h
    const ctx=sample.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(canvas,0,0,w,h)
    for(const cell of cells) clearCell(ctx,cell,rect)
  }
  // Keep grid strokes intact when hiding only a cell's original contents.
  for(const row of rows) if(row.keep && row.grids) for(const cell of row.items) {
    if(cell.cellBackup && !cell.text) rect(cell.x,cell.y,cell.w-2,cell.h-2,2)
  }
  const answerCells=rows.filter(row=>!row.keep && row.answerCells).flatMap(row=>row.answerCells)
  for(const cell of answerCells) rect(cell.x,cell.y,cell.w,cell.h,2)
  const answerLines=[]
  for(const [i,row] of rows.entries()) if(row.keep) for(const [j,{answer:a}] of row.items.entries()) if(a && !a.restore) {
    const cancelled=doc.layout?.hiddenRules?.[i+':'+j]
    if(cancelled==='restore') {
      rect(a.x,a.y,a.w,a.h,1)
      continue
    }
    rect(a.x,a.y+3,a.w,a.h+6,2)
    if(!cancelled) answerLines.push([a.l,a.top,a.r,a.end])
  }
  return {w,h,mask,answerLines,answerCells,pronunciation:rows.some(row=>row.items.some(i=>i.phonetic))}
}

// Only clear the gap between two narrow, tall parentheses. If the pair
// isn't identifiable, preserve the cell rather than deleting a printed unit.
function clearCell(ctx,cell,rect) {
  const x=Math.round(cell.x-cell.w/2),y=Math.round(cell.y),w=Math.round(cell.w)
  if(x<0 || w<32 || x+w>ctx.canvas.width || y<14 || y+14>=ctx.canvas.height) return
  const d=ctx.getImageData(x,y-13,w,26).data
  const runs=[]
  for(let j=2;j<w-2;j++) {
    let high=0,low=255
    for(let i=0;i<26;i++) {
      const v=d[(i*w+j)*4+1]
      high=Math.max(high,v);low=Math.min(low,v)
    }
    if(high-low<57) continue
    if(runs.at(-1)?.end!==j-1) runs.push({start:j})
    runs.at(-1).end=j
  }
  const narrow=runs.filter(r=>r.end-r.start>=2 && r.end-r.start<=9)
  let best=0,pair
  for(const a of narrow) for(const b of narrow) {
    const gap=b.start-a.end
    if(gap<20 || gap>60 || gap>w*.65) continue
    if(gap>best) {best=gap;pair=[a,b]}
  }
  if(pair) rect(x+(pair[0].end+pair[1].start)/2,y,best-1,25,2)
}

// Count Unicode code points, keep every non-Han character and numeral fixed.
function equalLengthCorrection(before,after) {
  if(typeof before!=='string' || typeof after!=='string') return false
  const a=Array.from(before),b=Array.from(after)
  const editable=c=>/^[\u3400-\u9fff]$/.test(c) && !'〇零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟'.includes(c)
  return a.length===b.length && a.every((c,i)=>c===b[i] || editable(c) && editable(b[i]))
}
function compareReadings(line,other) {
  if(line.text===other.text || other.conf<.65 || !other.text.trim()) return
  const before=trimReading(line.text),after=trimReading(other.text)
  if(before===after) return
  line.alternative=after
  line.before=before
  if(!equalLengthCorrection(before,after)) return
  const chars=Array.from(before),candidate=Array.from(after)
  const firstOffset=line.text.indexOf(before)
  const nextOffset=other.text.indexOf(after)
  const single=chars.filter((c,i)=>c!==candidate[i]).length===1
  for(let j=0;j<chars.length;j++) {
    const first=line.scores[j+firstOffset],next=other.scores[j+nextOffset]
    if((next>.96 && next-first>.18) || (single && first<.65 && next>.9)) chars[j]=candidate[j]
  }
  const corrected=chars.join('')
  if(corrected!==before) {
    line.text=corrected
  }
}
