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
  recoverGrids(grids,pixels,w,h)
  // Retry faint rules after downsampling. Require a closed frame and keep
  // all previously confirmed dividers before replacing a partial grid.
  return recoverGrids(grids,pixels,w,h,239)
}

// Preserve hairlines that the platform's drawImage filter can average away.
// Pool the darkest neutral ink in each source footprint, then require a
// closed, intersecting grid. Read strips to bound memory on large photos.
function sourceGrids(canvas,w,h) {
  const ctx=canvas.getContext('2d'),sw=canvas.width,sh=canvas.height
  const width=Math.min(sw,w),height=Math.min(sh,h)
  const dark=new Uint8Array(width*height).fill(255)
  const column=Int32Array.from({length:sw},(_,x)=>Math.floor(x*width/sw))
  for(let top=0;top<sh;top+=128) {
    const n=Math.min(128,sh-top),data=ctx.getImageData(0,top,sw,n).data
    for(let y=0;y<n;y++) {
      const offset=Math.floor((y+top)*height/sh)*width
      for(let x=0,k=y*sw*4;x<sw;x++,k+=4) {
        const p=offset+column[x],v=Math.max(data[k],data[k+1],data[k+2])
        if(v<dark[p]) dark[p]=v
      }
    }
  }
  const mask=new Uint8Array(width*height*4).fill(255)
  for(let y=4;y<height-4;y++) for(let x=4;x<width-4;x++) {
    const p=y*width+x
    const paper=Math.max(Math.min(dark[p-4],dark[p+4]),Math.min(dark[p-4*width],dark[p+4*width]))
    if(paper-dark[p]>=18) mask[p*4]=0
  }
  return recoverGrids([],mask,width,height).map(g=>({...g,
    xs:g.xs.map(x=>Math.round(x*w/width)),ys:g.ys.map(y=>Math.round(y*h/height)),
    slope:g.slope*height*w/(width*h)
  }))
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

function recoverGrids(grids,pixels,w,h,threshold=221) {
  const ink=(x,y)=>x>=0 && x<w && y>=0 && y<h && pixels[4*(y*w+x)]<threshold
  const rules=gridStrokes(w,h,ink,Math.max(42,w*.1),.08)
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
  const overlap=({l,r,t,b},g)=>Math.min(r,g.xs.at(-1))-Math.max(l,g.xs[0])>8 &&
    Math.min(b,g.ys.at(-1))-Math.max(t,g.ys[0])>8
  for(const frame of frames.sort((a,b)=>(b.b-b.t)-(a.b-a.t))) {
    const {l,r,t,b,top,bottom,inner}=frame
    const partial=grids.filter(g=>overlap(frame,g))
    const mid=(l+r)/2
    if(threshold===221 && partial.some(g=>t>=g.ys[0]-8 && b<=g.ys.at(-1)+8 &&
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
    const start=Math.max(0,l-8),end=Math.min(w,r+9)
    const cols=gridStrokes(b-t+1,end-start,(i,j)=>{
      const x=start+j
      return ink(x,Math.round(top.at(x)+(bottom.at(x)-top.at(x))*i/(b-t)))
    },(b-t)*.9,.12).filter(c=>c.start<6 && c.end>b-t-6)
    const xs=cols.map(c=>start+c.mid).sort((a,b)=>a-b)
    if(xs.length<3 || Math.abs(xs[0]-l)>8 || Math.abs(xs.at(-1)-r)>8 ||
       xs.some((x,i)=>i && x-xs[i-1]<12)) continue
    const ys=[t],cuts=[]
    for(const line of inner.sort((a,b)=>a.at(mid)-b.at(mid))) {
      const y=Math.round(line.at(mid))
      if(y-ys.at(-1)<12) continue
      const cut=xs.slice(1).map((x,j)=>{
        let hits=0
        for(let u=xs[j]+3;u<x-2;u++) {
          const v=Math.round(y+(u-mid)*(top.slope+bottom.slope)/2)
          for(let k=v-3;k<=v+3;k++) if(pixels[4*(k*w+u)]<Math.max(235,threshold)) {hits++;break}
        }
        return hits>(x-xs[j]-5)*.67
      })
      if(!cut.some(Boolean)) continue
      ys.push(y)
      cuts.push(cut)
    }
    if(!cuts.length) continue
    ys.push(b)
    const grid={xs,ys,cuts,slope:(top.slope+bottom.slope)/2}
    // A strict match may cover only the rows below a merged header.
    if(partial.some(g=>Math.abs(g.xs[0]-l)>9 || Math.abs(g.xs.at(-1)-r)>9 ||
       g.ys.some(y=>!ys.some(v=>Math.abs(v-y)<8)) || g.xs.some(x=>!xs.some(u=>Math.abs(u-x)<8)))) continue
    if(partial.some(g=>g.xs.length===xs.length && g.ys.length===ys.length)) continue
    for(const g of partial) grids.splice(grids.indexOf(g),1)
    grids.push(grid)
  }
  return grids
}

// Measure only the interior of a cell. Keep these pixels local to the scan,
// never in the saved draft. Column runs split isolated digits from units.
function cellInk(ctx,x,y,w,h) {
  const pixels=ctx.getImageData(x,y,w,h).data
  const runs=[]
  let count=0
  for(let i=0;i<w;i++) {
    let top=h,bottom=-1
    for(let j=0;j<h;j++) if(pixels[4*(j*w+i)]<142) {
      top=Math.min(top,j)
      bottom=j
      count++
    }
    if(bottom<0) continue
    let run=runs.at(-1)
    if(!run || run.right<i-1) {
      run={left:i,top,bottom}
      runs.push(run)
    }
    run.right=i
    run.top=Math.min(run.top,top)
    run.bottom=Math.max(run.bottom,bottom)
    run.height=run.bottom-run.top+1
  }
  function shape(run) {
    const mask=new Float32Array(16*24)
    const width=run.right-run.left+1
    for(let j=0;j<run.height;j++) for(let i=0;i<width;i++) {
      if(pixels[((j+run.top)*w+i+run.left)*4]>=142) continue
      const x0=i*16/width,x1=(i+1)*16/width,y0=j*24/run.height,y1=(j+1)*24/run.height
      for(let v=Math.floor(y0);v<y1;v++) for(let u=Math.floor(x0);u<x1;u++) {
        mask[v*16+u]+=(Math.min(u+1,x1)-Math.max(u,x0))*(Math.min(v+1,y1)-Math.max(v,y0))
      }
    }
    return mask
  }
  function crop() {
    const l=runs[0].left,r=runs.at(-1).right
    const t=Math.min(...runs.map(a=>a.top)),b=Math.max(...runs.map(a=>a.bottom))
    const pad=Math.max(2,Math.round((b-t+1)*.08))
    return {x:x+(l+r+1)/2,y:y+(t+b+1)/2,w:Math.min(w,r-l+1+2*pad),h:Math.min(h,b-t+1+2*pad),slope:0}
  }
  return {count,runs,shape,crop}
}

// Known print shapes veto removal. Compare normalized coverage rather
// than raw pixel distances so larger typesetting remains protected.
function gridPrintShapes() {
  const fonts=['sans-serif','serif','monospace','"Noto Sans CJK SC"','"Noto Serif CJK SC"']
  const samples=new Map()
  const c=document.createElement('canvas')
  c.width=c.height=64
  const pen=c.getContext('2d',{willReadFrequently:true})
  return digit=>{
    if(!samples.has(digit)) {
      const shapes=[]
      for(const family of fonts) for(const weight of [400,700,'italic 400','italic 700']) {
        pen.fillStyle='white';pen.fillRect(0,0,64,64)
        pen.font=weight+' 48px '+family
        pen.fillStyle='black';pen.fillText(digit,8,51)
        const ink=cellInk(pen,0,0,64,64)
        shapes.push(ink.runs.length===1?ink.shape(ink.runs[0]):null)
      }
      samples.set(digit,shapes)
    }
    return samples.get(digit)
  }
}
function gridSimilarity(a,b) {
  let overlap=0,total=0
  for(let i=0;i<a.length;i++) {
    overlap+=a[i]*b[i]
    total+=a[i]*a[i]+b[i]*b[i]
  }
  return 2*overlap/(total||1)
}

function gridNumber(item,ink,row,col) {
  const text=item.text.normalize('NFKC')
  const digits=text.match(/^[0-9]+/)?.[0]
  if(!digits || ink.runs.length!==Array.from(text).length) return
  const runs=ink.runs.slice(0,digits.length)
  if(runs.some(r=>r.height<10 || r.right-r.left<3)) return
  return {item,row,col,digits,plain:text===digits,height:mathMedian(runs.map(r=>r.height)),
    shapes:runs.map(ink.shape)}
}

function screenGridNumbers(numbers,templates) {
  // Require a stable reference across several cells and rows. Only plain
  // numeric cells can be hidden. Never strip units, formulas or labels.
  const height=mathMedian(numbers.map(n=>n.height))
  const print=numbers.filter(n=>Math.abs(n.height-height)<=height*.15)
  if(print.length<3 || print.length<=numbers.length/2 || new Set(print.map(n=>n.row)).size<2) return
  const local=new Map()
  for(const n of print) n.shapes.forEach((shape,i)=>{
    const digit=n.digits[i]
    if(!local.has(digit)) local.set(digit,[])
    local.get(digit).push(shape)
  })
  for(const n of numbers) {
    if(!n.plain || n.height<height*1.4 || !print.some(p=>p.row===n.row)) continue
    // A consistently larger column is more likely a typographic choice.
    if(!print.some(p=>p.col===n.col)) continue
    // Score the entire number in each typeface. Picking a different
    // font for every glyph can turn an isolated oval into a false match.
    const samples=Array.from(n.digits,templates)
    const matches=samples[0].some((_,face)=>{
      let score=0
      for(const [i,shape] of n.shapes.entries()) {
        const ref=samples[i][face]
        if(!ref) return false
        score+=gridSimilarity(shape,ref)
      }
      return score/n.shapes.length>=.88
    })
    const matchesLocal=n.shapes.every((shape,i)=>
      local.get(n.digits[i])?.some(ref=>gridSimilarity(shape,ref)>=.88))
    if(matches || matchesLocal) continue
    n.item.cellBackup=n.item.text
    n.item.text=''
  }
}

async function readGrids(grids,lines,ctx,read,progress,originalPrompt) {
  const used=new Set(),rows=[]
  let templates
  for(const grid of grids.sort((a,b)=>a.xs[0]-b.xs[0])) {
    const {xs,ys}=grid
    const l=xs[0],r=xs.at(-1),t=ys[0],b=ys.at(-1)
    const items=[],numbers=[]
    const slope=grid.slope||0,dy=x=>slope*(x-(l+r)/2)
    // Keep separate editable text lines even when they share a merged cell.
    // Some multiplication grids label the columns above the top border.
    const headers=xs.slice(1).map((x,j)=>lines.find(i=>i.y<t && t-i.y<(ys[1]-t)*.85 &&
      Math.abs(i.x-(xs[j]+x)/2)<(x-xs[j])*.22 && /^\d+$/.test(i.text)))
    const labelled=headers.every(Boolean)
    const left=labelled?Math.max(0,l-(ys[1]-t)):l
    const top=labelled?t-(ys[1]-t)*.74:t
    if(labelled) {
      for(const i of headers) {items.push({...i,label:'列标'});used.add(i)}
    }
    for(let i=1;i<ys.length;i++) {
      progress('识别表格第 '+i+' 行')
      const y=(ys[i-1]+ys[i])/2,h=ys[i]-ys[i-1]
      for(let j=labelled?0:1;j<xs.length;j++) {
        const a=j?xs[j-1]:left,z=xs[j]
        const cell=lines.filter(v=>v.x>=a && v.x<z && v.y-dy(v.x)>ys[i-1] && v.y-dy(v.x)<=ys[i]).sort((p,q)=>p.x-q.x)
        for(const v of cell) used.add(v)
        const shift=Math.round(dy((a+z)/2))
        const box={x:(a+z)/2,y:y+shift,w:z-a-4,h:h-4,slope}
        if(shift) box.gridY=y
        const ink=cellInk(ctx,a+4,ys[i-1]+4+shift,z-a-8,h-8)
        let result=cell[0]
        // A fresh rectangular crop from a skewed table can include the
        // adjacent border. Prefer a reliable text box inside those cells.
        if(cell.length!==1 || result.conf<.8 || result.w>z-a+6 || (!grid.cuts && /[()（）]/.test(result.text))) {
          if(ink.count>=6) {
            const first=await read(box,false)
            const other=await read(box,true)
            if(first.text.trim()) compareReadings(first,other)
            result=first.text.trim()?first:other
            // Wide cells can reduce a single printed character to a few
            // pixels in the recognizer. Retry just the ink with padding.
            if(result.conf<.8 && ink.runs.length===1 && ink.runs[0].height>=10 && !/\d/.test(result.text)) {
              const crop=ink.crop()
              if(crop.w<box.w*.65 && crop.w>crop.h*.6 && crop.w<crop.h*1.4) {
                const tight=await read(crop,false)
                if(/^[一-龥]$/.test(tight.text.trim()) && tight.conf>=.8 && tight.conf>result.conf+.1) result=tight
              }
            }
          } else result=null
        }
        const item={...result,...box,text:result?.text.trim()||'',conf:result?.conf??1,label:j?i+' 行 '+j+' 列':'行标'}
        if(labelled) item.text=item.text.replace(/([0-9）)])[Xx](?=[（(])/g,'$1×').replace(/^（[Xx×]（/,'（）×（')
        // A thin closing parenthesis can disappear with an adjacent mark.
        // Only restore an empty pair confirmed by the unmasked cell.
        if(originalPrompt && /[（(]$/.test(item.text)) {
          const raw=await originalPrompt(box)
          if(/[（(]\s*[）)]\s*$/.test(raw.text))item.text+='）'
        }
        item.text=item.text.replace(/[（(]\s*[）)]/g,'（　　）')
        delete item.scores
        items.push(item)
        if(!labelled && i>1) {
          const number=gridNumber(item,ink,i,j)
          if(number) numbers.push(number)
        }
      }
    }
    if(numbers.length>=4) screenGridNumbers(numbers,templates??=gridPrintShapes())
    const bounds={x:(left+r)/2,y:(top+b)/2,w:r-left,h:b-top}
    let row=rows.find(v=>Math.abs(v.top-top)<(ys[1]-t)*.6 && v.right<left)
    if(!row) {
      row={type:'表格',keep:true,y:t,top,left,items:[],grids:[],bounds:[],depth:0}
      rows.push(row)
    }
    row.right=r
    row.width=r-row.left
    row.depth=Math.max(row.depth,ys.length-1+(labelled?1:0))
    row.bounds.push(bounds)
    row.grids.push({...grid,offset:row.items.length,count:items.length,top})
    row.items.push(...items)
  }
  return {lines:lines.filter(i=>!used.has(i)),grids:rows}
}

// Group adjacent prose by baseline before sorting fragments horizontally.
// Use the side with multiple printed lines, leaving the opposite column alone.
function exampleBody(lines,left,right,top,bottom,em) {
  const sides=[[],[]]
  for(const item of lines) {
    if(item.y<top-em*.45 || item.y>bottom+em*.45) continue
    const side=item.x+item.w/2<left-em*.15?0:item.x-item.w/2>right+em*.15?1:-1
    if(side<0) continue
    const rows=sides[side]
    let row=rows.find(r=>Math.abs(r.y-item.y)<em*.5)
    if(!row) {row={y:item.y,items:[]};rows.push(row)}
    row.items.push(item)
  }
  const candidates=sides.map((rows,side)=>{
    const prose=rows.filter(r=>r.items.some(i=>i.conf>.8 && /[\u3400-\u9fffA-Za-z]{3}/.test(i.text)))
    if(prose.length<2) return null
    const distance=Math.min(...prose.flatMap(r=>r.items.map(i=>side?i.x-i.w/2-right:left-i.x-i.w/2)))
    if(distance>em*5) return null
    const items=[]
    for(const [line,row] of rows.sort((a,b)=>a.y-b.y).entries()) {
      for(const item of row.items.sort((a,b)=>a.x-b.x)) {
        item.baseline=line
        items.push(item)
      }
    }
    return {items,side,distance,depth:rows.length}
  }).filter(Boolean)
  return candidates.sort((a,b)=>a.distance-b.distance)[0]
}

// Require aligned high-confidence digits, regular spacing, and rules
// between numeric baselines. Prose or an operator alone is insufficient.
function printedExamples(lines,w,dark) {
  const examples=[],used=new Set()
  for(const op of lines.filter(v=>/^[×+÷−-]\s*\d+$/.test(v.text))) {
    const stack=lines.filter(v=>v===op || (/^\d+$/.test(v.text) && Math.abs(v.x-op.x)<op.w*.46 &&
      v.y>op.y-op.h*1.5 && v.y<op.y+op.h*6)).sort((a,b)=>a.y-b.y)
    if(stack.length<3 || stack[1]!==op || stack.some(i=>used.has(i))) continue
    const step=(stack.at(-1).y-stack[0].y)/(stack.length-1)
    if(stack.some((v,i)=>Math.abs(v.y-stack[0].y-i*step)>step*.32) ||
      stack.reduce((sum,i)=>sum+i.conf,0)/stack.length<.85) continue
    const left=Math.max(0,Math.round(op.x-op.w*.6)),right=Math.min(w,Math.round(op.x+op.w*.6))
    const rules=[]
    for(let y=Math.round(op.y);y<stack.at(-1).y;y++) {
      let start=left
      for(let x=left;x<=right;x++) if(x===right || !dark(x,y)) {
        if(x-start>op.w*.55) {
          const last=rules.at(-1)
          if(last && y-last.end<=2) {
            last.end=y
            if(x-start>last.r-last.l) Object.assign(last,{l:start,r:x,y})
          } else rules.push({l:start,r:x,y,end:y})
        }
        start=x+1
      }
    }
    if(!rules.length || !rules.some(r=>r.y>op.y && r.y<stack[2].y)) continue
    const strokes=rules.map(({l,r,y})=>[l,y,r,y])
    for(let i=1;i<rules.length;i++) {
      const a=rules[i-1],b=rules[i]
      for(const x of [a.l,a.r-1]) {
        let hits=0
        for(let y=a.y;y<=b.y;y++) if(dark(x,y)||dark(x-1,y)||dark(x+1,y)) hits++
        if(hits>(b.y-a.y)*.8) strokes.push([x,a.y,x,b.y])
      }
    }
    const top=stack[0].y-op.h/2,bottom=stack.at(-1).y+op.h/2
    const body=exampleBody(lines.filter(i=>!used.has(i)),left,right,top,bottom,op.h)
    if(!body) continue
    const boxed=strokes.some(([x,y,u,v])=>x===u && v-y>step*.5)
    const reference=body.items.some(i=>/如图|下图|右图|左图|竖式|方框|图中/.test(i.text))
    if(!boxed && !reference && rules.length<2) continue
    const pair=examples.length+1
    const x=Math.min(...body.items.map(i=>i.x-i.w/2))
    const end=Math.max(...body.items.map(i=>i.x+i.w/2))
    examples.push({type:'题干',y:top,keep:true,items:body.items,left:x,width:end-x,pair,depth:body.depth})
    examples.push({type:'示意图',y:top,keep:true,items:stack,left,width:right-left,pair,
      figure:{strokes,top,bottom,count:stack.length,onLeft:!!body.side}})
    for(const item of [...stack,...body.items]) used.add(item)
  }
  return examples
}
