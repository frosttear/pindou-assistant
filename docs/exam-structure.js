'use strict'
// Classify small, contiguous parts of the page. All measurements refer to
// the scan, so adjacent sections can use different column counts and widths.
const examStructure=(()=>{
  const left=i=>i.x-i.w/2
  const right=i=>i.x+i.w/2
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi))
  const median=values=>{
    const a=values.slice().sort((a,b)=>a-b),k=Math.floor(a.length/2)
    return (a[k]+a[a.length-1-k])/2
  }
  function options(row) {
    // Require consecutive markers and content after every marker. A single
    // OCR box sometimes contains all four choices. Keep its review pair
    // intact if the two OCR passes disagree.
    const items=[]
    let last
    for(const box of row.items) {
      const matches=[...box.text.matchAll(/(?:[（(]\s*([A-FＡ-Ｆ])\s*[)）]|([A-FＡ-Ｆ])[.．、:：)）])/gu)]
      if(!matches.length || box.text.slice(0,matches[0].index).trim() ||
        matches.length>1 && (box.before || box.alternative)) return
      for(const [j,m] of matches.entries()) {
        const letter=(m[1]||m[2]).normalize('NFKC').charCodeAt(0)
        if(last && letter!==last+1) return
        last=letter
        const end=matches[j+1]?.index??box.text.length
        if(!box.text.slice(m.index+m[0].length,end).trim()) return
        if(matches.length===1) items.push(box)
        else {
          const pitch=box.w/box.text.length
          items.push({...box,text:box.text.slice(m.index,end),x:left(box)+(m.index+end)*pitch/2,
            w:(end-m.index)*pitch,estimated:true})
        }
      }
    }
    if(items.length<2) return
    row.items=items
    row.type='选项'
    row.columns=items.length
  }

  // A printed prompt ending just above a long horizontal stroke is a
  // fill-in field. Without a colon, require multiple fields on a baseline.
  function fields(row,rules) {
    if(/姓名|学号|班级/.test(row.text)) return
    const found=row.items.map((item,j)=>{
      const end=right(item),next=row.items[j+1]
      if(!/[：:]$/.test(item.text) && !(item.conf>.84 && /[一-龥]/.test(item.text))) return
      return rules.find(r=>r.y>=item.y && r.y-item.y<item.h &&
        r.from>=end-item.h*.35 && r.from<=end+item.h*1.2 &&
        (!next || r.end<left(next)+item.h*.25))
    })
    const parallel=found.length>=2 && found.every(Boolean)
    if(parallel) row.type='题干'
    for(const [j,rule] of found.entries()) {
      const item=row.items[j]
      if(rule && (parallel || /[：:]$/.test(item.text))) {
        item.underline=rule.end-rule.from
        item.ruleStart=rule.from
      }
    }
  }
  // Vertical lists are independent of the subject. Require consecutive
  // letters at the same left edge, not just a lone initial or a Latin word.
  function letterPrefix(row) {
    const text=row.items.map(i=>i.text).join('')
    const m=text.match(/^\s*(?:[（(【［\[]\s*([A-Za-zＡ-Ｚａ-ｚ])\s*[）)】］\]]|([A-Za-zＡ-Ｚａ-ｚ])\s*[.．、:：)）])\s*(?=\S)/u)
    if(!m) return
    const n=(m[1]||m[2]).normalize('NFKC').toUpperCase().charCodeAt(0)
    return {n,letter:m[1]||m[2],text:m[0].trim(),offset:m[0].length}
  }
  function letterLists(rows) {
    const eligible=r=>r && (!r.type || r.type==='题干' || r.type==='补充') &&
      !r.grid && !r.columns && !r.pair && (!r.align || r.align==='left') && !r.clip &&
      (!r.paragraph || r.paragraph==='letter' || r.paragraph==='continue') &&
      !r.items.slice(1).some(i=>letterPrefix({items:[i]}))
    const groups=[]
    for(let j=0;j<rows.length;j++) {
      const row=rows[j]
      if(!eligible(row)) continue
      const prefix=letterPrefix(row)
      if(!prefix) continue
      const x=left(row.items[0]),height=median(row.items.map(i=>i.h))
      const group=[{row,prefix}]
      let last=prefix.n
      for(let k=j+1;k<rows.length;k++) {
        const next=rows[k],prev=rows[k-1]
        if(!eligible(next) || next.y-prev.y>height*2.8) break
        const delta=left(next.items[0])-x
        const marker=letterPrefix(next)
        if(marker) {
          if(marker.n!==last+1 || Math.abs(delta)>height*.85) break
          last=marker.n
        } else if(next.paragraph!=='continue' && (next.y-prev.y>height*1.95 ||
          delta<height*.38 || delta>height*2.6 || /^\s*(?:\d+[.．、]|[（(]\d|[①-⑳])/.test(next.items[0].text))) break
        group.push({row:next,prefix:marker})
      }
      if(last===prefix.n && row.paragraph!=='letter' && !row.letterList) continue
      groups.push(group)
      j+=group.length-1
    }
    return groups
  }
  // Each list gets one marker gutter, body style and set of repeated
  // column starts. All coordinates remain relative to the scanned sheet.
  function guideLetters(rows,width,measure) {
    for(const group of letterLists(rows)) {
      const heads=group.filter(g=>g.prefix)
      const size=median(heads.map(({row:r})=>r.bodySize||r.autoSize||11.8))
      const faces=heads.map(({row:r})=>r.ink?.contrast>1.12 && r.ink.straight>.36?'serif':r.autoFace).filter(Boolean)
      const count=f=>faces.filter(v=>v===f).length
      const face=faces.sort((a,b)=>count(b)-count(a))[0]
      const bold=heads.filter(({row:r})=>r.autoBold).length>heads.length/2
      const inset=median(heads.map(({row:r})=>r.sourceLeft??size*1.5))
      const starts=heads.map(({row:r})=>r.labelWidth*(r.sourceScale||0)-size*.5).filter(n=>n>0)
      const minimum=size*(heads.some(g=>g.prefix.text.length>2)?2.6:1.55)
      const gutter=starts.length>=2?clamp(median(starts),minimum,minimum+size*2):minimum
      const bands=[]
      for(const {row,prefix} of heads) {
        let skip=prefix.offset
        const parts=row.items.filter(i=>{
          const body=skip<i.text.length
          skip=Math.max(0,skip-i.text.length)
          return body
        })
        if(parts.length<2 || row.wordGap!=null || parts.some(i=>i.underline || i.phonetic) ||
          parts.slice(1).some((i,k)=>left(i)-right(parts[k])<i.h*.6)) continue
        const xs=parts.slice(1).map(i=>(left(i)-left(row.items[0]))*(row.sourceScale||.65))
        const band=bands.find(b=>b.xs.length===xs.length && b.xs.every((x,k)=>Math.abs(x-xs[k])<size*1.8))
        if(band) band.lines.push({row,xs})
        else bands.push({xs,lines:[{row,xs}]})
      }
      for(const band of bands) if(band.lines.length>=2) {
        const stops=band.xs.map((_,k)=>median(band.lines.map(l=>l.xs[k])))
        if(stops[0]>gutter+size && stops.at(-1)<width-inset-size)
          for(const {row} of band.lines) row.letterStops=stops
      }
      // Fit long answers as a group rather than horizontally squeezing
      // only the longest line. Respect explicitly sized blocks.
      const pad=Math.round(inset/size*2)*size/2
      let fit=size
      for(const {row,prefix} of group) {
        if(row.size || row.letterStops || row.items.some(i=>i.underline || i.phonetic)) continue
        const body=row.items.map(i=>i.text).join('').slice(prefix?.offset||0)
        const extent=measure(body,row.face||face,size)
        if(extent>0) fit=Math.min(fit,size*(width-pad-gutter)/extent)
      }
      const sharedSize=Math.max(size*.85,Math.floor(fit*10)/10)
      for(const {row,prefix} of group) {
        row.autoSize=sharedSize
        row.autoFace=face
        row.autoBold=bold
        row.autoIndent=pad/sharedSize
        row.autoAlign='left'
        row.numbering={letter:true,depth:1,gutter,offset:prefix?.offset||0,
          prefixes:prefix?[{level:0,text:prefix.text}]:[]}
      }
    }
  }
  function detect(rows,w,rules) {
    const candidates=rows.map(row=>{
      if(row.type) return
      fields(row,rules)
      if(row.type || row.conf<.78) return
      options(row)
      if(row.type || row.items.some(i=>i.conf<.76)) return
      const height=median(row.items.map(i=>i.h))
      if(row.items.some((i,j)=>j && left(i)-right(row.items[j-1])<height*.4)) return
      const math=row.items.every(i=>/^\s*\d+(?:\s*[+＋×÷−-]\s*\d+)+\s*[=＝]\s*$/.test(i.text))
      const numbered=row.items.every(i=>/^\s*(?:\d{1,3}(?:[.．](?!\d)|、)|[（(]\d{1,3}[）)])\s*\S/.test(i.text))
      if(!math && (!numbered || row.items.length<2)) return
      return {row,height,type:math?'算式':'并列题'}
    })
    // A full row supplies anchors. A second row must confirm the alignment
    // before an incomplete row may inherit the missing columns.
    for(const [index,c] of candidates.entries()) {
      if(!c || c.row.type) continue
      const group=[c]
      let anchor=c
      const tolerance=Math.min(w*.03,c.height*.95)
      const matches=(items,refs)=>{
        let previous=-1
        for(const item of items) {
          const slot=refs.findIndex(p=>Math.abs(left(item)-left(p))<tolerance)
          if(slot<=previous) return false
          previous=slot
        }
        return true
      }
      for(let j=index+1;j<candidates.length;j++) {
        const next=candidates[j],prev=group.at(-1)
        if(!next || next.type!==c.type || next.row.y-prev.row.y>c.height*3.6) break
        if(next.row.items.length>anchor.row.items.length) {
          if(!group.every(g=>matches(g.row.items,next.row.items))) break
          anchor=next
        } else if(!matches(next.row.items,anchor.row.items)) break
        group.push(next)
      }
      if(group.filter(a=>a.row.items.length>=2).length<2) continue
      const xs=anchor.row.items.map(left)
      if(xs.at(-1)-xs[0]<w*.22 || xs.some((x,j)=>j && x-xs[j-1]<c.height*3)) continue
      for(const {row} of group) {
        row.type=c.type
        row.columns=xs.length
        for(const item of row.items) item.col=xs.findIndex(x=>Math.abs(left(item)-x)<tolerance)
      }
    }
  }
  function label(row) {
    if(row.grid) return '手动分栏'
    if(row.paragraph==='letter' || row.letterList && !row.paragraph) return '字母选项'
    if(row.choiceBoxes) return '勾选题'
    if(row.type==='算式') return row.pattern || (row.workSpace?'分栏演算':'并列算式')
    if(row.grids?.length>1) return '并排表格'
    if(row.pair) return '图文混排'
    if(row.items.some(i=>i.underline)) return '横线填空'
    if(row.type==='题干' && /^[（(]\d+[）)]/.test(row.items[0].text)) return '小题段落'
    return row.type
  }
  // Attach guides to temporary print groups only. Never move the original
  // boxes used by the correction, region selection or handwriting tools.
  function guides(rows,doc,width) {
    if(doc.layout?.style==='uniform' || doc.vocabulary) return
    const {w,h}=doc
    const body=rows.filter(r=>!r.grid && !r.clip && !r.grids && !r.pair &&
      !['标题','信息栏','表格','补充'].includes(r.type))
    const boxes=body.flatMap(r=>r.items).filter(i=>i.w>0 && i.h>0)
    if(!boxes.length) return
    const x0=Math.min(w*.16,...boxes.map(left)),x1=Math.max(w*.84,...boxes.map(right))
    const scale=width/(x1-x0)
    const X=x=>clamp((x-x0)*scale,0,width)
    const bodySize=body.length>=5?clamp(median(boxes.map(i=>i.h))*scale*.82,11.8,14.5):11.8
    for(const r of rows) {
      if(r.grids && !r.align) {
        r.tableScale=Math.min(width/r.width,Math.max(scale,Math.min(.94,width*.5/r.width)))
        r.tableX=Math.min(X(r.left),width-r.width*r.tableScale)
      }
      if(r.grid || r.align || r.paragraph) continue
      if(r.type==='题干') {
        r.bodySize=bodySize
        r.sourceScale=scale
        r.sourceLeft=X(left(r.items[0]))
      }
      if(r.figure && r.clip && !r.pictureScale) r.pictureX=X(r.clip.x)
      const n=r.columns||r.items.length
      if(['选项','并列题','算式'].includes(r.type) && n>1 && !r.items.some(i=>i.estimated)) {
        r.anchors=Array(n).fill(null)
        r.items.forEach((item,j)=>r.anchors[r.slots?.[j]??j]=left(item))
      } else if(r.type==='题干' && !r.pair && r.items.length>=2 && r.items.every(i=>i.underline)) {
        r.rules=r.items.map(i=>{
          const start=i.ruleStart??right(i)
          return [start,start+i.underline]
        })
      }
    }
    // Pool each column across neighbours to suppress camera jitter. Only
    // pool rows of the same kind with compatible gutters.
    for(let i=0;i<rows.length;i++) {
      const first=rows[i],a=first.anchors||first.rules
      if(!a) continue
      const key=first.rules?'rules':'anchors'
      const group=[first]
      while(i+1<rows.length) {
        const next=rows[i+1],b=next[key]
        if(next.type!==first.type || !b || b.length!==a.length || next.y-rows[i].y>h*.08 ||
          a.some((v,j)=>v!=null && b[j]!=null && Math.abs((v[0]??v)-(b[j][0]??b[j]))>w*.055)) break
        group.push(next)
        i++
      }
      if(first.rules) {
        const rules=a.map((_,k)=>[0,1].map(side=>X(median(group.map(r=>r.rules[k][side])))))
        if(rules.every(([l,r],j)=>r-l>20 && l-(rules[j-1]?.[1]||0)>30))
          for(const row of group) row.blankStops=rules
      } else {
        const xs=a.map((_,k)=>median(group.map(r=>r.anchors[k]).filter(v=>v!=null)))
        if(!xs.every(Number.isFinite)) continue
        const stops=xs.map(X).concat(width)
        if(stops.some((x,j)=>j && x-stops[j-1]<width/a.length*.45)) continue
        for(const row of group) row.stops=stops
      }
    }
  }
  // Place retained regions in the printable rectangle. Reserve only the
  // height actually needed by each line. Hiding an answer must not pull
  // the following question up into its writing space.
  function regionPlan(rows,doc,width,height,heights) {
    if(doc.layout?.style!=='regions' || !doc.w || !doc.h) return
    const sx=width/doc.w,sy=height/doc.h
    const X=x=>clamp(x*sx,0,width)
    let bottom=0,shift=0
    const centers=[],bands=[]
    for(const [i,row] of rows.entries()) {
      const items=[...(row.clip && !row.redraw?[row.clip]:row.items),...(row.caption?.items||[])]
      const boxes=items.filter(b=>b.w>0 && b.h>0 && Number.isFinite(b.x+b.y+b.w+b.h))
      let top=Math.min(...boxes.map(b=>b.y-b.h/2)),end=Math.max(...boxes.map(b=>b.y+b.h/2))
      if(row.grids) {
        top=Math.min(...row.grids.map(g=>g.top))
        end=Math.max(...row.grids.map(g=>g.ys.at(-1)))
        row.tableScale=sx
        row.tableX=X(row.left)
      }
      const measured=Number.isFinite(top+end)
      const simple=!row.clip && !row.pair && !row.grids && !row.figure && !['表格','示意图'].includes(row.type)
      if(simple && boxes.length===items.length && boxes.length && !row.grid && !row.paragraph &&
        !row.align && row.hanging==null && row.wordGap==null && !row.items.some(b=>b.manual || b.estimated) &&
        boxes.every((b,j)=>!j || left(b)>left(boxes[j-1]))) {
        row.byRegion=true
        // The box height can include a tick or be truncated by an
        // underline. A long printed run also gives an independent em size.
        const run=boxes.filter(b=>!b.phonetic && /[一-龥]{2}/.test(b.text))
          .sort((a,b)=>b.text.length-a.text.length)[0]
        const cells=run && Array.from(run.text).reduce((n,c)=>n+(/[ -~]/.test(c)?.54:1),0)
        const size=clamp(cells>=4?run.w*sx/cells:median(boxes.map(b=>b.h))*sy*.85,7,30)
        row.autoSize=Math.round(size*2)/2
        row.autoAlign='left'
        row.autoIndent=X(left(boxes[0]))/row.autoSize
        row.autoRight=0
        const em=row.size||row.autoSize
        heights[i]=em*(row.type==='拼音填空'?2.7:1.18)
      } else if(row.grids && measured) heights[i]=Math.max(20*row.depth+16,(end-top)*sy+16)
      if(row.clip && !row.redraw && !row.caption && !row.pictureScale) {
        row.regionImage=true
        row.imageHeight=row.clip.h*Math.min(sx,sy)
        heights[i]=row.imageHeight
      }
      const half=heights[i]/2,prev=rows[i-1]
      const above=row.byRegion && row.type==='拼音填空'?half*.48:half
      const target=measured?(top+end)*sy/2:bottom+half
      if(prev?.space!=null) shift=bottom+prev.space+above-target
      // Separate boxes can share a baseline when they occupy different
      // columns. Reserve a whole band for reflowed and manually moved rows.
      const independent=(row.byRegion || row.regionImage) && row.indent==null && row.rightIndent==null &&
        row.type!=='填空' && !row.choiceBoxes && !boxes.some(b=>b.underline)
      const l=independent?left(boxes[0]):0,r=independent?right(boxes.at(-1)):doc.w
      const floor=bands.reduce((limit,b)=>l<b.r && b.l<r?Math.max(limit,b.bottom):limit,0)
      const center=Math.max(floor+above,target+shift)
      centers.push(center)
      const base=center+heights[i]-above
      bands.push({l,r,bottom:base})
      bottom=Math.max(bottom,base)
    }
    return {centers,X,unit:Math.min(1,height/(bottom||1))}
  }
  // Fit measured vertical distances into the space left after text, tables
  // and explicit user spacing. Large blank answer areas retain their ratios.
  function spacing(rows,doc,heights,available) {
    if(doc.layout?.style==='uniform' || rows.length<5) return
    const bounds=rows.map(r=>{
      if(r.grids) return [Math.min(...r.grids.map(g=>g.top)),Math.max(...r.grids.map(g=>g.ys.at(-1)))]
      const items=[...(r.clip?[r.clip]:r.items),...(r.caption?.items||[])]
      return [Math.min(...items.map(i=>i.y-i.h/2)),Math.max(...items.map(i=>i.y+i.h/2))]
    })
    const span=bounds.at(-1)[1]-bounds[0][0]
    if(!(span>doc.h*.43) || !bounds.flat().every(Number.isFinite)) return
    const scale=Math.min(available/span,available/doc.h*1.25)
    const centers=bounds.map(([a,b])=>(a+b)/2)
    const spaces=rows.map((row,i)=>{
      if(row.space!=null) return row.space
      const next=rows[i+1]
      if(!next) {
        const tail=doc.h-bounds[i][1]
        return row.workSpace?96:row.type==='题干' && tail>doc.h*.16?Math.min(110,tail*scale*.65):0
      }
      if(row.grid || next.grid || row.type==='补充' || next.type==='补充' || next.y<=row.y)
        return row.workSpace?96:0
      if(row.type==='表格' && next.type==='表格' && !row.grids && !next.grids) return 0
      const extra=(centers[i+1]-centers[i])*scale-(heights[i]+heights[i+1])/2
      return clamp(extra,row.workSpace?36:0,available*.27)
    })
    const fixed=rows.reduce((n,r,j)=>n+heights[j]+(r.space||0),0)
    const flexible=spaces.reduce((n,s,j)=>n+(rows[j].space==null?s:0),0)
    // On packed sheets let the whole page shrink slightly before
    // sacrificing the last of the working space below calculations.
    const ratio=clamp((available-fixed)/(flexible||1),.25,1)
    return spaces.map((v,j)=>rows[j].space==null?v*ratio:v)
  }
  return {detect,label,guides,regionPlan,spacing,letterLists,letterPrefix,guideLetters}
})()
