// Frozen from docs/exam-tables.js at a9b32e7 (v67), with stage counters.
// For local comparisons only. Production OCR uses the current shared code.
'use strict'
// Look for closed grids independently of text detection. A blank answer
// cell has no OCR box, and neighbouring grids can share a baseline.
function ruledGrids(ctx,w,h) {
  const pixels=ctx.getImageData(0,0,w,h).data
  const ink=(x,y)=>pixels[4*(y*w+x)]<211
  const bands=[]
  for(let y=1;y<h-1;y++) {
    let left=-1,right=-1
    for(let x=0;x<w;x++) {
      if(ink(x,y)||ink(x,y-1)||ink(x,y+1)) {
        if(left<0) left=x
        right=x
      }
      if(left<0 || x-right<=3 && x<w-1) continue
      if(right-left>w*.12) {
        let band=bands.find(g=>Math.abs(g.left-left)<8 && Math.abs(g.right-right)<8 && y-g.last<h*.12)
        if(!band) {
          band={left,right,ys:[],last:-10}
          bands.push(band)
        }
        if(y-band.last>4) {band.ys.push(y);band.start=y}
        band.last=y
        band.ys[band.ys.length-1]=Math.round((band.start+y)/2)
      }
      left=-1
    }
  }
  const grids=[]
  for(const {left,right,ys} of bands) {
    if(ys.length<3 || ys.some((v,i)=>i && v-ys[i-1]<12)) continue
    const t=ys[0],b=ys.at(-1),xs=[]
    let end=-10,start
    for(let x=Math.max(1,left-5);x<=Math.min(w-2,right+5);x++) {
      let count=0
      for(let y=t;y<=b;y++) if(ink(x,y)||ink(x-1,y)||ink(x+1,y)) count++
      if(count<(b-t+1)*.72) continue
      if(x-end>3) {xs.push(x);start=x}
      xs[xs.length-1]=Math.round((x+start)/2)
      end=x
    }
    if(xs.length<3 || Math.abs(xs[0]-left)>8 || Math.abs(xs.at(-1)-right)>8 ||
      xs.some((v,i)=>i && v-xs[i-1]<12)) continue
    grids.push({xs,ys})
  }
  return recoverGrids(grids,pixels,w,h)
}

// A photo can have sloping rules and dividers that stop at a merged cell.
// Sweep parallel lines through sparse ink samples. Rank by length and
// continuity, and keep one centreline for each thick or doubled stroke.
function gridStrokes(length,across,ink,minLength,tilt) {
  const samples=[]
  for(let i=0;i<length;i+=2) {
    const hits=[]
    let prev=false,on=ink(i,0)
    for(let j=0;j<across;j++) {
      const next=ink(i,j+1)
      if(on || prev || next) hits.push(j)
      prev=on
      on=next
    }
    samples.push(hits)
  }
  const candidates=[]
  const pad=Math.ceil(length*tilt/2)+2,n=across+2*pad
  const first=new Int32Array(n),last=new Int32Array(n),count=new Int32Array(n)
  const steps=Math.max(1,Math.ceil(length*tilt/4))
  for(let k=-steps;k<=steps;k++) {
    const slope=k*tilt/steps
    count.fill(0)
    function emit(j) {
      const span=last[j]-first[j]+2
      if(span<minLength || count[j]*2<span*.83) return
      const mid=j-pad
      candidates.push({start:first[j],end:last[j],mid,slope,
        score:count[j]*4-span,at:i=>mid+slope*(i-length/2)})
    }
    for(let s=0;s<samples.length;s++) {
      const i=s*2,shift=pad-Math.round(slope*(i-length/2))
      for(const hit of samples[s]) {
        const j=hit+shift
        if(count[j] && i-last[j]>6) {
          emit(j)
          count[j]=0
        }
        if(!count[j]) first[j]=i
        count[j]++
        last[j]=i
      }
    }
    for(let j=0;j<n;j++) if(count[j]) emit(j)
  }
  const lines=[]
  for(const c of candidates.sort((a,b)=>b.score-a.score || Math.abs(a.slope)-Math.abs(b.slope))) {
    const duplicate=lines.some(l=>{
      const a=Math.max(l.start,c.start),b=Math.min(l.end,c.end)
      return b>a && Math.abs(l.at((a+b)/2)-c.at((a+b)/2))<7
    })
    if(duplicate) continue
    // Reject dense rows of glyphs that mimic a line only with dilation.
    let thin=0
    for(let i=c.start;i<=c.end;i+=2) {
      const j=Math.round(c.at(i))
      if((!ink(i,j-4) && !ink(i,j+4) || !ink(i,j-6) && !ink(i,j+6)) && (ink(i,j) || ink(i,j+1) || ink(i,j-1))) thin++
    }
    if(thin*2>(c.end-c.start)*.62) lines.push(c)
  }
  return lines
}

function recoverGrids(grids,pixels,w,h) {
  const ink=(x,y)=>x>=0 && x<w && y>=0 && y<h && pixels[4*(y*w+x)]<221
  const rules=gridStrokes(w,h,ink,Math.max(42,w*.1),.08)
  trace.rules=rules.length
  const frames=[]
  for(const top of rules) for(const bottom of rules) {
    const l=Math.round((top.start+bottom.start)/2),r=Math.round((top.end+bottom.end)/2)
    const mid=(l+r)/2,t=Math.round(top.at(mid)),b=Math.round(bottom.at(mid))
    if(b-t<26 || b-t>h*.55 || r-l<w*.13 || Math.abs(top.slope-bottom.slope)>.035 ||
      Math.max(Math.abs(top.start-bottom.start),Math.abs(top.end-bottom.end))>9+(b-t)*.12) continue
    const inner=rules.filter(v=>v.at(mid)>t+11 && v.at(mid)<b-11 &&
      Math.abs(v.slope-top.slope)<.04 && Math.min(v.end,r)-Math.max(v.start,l)>(r-l)*.2)
    if(inner.length) frames.push({l,r,t,b,top,bottom,inner})
  }
  trace.frames=frames.length
  const overlap=({l,r,t,b},g)=>Math.min(r,g.xs.at(-1))-Math.max(l,g.xs[0])>8 &&
    Math.min(b,g.ys.at(-1))-Math.max(t,g.ys[0])>8
  for(const frame of frames.sort((a,b)=>(b.b-b.t)-(a.b-a.t))) {
    const {l,r,t,b,top,bottom,inner}=frame
    const partial=grids.filter(g=>overlap(frame,g))
    const mid=(l+r)/2
    if(partial.some(g=>t>=g.ys[0]-8 && b<=g.ys.at(-1)+8 &&
      inner.every(line=>g.ys.some(y=>Math.abs(line.at(mid)-y)<8)))) continue
    // Search for full-height column edges in coordinates relative to the
    // tilted upper and lower rules. An isolated box or tick is insufficient.
    // Reject aligned text baselines before the more expensive vertical sweep.
    const side=(x,z)=>{
      let hits=0
      for(let i=0;i<20;i++) {
        const u=Math.round(x+(z-x)*(i+.5)/20)
        const v=Math.round(top.at(u)+(bottom.at(u)-top.at(u))*(i+.5)/20)
        for(let j=u-5;j<=u+5;j++) if(ink(j,v)) {hits++;break}
      }
      return hits>=17
    }
    if(!side(top.start,bottom.start) || !side(top.end,bottom.end)) continue
    trace.sides++
    const start=Math.max(0,l-8),end=Math.min(w,r+9)
    const cols=gridStrokes(b-t+1,end-start,(i,j)=>{
      const x=start+j
      return ink(x,Math.round(top.at(x)+(bottom.at(x)-top.at(x))*i/(b-t)))
    },(b-t)*.9,.12).filter(c=>c.start<6 && c.end>b-t-6)
    const xs=cols.map(c=>start+c.mid).sort((a,b)=>a-b)
    if(xs.length<3 || Math.abs(xs[0]-l)>8 || Math.abs(xs.at(-1)-r)>8 ||
       xs.some((x,i)=>i && x-xs[i-1]<12)) continue
    trace.columns++
    const ys=[t],cuts=[]
    for(const line of inner.sort((a,b)=>a.at(mid)-b.at(mid))) {
      const y=Math.round(line.at(mid))
      if(y-ys.at(-1)<12) continue
      const cut=xs.slice(1).map((x,j)=>{
        let hits=0
        for(let u=xs[j]+3;u<x-2;u++) {
          const v=Math.round(y+(u-mid)*(top.slope+bottom.slope)/2)
          for(let k=v-3;k<=v+3;k++) if(pixels[4*(k*w+u)]<235) {hits++;break}
        }
        return hits>(x-xs[j]-5)*.67
      })
      if(!cut.some(Boolean)) continue
      ys.push(y)
      cuts.push(cut)
    }
    if(!cuts.length) continue
    trace.cuts++
    ys.push(b)
    const grid={xs,ys,cuts,slope:(top.slope+bottom.slope)/2}
    // A strict match may cover only the rows below a merged header.
    if(partial.some(g=>Math.abs(g.xs[0]-l)>9 || Math.abs(g.xs.at(-1)-r)>9 ||
       g.ys.some(y=>!ys.some(v=>Math.abs(v-y)<8)) || g.xs.some(x=>!xs.some(u=>Math.abs(u-x)<8)))) continue
    for(const g of partial) grids.splice(grids.indexOf(g),1)
    grids.push(grid)
  }
  return grids
}

let trace
module.exports=(ctx,w,h)=>{
  trace={rules:0,frames:0,sides:0,columns:0,cuts:0}
  return {grids:ruledGrids(ctx,w,h),trace}
}
module.exports.gridStrokes=gridStrokes
