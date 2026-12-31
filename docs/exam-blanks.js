'use strict'
// Track thin, nearly horizontal strokes at the foot of a printed text
// line. Search short windows so curvature does not break a long blank.
function answerRules(row,w,h,data,weak=false) {
  const em=mathMedian(row.items.map(i=>i.h))
  const length=Math.max(36,Math.round(em*1.52))
  const step=Math.max(4,Math.floor(length/7)),segments=[]
  // The contrast-normalized image can retain a faint rule as light grey.
  // Require sustained ink along its centre, not just a few dark crossings.
  const threshold=weak?240:221
  const dark=(x,y)=>y>=0 && y<h && data[(y*w+x)*4]<threshold
  const bottom=Math.min(h-1,Math.round(row.y+em*(weak ? .9 : .82)))
  for(let l=Math.max(1,Math.floor(row.left));l+length<w;l+=step) {
    let best=0,hit
    for(let y=Math.max(5,Math.floor(row.y+em*.19));y<=bottom;y++) {
      for(const delta of [-3,0,3]) {
        let count=0,solid=0,below=0,miss=0,depth=0
        for(let i=0;i<length;i++) {
          const v=y+Math.round(delta*i/length),x=l+i
          const center=dark(x,v)
          if(center || dark(x,v-1) || dark(x,v+1)) {
            count++
            if(center) {solid++;depth+=Math.min(80,255-data[(v*w+x)*4])}
            miss=0
          } else if(++miss>(weak?Math.max(4,length*.12):3)) break
          if(dark(x,v+4)) below++
        }
        if(count<length*(weak ? .86 : .93) || solid<length*.55 || depth<length*17 || below>length*.32) continue
        const score=count+solid-below
        if(score>best) {best=score;hit={l,r:l+length,y,end:y+delta}}
      }
    }
    if(!hit) continue
    const prev=segments.at(-1)
    if(prev && l<=prev.r+step && Math.abs(prev.end-hit.y)<7) {
      prev.r=hit.r
      prev.end=hit.end
    } else segments.push(hit)
  }
  const rules=segments.filter(s=>{
    // A glyph baseline is dense both on the apparent line and just
    // above it. Require a thin peak separated from the text above.
    const n=s.r-s.l
    const coverage=offset=>{
      let k=0
      for(let x=s.l;x<s.r;x++) if(dark(x,Math.round(s.y+(s.end-s.y)*(x-s.l)/n)+offset)) k++
      return k/n
    }
    const above=(coverage(-3)+coverage(-4)+coverage(-5))/3
    if(above>.39 || Math.max(...[-1,0,1,2].map(coverage))<(weak ? .75 : .8)) return false
    const xs=row.items.flatMap(i=>i.positions||[])
    const letters=xs.filter(x=>x>s.l && x<s.r)
    // Uniformly spaced underlined print is more likely emphasis. Only
    // remove text with a larger than normal gap around or inside the line.
    const pitch=mathMedian(xs.slice(1).map((x,j)=>x-xs[j]))
    if(letters.length && !xs.some((x,j)=>j && x>=s.l && xs[j-1]<=s.r &&
      x-xs[j-1]>pitch*1.37) && s.r-letters.at(-1)<pitch*1.25) return false
    return letters.length<=Math.max(1,Math.floor(n/(em*.59))) && s.l>row.left+em*.6
  })
  // Never let a weaker, longer candidate absorb two distinct blanks.
  if(!weak && !rules.length) return answerRules(row,w,h,data,true)
  return rules
}

// Use character positions from the OCR decoder. An answer can share an
// OCR box with both halves of the question or occupy a separate box.
function separateBlanks(rows,w,h,data,border=()=>false) {
  for(const [index,row] of rows.entries()) {
    if(row.type || row.conf<.78 || /^[=＝]|答[:：]/.test(row.text) || !/[一-龥]{2}/.test(row.text) || /^\s*[一二三四五六七八九十]+[、.．]/.test(row.text) || /姓名|学号|班级/.test(row.text) ||
      row.items.some(i=>i.underline || !i.positions || i.positions.length!==i.text.length)) continue
    // A nearby header or rule below a short option is not a trailing
    // answer field. Keep the aligned text cells separate in that case.
    const lines=answerRules(row,w,h,data).filter(s=>!border(s.l,s.r,(s.y+s.end)/2)).filter(s=>!row.letterList ||
      s.l<row.left+row.width-mathMedian(row.items.map(i=>i.h))*.4 || /[：:]$/.test(row.text))
    if(!lines.length) continue
    const text=row.items.map(i=>i.text).join('')
    const xs=row.items.flatMap(i=>i.positions)
    const parts=[]
    let cursor=0,left=row.left
    for(const line of lines) {
      const a=xs.findIndex((x,i)=>i>=cursor && x>=line.l)
      const start=a<0?xs.length:a
      const b=xs.findIndex((x,i)=>i>=start && x>line.r)
      const end=b<0?xs.length:b
      if(start<=cursor || !text.slice(cursor,start).trim()) continue
      const width=line.r-line.l,y=(line.y+line.end)/2
      const prev=rows[index-1]
      const floor=prev?Math.max(0,...prev.bounds.filter(i=>i.x+i.w/2>line.l && i.x-i.w/2<line.r)
        .map(i=>i.y+i.h*.45)):0
      const height=Math.min(y-(row.y-mathMedian(row.items.map(i=>i.h))*.78),h*.034,y-floor)
      if(height<10) continue
      const answer={isAnswer:true,...line,top:line.y,x:(line.l+line.r)/2,y:y-height/2,w:width,h:height,text:text.slice(start,end)}
      parts.push({text:text.slice(cursor,start),positions:xs.slice(cursor,start),x:(left+line.l)/2,y:row.y,w:line.l-left,
        h:height*.7,conf:row.conf,underline:width,ruleStart:line.l,answer})
      cursor=end
      left=line.r
    }
    if(!parts.length) continue
    if(cursor<text.length) {
      const width=Math.max(1,row.left+row.width-left)
      parts.push({text:text.slice(cursor),positions:xs.slice(cursor),x:left+width/2,w:width,y:row.y,h:parts[0].h,conf:row.conf})
    }
    row.items=parts
    row.type='题干'
  }
}
