'use strict'
// Measure local stroke direction and the alignment of adjacent glyphs.
// All distances refer to a page normalized to roughly 760 px across.
function strokeFeatures(d,w,h,x,y) {
  const f=[]
  for(const [rx,ry] of [[4,5],[12,8],[26,10],[46,13],[65,20]]) {
    let mass=0,squared=0,dx=0,dy=0,slant=0,rows=0,cols=0,peak=0
    let runs=0,thin=0,tall=0,wide=0
    let active=0,occupied=0,vertical=0,horizontal=0
    const left=Math.max(1,x-rx),right=Math.min(w-2,x+rx)
    const top=Math.max(1,y-ry),bottom=Math.min(h-2,y+ry)
    const sums=new Float32Array(2*rx+1)
    for(let j=top;j<=bottom;j++) {
      let row=0,run=0
      for(let i=left,k=j*w+i;i<=right;i++,k++) {
        const v=d[k]
        row+=v
        sums[i-left]+=v
        squared+=v*v
        if(v>30) {
          active++
          if(!run) runs++
          if(d[k-w]<30 && d[k+w]<30) thin++
          if(d[k-w]>30 && d[k+w]>30) tall++
          if(d[k-1]>30 && d[k+1]>30) wide++
          horizontal=Math.max(horizontal,++run)
          if(i===x && j===y) {
            let a=k,b=k
            while(k-a<64*w && a>=w && d[a-w]>30) a-=w
            while(b-k<64*w && b<d.length-w && d[b+w]>30) b+=w
            vertical=1+(b-a)/w
          }
        } else run=0
        const gx=d[k+1]-d[k-1],gy=d[k+w]-d[k-w]
        dx+=Math.abs(gx)
        dy+=Math.abs(gy)
        slant+=Math.abs(gx*gy)
      }
      peak=Math.max(peak,row)
      rows+=row*row
      mass+=row
      if(row>60) occupied++
    }
    for(const col of sums) cols+=col*col
    const m=1+mass
    f.push(m,squared/m,dx/m,dy/m,dx/(1+dy),slant/m,rows/m,cols/m,
      rows/(1+cols),m*m/(1+rows),m*m/(1+cols),peak/m,active,occupied,horizontal,vertical,runs,thin/(1+active),tall/(1+wide),wide/(1+active))
  }
  return f
}

function predictStroke(features) {
  let score=strokeBias
  for(const tree of strokeTrees) {
    let node=tree[0]
    while(node.length>1) node=tree[features[node[0]]<=node[1]?node[2]:node[3]]
    score+=node[0]
  }
  return 1/(1+Math.exp(-score))
}

function handwritingMask(canvas,includeStrokes=true) {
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
  if(!includeStrokes) {
    const fields=new Uint8Array(w*h)
    const labels=headerFields(dark,w,h,fields)
    return {w,h,fields,labels,...sheetChecks(dark,w,h,new Int32Array(w*h),new Uint8Array(w*h))}
  }
  // Accumulate local votes to avoid individually deleting fragments of a glyph.
  const votes=new Float32Array(w*h),weights=new Float32Array(w*h)
  for(let y=2;y<h-2;y+=2) for(let x=2;x<w-2;x+=2) {
    if(dark[y*w+x]<34) continue
    const p=predictStroke(strokeFeatures(dark,w,h,x,y))
    for(let j=Math.max(0,y-6);j<=Math.min(h-1,y+6);j++)
      for(let i=Math.max(0,x-8);i<=Math.min(w-1,x+8);i++) {
        const weight=(9-Math.abs(x-i))*(7-Math.abs(y-j))
        weights[j*w+i]+=weight
        votes[j*w+i]+=weight*p
      }
  }
  // Cover soft JPEG edges, but stop expansion at a confident print vote.
  const mask=new Uint8Array(w*h)
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x
    if(!weights[i] || votes[i]<.47*weights[i]) continue
    for(let j=i-w;j<=i+w;j+=w) for(let k=j-1;k<=j+1;k++)
      if(!weights[k] || votes[k]>.24*weights[k]) mask[k]=1
  }
  // Treat an isolated glyph as one decision so a nearby answer cannot
  // erase half a printed digit. Leave large connected diagrams untouched here.
  const seen=new Uint8Array(w*h)
  const queue=new Int32Array(w*h)
  const offsets=[-w-1,-w,-w+1,-1,1,w-1,w,w+1]
  for(let i=0;i<dark.length;i++) {
    if(seen[i] || dark[i]<50) continue
    let length=1,marked=0
    queue[0]=i
    seen[i]=1
    for(let a=0;a<length;a++) {
      const k=queue[a]
      marked+=mask[k]
      if(k%w===0 || k%w===w-1) continue
      for(const delta of offsets) {
        const n=k+delta
        if(!seen[n] && dark[n]>=50) {
          seen[n]=1
          queue[length++]=n
        }
      }
    }
    if(length<9 || length>240 || marked===length) continue
    const tick=isTick(queue,length,w)
    if(!marked && !tick) continue
    const erase=tick || marked/length>.58?1:0
    for(let a=0;a<length;a++) {
      const k=queue[a]
      mask[k]=erase
      for(const delta of offsets) if(dark[k+delta]<50) mask[k+delta]=erase
    }
  }
  const fields=new Uint8Array(w*h)
  const labels=headerFields(dark,w,h,fields)
  return {w,h,mask,fields,labels,...sheetChecks(dark,w,h,queue,seen)}
}

// An isolated check has a short descending arm and a longer ascending arm.
function isTick(points,count,w) {
  let left=w,right=0,top=Infinity,bottom=0,tip=0
  for(let j=0;j<count;j++) {
    const x=points[j]%w,y=Math.floor(points[j]/w)
    left=Math.min(left,x)
    right=Math.max(right,x)
    top=Math.min(top,y)
    if(y>bottom) { bottom=y;tip=x }
  }
  const width=right-left,height=bottom-top
  if(height<19 || width<10 || width>65 || height>65 || count>.31*width*height ||
    tip-left<width*.12 || tip-left>width*.63) return false
  let matches=0,arm=bottom
  for(let j=0;j<count;j++) {
    const x=points[j]%w,y=Math.floor(points[j]/w)
    if(x<=left+2) arm=Math.min(arm,y)
    if(x>=tip && Math.abs((x-tip)*height-(bottom-y)*(right-tip))<3*height) matches++
  }
  if(bottom-arm<4 || arm-top<height*.25) return false
  for(let j=0;j<count;j++) {
    const x=points[j]%w,y=Math.floor(points[j]/w)
    if(x<tip && Math.abs((tip-x)*(bottom-arm)-(bottom-y)*(tip-left))<3*(tip-left)) matches++
  }
  return matches>.84*count
}
