'use strict'
// Group by physical row before deciding which small fragments are answers.
// Coordinates are always relative to the current scan, never to a template.
function examLayout({lines,w,h,ctx},canvas) {
  const rows=[]
  for(const item of lines) {
    const row=rows.at(-1)
    if(!row || Math.abs(item.y-row.y)>Math.min(16,item.h*.44)) rows.push({y:item.y,items:[item]})
    else row.items.push(item)
  }
  const data=ctx.getImageData(0,0,w,h).data
  const dark=(x,y)=>data[4*(Math.round(y)*w+Math.round(x))]<156
  const graphics=[]
  // Long horizontal edges above and below a set of aligned cells identify
  // a table. Project near-vertical edges through all its rows to find columns.
  const rules=[]
  for(let y=1;y<h-1;y++) {
    let from=-1,end=-1
    for(let x=0;x<w;x++) {
      if(dark(x,y) || dark(x,y+1) || dark(x,y-1)) {
        if(from<0) from=x
        end=x
      }
      if(from>=0 && (x-end>4 || x===w-1)) {
        if(end-from>w*.32) {
          const prev=rules.at(-1)
          if(prev && y-prev.last<=3) {
            prev.last=y
            if(end-from>prev.end-prev.from) Object.assign(prev,{from,end,y})
          } else rules.push({from,end,y,last:y})
        }
        from=-1
      }
    }
  }
  for(const row of rows) {
    row.items.sort((a,b)=>a.x-b.x)
    row.text=row.items.map(i=>i.text).join('')
    row.left=Math.min(...row.items.map(i=>i.x-i.w/2))
    row.width=Math.max(...row.items.map(i=>i.x+i.w/2))-row.left
    row.conf=Math.max(...row.items.map(i=>i.conf))
  }
  const tables=[]
  for(let i=0;i<rules.length-1;i++) {
    const a=rules[i],b=rules[i+1]
    if(b.y-a.y<20 || b.y-a.y>95) continue
    const cells=rows.filter(r=>r.y>a.y+4 && r.y<b.y-4)
    if(cells.length!==1 || cells[0].items.length<2) continue
    let table=tables.at(-1)
    if(!table || table.bottom!==a) {
      table={top:a,bottom:b,rows:[],rules:[a]}
      tables.push(table)
    }
    table.rows.push(cells[0])
    table.rules.push(b)
    table.bottom=b
  }
  for(const table of tables) {
    const t=table.top.y,b=table.bottom.y
    const cols=[]
    for(let x=3;x<w-3;x++) {
      let hits=0
      for(let y=t;y<=b;y++) if(dark(x,y)||dark(x-1,y)||dark(x+1,y)||dark(x-2,y)||dark(x+2,y)) hits++
      if(hits<(b-t)*.82) continue
      if(cols.length && x-cols.at(-1).x<16) {
        if(cols.at(-1).hits<hits) cols[cols.length-1]={x,hits}
      } else cols.push({x,hits})
    }
    if(cols.length<3) continue
    for(const {x} of cols) graphics.push([x,t,x,b])
    for(const rule of table.rules) {
      const first=cols.find(c=>c.x>=rule.from-12)||cols[0]
      graphics.push([first.x,rule.y,cols.at(-1).x,rule.y])
    }
    for(const row of table.rows) {
      row.type='表格'
      const grouped=[]
      for(let j=1;j<cols.length;j++) {
        const l=cols[j-1].x,r=cols[j].x
        const cell=row.items.filter(item=>item.x>l && item.x<=r)
        if(!cell.length) continue
        const text=cell.map(i=>i.text).join('').replace(/[（(][\s?？.．\d]{0,8}[）)]/g,'（　　）')
        grouped.push({text,x:(l+r)/2,y:row.y,w:r-l-12,h:24,conf:Math.min(...cell.map(i=>i.conf))})
      }
      row.items=grouped
    }
  }

  // Faint or tilted rules may not survive thresholding. Two matching
  // rows with several aligned cell centers can still define the grid.
  for(let j=1;j<rows.length;j++) {
    const a=rows[j-1],b=rows[j]
    if(a.type || b.type || a.items.length<3 || a.items.length!==b.items.length ||
      b.y-a.y>65 || b.y-a.y<20 || a.width<w*.46 ||
      !a.items.every((v,k)=>Math.abs(v.x-b.items[k].x)<w*.03)) continue
    const gap=(b.y-a.y)/2
    const centers=a.items.map((v,k)=>(v.x+b.items[k].x)/2)
    const borders=centers.slice(1).map((x,k)=>(x+centers[k])/2)
    borders.unshift(Math.max(0,centers[0]*2-borders[0]))
    borders.push(Math.min(w,centers.at(-1)*2-borders.at(-1)))
    for(const x of borders) graphics.push([x,a.y-gap,x,b.y+gap])
    for(const y of [a.y-gap,a.y+gap,b.y+gap]) graphics.push([borders[0],y,borders.at(-1),y])
    for(const row of [a,b]) {
      row.type='表格'
      row.items.forEach((item,k)=>{
        item.x=(borders[k]+borders[k+1])/2
        item.w=borders[k+1]-borders[k]-8
        item.text=item.text.replace(/[（(][\s?？.．\d]{0,8}[）)]/g,'（　　）')
      })
    }
  }

  // Distance labels above a row of place names describe a route. Retain
  // the labels as type and redraw the route as a connected vector diagram.
  for(let i=0;i<rows.length-1;i++) {
    const a=rows[i],b=rows[i+1]
    if(a.type || a.items.filter(item=>/\d\s*(m|米|km)$/i.test(item.text)).length<2 ||
       b.items.length<3 || b.y-a.y>70) continue
    a.type=b.type='示意图'
    const stops=b.items.filter(item=>/[\u3400-\u9fff]/.test(item.text))
    if(stops.length<2) continue
    const y=(a.y+b.y)/2
    graphics.push([stops[0].x,y,stops.at(-1).x,y])
    for(const s of stops) graphics.push([s.x,y-5,s.x,y+5])
  }

  // Find repeated answer squares separately from OCR (which may read 口).
  const cw=760,ch=Math.round(h*cw/w)
  const sample=document.createElement('canvas')
  sample.width=cw;sample.height=ch
  const c=sample.getContext('2d')
  c.drawImage(canvas,0,0,cw,ch)
  const p=c.getImageData(0,0,cw,ch).data
  const d=new Uint8Array(cw*ch)
  for(let y=0;y<ch;y++) for(let x=0;x<cw;x++) {
    const k=y*cw+x
    let peak=0
    for(let j=Math.max(0,x-12);j<=Math.min(cw-1,x+12);j++) peak=Math.max(peak,p[(y*cw+j)*4+1])
    d[k]=Math.max(0,255*(peak-p[k*4+1])/(peak||1)-7)
  }
  const {boxes}=detectChecks(d,cw,ch,new Int32Array(d.length),new Uint8Array(d.length))
  const choices=[]
  for(const box of boxes) {
    const x=(box.left+box.right)*w/(2*cw),y=(box.top+box.bottom)*h/(2*ch)
    const row=rows.find(r=>Math.abs(r.y-y)<15)
    if(!row || row.type || !row.items.some(i=>i.x<x && i.w>40)) continue
    choices.push({row,x})
  }
  for(const row of rows) {
    if(row.type || !row.items.some(i=>/\d.+\d/.test(i.text))) continue
    for(const item of row.items) if(/^[口□☐]$/.test(item.text) && item.w<40 &&
      !choices.some(q=>q.row===row && Math.abs(q.x-item.x)<25)) choices.push({row,x:item.x})
  }
  // Complete a repeated checkbox column when an intersecting tick broke a side.
  for(const {row,x} of choices.slice()) {
    for(const other of rows) {
      if(other===row || Math.abs(row.y-other.y)>50 || other.type ||
        !other.items.some(i=>/[0-9]/.test(i.text) && i.w>45 && Math.abs(i.x+i.w/2-x)<80)) continue
      if(!choices.some(q=>q.row===other && Math.abs(q.x-x)<25)) choices.push({row:other,x})
    }
  }
  for(const {row,x} of choices) {
    row.type='算式'
    row.items=row.items.filter(i=>Math.abs(i.x-x)>16 || i.w>38)
    const r=9
    graphics.push([x-r,row.y-r,x+r,row.y-r],[x+r,row.y-r,x+r,row.y+r],
      [x+r,row.y+r,x-r,row.y+r],[x-r,row.y+r,x-r,row.y-r])
    for(const item of row.items) if(item.x<x && item.x+item.w/2>x-r-3) {
      const left=item.x-item.w/2
      item.w=x-r-5-left;item.x=left+item.w/2
    }
  }
  const header=rows.find(r=>r.y<h*.32 && /姓名|学号|班级/.test(r.text))
  const first=rows.find(r=>r.left<w*.22 && r.width>w*.22 && r.conf>.7 && r.y>(header?.y||0))
  const structured=rows.filter(r=>r.left<w*.22 && r.width>w*.47 && /[\u3400-\u9fff]{3}/.test(r.text)).length>=3
  let previous
  for(const row of rows) {
    const {text,conf,left,width,y}=row
    const chinese=(text.match(/[\u3400-\u9fff]/g)||[]).length
    const continuation=previous && previous.type==='题干' && y-previous.y<55 && left<w*.24
    const probableAnswer=structured && (/(^|[，。\d=])答[：:他可展]/.test(text) || /^[=＝]/.test(text) ||
      (row.items.length>1 && row.items.some(i=>/^[=＝]|^答[：:]/.test(i.text))) ||
      (row.items.length>1 && row.items.some(i=>i.conf<.74) && /[=:]/.test(text)) ||
      (/^[二(（]\d/.test(text) && /[=分]/.test(text)) || (conf<.91 && width>w*.4 && left>w*.16))
    if(row===header) {
      row.type='信息栏'
      row.items=[{x:w/2,y,w:w*.62,h:24,text:['班级','姓名','学号'].filter(label=>text.includes(label)).map(s=>s+' __________').join('     '),conf:1}]
    } else if(!row.type) {
      if(y<(header?.y||first?.y||0) && y>h*.025 && chinese>=2 && conf>.68) row.type='标题'
      else if(/^\d{1,2}[.．、]/.test(text) && left<w*.22 && chinese>=4) row.type='题干'
      else if(probableAnswer || /^答[：:]/.test(text) || y<h*.02) row.type='答题区'
      else if(!structured && conf>.63) row.type='题干'
      else if(left<w*.24 && chinese>=3 && (width>w*.45 || continuation || conf>.88 && width>w*.19)) row.type='题干'
      else if(row.items.length>=2 && row.items.filter(i=>/\d.+\d/.test(i.text) && i.conf>.85).length>=2) row.type='算式'
      else row.type='答题区'
    }
    if(row.type==='题干' && row.items.length>1) row.items=row.items.filter(i=>i.conf>.54 || i.text.length>1)
    if(row.type==='题干' && /[“‘][”’"]/.test(text) && choices.length>=2 && /画/.test(text)) {
      for(const item of row.items) item.text=item.text.replace(/[“‘][”’"]/,'“√”')
    }
    row.keep=row.type!=='答题区'
    for(const i of row.items) {
      i.y=row.y
      i.text=i.text.replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1')
    }
    previous=row
  }
  // Equalize title and header width independently of camera perspective.
  for(const row of rows) if(row.type==='标题' && row.items.length===1) {
    row.items[0].x=w/2
    row.items[0].w=Math.max(row.items[0].w,w*.52)
  }
  return {w,h,rows:rows.filter(r=>r.items.length),graphics}
}
