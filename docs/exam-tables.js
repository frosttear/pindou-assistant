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
  return grids
}

async function readGrids(grids,lines,ctx,read,progress) {
  const used=new Set(),rows=[]
  for(const grid of grids.sort((a,b)=>a.xs[0]-b.xs[0])) {
    const {xs,ys}=grid
    const l=xs[0],r=xs.at(-1),t=ys[0],b=ys.at(-1)
    const items=[]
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
        const cell=lines.filter(v=>v.y>ys[i-1] && v.y<ys[i] && v.x>=a && v.x<z).sort((p,q)=>p.x-q.x)
        for(const v of cell) used.add(v)
        const box={x:(a+z)/2,y,w:z-a-4,h:h-4,slope:0}
        let result=cell[0]
        if(cell.length!==1 || result.conf<.8 || result.w>z-a+6 || /[()（）]/.test(result.text)) {
          const pixels=ctx.getImageData(a+4,ys[i-1]+4,z-a-8,h-8).data
          let count=0
          for(let k=0;k<pixels.length;k+=4) if(pixels[k]<142) count++
          if(count>=6) {
            const first=await read(box,false)
            const other=await read(box,true)
            if(first.text.trim()) compareReadings(first,other)
            result=first.text.trim()?first:other
          } else result=null
        }
        const item={...result,...box,text:result?.text.trim()||'',conf:result?.conf??1,label:j?i+' 行 '+j+' 列':'行标'}
        if(labelled) item.text=item.text.replace(/([0-9）)])[Xx](?=[（(])/g,'$1×').replace(/^（[Xx×]（/,'（）×（')
        item.text=item.text.replace(/[（(]\s*[）)]/g,'（　　）')
        delete item.scores
        items.push(item)
      }
    }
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
