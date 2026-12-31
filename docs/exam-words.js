'use strict'
// Preserve punctuation supplied by OCR, including detached bracket boxes.
// Do not infer missing punctuation from the other headings on the page.
function wordHeading(line,lines) {
  const match=line.text.match(/^\s*([【［\[（(]?)\s*unit\s*(\d+)(?:\s*([】］\]）)]))?/i)
  if(!match) return
  let [,open,number,close='']=match
  let left=line.x-line.w/2,right=line.x+line.w/2
  const tail=line.text.slice(match[0].length).trim()
  for(const part of lines) {
    if(part===line || Math.abs(part.y-line.y)>line.h*.4 || part.w>line.h) continue
    const glyph=part.text.trim(),l=part.x-part.w/2,r=part.x+part.w/2
    if(!open && /^[【［\[（(]$/.test(glyph) && Math.abs(r-left)<line.h*.45 && l<left) {
      open=glyph
      left=l
    }
    if(!close && !tail && /^[】］\]）)]$/.test(glyph) && Math.abs(l-right)<line.h*.45 && r>right) {
      close=glyph
      right=r
    }
  }
  // Cap only boxes that also contain trailing answer text.
  if(tail) right=Math.min(right,left+line.h*(2.5+number.length*.5+open.length*.5+close.length*.5))
  return {...line,text:open+'Unit '+number+close,x:(left+right)/2,w:right-left}
}

// Unit headings and aligned Chinese prompts distinguish vocabulary
// sheets from prose and ruled arithmetic tables. Work in normalized OCR pixels.
function wordGrid(lines,w,h,ctx) {
  const units=lines.filter(l=>l.x<w*.3).map(l=>wordHeading(l,lines)).filter(Boolean)
  if(!units.length || !lines.some(l=>/单词|词汇|默写/.test(l.text) && l.y<units[0].y)) return
  const pixels=ctx.getImageData(0,0,w,h).data
  const dark=(x,y,t=178)=>pixels[(y*w+x)*4]<t
  const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]
  const left=l=>Math.round(l.x-l.w/2)
  const groups=[]
  for(const [index,unit] of units.entries()) {
    const end=units[index+1]?.y || h
    const body=lines.filter(l=>l.y>unit.y+12 && l.y<end-15 && /[一-龥]/.test(l.text))
    if(body.length<2) continue
    // Each printed column starts at almost the same x on successive lines.
    // Cluster by glyph scale, so margins and gaps need not be uniform.
    const scale=Math.max(12,Math.min(w*.07,median(body.map(l=>l.h))))
    const clusters=[]
    for(const line of body.slice().sort((a,b)=>left(a)-left(b))) {
      const last=clusters.at(-1)
      if(!last || left(line)-last[0].x>scale*1.45) clusters.push([])
      clusters.at(-1).push({x:Math.max(0,left(line)),y:line.y})
    }
    const aligned=clusters.filter(c=>c.length>=2 &&
      Math.min(...c.map(p=>p.y))<unit.y+scale*2.6 &&
      Math.max(...c.map(p=>p.y))-Math.min(...c.map(p=>p.y))>scale*.52)
    if(!aligned.length) continue
    const intervals=aligned.map(c=>{
      const ys=c.map(p=>p.y).sort((a,b)=>a-b)
      return median(ys.slice(1).map((y,i)=>y-ys[i]).filter(d=>d>scale*.56 && d<scale*1.65))
    })
    const pitch=intervals[0] || median(intervals.filter(Boolean)) || scale
    const candidates=clusters.filter(c=>aligned.includes(c) ||
      (c.length===1 && c[0].y<unit.y+pitch*1.65))
    const cols=candidates.map(c=>median(c.map(p=>p.x)))
    // A short column with only one detected prompt is ambiguous. Avoid
    // blanking unaccounted printed regions by falling back to general OCR.
    if(body.some(l=>l.y<unit.y+pitch*1.65 && cols.every(x=>Math.abs(left(l)-x)>pitch*1.6))) continue
    const widths=cols.slice(1).map((x,i)=>x-cols[i])
    if(widths.some(width=>width<pitch*2.4)) continue
    const lastWidth=median(widths.slice()) || w-cols[0]-Math.min(cols[0],w*.08)
    const prompts=[]
    for(const [col,x] of cols.entries()) {
      const right=cols[col+1] || Math.min(w-1,x+lastWidth)
      const spans=[]
      for(let y=Math.round(unit.y+pitch*.18);y<Math.min(h,end-pitch*.42);y++) {
        let count=0
        for(let j=x;j<x+pitch*.82;j++) if(dark(j,y)) count++
        if(count<2) continue
        if(!spans.length || spans.at(-1).b<y-3) spans.push({a:y})
        spans.at(-1).b=y
      }
      const top=spans.find(s=>s.b-s.a>pitch*.37 && s.a>=unit.y+pitch*.18 && s.a<unit.y+pitch*1.6)
      if(!top) continue
      const anchors=candidates[col].slice().sort((a,b)=>a.y-b.y)
      let expected=Math.round(top.a+Math.min(top.b-top.a,pitch*.66)/2)
      for(let row=0;expected<Math.min(end-pitch*.45,h-1);row++) {
        // Interpolate a missing detection between known rows in this
        // column before looking for a baseline. This avoids cumulative
        // drift from long check marks crossing the prompt.
        const next=anchors.findIndex(p=>p.y>=expected)
        const above=anchors[next-1],below=anchors[next]
        let between=false
        if(above && below && Math.min(expected-above.y,below.y-expected)>pitch*.5) {
          const steps=Math.round((below.y-above.y)/pitch)
          const index=Math.round((expected-above.y)/pitch)
          const predicted=Math.round(above.y+(below.y-above.y)*index/steps)
          if(index>0 && index<steps && Math.abs(predicted-expected)<pitch*.32) {
            expected=predicted
            between=true
          }
        }
        const span=spans.find(s=>s.a<=expected+pitch*.19 && s.b>=expected-pitch*.19 && s.b-s.a>pitch*.35)
        const y=span && !between && span.b-span.a<pitch*.87?Math.round((span.a+span.b)/2):expected
        const near=body.find(l=>Math.abs(l.y-y)<pitch*.48 && Math.abs(left(l)-x)<pitch*1.25)
        // Trace the long baseline under the handwritten response, allowing
        // small breaks and camera tilt. Keep its left edge for the OCR crop.
        let best=0,edge
        for(let j=y+Math.round(pitch*.14);j<=y+pitch*.55;j++) {
          let from=-1,last=-1
          for(let i=x+Math.round(pitch*.55);i<right-5;i++) {
            if(dark(i,j,198)||dark(i,j-1,198)||dark(i,j+1,198)) {
              if(i-last>2) from=i
              last=i
              if(i-from>best) {best=i-from;edge=from}
            }
          }
        }
        if(best<pitch*1.3) {
          // A tick or a partially erased reading can interrupt a column.
          // Bridge only a visible glyph span bracketed by aligned prompts.
          if(best<pitch*.85 && (!span || (!near && row>0 && !between))) break
          if(best<pitch*.85) edge=x+Math.round((near?.text.match(/^[一-龥；：，、（）]+/)?.[0].length||2)*pitch*.78)
        }
        if(!span && !near && best<pitch*1.7) break
        let endInk=edge
        for(let i=edge-5;i<Math.min(right-10,edge+pitch*.44);i++) {
          let n=0
          for(let j=y-Math.round(pitch*.31);j<y+pitch*.18;j++) if(dark(i,j,110)) n++
          if(n>=3 && i-endInk<6) endInk=i
        }
        // Allow for skew between the two surviving left edges.
        const start=between?Math.max(x-pitch*.45,Math.min(above.x,below.x,x)):x
        const l=Math.max(0,Math.round(start)-6),r=Math.min(right-10,endInk+4)
        prompts.push({col,row,between,x:(l+r)/2,y,w:r-l,h:Math.round(pitch*.86),slope:0,end:right-16,ruled:best>=pitch*1.3,
          ruleRatio:best>=pitch*1.3?best/(right-x):undefined})
        expected=Math.round(y+pitch)
      }
    }
    // Require a visible rule before accepting an isolated column start.
    const supported=candidates.every((c,i)=>prompts.some(p=>p.col===i && (c.length>1 || p.ruled)))
    const ruled=prompts.filter(p=>p.ruled).length
    if(supported && ruled>=Math.min(5,cols.length+1)) {
      groups.push({unit,prompts,columns:cols.length})
    }
  }
  if(groups.length===units.length) return groups
}
async function wordLayout(groups,lines,w,h,read,progress,originalPrompt) {
  const rows=[]
  const header=lines.filter(l=>l.y<groups[0].unit.y)
  const title=header.find(l=>/单词|词汇|默写/.test(l.text))
  rows.push({type:'标题',keep:true,y:title.y,items:[title]})
  const fields=header.filter(l=>examHeaderFields(l.text).length)
  if(fields.length) {
    const y=fields[0].y
    const labels=examHeaderFields(fields.slice().sort((a,b)=>a.x-b.x).map(f=>f.text).join(''))
    let k=0
    const items=fields.sort((a,b)=>a.x-b.x).flatMap(f=>{
      const size=examHeaderFields(f.text).length
      return Array.from({length:size},(_,j)=>({...f,x:f.x+((j+.5)/size-.5)*f.w,w:f.w/size,
        text:labels[k++],alternative:null,before:null}))
    })
    rows.push({type:'信息栏',keep:true,y,items})
  }
  for(const {unit,prompts,columns} of groups) {
    const text=unit.text
    progress('分栏识别 '+text+' 的中文提示…')
    rows.push({type:'单元',keep:true,y:unit.y,items:[{...unit,alternative:null}]})
    const items=[]
    for(const p of prompts) {
      const first=await read(p,false)
      const clean=s=>s.replace(/^[^一-龥（(…\.]+/,'').split(/[a-zA-Z]/)[0].replace(/[^一-龥；：:，、（）()…\.。！？]/g,'').replace(/[，、；。]+$/,'')
      let label=clean(first.text),conf=first.conf
      if(!label || conf<.92) {
        const second=await read(p,true)
        if(clean(second.text) && (!label || second.conf>conf)) {label=clean(second.text);conf=second.conf}
      }
      // A tick at the left border often joins the first glyph. Retry a
      // tighter crop when the reading is weak or misses a final thin stroke.
      if(conf<.9 || label.length*p.h*.8<p.w*.68) {
        const dx=Math.min(15,Math.round(p.h*.5))
        const narrow={...p,x:p.x+dx/2,w:p.w-dx,h:p.h+2}
        for(const dy of [-3,3]) {
          const other=await read({...narrow,y:p.y+dy},false)
          const next=clean(other.text)
          if(!next) continue
          if(other.conf>conf || (next===label+'一' && other.conf>.72 && p.w>p.h*(label.length+.7))) {
            label=next
            conf=other.conf
          }
        }
      }
      // Only retry the printed side of a recovered blank. Never read
      // the answer area back into a prompt after erasure.
      if(originalPrompt && p.between && (conf<.9 || label.length*p.h<p.w*.6)) {
        const source=await originalPrompt(p)
        const next=clean(source.text)
        if(next && source.conf>.8 && (source.conf>conf || next.length>label.length)) {
          label=next
          conf=source.conf
        }
      }
      items.push({...p,text:label||'？',conf})
    }
    for(let i=0;i<=Math.max(...items.map(p=>p.row));i++) {
      const line=items.filter(p=>p.row===i)
      rows.push({type:'填空',columns,keep:true,y:line[0].y,items:line})
    }
  }
  return {w,h,rows,graphics:[],vocabulary:true}
}
