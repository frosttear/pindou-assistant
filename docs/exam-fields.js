'use strict'

// Retain only field geometry from the original OCR, before table extraction,
// header reconstruction, editing or hiding answers can remove the labels.
function identityLabel(record) {
  if(record.type==='信息栏') return true
  function field(value) {
    if(typeof value!=='string' || !value) return false
    const text=value.normalize('NFKC').trim()
    if(/^(?:(?:student|pupil)(?:'s)?\s+)?name\s*(?:[:_(]|$)/i.test(text)) return true
    const compact=text.replace(/\s/g,'')
    return /(?:班级|姓名|学号|考号|准考证号)[:_(]|^(?:学生|考生|家长)?(?:姓名|学号|考号|准考证号)(?:$|[\u3400-\u9fff·]{1,6}$|\d+)|(?:班级|年级|学校).*(?:姓名|学号)/.test(compact)
  }
  if(field(record.text) || field(record.before) || field(record.alternative)) return true
  const items=record.items||[]
  return items.some(i=>field(i.text)||field(i.before)||field(i.alternative)) ||
    field(items.map(i=>i.text).join(''))
}
// Keep the ends of printed labels before reconstruction removes the
// original glyph positions. Never save the recognised answer here.
function identityLabels(text) {
  return [...text.matchAll(/准考证号|考号|班\s*级|姓\s*名|学\s*号|\bname\b/gi)]
}
function identityBands(records,h,w) {
  const bands=[]
  for(const row of records) {
    if(!Number.isFinite(row.y) || !identityLabel(row)) continue
    const boxes=row.bounds?.length?row.bounds:row.items||[row]
    const half=Math.max(.0085*h,...boxes.map(b=>(b.h||0)*.75))
    const labels=[]
    if(w) for(const item of row.items||[row]) {
      const {text='',positions}=item
      if(!positions?.length || positions.length!==text.length) continue
      for(const m of identityLabels(text)) {
        const first=positions[m.index],last=positions[m.index+m[0].length-1]
        const step=(last-first)/(m[0].length-1)
        if(!(step>0 && step<=item.h*1.6)) continue
        labels.push([(first-step*.5)/w,(last+step*.46)/w,(item.x+item.w/2)/w,m[0].replace(/\s/g,'')])
      }
    }
    const band=[(row.y-half)/h,(row.y+half)/h]
    if(labels.length) band.push(labels)
    bands.push(band)
  }
  return bands
}

// Locate paired labels on the same header line. Compare printed glyphs
// after trimming whitespace and normalizing their size and contrast.
function headerFields(d,w,h,fields) {
  const limit=Math.floor(h*.3)
  const templates=[]
  function descriptor(data,stride,l,t,r,b) {
    const bins=new Float32Array(16*7)
    let sum=0
    for(let y=t;y<=b;y++) for(let x=l;x<=r;x++) {
      const v=data[y*stride+x]
      bins[Math.floor((y-t)*7/(b-t+1))*16+Math.floor((x-l)*16/(r-l+1))]+=v
      sum+=v
    }
    let norm=0
    for(let i=0;i<bins.length;i++) {
      bins[i]-=sum/bins.length
      norm+=bins[i]*bins[i]
    }
    return bins.map(x=>x/(Math.sqrt(norm)||1))
  }
  const c=document.createElement('canvas')
  c.width=96;c.height=52
  const ctx=c.getContext('2d',{willReadFrequently:true})
  for(const label of ['姓名','学号']) for(const font of ['serif','sans-serif']) {
    ctx.clearRect(0,0,96,52)
    ctx.font='40px '+font
    ctx.fillText(label,4,40)
    const alpha=ctx.getImageData(0,0,96,52).data.filter((v,i)=>i%4===3)
    let l=96,t=52,r=0,b=0
    alpha.forEach((v,i)=>{
      if(v<60) return
      l=Math.min(l,i%96);r=Math.max(r,i%96)
      t=Math.min(t,i/96|0);b=Math.max(b,i/96|0)
    })
    templates.push(descriptor(alpha,96,l,t,r,b))
  }
  const candidates=[]
  for(let y=3;y<limit;y+=3) {
    const groups=[]
    for(let x=1;x<w-1;x++) {
      let hit=false
      for(let j=y-3;j<=y+3;j++) if(d[j*w+x]>64) {
        hit=true;break
      }
      if(!hit) continue
      if(groups.at(-1)?.r!==x-1) groups.push({l:x})
      groups.at(-1).r=x
    }
    for(let i=0;i+1<groups.length;i++) {
      const {l,r:mid}=groups[i],{l:start,r}=groups[i+1]
      if(mid-l<7 || r-start<7 || start-mid>9 || r-l>56 || Math.abs(mid-l-r+start)>5) continue
      if(l-(groups[i-1]?.r??0)<2 || (groups[i+2]?.l??w)-r<2) continue
      const occupied=j=>{
        for(let x=l;x<=r;x++) if(d[j*w+x]>64) return true
        return false
      }
      let t=y,b=y
      while(t>0 && occupied(t-1)) t--
      while(b<h-1 && occupied(b+1)) b++
      const height=b-t+1
      if(height<9 || height>28 || r-l<1.5*height || r-l>3*height || Math.abs(y-(t+b)/2)>3) continue
      const f=descriptor(d,w,l,t,r,b)
      const scores=templates.map(a=>a.reduce((sum,v,k)=>sum+v*f[k],0))
      candidates.push({l,r,t,b,y:(t+b)/2,height,name:Math.max(...scores.slice(0,2)),id:Math.max(...scores.slice(2))})
    }
  }
  let best=0,pair
  for(const a of candidates) for(const b of candidates) {
    const size=a.r-a.l
    if(b.l-a.r<size || b.l-a.r>8*size || Math.abs(b.y-a.y)>.65*a.height ||
      Math.abs(size-b.r+b.l)>.3*size) continue
    const score=a.name+b.id
    if(score>best) { best=score;pair=[a,b] }
  }

  if(!pair || best<.78 || pair[0].name<.32 || pair[1].id<.32) return
  const [name,id]=pair,labels=[]
  for(const label of pair) {
    const {l,r,t,b,height}=label
    const end=label===name?id.l-3:Math.min(w-1,r+height*6)
    const top=Math.max(0,t-Math.round(height*.52)),bottom=Math.min(h-1,b+height+5)
    let left=r+2,right=end
    const runs=[]
    for(let x=left;x<end;x++) {
      let hit=false
      for(let y=top;y<=bottom;y++) if(d[y*w+x]>55) {hit=true;break}
      if(!hit) continue
      if(runs.at(-1)?.r!==x-1) runs.push({l:x})
      runs.at(-1).r=x
    }
    if(!runs.length) continue
    labels.push([l/w,(r+1)/w,end/w,label===name?'姓名':'学号'])
    // Do not extend a student number into another printed label.
    for(let i=1;i<runs.length;i++) if(runs[i].l-runs[i-1].r>height*1.55) {
      right=runs[i].l-1
      break
    }
    if(runs[0].r-runs[0].l<height*.36) left=runs[0].r+1
    if(runs.at(-1).r-runs.at(-1).l<height*.36) right=Math.min(right,runs.at(-1).l-1)
    for(let y=top;y<=bottom;y++) {
      let line=0
      for(let x=left;x<right;x++) if(d[y*w+x]>38) line++
      for(let x=l-1;x<end;x++) {
        const k=y*w+x
        fields[k]=x<left || x>=right || (y>=b && line>.8*(right-left))?1:2
      }
    }
  }
  return labels
}

// Work on faint contours too. Printed checkbox sides can be much
// lighter than the tick, and a tick can touch a printed digit.
function detectChecks(d,w,h,queue,seen) {
  const checks=new Uint8Array(w*h),boxes=[]
  const offsets=[-w-1,-w,-w+1,-1,1,w-1,w,w+1]
  seen.fill(0)
  for(let k=0;k<d.length;k++) {
    if(seen[k] || d[k]<26) continue
    let length=1,l=w,r=0,t=Math.floor(k/w),b=t
    queue[0]=k
    seen[k]=1
    for(let i=0;i<length;i++) {
      const p=queue[i],x=p%w
      l=Math.min(l,x);r=Math.max(r,x);b=Math.max(b,Math.floor(p/w))
      if(!x || x===w-1) continue
      for(const delta of offsets) {
        const n=p+delta
        if(!seen[n] && d[n]>=26) {
          seen[n]=1
          queue[length++]=n
        }
      }
    }
    if(length<24 || r-l>65 || b-t>72 || r-l<9 || b-t<10 || l<3 || r>w-4 || t<3 || b>h-4) continue
    if(b-t>=20 && l<w*.15 && length<600 && marginTick(d,w,l,t,r,b,checks)) continue
    if(r-l<12 || r-l>40 || b-t>42 || b-t<(r-l)*.55 || length>.65*(b-t)*(r-l)) continue
    const box=findBox(d,w,l,t,r,b)
    if(!box) continue
    boxes.push(box)
    const {left,top,right,bottom}=box
    for(let y=t-1;y<=b+1;y++) for(let x=l-1;x<=r+1;x++) {
      const inside=x>left+1 && x<right-1 && y>top+1 && y<bottom-1
      checks[y*w+x]=box.checked && (inside || y<top-1 || x>right+1)?2:1
    }
  }
  return {checks,boxes}
}

function findBox(d,w,l,t,r,b) {
  // Score entire sides instead of relying on intact corners.
  function side(start,end,at) {
    let best=0,pos=start
    for(let z=start;z<=end;z++) {
      let s=0
      for(let i=0;i<at.length;i++) s+=Math.min(42,d[at[i]+z])
      if(s>best) {best=s;pos=z}
    }
    return [pos,best/(42*at.length)]
  }
  const xs=Array.from({length:r-l-3},(_,i)=>l+2+i)
  const ys=Array.from({length:b-t-3},(_,i)=>(t+2+i)*w)
  const [left,ls]=side(l,l+3,ys),[right,rs]=side(r-3,r,ys)
  function horizontal(y0,y1) {
    let best=0,pos=y0
    for(let y=y0;y<=y1;y++) {
      let s=0
      for(const x of xs) s+=Math.min(42,d[y*w+x])
      if(s>best) {best=s;pos=y}
    }
    return [pos,best/(42*xs.length)]
  }
  const [top,ts]=horizontal(t,t+Math.floor((b-t)*.38)),[bottom,bs]=horizontal(b-3,b)
  const width=right-left,height=bottom-top
  if(Math.min(ls,rs,ts,bs)<.55 || ls+rs+ts+bs<3.36 || height<12 || width<14 || width/height>1.65 || height/width>1.35) return
  let count=0,low=0,high=0
  for(let y=top+2;y<bottom-1;y++) for(let x=left+2;x<right-1;x++) {
    if(d[y*w+x]<35) continue
    count++
    if(y>top+.54*height && x<left+.65*width) low++
    if(y<top+.5*height && x>left+.48*width) high++
  }
  if(count>.39*width*height || (count>4 && (!low || !high))) return
  // Estimate ink and line width from the sides away from the rising arm.
  const samples=[]
  for(let y=top+2;y<bottom-1;y++) samples.push(d[y*w+left])
  for(let x=left+2;x<right-1;x++) samples.push(d[bottom*w+x])
  samples.sort((a,b)=>a-b)
  const tone=samples[Math.floor(samples.length*.6)]
  return {left,right,top,bottom,tone,checked:low>=2 && high>=2}
}

function marginTick(d,w,l,t,r,b,checks) {
  // Follow the long arm down from its isolated tip. Look for the short
  // arm separately so the digit inside the check can remain intact.
  let start=-1
  for(let x=l;x<=r;x++) if(d[t*w+x]>=26) start=x
  if(start<l+.52*(r-l)) return false
  let x=start
  const path=[]
  for(let y=t;y<=b;y++) {
    let next=x,score=0
    for(let i=x-2;i<=x+1;i++) {
      const s=Math.min(100,d[y*w+i])-Math.abs(i-x)*14
      if(s>score) {score=s;next=i}
    }
    if((path.length>18 && next>Math.min(...path)) || score<12 || next<l || next>r+1) break
    x=next
    path.push(x)
  }
  let best=0,arm
  for(let j=19;j<path.length;j++) {
    const x=path[j],y=t+j
    if(start-x>j*.75 || x>start+2) continue
    if(j<path.length-3 && path[j+3]<=x && path[j+3]>=x-2) continue
    for(let dx=Math.max(6,x-l-3);dx<=Math.min(23,x-l+1);dx++) for(let dy=2;dy<=Math.min(20,j*.5);dy++) {
      let sum=0,matched=0
      const n=Math.max(dx,dy)
      for(let a=1;a<=n;a++) {
        const p=Math.round(y-dy*a/n)*w+Math.round(x-dx*a/n)
        const strength=Math.max(d[p],d[p-w]*.63,d[p+w]*.63,d[p+2*w]*.5,d[p-2*w]*.5)
        if(strength>19) matched++
        sum+=Math.min(strength,55)
      }
      const score=sum/n+dx*.7+j*1.25+dy*.75
      if(matched>=.72*n && score>best) {best=score;arm={j,x,y,dx,dy}}
    }
  }
  if(!arm) return false
  const {j,y,dx,dy}=arm
  for(let a=t-1;a<=y+1;a++) for(let i=l-1;i<=r+1;i++) checks[a*w+i]=1
  for(let a=0;a<=j;a++) {
    const k=(t+a)*w+path[a]
    const radius=d[k-3]>65?1:2
    for(let i=-radius;i<=2;i++) checks[k+i]=2
  }
  // Follow the lower contour when the short arm curves under a number.
  // A straight chord here would cut through the printed digit.
  if(dy<dx*.85) {
    let row=y
    for(let a=0;a<=dx+1;a++) {
      const x=arm.x-a
      const floor=Math.min(y+1,row+1)
      for(let v=floor;v>=row-3;v--) if(d[v*w+x]>=21) {
        row=v
        break
      }
      for(let v=row-2;v<=row+1;v++) checks[v*w+x]=2
    }
  } else {
    for(let a=0;a<=Math.max(dx,dy);a++) {
      const f=a/Math.max(dx,dy)
      const p=Math.round(y-dy*f)*w+Math.round(arm.x-dx*f)
      for(let v=-1;v<=1;v++) for(let u=-2;u<=1;u++) checks[p+v*w+u]=2
    }
  }
  return true
}

// Redraw a damaged checkbox using its detected sides, at export resolution.
function repairBoxes(ctx,shapes,eraseChecks,background) {
  const sx=ctx.canvas.width/shapes.w,sy=ctx.canvas.height/shapes.h
  ctx.save()
  ctx.scale(sx,sy)
  for(const box of shapes.boxes) {
    const {left,right,top,bottom,tone,checked}=box
    const color=background(Math.floor(left*sx),Math.floor(top*sy))
    const thickness=tone>150?1.45:1
    ctx.lineWidth=thickness
    ctx.strokeStyle='rgb('+color.map(v=>Math.round(v*(1-Math.min(250,tone+12)/255))).join(',')+')'
    if(checked && eraseChecks) {
      ctx.fillStyle='rgb('+color.join(',')+')'
      ctx.fillRect(left-1,top-1,right-left+3,bottom-top+3)
    }
    ctx.strokeRect(left+.5,top+.5,right-left,bottom-top)
  }
  ctx.restore()
}

// Dark printing can join faint neighboring strokes to checkbox borders.
// A second contour pass only contributes nested boxes, not extra margin ticks.
function sheetChecks(d,w,h,queue,seen) {
  const result=detectChecks(d,w,h,queue,seen)
  const strong=d.map(v=>v>=65?v:0)
  const extra=detectChecks(strong,w,h,queue,seen)
  for(const box of extra.boxes) {
    if(result.boxes.some(b=>Math.abs(b.left-box.left)<8 && Math.abs(b.top-box.top)<8)) continue
    if(!extra.boxes.some(b=>b!==box && Math.abs(b.left-box.left)<6 &&
       Math.abs(b.top-box.top)<55 && Math.abs(b.right-box.right)<6)) continue
    result.boxes.push(box)
    for(let y=box.top-5;y<=box.bottom+2;y++) for(let x=box.left-2;x<=box.right+2;x++) {
      const k=y*w+x
      if(extra.checks[k]) result.checks[k]=extra.checks[k]
    }
  }
  return result
}

// The same field and checkbox pass runs on the phone without the stroke trees.
function fieldDark(canvas) {
  const scale=Math.min(760/Math.min(canvas.width,canvas.height),1500/Math.max(canvas.width,canvas.height))
  const sample=document.createElement('canvas')
  const w=sample.width=Math.max(1,Math.round(canvas.width*scale))
  const h=sample.height=Math.max(1,Math.round(canvas.height*scale))
  const ctx=sample.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(canvas,0,0,w,h)
  const pixels=ctx.getImageData(0,0,w,h).data
  const gray=new Uint8Array(w*h),bg=new Uint8Array(w*h),dark=new Uint8Array(w*h)
  for(let i=0;i<gray.length;i++) gray[i]=(pixels[4*i]+2*pixels[4*i+1]+pixels[4*i+2])/4
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let peak=0
    for(let j=Math.max(0,x-11);j<=Math.min(w-1,x+11);j++) peak=Math.max(peak,gray[y*w+j])
    bg[y*w+x]=peak
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let peak=0
    for(let j=Math.max(0,y-11);j<=Math.min(h-1,y+11);j++) peak=Math.max(peak,bg[j*w+x])
    const i=y*w+x
    dark[i]=Math.max(0,255*(peak-gray[i])/(peak||1)-7)
  }
  return {w,h,dark}
}
function fieldShapes({w,h,dark}) {
  const fields=new Uint8Array(w*h)
  const labels=headerFields(dark,w,h,fields)
  return {w,h,fields,labels,...sheetChecks(dark,w,h,new Int32Array(w*h),new Uint8Array(w*h))}
}
