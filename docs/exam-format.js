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
  // Fit the page's left, centre and right guides from repeated OCR edges.
  // Use local character heights for distances, so camera scale and crop
  // margins don't become part of a paragraph's indentation.
  function alignment(samples,w,height,left,right) {
    function cluster(values) {
      const groups=[]
      for(const x of values.sort((a,b)=>a-b)) {
        const last=groups.at(-1)
        if(!last || x-last[0]>height*.48) groups.push([x])
        else last.push(x)
      }
      return groups.filter(g=>g.length>1).map(median)
    }
    const starts=samples.map(left),ends=samples.map(right)
    const L=cluster(starts),R=cluster(ends)
    const first=Math.min(...starts),last=Math.max(...ends)
    const l=L.length && L[0]<w*.27 && L[0]-first<height*1.5?L[0]:Math.min(first,w*.18)
    const r=R.length && R.at(-1)>w*.73 && last-R.at(-1)<height*1.5?R.at(-1):Math.max(last,w*.82)
    function snap(x,guides) {
      return guides.find(v=>Math.abs(v-x)<height*.32)??x
    }
    return row=>{
      const x=snap(left(row),L),end=snap(right(row),R)
      const em=Math.max(height*.84,Math.min(height*1.16,row.ink.height))
      const gap=x-l,tail=r-end,span=r-l
      if(gap>span*.12 && (Math.abs(gap-tail)<Math.max(em*1.5,span*.05) || Math.abs(x+end-w)<em)) return {autoAlign:'center'}
      if(gap>span*.42 && tail<em*1.8) return {autoAlign:'right',autoRight:Math.max(0,Math.round(tail/em*2)/2)}
      return {autoAlign:'left',autoIndent:gap>em*.42?Math.min(8,Math.round(gap/em*2)/2):0}
    }
  }
  function apply(rows,doc) {
    if(doc.layout?.style==='uniform') return
    const text=rows.filter(r=>eligible(r) && r.ink)
    const body=text.filter(r=>r.type==='题干' && !r.items.some(i=>i.underline))
    const samples=body.length?body:text
    if(!samples.length) return
    const height=median(samples.map(r=>r.ink.height)),weight=median(samples.map(r=>r.ink.weight))
    const contrast=median(samples.map(r=>r.ink.contrast))
    const left=r=>Math.min(...(r.bounds||r.items).map(i=>i.x-i.w/2))
    const right=r=>Math.max(...(r.bounds||r.items).map(i=>i.x+i.w/2))
    const infer=alignment(samples,doc.w,height,left,right)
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
      if(row.type==='大题') {row.autoFace='sans';row.autoBold=true;row.autoSize=Math.max(13,base)}
      if(script.has(row)) {row.autoFace='kai';row.autoBold=false}
      if(ink.face && (ink.face!=='kai' || ink.straight<.36) && (ink.face!=='serif' || ink.contrast>1.035)) row.autoFace=ink.face
      if(row.type==='标题') {
        const em=Array.from(row.items.map(i=>i.text).join('')).reduce((n,c)=>n+(/[\x00-\xff]/.test(c)?.55:1),0)
        const scale=row.sourceScale || (doc.w>doc.h?756:511)/doc.w
        const fit=(right(row)-left(row))*scale/Math.max(em,1)
        row.autoSize=Math.max(row.autoSize,Math.min(30,Math.round(fit)))
        row.autoBold=true
        if(Math.abs(left(row)+right(row)-doc.w)<doc.w*.12) {row.autoAlign='center';continue}
      }
      if(row.pair || row.paragraph || row.align || row.items.some(i=>i.underline)) continue
      const guide=infer(row)
      const prefix=/^\s*(?:\d+[.．、）)]|[（(]\d+|[①-⑳]|第\d+题)/.test(row.items[0].text)
      if(prefix || row.letterList) continue
      if(guide.autoAlign!=='left' || heading || body.length>=3) Object.assign(row,guide)
    }
  }
  // Group body lines only. A new marker, column layout, caption or
  // deliberate paragraph break ends the vote, even on the same baseline.
  function unify(rows,doc) {
    if(doc.layout?.style==='uniform') return
    let group=[]
    function finish() {
      const sample=group.filter(r=>r.autoSize && r.ink)
      if(group.length<2 || !sample.length) return
      const sizes=sample.map(r=>r.autoSize).sort((a,b)=>a-b)
      // A handwritten stroke crossing the top of a line inflates its
      // bounding box. Prefer the lower median of the printed line sizes.
      const size=sizes[Math.floor((sizes.length-1)/2)]
      const votes=new Map()
      for(const r of sample) {
        const face=r.ink.face||r.autoFace
        const score=r.ink.face?2:1
        votes.set(face,(votes.get(face)||0)+score)
      }
      const face=[...votes].sort((a,b)=>b[1]-a[1])[0][0]
      const bold=sample.filter(r=>r.autoBold).length>sample.length/2
      for(const row of group) {
        row.autoSize=size
        row.autoFace=face
        row.autoBold=bold
      }
    }
    for(const r of rows) {
      const prev=group.at(-1)
      const body=r.type==='题干' && !r.grid && !r.pair && !r.columns && !r.clip &&
        !r.numbering?.letter && !r.letterList && !r.items.some(i=>i.phonetic)
      const start=r.numbering?.prefixes.some(p=>p.text) || r.paragraph==='plain'
      if(!body || start || prev && (r.y<=prev.y || prev.space>0 ||
        r.y-prev.y>Math.max(prev.items[0].h,r.items[0].h)*2.25)) {
        finish()
        group=[]
      }
      if(body) group.push(r)
    }
    finish()
  }

  // Save only exceptional spacing between digits, not the OCR coordinate
  // array. Never infer a gap in a decimal, date or time from punctuation.
  function digitGaps(item) {
    const {text,positions:p}=item
    if(p?.length!==text.length || !/[0-9０-９]/.test(text)) return
    const han=[],digits=[]
    for(let i=1;i<p.length;i++) {
      const pair=text.slice(i-1,i+1)
      if(/[一-龥]{2}/.test(pair)) han.push(p[i]-p[i-1])
      if(/[0-9０-９]{2}/.test(pair)) digits.push(p[i]-p[i-1])
    }
    const em=han.length>=3?median(han):item.h*.84
    if(!(em>0)) return
    const pitch=digits.length>=3?Math.max(em*.4,Math.min(em*.75,median(digits))):em*.55
    const gaps={}
    for(const m of text.matchAll(/([0-9０-９])( *)(?=[0-9０-９])/g)) {
      const i=m.index+m[0].length,d=p[i]-p[m.index]
      if(!m[2] && d>Math.max(em*1.16,pitch*2.1)) gaps[i]=Math.min(8,Math.round((d-pitch)/(em*.32)))
      else if(m[2]===' ' && d>0 && d<pitch*1.22) gaps[i]=0
    }
    if(Object.keys(gaps).length) item.digitGaps={text,gaps}
  }

  // Map each original character to its displayed offset, so changing
  // spacing never changes the indices used by the editor or proofreading.
  function numbers(text,item,offset,mode) {
    if(mode==='source' || !/[0-9０-９]/.test(text)) return
    const digit=c=>/[0-9０-９]/.test(c)
    const han=c=>/[一-龥]/.test(c)
    const gaps=item.digitGaps?.text===item.text?item.digitGaps.gaps:{}
    const math=new Set(),units=new Set()
    for(const m of text.matchAll(/[0-9０-９](?= *(?:mm|cm|dm|km|m|kg|mg|g|ml|mL|L|km\/h|m\/s)(?![a-zA-Z]))/g)) {
      units.add(m.index+1)
    }
    for(const m of text.matchAll(/[0-9０-９)）]\s*([+＋×÷−＝=]|[-－](?!\d{1,2}[-－]\d))(?=\s*[0-9０-９（(])/g)) {
      if(/[-－]/.test(m[1]) && !/[+×÷=＝]/.test(text) && /\d{2,4}[-－]\d{1,2}[-－]\d{1,2}/.test(text)) continue
      math.add(m.index+m[0].length-1)
    }
    let out=''
    const starts=[]
    for(let i=0;i<text.length;i++) {
      const c=text[i],prev=text[i-1]
      const single=prev===' ' && mode==='wide'
      const j=i-(single?2:1),left=text[j]
      if(j>=0 && !/\s/.test(c+left)) {
        if(gaps[offset+i]>0) out+=' '.repeat(gaps[offset+i])
        else if(math.has(i) || math.has(j) || units.has(j+1) ||
          han(left) && digit(c) || digit(left) && han(c)) out+=mode==='wide' && !single?'  ':' '
      }
      starts.push(out.length)
      if(c===' ' && gaps[offset+i+1]===0) continue
      out+=c
    }
    starts.push(out.length)
    if(out!==text) return {out,starts}
  }
  return {measure,apply,unify,digitGaps,numbers}
})()
