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

// Preserve a printed worked example when the adjacent prompt refers to it.
// Require aligned numbers, an operator and horizontal rules in the source.
function printedExamples(lines,w,dark) {
  const examples=[]
  for(const op of lines.filter(v=>v.x>w*.55 && /^[×+÷−-]\d+$/.test(v.text))) {
    const near=lines.filter(v=>v.x+v.w/2<op.x-op.w*.4 && Math.abs(v.y-op.y)<op.h*3)
    if(!near.some(v=>/竖式|方框/.test(v.text))) continue
    const stack=lines.filter(v=>v===op || (/^\d+$/.test(v.text) && Math.abs(v.x-op.x)<op.w*.4 &&
      v.y>op.y-op.h*1.5 && v.y<op.y+op.h*5)).sort((a,b)=>a.y-b.y)
    if(stack.length<4 || stack[1]!==op) continue
    const left=Math.round(op.x-op.w*.6),right=Math.round(op.x+op.w*.6)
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
    if(rules.length<2) continue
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
    const body=lines.filter(v=>v.x+v.w/2<op.x-op.w*.4 && v.y>=top-op.h*.45 && v.y<=bottom+op.h*.45)
    if(!body.length) continue
    const items=[...body,...stack]
    const x=Math.min(...items.map(i=>i.x-i.w/2))
    examples.push({type:'示意图',y:top,keep:true,items,left:x,width:right-x,figure:{strokes,top,bottom,count:stack.length}})
  }
  return examples
}
