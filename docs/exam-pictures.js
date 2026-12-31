'use strict'
// The original remains the comparison photo. A repaired scan owns its
// immutable PNG, independent of the working brush canvas and later masks.
const repairImages=new WeakMap()
function scanPhoto(doc) {
  return repairImages.get(doc?.repairPhoto)||source
}
async function restoreRepairPhoto(doc) {
  if(!doc?.repairPhoto || repairImages.has(doc.repairPhoto))return
  const url=URL.createObjectURL(doc.repairPhoto)
  try {
    const img=new Image()
    img.src=url
    await img.decode()
    repairImages.set(doc.repairPhoto,img)
  } finally {URL.revokeObjectURL(url)}
}
async function saveRepairPhoto(doc,input) {
  const photo=await new Promise(resolve=>input.toBlob(resolve,'image/png'))
  if(!photo)throw Error('修补图保存失败')
  doc.fromRepair=true
  doc.repairPhoto=photo
  doc.repairStrokes=structuredClone(strokes)
  repairImages.set(photo,input)
}
function repairedArea(clip,doc) {
  if(!clip)return false
  const sx=doc.w/source.width,sy=doc.h/source.height
  return (doc.repairStrokes||strokes).some(s=>s.points.some(([x,y],i)=>{
    const [u,v]=s.points[i-1]||[x,y]
    return pictureOverlap(clip,{x:(u+x)*sx/2,y:(v+y)*sy/2,
      w:(Math.abs(u-x)+s.width)*sx,h:(Math.abs(v-y)+s.width)*sy})
  }))
}

// Store rectangles in OCR coordinates. Reuse the original photo, including
// after restoring a draft. Only the selected pixels enter the PDF.
function pictureBox(doc,l,t,r,b) {
  l=Math.max(0,l);t=Math.max(0,t);r=Math.min(doc.w,r);b=Math.min(doc.h,b)
  return {x:(l+r)/2,y:(t+b)/2,w:r-l,h:b-t}
}
// Sample the original crop at a fixed resolution for both preview and PDF.
// A crop can have its own tint, even on a white page. Prefer light neutral
// pixels and fall back to the surrounding sheet in solid ink or colour.
function picturePaper(left,top,width,height,{raw,paper,columns,tile}) {
  const cols=Math.max(1,Math.min(24,Math.round(width/56)))
  const rows=Math.max(1,Math.min(24,Math.round(height/56)))
  const rgb=new Float32Array(3*cols*rows),d=raw.data
  const neutral=(r,g,b)=>Math.min(r,g,b)>85 && Math.max(r,g,b)-Math.min(r,g,b)<42
  const x=u=>Math.max(0,Math.min(raw.width-1,Math.floor(left+u*width/cols)))
  const y=v=>Math.max(0,Math.min(raw.height-1,Math.floor(top+v*height/rows)))
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
    const near=[]
    for(let v=.5;v<10;v++) for(let u=.5;u<10;u++) {
      const k=4*(y(j+v/10)*raw.width+x(i+u/10)),r=d[k],g=d[k+1],b=d[k+2]
      if(neutral(r,g,b)) near.push(k)
    }
    near.sort((a,b)=>d[a+1]-d[b+1])
    const k=near[Math.floor(near.length*.70)]
    const t=3*(Math.floor(y(j+.5)/tile)*columns+Math.floor(x(i+.5)/tile))
    const fallback=neutral(paper[t],paper[t+1],paper[t+2])
    for(let c=0;c<3;c++) rgb[3*(j*cols+i)+c]=k!=null?d[k+c]:fallback?paper[t+c]:255
  }
  // A broad grey fill can occupy entire tiles. Bound the light from
  // opposite edges, allowing paper brightness to vary across the crop.
  for(let j=1;j<rows-1;j++) for(let i=1;i<cols-1;i++) {
    const u=i/(cols-1),v=j/(rows-1)
    for(let c=0;c<3;c++) {
      const k=3*(j*cols+i)+c
      const vertical=rgb[i*3+c]*(1-v)+rgb[((rows-1)*cols+i)*3+c]*v
      const horizontal=rgb[j*cols*3+c]*(1-u)+rgb[((j+1)*cols-1)*3+c]*u
      rgb[k]=Math.max(rgb[k],Math.min(vertical,horizontal)-4)
    }
  }
  return {rgb,cols,rows}
}

function tonePicture(canvas,left,top,width,height,{strength=100,color='#ffffff'}={},sheet={raw,paper,columns,tile},shaded=false) {
  if(!strength || !sheet.paper) return
  const {rgb,cols,rows}=picturePaper(left,top,width,height,sheet)
  // Filled diagrams can span several paper tiles. Use the surrounding
  // light tiles to prevent shaded areas from fading into the background.
  if(shaded) {
    const light=Math.max(...rgb)
    for(let i=0;i<rgb.length;i++)rgb[i]=Math.max(rgb[i],light-8)
  }
  const target=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16))
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  const frame=ctx.getImageData(0,0,w,h),d=frame.data
  const blend=Math.min(1,strength/100),extra=Math.max(0,strength-100)*.8
  const xs=Array.from({length:w},(_,i)=>Math.max(0,Math.min(cols-1,(i+.5)*cols/w-.5)))
  const levels=new Float32Array(cols*3)
  for(let j=0;j<h;j++) {
    const y=Math.max(0,Math.min(rows-1,(j+.5)*rows/h-.5))
    const a=Math.floor(y)*cols*3,b=Math.ceil(y)*cols*3,f=y%1
    for(let i=0;i<levels.length;i++) levels[i]=rgb[a+i]*(1-f)+rgb[b+i]*f
    for(let i=0;i<w;i++) {
      const x=xs[i],l=Math.floor(x)*3,r=Math.ceil(x)*3,t=x%1
      for(let c=0;c<3;c++) {
        const k=4*(j*w+i)+c
        const light=levels[l+c]*(1-t)+levels[r+c]*t
        // Map paper to the chosen colour, keeping continuous tones down
        // to black. Leave clean white scans alone at the default setting.
        const white=light-Math.min(3,(255-light)*.3)-extra
        const v=Math.min(1,d[k]/white)
        const mapped=v*target[c]*(1-.28*(1-v)*Math.min(1,(255-white)/40))
        d[k]+=(mapped-d[k])*blend
      }
    }
  }
  ctx.putImageData(frame,0,0)
}

// Cache the last preview only. PDF export always starts from the source
// pixels, and a newly loaded sheet invalidates all prior light estimates.
const picturePreviews=new WeakMap()
function picturePreview(doc,box,max,tone) {
  if(box.printInk) return pictureCanvas(doc,box,max)
  const key=[doc.w,doc.h,box.x,box.y,box.w,box.h,box.original,max,tone?.strength,tone?.color].join(',')
  const saved=picturePreviews.get(box)
  if(saved?.image===paper && saved?.photo===doc.repairPhoto && saved?.ai===doc.cleanMask && saved?.key===key) return saved.canvas
  const canvas=pictureCanvas(doc,box,max,tone)
  picturePreviews.set(box,{image:paper,photo:doc.repairPhoto,ai:doc.cleanMask,key,canvas})
  return canvas
}
function pictureCanvas(doc,box,max=2200,tone,sheet) {
  const image=sheet?.source||scanPhoto(doc)
  const c=document.createElement('canvas')
  const sx=image.width/doc.w,sy=image.height/doc.h
  const w=box.w*sx,h=box.h*sy,scale=Math.min(1,max/Math.max(w,h))
  c.width=Math.max(1,Math.round(w*scale))
  c.height=Math.max(1,Math.round(h*scale))
  c.getContext('2d').drawImage(image,box.x*sx-w/2,box.y*sy-h/2,w,h,0,0,c.width,c.height)
  if(box.printInk) {
    if(box.check && !box.keepTick) clearPronunciationTick(c,image,box.x*sx-w/2,box.y*sy-h/2,w,h)
    const ctx=c.getContext('2d'),frame=ctx.getImageData(0,0,c.width,c.height),d=frame.data
    const levels=[]
    for(let k=1;k<d.length;k+=4) levels.push(d[k])
    levels.sort((a,b)=>a-b)
    const paper=levels[Math.floor(levels.length*.8)]
    for(let k=0;k<d.length;k+=4) {
      const ink=paper-d[k+1]
      d[k]=d[k+1]=d[k+2]=255-(ink-13)*2.4
    }
    ctx.putImageData(frame,0,0)
  } else if(tone!==null) tonePicture(c,box.x*sx-w/2,box.y*sy-h/2,w,h,tone,sheet,box.geometry?.shaded)
  if(box.geometry && !box.original && tone!==null) {
    const color=tone?.color||'#ffffff'
    const edits=doc.repairStrokes
    const ctx=c.getContext('2d')
    // Freeze the toned, repaired crop before automatic cleaning. Replay only
    // brush footprints over the result. Other parts retain their clean rays.
    const restore=edits?.some(s=>s.restore)?ctx.createPattern(c,'no-repeat'):null
    cleanGeometry(c,box,color,tone?.strength??100,constructionMask(box,doc,image))
    if(edits?.length) {
      const u=c.width/w,v=c.height/h
      for(const s of edits) {
        const stroke={...s,width:s.width*Math.min(u,v)}
        const points=s.points.map(([x,y])=>[(x-box.x*sx+w/2)*u,(y-box.y*sy+h/2)*v])
        points.forEach((p,i)=>paint(stroke,points[i-1]||p,p,ctx,restore,color))
      }
    }
  }
  return c
}
function pictureRow(clip) {
  return {type:'配图',keep:true,clip,y:clip.y,left:clip.x-clip.w/2,width:clip.w,
    items:[{...clip,text:'原图截取',conf:1}]}
}
function pictureOverlap(a,b) {
  return Math.abs(a.x-b.x)<(a.w+b.w)/2 && Math.abs(a.y-b.y)<(a.h+b.h)/2
}
function registerFigure(doc,row) {
  const {top,bottom}=row.figure
  row.clip=pictureBox(doc,row.left,top-2,row.left+row.width,bottom+2)
}
function detectPictures(doc,input=source,scanCtx) {
  doc.picturesChecked=true
  const {w,h,rows}=doc
  const reserved=[],prompts=[]
  for(const row of rows) {
    if(row.figure) registerFigure(doc,row)
    if(row.clip) reserved.push(row.clip)
    else if(row.type==='题干' && row.items.some(i=>/[一-龥a-zA-Z]{3}/.test(i.text))) prompts.push(row)
    if(row.type==='表格'||row.pair) reserved.push(...(row.bounds||row.items))
  }
  if(!prompts.length || doc.vocabulary) return
  const added=[]
  // A route consists of disconnected icons, measurement labels and stops.
  // Keep these together, clipping before the adjacent question or answer.
  for(let i=1;i<rows.length;i++) {
    const bottom=rows[i]
    if(bottom.items.length<3 || bottom.figure || bottom.clip || bottom.grids || bottom.pair) continue
    // An icon or a segment of the connector can appear as its own OCR row.
    // Only bridge short noise, never a line of prose or a table.
    const heights=bottom.items.map(v=>v.h).sort((a,b)=>a-b)
    const size=heights[Math.floor(heights.length/2)]
    const noise=(row,v)=>{
      if(/^[^\p{L}\p{N}]{0,3}$/u.test(v.text)) return true
      // A tiny part of an icon can decode as letters in another renderer.
      // Only bridge hidden, uncertain fragments close to a stop.
      return row.type==='答题区' && !row.keep && !v.manual &&
        (v.detailOnly && v.h<size*.85 || v.conf<.8 && v.h<size*.6) && v.w<size*2 && bottom.items.some(stop=>Math.abs(v.x-stop.x)<size*2)
    }
    let j=i-1
    while(j>0 && i-j<=2 && !rows[j].clip && !rows[j].grids &&
      rows[j].items.every(v=>noise(rows[j],v))) j--
    const top=rows[j]
    if(top.figure || top.clip || top.grids || top.pair || bottom.y-top.y>w*.1) continue
    const lengths=top.items.filter(v=>/^\s*\d+(?:[.．]\d+)?\s*(?:[ckm]?m|米|千米|公里|厘米|毫米)\s*$/i.test(v.text))
    if(lengths.length<2) continue
    if(top.type!=='示意图' || bottom.type!=='示意图') {
      // Check the alternating positions of labels and stops even when OCR
      // classified the distances as arithmetic and the names as prose.
      const stops=bottom.items.filter(v=>/^[\p{L}\d]{1,8}$/u.test(v.text.trim())).sort((a,b)=>a.x-b.x)
      if(stops.length<3 || bottom.items.some(v=>v.text.length>10) ||
        stops.filter((v,k)=>k && lengths.some(m=>m.x>stops[k-1].x && m.x<v.x)).length<2) continue
    }
    const labels=[...top.items,...bottom.items]
    const pad=bottom.y-top.y
    const l=Math.min(...labels.map(v=>v.x-v.w/2))-pad*.6
    const r=Math.max(...labels.map(v=>v.x+v.w/2))+pad*1.65
    const t=Math.max(top.y-pad*1.32,rows[j-1]?rows[j-1].y+pad*.5:0)
    const b=Math.min(bottom.y+pad*.54,rows[i+1]?rows[i+1].y-pad*.5:h)
    if(t>=top.y || b<=bottom.y) continue
    const box=pictureBox(doc,l,t,r,b)
    reserved.push(box)
    added.push(pictureRow(box))
  }
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')
  ctx.drawImage(input,0,0,w,h)
  const pixels=ctx.getImageData(0,0,w,h).data
  const ink=new Uint8Array(w*h),queue=new Int32Array(w*h)
  // Conservative connected-ink pass. Light strokes and coloured annotations
  // should not seed a crop. Disconnected labels inside the box are retained.
  for(let k=0;k<ink.length;k++) {
    const r=pixels[k*4],g=pixels[k*4+1],b=pixels[k*4+2]
    if(Math.max(r,g,b)<139 && Math.max(r,g,b)-Math.min(r,g,b)<38) ink[k]=1
  }
  for(let k=0;k<ink.length;k++) {
    if(!ink[k]) continue
    let n=1,l=w,r=0,t=h,b=0,strong=0
    queue[0]=k;ink[k]=0
    for(let j=0;j<n;j++) {
      const p=queue[j],x=p%w,y=Math.floor(p/w)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      if(pixels[p*4+1]<95) strong++
      for(let v=p-w;v<=p+w;v+=w) for(let u=v-1;u<=v+1;u++) {
        if(ink[u] && Math.abs(u%w-x)<=1) {ink[u]=0;queue[n++]=u}
      }
    }
    const width=r-l,height=b-t
    if(width<w*.065 || height<w*.045 || width>w*.7 || height>h*.32 ||
      strong<n*.35 || n<1.6*(width+height) || n>width*height*.7) continue
    const clip=pictureBox(doc,l-6,t-6,r+7,b+7)
    if(reserved.some(box=>pictureOverlap(clip,box))) continue
    const near=prompts.filter(row=>row.y>t-w*.1 && row.y<b+w*.04)
    if(!near.length || near.some(row=>row.items.some(i=>pictureOverlap(clip,i) && i.text.length>=4))) continue
    // One stroke or a tick rarely spans both sides in both axes.
    let edges=0
    for(let j=0;j<n;j++) {
      const x=(queue[j]%w-l)/width,y=(Math.floor(queue[j]/w)-t)/height
      if(x<.3 && y<.3) edges|=1
      if(x>.7 && y<.3) edges|=2
      if(x<.3 && y>.7) edges|=4
      if(x>.7 && y>.7) edges|=8
    }
    if(![7,11,13,14,15].includes(edges)) continue
    reserved.push(clip)
    added.push(pictureRow(clip))
  }
  if(added.length) {
    rows.push(...added)
    rows.sort((a,b)=>a.y-b.y)
  }
  if(scanCtx)geometryPictures(doc,scanCtx)
}

// Geometry diagrams can be much lighter than text. Find groups between
// prompts using local contrast and bridge short breaks in thin strokes.
function geometryComponents(ink,w,h) {
  const seen=ink.slice(),queue=new Int32Array(w*h),parts=[]
  for(let k=0;k<seen.length;k++) {
    if(!seen[k])continue
    let l=w,r=0,t=h,b=0,n=1
    queue[0]=k;seen[k]=0
    for(let j=0;j<n;j++){
      const p=queue[j],x=p%w,y=Math.floor(p/w)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      for(let v=p-2*w;v<=p+2*w;v+=w) for(let u=v-2;u<=v+2;u++) {
        if(seen[u] && Math.abs(u%w-x)<=2){queue[n++]=u;seen[u]=0}
      }
    }
    if(r-l>12 && b-t>10) parts.push({l,r,t,b,n})
  }
  return parts
}
function geometryPictures(doc,ctx) {
  const {w,h,rows}=doc
  const text=r=>r.items.map(i=>i.text).join('')
  const prose=rows.filter(r=>r.keep && !r.clip && (r.grids || r.pair || /[一-龥]{3}/.test(text(r))))
  const added=[],replaced=new Set()
  let reference=doc.repairPhoto?null:ctx
  for(const [i,row] of prose.entries()) {
    const prev=prose[i-1]
    const prompt=(prev && row.y-prev.y<w*.065 && !/^\s*\d+[.、．]/.test(text(row))?text(prev):'')+text(row)
    if(row.grids||row.pair||!/(图形|[边角方梯圆]形|线段|射线|周长|面积|圆规|直线)/.test(prompt))continue
    const next=prose[i+1]
    const top=Math.round(row.y+Math.max(...row.items.map(v=>v.h))*.45)
    const end=Math.min(h,Math.round(row.y+w*.45),Math.round(next?next.y-Math.max(...next.items.map(v=>v.h))*.55:h*.96))
    if(end-top<w*.07)continue
    const height=end-top,d=ctx.getImageData(0,top,w,height).data,ink=new Uint8Array(w*height)
    for(let j=0;j<ink.length;j++)if(d[4*j]<232)ink[j]=1
    // A repair can create hard edges at an erasure boundary or a shadow.
    // Measure straight lines and solid fills against the camera image, but
    // continue to detect new shapes and render pixels from the repair.
    reference??=nativeExam.prepare(source,w,h)
    const original=reference===ctx?d:reference.getImageData(0,top,w,height).data
    const mark=(x,y)=>y>=0 && y<height && original[(y*w+x)*4]<232
    const parts=geometryComponents(ink,w,height)
    const construction=/展开|圆规|射线|直线/.test(prompt)
    const lines=construction?gridStrokes(w,height,mark,w*.22,.05):[]
    // A construction line is paired with a separate shape at the same height.
    // Keep the printed endpoint and label, replace only the working span.
    const rays=lines.filter(g=>g.start>w*.1 && g.end<w*.98 && g.mid>8 && g.mid<height-8)
    function outline(p,ink) {
      const dx=p.r-p.l,dy=p.b-p.t
      if(dx<w*.054 || dy<w*.042 || dx>w*.48 || dy>w*.32 || p.l<5 || p.r>w-5 ||
        dx/dy<.32 || dx/dy>4 || p.n<1.35*(dx+dy))return false
      // Require outlines spanning most rows and columns, not a few connected letters.
      let wide=0,tall=0
      for(let y=p.t;y<=p.b;y+=2) {
        let a=p.l,b=p.r
        while(a<b && !ink[y*w+a])a++
        while(b>a && !ink[y*w+b])b--
        if(b-a>dx*.32)wide++
      }
      for(let x=p.l;x<=p.r;x+=2) {
        let a=p.t,b=p.b
        while(a<b && !ink[a*w+x])a++
        while(b>a && !ink[b*w+x])b--
        if(b-a>dy*.32)tall++
      }
      return wide>dy*.18 && tall>dx*.18
    }
    const shapes=parts.filter(p=>outline(p,ink) &&
      !rays.some(g=>g.start<p.r && g.end>p.l && g.mid>=p.t-4 && g.mid<=p.b+4))
    const hasShape=g=>shapes.some(p=>p.r<g.start && g.mid>=p.t-w*.025 && g.mid<=p.b+w*.025)
    // Adjacent exercises can share a single band. A compass stroke or JPEG
    // noise can join their outlines, or join an outline to its own ray.
    // Recheck each unmatched row inside its own left-hand region. Require
    // both a measured line and actual outline evidence, never copy a peer.
    const uncertain=[]
    if(rays.length) {
      const aligned=(g,q)=>Math.abs(g.start-q.start)<w*.055 && Math.abs(g.end-q.end)<w*.10 &&
        Math.abs(g.mid-q.mid)>w*.065
      const faint=gridStrokes(w,height,(x,y)=>y>=0&&y<height&&original[(y*w+x)*4]<249,w*.22,.05)
      for(const g of faint) {
        if(g.mid>8 && g.mid<height-8 && rays.some(q=>aligned(g,q)) &&
           !rays.some(q=>Math.abs(g.mid-q.mid)<w*.035))rays.push(g)
      }
      for(const g of rays) {
        if(hasShape(g))continue
        const siblings=rays.filter(q=>aligned(g,q))
        if(!siblings.length)continue
        let t=0,b=height
        for(const q of siblings) {
          const boundary=Math.round((g.mid+q.mid)/2)
          if(q.mid<g.mid)t=Math.max(t,boundary)
          else b=Math.min(b,boundary)
        }
        const strip=new Uint8Array(w*(b-t))
        for(const limit of [210,232,248]) {
          for(let y=t;y<b;y++)for(let x=0;x<g.start-1;x++)
            strip[(y-t)*w+x]=d[(y*w+x)*4]<limit
          const candidates=geometryComponents(strip,w,b-t).filter(p=>
            g.mid-t>=p.t-w*.02 && g.mid-t<=p.b+w*.02 && outline(p,strip))
          if(!candidates.length)continue
          for(const p of candidates)shapes.push({...p,t:p.t+t,b:p.b+t})
          break
        }
        // Broken sides can be too faint to form a component. Preserve the
        // actual pixels of this lane when a confirmed neighbour and a broad
        // distribution of ink support it. A bare ruled line is insufficient.
        if(!hasShape(g)) {
          const xs=new Set(),ys=new Set()
          let left=w
          for(let y=t;y<b;y++)for(let x=5;x<g.start-w*.025;x++){
            if(d[4*(y*w+x)]>=240)continue
            left=Math.min(left,x);xs.add(x);ys.add(y)
          }
          if(xs.size>w*.04 && ys.size>w*.035)uncertain.push({g,siblings,left,t,b})
        }
      }
    }
    if(!shapes.length)continue
    const paired=rays.filter(hasShape)
    const retained=uncertain.filter(q=>q.siblings.some(hasShape))
    const squares=parts.filter(p=>{
      const dx=p.r-p.l,dy=p.b-p.t
      if(dx<w*.016 || dx>w*.052 || Math.abs(dx-dy)>dx*.23)return false
      if(!shapes.some(q=>p.t>q.b && p.t-q.b<w*.055 && p.l>=q.l-4 && p.r<=q.r+4))return false
      // A square needs ink along all four sides, even when the middle is ticked.
      for(let side=0;side<4;side++){
        let hits=0
        for(let k=0;k<20;k++)for(let j=0;j<=4;j++){
          const x=side<2?Math.round(p.l+dx*k/20):side===2?p.l+j:p.r-j
          const y=side>=2?Math.round(p.t+dy*k/20):side===0?p.t+j:p.b-j
          if(ink[y*w+x]){hits++;break}
        }
        if(hits<14)return false
      }
      return true
    })
    const choices=squares.length>=2
    const pad=Math.round(w*.024)
    const panels=shapes.map(p=>{
      // For shaded regions locate the solid upper edge below marginal notes.
      const filled=p.n>(p.b-p.t)*(p.r-p.l)*.30
      let y=p.t
      if(filled)for(let v=p.t;v<=p.t+(p.b-p.t)*.35;v++){
        let hits=0
        for(let x=p.l;x<=p.r;x++)hits+=mark(x,v)
        if(hits>(p.r-p.l)*.83){y=v;break}
      }
      const margin=filled?Math.min(pad,4):pad
      return {l:p.l-margin,r:p.r+margin,t:y-(filled?0:pad),b:p.b+(choices?3:margin),filled}
    })
    for(const {g,left,t,b} of retained) {
      // Do not reconstruct a line or erase annotations in an ambiguous row.
      panels.push({l:left-pad,r:g.end+pad,t,b})
    }
    const strokes=paired.map(g=>{
      const x=g.start+pad-2
      let y=Math.round(g.at(x)),peak=0
      for(let j=y-3,stop=y+3;j<=stop;j++){
        let count=0
        for(let u=x-10;u<=x+10;u++)count+=ink[j*w+u]
        if(count>peak){peak=count;y=j}
      }
      return {x,y,end:g.end}
    })
    for(const g of strokes)panels.push({l:g.x-pad*2,r:g.x+2,t:g.y-pad,b:g.y+pad})
    if(choices) {
      // A broken or segmented reference line above the options may not form
      // one connected component. Preserve the entire strip if it spans them.
      const end=Math.min(...shapes.map(p=>p.t))
      const segments=gridStrokes(w,end,(x,y)=>y>=0 && y<end && original[(y*w+x)*4]<249,w*.18,.05)
      // Strengthen only a single nearly continuous line. Leave separate
      // segments, labels and dots in the retained strip intact.
      const line=segments.length===1 && segments[0].score>(segments[0].end-segments[0].start)*.82 && segments[0]
      for(let y=5;y<end;y++){
        let hits=0
        for(let x=0;x<w;x++)hits+=ink[y*w+x]
        if(hits>w*.12 || line && y===line.mid){
          if(line && Math.abs(line.mid-y)<5) {
            // gridStrokes expands ink by one pixel to find broken lines.
            // Fit the actual centre instead of drawing a parallel second edge.
            let n=0,sx=0,sy=0,sxx=0,sxy=0
            for(let x=line.start;x<line.end;x++) {
              const mid=Math.round(line.at(x))
              let weight=0,total=0
              for(let j=Math.max(0,mid-3);j<=Math.min(end-1,mid+3);j++) {
                const ink=255-original[(j*w+x)*4]
                weight+=ink;total+=ink*(j+.5)
              }
              if(!weight)continue
              n++;sx+=x;sy+=total/weight;sxx+=x*x;sxy+=x*total/weight
            }
            if(n>(line.end-line.start)*.8) {
              const slope=(n*sxy-sx*sy)/(n*sxx-sx*sx)
              const at=x=>sy/n+slope*(x-sx/n)
              strokes.push({x:line.start,y:at(line.start),end:line.end,endY:at(line.end)})
            }
          }
          panels.push({l:Math.round(w*.05),r:Math.round(w*.95),t:Math.max(0,y-pad),b:end})
          break
        }
      }
    }
    const l=Math.max(0,Math.min(...panels.map(p=>p.l)))
    const r=Math.min(w,Math.max(...panels.map(p=>p.r),...strokes.map(g=>g.end+4)))
    const t=Math.max(0,Math.min(...panels.map(p=>p.t)))
    const b=Math.min(height,Math.max(...panels.map(p=>p.b),...squares.map(p=>p.b+6)))
    const clip=pictureBox(doc,l,top+t,r,top+b)
    const overlaps=rows.filter(q=>q.clip && pictureOverlap(clip,q.clip))
    if(overlaps.some(q=>q.figure||q.pair) || rows.some(q=>q.grids && q.bounds?.some(g=>pictureOverlap(clip,g))))continue
    if(!paired.length && !choices && shapes.length===1 && overlaps.length)continue
    const shaded=panels.some(p=>p.filled)
    if(paired.length || choices || shaded){
      clip.geometry={l,t,panels,strokes,shaded,squares:choices?squares:[]}
    }
    if(choices)for(const item of row.items){
      item.text=item.text.replace(/在(里|内|中)(?=画|打|划)/,'在□$1')
    }
    // The strongest OCR fragment alone can promote a whole row of handwritten
    // captions to a prompt. Require independent evidence from the drawing:
    // separate low-confidence captions following a complete question, one
    // per filled panel, with inconsistent baselines. Never discard the row.
    if(shaded && prev && /[？?]$/.test(text(prev)) && row.type==='题干' &&
       row.y-prev.y<w*.05 && clip.y-clip.h/2-row.y<w*.03 &&
       panels.length>=2 && row.items.length===panels.length) {
      const labels=[...row.items].sort((a,b)=>a.x-b.x)
      const aligned=[...panels].sort((a,b)=>a.l-b.l).every((p,j)=>
        p.filled && Math.abs(labels[j].x-(p.l+p.r)/2)<(p.r-p.l)*.3)
      const slopes=labels.map(a=>a.slope||0)
      if(aligned && labels.every(a=>a.conf<.95 && !/[0-9A-Za-z①-⑳]/.test(a.text)) &&
         labels.some(a=>a.conf<.65) && Math.max(...slopes)-Math.min(...slopes)>.05) {
        row.type='答题区'
        row.keep=false
      }
    }
    // A detached measurement following a complete instruction is a possible
    // answer. Keep it separately recoverable from the region view.
    if(paired.length && row.items.length>1){
      const last=row.items.at(-1),before=row.items.at(-2)
      if(/[。！？]$/.test(before.text) && last.x-before.x-(before.w+last.w)/2>w*.025 &&
        (/^[（(]?[\d. -]+(?:[cm]?m|m[hｈ]|厘米|毫米)?$/i.test(last.text) ||
         last.conf<.7 && /^\d+(?:[.]\d+)?m[1Il]$/i.test(last.text)) && /\d/.test(last.text)){
        row.items.pop()
        // The photo cleaner uses detector bounds, even after OCR items split.
        // Move the detached bounds with their item so it isn't protected twice.
        if(row.bounds)row.bounds=row.bounds.filter(b=>Math.abs(b.x-last.x)>last.w*.25 || b.w>last.w*1.3)
        added.push({type:'答题区',keep:false,y:last.y,items:[last],left:last.x-last.w/2,width:last.w})
      }
    }
    row.text=text(row)
    for(const q of overlaps)replaced.add(q)
    added.push(pictureRow(clip))
  }
  if(added.length)doc.rows=rows.filter(r=>!replaced.has(r)).concat(added).sort((a,b)=>a.y-b.y)
}

// Ignore small, isolated bleed-through in otherwise blank choice panels.
// Keep connected outlines, labelled vertices and the dots on reference lines.
function cleanChoiceNoise(frame,scale) {
  const {width:w,height:h,data:d}=frame
  const span=Math.max(3,Math.round(scale*11))
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h)
  for(let k=0;k<seen.length;k++) {
    if(seen[k] || d[k*4+1]>224)continue
    let l=w,r=0,t=h,b=0,n=1,peak=255
    queue[0]=k;seen[k]=1
    for(let i=0;i<n;i++) {
      const j=queue[i],x=j%w,y=Math.floor(j/w)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      peak=Math.min(peak,d[j*4+1])
      for(let v=j-w;v<=j+w;v+=w)for(let u=v-1;u<=v+1;u++) {
        if(seen[u]===0 && Math.abs(u%w-x)<=1 && d[u*4+1]<=224) {
          seen[u]=1;queue[n++]=u
        }
      }
    }
    if(r-l>=span || b-t>=span || peak<65 || Math.abs(r-l-(b-t))>span*.65)continue
    for(let i=0;i<n;i++)d.fill(255,queue[i]*4,queue[i]*4+3)
  }
}

// Work in OCR coordinates so the photo preview, thumbnails and exports
// agree even when their output resolutions and paper tones differ.
const constructionMasks=new WeakMap()
function constructionMask(box,doc,image) {
  const ai=doc.cleanMask
  const {panels,strokes,squares,shaded,l,t}=box.geometry
  if(!ai || !strokes.length || shaded || squares.length)return
  const saved=constructionMasks.get(box)
  if(saved?.ai===ai && saved.image===image)return saved
  const w=Math.round(box.w),h=Math.round(box.h)
  const remove=new Uint8Array(w*h)
  const ink=examHandwriting.unpack(ai)
  const x0=box.x-box.w/2,y0=box.y-box.h/2
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const sx=image.width/doc.w,sy=image.height/doc.h
  c.getContext('2d').drawImage(image,x0*sx,y0*sy,box.w*sx,box.h*sy,0,0,w,h)
  const pixels=nativeExam.prepare(c,w,h).getImageData(0,0,w,h).data
  const vertices=[]
  for(const p of panels) {
    // Only confirmed outline panels beside a drawing ray. Leave shaded
    // figures, uncertain rows, endpoint labels and reference strips alone.
    if(p.filled!==false)continue
    const x=Math.max(0,p.l-l),y=Math.max(0,p.t-t)
    const dx=Math.min(p.r-l,w)-x,dy=Math.min(p.b-t,h)-y
    const min=Math.max(24,Math.round(Math.min(dx,dy)*.32))
    const dark=(u,v)=>u>=0 && u<dx && v>=0 && v<dy && pixels[4*((y+v)*w+x+u)]<224
    // Protect straight printed sides even if the model erased most of one.
    const sides=gridStrokes(dx,dy,dark,min,1)
    const vertical=gridStrokes(dy,dx,(v,u)=>dark(u,v),min,1)
    if(!sides.length || !vertical.length || sides.length+vertical.length<3)continue
    // Intersect supported segments. A short tangent on a compass arc can
    // look straight, but it doesn't connect two vertices of the polygon.
    const edges=[...sides.map(line=>({line,u:1,v:line.slope,offset:line.at(0)})),
      ...vertical.map(line=>({line,u:line.slope,v:1,offset:-line.at(0),transpose:true}))]
    for(const edge of edges) {
      const {line,u,v,offset}=edge
      edge.joints=[]
      for(const other of edges) {
        const det=u*other.v-v*other.u
        if(Math.abs(det)<.25)continue
        const a=(offset*other.u-other.offset*u)/det
        const b=(offset*other.v-other.offset*v)/det
        const along=edge.transpose?b:a,across=other.transpose?b:a
        if(along>=line.start-6 && along<=line.end+6 &&
           across>=other.line.start-6 && across<=other.line.end+6)edge.joints.push({other,along})
      }
    }
    let outline=edges
    while(outline.length>=3) {
      const connected=outline.filter(edge=>{
        const ends=edge.joints.filter(j=>outline.includes(j.other)).map(j=>j.along)
        edge.start=Math.round(Math.min(...ends))
        edge.end=Math.round(Math.max(...ends))
        return edge.end-edge.start>min*.55
      })
      if(connected.length===outline.length)break
      outline=connected
    }
    if(outline.length<3)continue
    for(let j=y;j<y+dy;j++)for(let i=x;i<x+dx;i++) {
      const a=Math.floor((x0+i+.5)*ai.w/doc.w),b=Math.floor((y0+j+.5)*ai.h/doc.h)
      const k=b*ai.w+a
      if(ink[k] || ink[k-1] || ink[k+1] || ink[k-ai.w] || ink[k+ai.w])remove[j*w+i]=1
    }
    for(const {line,start,end,transpose} of outline) {
      for(const u of [start,end])vertices.push(transpose?[x+line.at(u),y+u]:[x+u,y+line.at(u)])
      for(let u=start-2;u<=end+2;u++) {
        const mid=Math.round(line.at(u))
        for(let v=mid-3;v<=mid+3;v++) {
          const i=x+(transpose?v:u),j=y+(transpose?u:v)
          if(i>=0 && i<w && j>=0 && j<h)remove[j*w+i]=0
        }
      }
    }
  }
  // A letter can touch a side or the student's arc. Preserve compact,
  // dense strokes near vertices without restoring the full passing arc.
  const radius=Math.round(doc.w*.024)
  for(const [x,y] of vertices) {
    for(let j=Math.max(5,Math.ceil(y-radius));j<=Math.min(h-6,y+radius);j++)
      for(let i=Math.max(5,Math.ceil(x-radius));i<=Math.min(w-6,x+radius);i++) {
        const k=j*w+i
        if(pixels[4*k]>=190)continue
        let dark=0
        for(let v=k-5*w;v<=k+5*w;v+=w)for(let u=v-5;u<=v+5;u++)if(pixels[4*u]<148)dark++
        if(dark>=36)for(let v=k-5*w;v<=k+5*w;v+=w)remove.fill(0,v-5,v+6)
      }
  }
  const mask={ai,image,remove,w,h}
  constructionMasks.set(box,mask)
  return mask
}

function cleanGeometry(canvas,box,color,strength,erase) {
  const {l,t,panels,squares}=box.geometry
  const strokes=box.geometry.strokes.filter((g,i,all)=>squares.length || g.endY!=null ||
    !all.some((q,j)=>j!==i && q.endY==null && Math.abs(q.y-g.y)<(g.end-g.x)*.032 &&
      Math.min(q.end,g.end)-Math.max(q.x,g.x)>(g.end-g.x)*.85 &&
      (q.end-q.x>g.end-g.x || q.end-q.x===g.end-g.x && j<i)))
  const ctx=canvas.getContext('2d')
  ctx.save()
  ctx.scale(canvas.width/box.w,canvas.height/box.h)
  ctx.translate(-l,-t)
  // Fill only gaps between the retained parts of the source. Use a union
  // mask so overlapping labels do not cut holes into the adjacent panel.
  const frame=ctx.getImageData(0,0,canvas.width,canvas.height)
  const mask=new Uint8Array(canvas.width*canvas.height)
  for(const p of panels){
    const x=Math.max(0,Math.floor((p.l-l)*canvas.width/box.w))
    const end=Math.min(canvas.width,Math.ceil((p.r-l)*canvas.width/box.w))
    const bottom=Math.min(canvas.height,Math.ceil((p.b-t)*canvas.height/box.h))
    for(let y=Math.max(0,Math.floor((p.t-t)*canvas.height/box.h));y<bottom;y++)mask.fill(1,y*canvas.width+x,y*canvas.width+end)
  }
  // A retained panel can overlap the working part of a reconstructed
  // ray. Clear that strip before drawing the replacement exactly once.
  if(!squares.length)for(const g of strokes) {
    const start=Math.max(0,Math.floor((g.x-l)*canvas.width/box.w))
    const end=Math.min(canvas.width,Math.ceil((g.end-l)*canvas.width/box.w))
    const pad=Math.max(4,(g.end-g.x)*.035)
    const y0=Math.max(0,Math.floor((g.y-t-pad)*canvas.height/box.h))
    const y1=Math.min(canvas.height,Math.ceil((g.y-t+pad)*canvas.height/box.h))
    for(let y=y0;y<y1;y++)mask.fill(0,y*canvas.width+start,y*canvas.width+end)
  }
  if(erase) {
    const sx=erase.w/canvas.width,sy=erase.h/canvas.height
    for(let j=0;j<canvas.height;j++) {
      const row=Math.floor((j+.5)*sy)*erase.w
      for(let i=0;i<canvas.width;i++)
        if(erase.remove[row+Math.floor((i+.5)*sx)])mask[j*canvas.width+i]=0
    }
  }
  const rgb=[1,3,5].map(j=>parseInt(color.slice(j,j+2),16))
  for(let i=0;i<mask.length;i++)for(let c=0;c<3;c++){
    const k=4*i+c
    if(!mask[i])frame.data[k]=rgb[c]
    else if(strength && color==='#ffffff'){
      const contrast=255-frame.data[k]
      const enhanced=box.geometry.shaded?Math.max(0,contrast-5)*1.32:
        squares.length?Math.max(0,contrast-36)*2.6:Math.max(0,contrast-17)*2
      frame.data[k]=255-contrast-(enhanced-contrast)*Math.min(1,strength/100)
    }
  }
  if(squares.length && color==='#ffffff' && strength>=100)cleanChoiceNoise(frame,canvas.width/box.w)
  ctx.putImageData(frame,0,0)
  ctx.strokeStyle='#303030';ctx.lineWidth=1.6
  for(const g of strokes){
    ctx.beginPath();ctx.moveTo(g.x,g.y);ctx.lineTo(g.end,g.endY??g.y);ctx.stroke()
  }
  ctx.fillStyle=color
  for(const s of squares){
    ctx.fillRect(s.l-2,s.t-2,s.r-s.l+4,s.b-s.t+4)
    ctx.strokeRect(s.l+1,s.t+1,s.r-s.l-2,s.b-s.t-2)
  }
  ctx.restore()
}

function pictureControls(group,row) {
  const bar=document.createElement('div')
  bar.className='picture-tools'
  const edit=document.createElement('button')
  edit.textContent='重新框选'
  edit.onclick=()=>openPicture(row)
  if(!row.redraw) {
    const thumb=pictureCanvas(draft,row.clip,420,null)
    thumb.className='picture-thumb'
    group.append(thumb)
    const crop=document.createElement('button')
    crop.textContent='裁剪配图'
    crop.disabled=!row.keep
    group.querySelector('input[type=checkbox]').addEventListener('change',e=>crop.disabled=!e.target.checked)
    crop.onclick=()=>{
      group.querySelector('.lineIndent').click()
      $('cropPicture')?.click()
    }
    bar.append(crop,edit,extraPictureButton(row))
    if(row.clip.geometry){
      const mode=document.createElement('button')
      mode.textContent=row.clip.original?'清理作图痕迹':'保留原图痕迹'
      mode.onclick=()=>{
        row.clip.original=!row.clip.original
        mode.textContent=row.clip.original?'清理作图痕迹':'保留原图痕迹'
        refreshPaper()
        recentExams.changed()
      }
      bar.append(mode)
    }
  }
  if(row.figure) {
    const mode=document.createElement('button')
    mode.textContent=row.redraw?'改用原图':'改用可编辑竖式'
    mode.onclick=()=>{
      const top=$('proofList').scrollTop
      row.redraw=!row.redraw
      renderParts()
      $('proofList').scrollTop=top
      recentExams.changed()
    }
    bar.append(mode)
  }
  group.append(bar)
  if(!row.redraw) {
    const hint=document.createElement('small')
    hint.textContent='此处显示原图。点「配图底色」可调整电子版和 PDF 的底色。'
    group.append(hint)
  }
}

// Edit only the layout's crop. Keep the OCR rectangle (and the source
// pixels it suppresses) untouched for reset, undo and repeated trimming.
function openPictureCrop(doc,box,previous,apply) {
  const dialog=$('cropDialog'),stage=$('cropStage'),bounds=$('cropBounds')
  const image=pictureCanvas(doc,box,1800,null)
  const w=Math.max(1,Math.round(box.w*source.width/doc.w))
  const h=Math.max(1,Math.round(box.h*source.height/doc.h))
  stage.style.setProperty('--ratio',w/h)
  stage.replaceChildren(image,bounds)
  const x=box.x-box.w/2,y=box.y-box.h/2
  const edges=previous?[(previous.x-previous.w/2-x)*w/box.w,(previous.y-previous.h/2-y)*h/box.h,
    (x+box.w-previous.x-previous.w/2)*w/box.w,(y+box.h-previous.y-previous.h/2)*h/box.h].map(Math.round):[0,0,0,0]
  const controls=$('cropEdges')
  controls.replaceChildren()
  const size=i=>i%2?h:w
  const max=i=>Math.max(0,size(i)-edges[i^2]-5)
  function set(i,n) {
    edges[i]=Math.max(0,Math.min(max(i),Math.round(n)))
  }
  const inputs=Array.from('左上右下',(title,i)=>{
    const field=document.createElement('div'),input=document.createElement('input')
    input.type='number';input.min=0;input.step=1;input.inputMode='numeric'
    input.setAttribute('aria-label',title+'侧裁剪像素')
    input.oninput=()=>{
      if(!Number.isFinite(input.valueAsNumber)) return
      set(i,input.valueAsNumber)
      draw(i)
    }
    input.onblur=()=>draw()
    field.append(title)
    for(const delta of [-1,1]) {
      const button=document.createElement('button')
      button.textContent=delta<0?'−':'＋'
      button.setAttribute('aria-label',title+'侧'+(delta<0?'减少':'增加')+'裁剪')
      button.onclick=()=>{set(i,edges[i]+delta);draw()}
      if(delta>0) field.append(input)
      field.append(button)
    }
    controls.append(field)
    return input
  })
  function draw(editing) {
    const pct=i=>edges[i]*100/size(i)+'%'
    bounds.style.inset=[1,2,3,0].map(pct).join(' ')
    inputs.forEach((el,i)=>{
      el.max=max(i)
      if(i!==editing || el.valueAsNumber!==edges[i]) el.value=edges[i]
    })
    $('cropSize').textContent=(w-edges[0]-edges[2])+' × '+(h-edges[1]-edges[3])+' px'
  }
  let drag
  stage.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0 || drag) return
    const r=bounds.getBoundingClientRect()
    const distances=[e.clientX-r.left,e.clientY-r.top,r.right-e.clientX,r.bottom-e.clientY].map(Math.abs)
    const a=distances[0]<distances[2]?0:2,b=distances[1]<distances[3]?1:3
    const sides=distances[a]<15 && distances[b]<Math.min(15,r.height*.35)?[a,b]:[distances[a]<distances[b]?a:b]
    stage.setPointerCapture(e.pointerId)
    drag={sides,rect:image.getBoundingClientRect(),id:e.pointerId,x:e.clientX,y:e.clientY,start:edges.slice()}
  }
  stage.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return
    for(const i of drag.sides) {
      const diff=i%2?(e.clientY-drag.y)*h/drag.rect.height:(e.clientX-drag.x)*w/drag.rect.width
      set(i,drag.start[i]+(i<2?diff:-diff))
    }
    draw()
  }
  stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId) drag=null
  }
  $('resetCrop').onclick=()=>{edges.fill(0);draw()}
  $('cancelCrop').onclick=()=>dialog.close()
  $('applyCrop').onclick=()=>{
    dialog.close()
    if(draft===doc) apply(edges.some(Boolean)?pictureBox(doc,x+edges[0]*box.w/w,y+edges[1]*box.h/h,
      x+box.w-edges[2]*box.w/w,y+box.h-edges[3]*box.h/h):null)
  }
  draw()
  dialog.showModal()
}

function extraPictureButton(anchor) {
  const button=document.createElement('button')
  button.textContent='补选漏图'
  button.onclick=()=>openPicture(null,anchor)
  return button
}

function openPicture(row,anchor) {
  const dialog=$('pictureDialog'),c=$('picturePicker'),pen=c.getContext('2d')
  const doc=draft,apply=$('applyPicture')
  let selection=row?.clip,start
  $('pictureTitle').textContent=anchor?'框选漏掉的部分，原配图会保留':row?'重新框选配图':'从试卷框选配图'
  c.width=doc.w;c.height=doc.h
  function draw() {
    pen.drawImage(scanPhoto(doc),0,0,c.width,c.height)
    if(anchor) {
      const {x,y,w,h}=anchor.clip
      pen.strokeStyle='#20845c';pen.lineWidth=3
      pen.strokeRect(x-w/2,y-h/2,w,h)
    }
    apply.disabled=!selection || selection.w<10 || selection.h<10
    if(!selection) return
    const {x,y,w,h}=selection
    pen.strokeStyle='#7044e8'
    pen.lineWidth=3
    pen.fillStyle='#7044e826'
    pen.fillRect(x-w/2,y-h/2,w,h)
    pen.strokeRect(x-w/2,y-h/2,w,h)
  }
  function point(e) {
    const r=c.getBoundingClientRect()
    return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]
  }
  c.onpointerdown=e=>{
    if(!e.isPrimary) return
    start=point(e)
    c.setPointerCapture(e.pointerId)
  }
  c.onpointermove=e=>{
    if(!start || !e.isPrimary) return
    const [x,y]=point(e),[u,v]=start
    selection=pictureBox(doc,Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v))
    draw()
  }
  c.onpointerup=c.onpointercancel=()=>{start=null}
  $('cancelPicture').onclick=()=>dialog.close()
  apply.onclick=()=>{
    dialog.close()
    if(draft!==doc || !selection) return
    if(anchor && pageEditor.active)pageEditor.close('print')
    if(!row) {
      row=pictureRow(selection)
      const index=doc.rows.push(row)-1
      if(doc.layout) {
        const groups=doc.layout.groups
        const at=anchor?groups.findIndex(g=>doc.rows[g.source]===anchor):-1
        const pos=at<0?groups.findIndex(g=>doc.rows[g.source].y>row.y):at+(row.y>=anchor.y?1:0)
        groups.splice(pos<0?groups.length:pos,0,pageGroup(row,index))
      } else doc.rows.sort((a,b)=>a.y-b.y)
    } else {
      const group=doc.layout?.groups.find(g=>g.source===doc.rows.indexOf(row))
      if(group) delete group.crop
      if(row.figure) row.clip=selection
      else Object.assign(row,pictureRow(selection))
    }
    row.keep=true
    syncRegions()
    paperView='print'
    renderParts()
    recentExams.changed()
    $('parts').children[doc.rows.indexOf(row)].scrollIntoView({block:'nearest'})
  }
  draw()
  dialog.showModal()
}
$('addPicture').onclick=()=>openPicture()
