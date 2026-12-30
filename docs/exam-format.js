'use strict'
// Estimate typography from the printed ink inside each OCR box. Exclude
// long runs (rules) and trim the sparse outer rows of a tilted detection.
const examFormat=(()=>{
  const median=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]
  const eligible=r=>['标题','大题','题干','单元'].includes(r.type) && !r.grid && !r.columns
  function measure(doc,data) {
    const {w,h}=doc
    for(const row of doc.rows) {
      if(!eligible(row)) continue
      let straight=0,total=0
      const heights=[],length=[0,0],count=[0,0]
      for(const box of row.bounds||row.items) {
        if(box.h<10 || box.w<box.h*1.4) continue
        const l=Math.max(0,Math.round(box.x-box.w/2)),t=Math.max(0,Math.round(box.y-box.h/2))
        const r=Math.min(w,Math.round(box.x+box.w/2)),b=Math.min(h,Math.round(box.y+box.h/2))
        if(r<=l || b<=t) continue
        const columns=new Uint16Array(r-l),cap=Math.max(3,box.h*.18)
        const add=(axis,n)=>{total+=n;if(n>box.h*.25) straight+=n;if(n && n<=cap) {length[axis]+=n;count[axis]++}}
        let top=b,bottom=t
        for(let y=t;y<b;y++) {
          let run=0,ink=0
          for(let x=l;x<r;x++) {
            if(data[(y*w+x)*4]<145) {run++;columns[x-l]++;ink++}
            else {add(0,run);run=0;add(1,columns[x-l]);columns[x-l]=0}
          }
          add(0,run)
          if(ink>(r-l)*.065) {top=Math.min(top,y);bottom=y}
        }
        for(const run of columns) add(1,run)
        if(bottom-top>box.h*.38) heights.push(bottom-top+1)
      }
      if(!heights.length || Math.min(...count)<24) continue
      const height=median(heights),vertical=length[0]/count[0],horizontal=length[1]/count[1]
      row.ink={height,straight:straight/total,contrast:vertical/horizontal,weight:(vertical+horizontal)/(2*height)}
    }
    doc.formatMeasured=true
  }
  function apply(rows,doc) {
    if(doc.layout?.style==='uniform') return
    const text=rows.filter(r=>eligible(r) && r.ink)
    const body=text.filter(r=>r.type==='题干' && !r.items.some(i=>i.underline))
    const samples=body.length?body:text
    if(!samples.length) return
    const height=median(samples.map(r=>r.ink.height)),weight=median(samples.map(r=>r.ink.weight))
    const contrast=median(samples.map(r=>r.ink.contrast))
    const pronunciation=rows.some(r=>r.items.some(i=>i.phonetic))
    const left=r=>Math.min(...(r.bounds||r.items).map(i=>i.x-i.w/2))
    const right=r=>Math.max(...(r.bounds||r.items).map(i=>i.x+i.w/2))
    const l=Math.min(doc.w*.18,...samples.map(left)),r=Math.max(doc.w*.82,...samples.map(right))
    // Thin and curved strokes rarely form long, straight runs. Require
    // neighbours with similar strokes before switching a passage to Kai.
    const script=new Set()
    for(let i=1;i<body.length;i++) {
      const a=body[i-1],b=body[i]
      if(a.ink.straight<.26 && b.ink.straight<.26 && b.y-a.y<height*3 &&
        a.items[0].text.length>=6 && b.items[0].text.length>=6) {
        script.add(a);script.add(b)
      }
    }
    for(const row of text) {
      const ink=row.ink,heading=row.type!=='题干'
      const base=row.bodySize||11.8
      const ratio=ink.height/height
      const size=base*(Math.abs(1-ratio)<.15?1:Math.sqrt(ratio))
      row.autoSize=row.type==='标题'?Math.min(24,Math.max(16,Math.round(size))):
        Math.min(heading?19:16,Math.max(10,Math.round(size*2)/2))
      row.autoBold=ink.weight>weight*1.22 || heading && ink.weight>=weight*.94
      row.autoFace=(ink.contrast>1.22 || contrast>1.18 && ink.contrast>1.01)?'serif':'sans'
      if(pronunciation && !heading && contrast>1.06 && ink.contrast>1.02 && ink.straight>.28) row.autoFace='serif'
      if(row.type==='大题') {row.autoFace='sans';row.autoBold=true;row.autoSize=Math.max(13,base)}
      if(script.has(row)) {row.autoFace='kai';row.autoBold=false}
      if(row.type==='标题') {
        const em=Array.from(row.items.map(i=>i.text).join('')).reduce((n,c)=>n+(/[\x00-\xff]/.test(c)?.55:1),0)
        const scale=row.sourceScale || (doc.w>doc.h?756:511)/doc.w
        const fit=(right(row)-left(row))*scale/Math.max(em,1)
        row.autoSize=Math.max(row.autoSize,Math.min(30,Math.round(fit)))
        row.autoBold=true
        if(Math.abs(left(row)+right(row)-doc.w)<doc.w*.12) {row.autoAlign='center';continue}
      }
      if(row.pair || row.paragraph || row.align || row.items.some(i=>i.underline)) continue
      const x=left(row),end=right(row),gap=x-l
      const prefix=/^\s*(?:\d+[.．、）)]|[（(]\d+|[①-⑳]|第\d+题)/.test(row.items[0].text)
      if(prefix) continue
      if(gap>(r-l)*.12 && Math.abs(x+end-l-r)<Math.max(height*2,doc.w*.065)) row.autoAlign='center'
      else if(gap>(r-l)*.42 && end>r-height*1.8) row.autoAlign='right'
      else if(row.type==='标题' || heading || body.length>=3) {
        row.autoAlign='left'
        const em=gap/height
        row.autoIndent=em>.65 && em<=5?Math.round(em):0
      }
    }
  }
  return {measure,apply}
})()
