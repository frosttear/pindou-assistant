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
    if(row.detectedMarker && !row.manualMarker) {
      const m=examNumbers.resolved(row)
      if(m.style.startsWith('letter') && !m.raw) {
        return {n:64+m.n,letter:String.fromCharCode(64+m.n),text:examNumbers.format(m.style,m.n),offset:m.offset}
      }
    }
    const circle=text.match(/^\s*([Ⓐ-ⓩ])\s*(?=\S)/u)
    if(circle) {
      const letter=circle[1].normalize('NFKC')
      return {n:letter.toUpperCase().charCodeAt(0),letter,text:circle[1],offset:circle[0].length}
    }
    const m=text.match(/^\s*(?:[（(【［\[]\s*([A-Za-zＡ-Ｚａ-ｚ])\s*[）)】］\]]|([A-Za-zＡ-Ｚａ-ｚ])\s*[.．、:：)）])\s*(?=\S)/u)
    if(!m) return
    const n=(m[1]||m[2]).normalize('NFKC').toUpperCase().charCodeAt(0)
    return {n,letter:m[1]||m[2],text:m[0].trim(),offset:m[0].length}
  }
  // The handwritten letter often prevents OCR from seeing either arc.
  // Pair a prompt with the adjacent list, including older saved worksheets.
  function answerSuffix(text) {
    return text.match(/[（(]\s*[A-HＡ-Ｈa-hａ-ｈ✓√]?\s*[）)]\s*([。．.!！?？]?)\s*$/u)
  }
  function choiceAnswers(rows) {
    const visible=rows.filter(r=>r.keep!==false)
    const starts=new Set(letterLists(visible).filter(list=>
      list[0].prefix?.n===65 && list.some(i=>i.prefix?.n===66)).map(list=>list[0].row))
    const prompts=new Map()
    for(let i=1;i<visible.length;i++) {
      const first=visible[i]
      if(!starts.has(first) && first.type!=='选项') continue
      const row=visible[i-1]
      if(!['题干','大题','补充'].includes(row.type) || row.columns || row.clip ||
        letterPrefix(row) || row.items.some(it=>it.underline || it.phonetic)) continue
      const height=Math.max(...row.items.map(it=>it.h||0),first.items[0]?.h||0)
      if(first.y-row.y>height*3 || first.y<=row.y) continue
      const text=row.items.map(i=>i.text).join('').trimEnd()
      const tail=answerSuffix(text)
      const prompt=tail?text.slice(0,tail.index):text
      // Do not create a second answer field for an inline gap.
      if(!tail && /[（(]\s*[）)]/.test(prompt)) continue
      const likely=!!tail || /(?:一[项组句种个](?:是|为|[?？：:]|$)|哪[项组句种个]|选出|应选|正确的是|错误的是|选择题)/.test(prompt)
      prompts.set(row,{enabled:row.choiceSlot??likely})
    }
    return prompts
  }
  function letterLists(rows) {
    const eligible=r=>r && !r.manualMarker && (!r.type || r.type==='题干' || r.type==='补充') &&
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
          if(marker.n!==last+1 || Math.abs(delta)>height*(row.detectedMarker || next.detectedMarker?2.5:.85)) break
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
  // Measure a local grid from neighbouring rows. Unequal word lengths
  // reveal whether the source aligned leading edges or centred each item.
  function guideUnits(rows,doc,width,X) {
    const eligible=r=>r && r.columns>1 && r.slots && !r.grid && !r.pair && !r.clip && !r.grids &&
      !r.align && !r.choiceBoxes && r.type!=='表格' && r.type!=='示意图' &&
      r.items.every(b=>!b.manual && !b.estimated && b.w>0 && b.h>0 && Number.isFinite(b.x))
    for(let i=0;i<rows.length;i++) {
      const first=rows[i]
      if(!eligible(first)) continue
      const n=first.columns,pitch=doc.w/n
      const cols=Array.from({length:n},()=>[])
      const group=[]
      for(let j=i;j<rows.length;j++) {
        const r=rows[j]
        if(!eligible(r) || r.columns!==n || r.type!==first.type || !!r.answers!==!!first.answers ||
          (j>i && (r.y<=rows[j-1].y || r.y-rows[j-1].y>doc.h*.09))) break
        if(r.items.some((b,k)=>{
          const prev=cols[r.slots[k]][0]
          return prev && Math.min(Math.abs(prev.x-b.x),Math.abs(left(prev)-left(b)))>pitch*.22
        })) break
        r.items.forEach((b,k)=>cols[r.slots[k]].push(b))
        group.push(r)
      }
      i+=group.length-1
      if(cols.some(c=>!c.length)) continue
      function fit(edge) {
        const anchors=cols.map(c=>median(c.map(edge)))
        const deviations=cols.flatMap((c,k)=>c.map(b=>Math.abs(edge(b)-anchors[k])))
        return {anchors,error:deviations.reduce((a,b)=>a+b,0)/deviations.length}
      }
      const start=fit(left),middle=fit(b=>b.x)
      const centered=!!first.answers || (first.type!=='填空' && middle.error+pitch*.012<start.error)
      const xs=(centered?middle:start).anchors.map(X)
      const gaps=xs.slice(1).map((x,k)=>x-xs[k])
      if(gaps.some(d=>d<width/n*.48)) continue
      // Average small scan jitter, retaining deliberately uneven gutters.
      const step=(xs.at(-1)-xs[0])/(n-1)
      if(xs.every((x,k)=>Math.abs(x-xs[0]-step*k)<step*.045))
        xs.forEach((_,k)=>xs[k]=xs[0]+k*step)
      const cells=xs.map((x,k)=>{
        if(!centered) return [x,(xs[k+1]??width)-x]
        const span=Math.min(k?x-xs[k-1]:2*x,k<n-1?xs[k+1]-x:2*(width-x))
        return [x-span/2,span]
      })
      if(cells.some(([,span])=>span<Math.max(24,width/n*.42))) continue
      // A short final line may have lost an interior column. Inherit
      // positions only if every remaining box matches a distinct anchor.
      const tail=rows[i+1]
      if(eligible(tail) && tail.type===first.type && tail.columns<n && tail.items.length>=2 &&
        !!tail.answers===!!first.answers && tail.y>rows[i].y && tail.y-rows[i].y<doc.h*.09) {
        const anchors=centered?middle.anchors:start.anchors
        const slots=tail.items.map(b=>anchors.findIndex(x=>Math.abs(x-(centered?b.x:left(b)))<pitch*.12))
        if(slots.every((slot,k)=>slot>=0 && (!k || slot>slots[k-1]))) {
          tail.unitSlots=slots
          group.push(tail)
          i++
        }
      }
      for(const r of group) {
        r.unitCells=cells
        r.unitCentered=centered
      }
    }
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
    guideUnits(rows,doc,width,X)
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
  // Compare first ink edges, not absolute photo coordinates. A shared
  // character pitch keeps a camera border from becoming a paragraph indent.
  function regionIndents(rows,doc) {
    if(!usesRegionIndent(doc.layout)) return
    const samples=[]
    for(const row of rows) {
      if(!['题干','大题','单元'].includes(row.type) || row.grid || row.columns ||
        row.clip || row.pair || row.grids || row.figure || row.align && row.align!=='left') continue
      const first=row.items[0]
      if(!first || first.manual || first.estimated || !first.w || !(first.h>0) ||
        !Number.isFinite(left(first)) || left(first)>doc.w*.45) continue
      samples.push({row,x:left(first),height:row.ink?.height||first.h})
    }
    if(samples.length<2) return
    const pitch=median(samples.map(s=>s.height))
    const bands=[]
    for(const sample of samples.sort((a,b)=>a.x-b.x)) {
      const last=bands.at(-1)
      if(last && sample.x-last[0].x<pitch*.42) last.push(sample)
      else bands.push([sample])
    }
    const origin=median(bands[0].map(s=>s.x))
    for(const band of bands) {
      const distance=median(band.map(s=>s.x))-origin
      if(distance>pitch*8) continue
      const indent=Math.round(distance/pitch*2)/2
      for(const {row} of band) {
        if(row.indent!=null || row.autoAlign==='center' || row.autoAlign==='right') continue
        row.regionIndent=indent
      }
    }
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
  return {detect,label,guides,regionIndents,spacing,choiceAnswers,answerSuffix,letterLists,letterPrefix,guideLetters}
})()
