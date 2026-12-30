'use strict'
// Store rectangles in OCR coordinates. Reuse the original photo, including
// after restoring a draft. Only the selected pixels enter the PDF.
function pictureBox(doc,l,t,r,b) {
  l=Math.max(0,l);t=Math.max(0,t);r=Math.min(doc.w,r);b=Math.min(doc.h,b)
  return {x:(l+r)/2,y:(t+b)/2,w:r-l,h:b-t}
}
function pictureCanvas(doc,box,max=2200) {
  const c=document.createElement('canvas')
  const sx=source.width/doc.w,sy=source.height/doc.h
  const w=box.w*sx,h=box.h*sy,scale=Math.min(1,max/Math.max(w,h))
  c.width=Math.max(1,Math.round(w*scale))
  c.height=Math.max(1,Math.round(h*scale))
  c.getContext('2d').drawImage(source,box.x*sx-w/2,box.y*sy-h/2,w,h,0,0,c.width,c.height)
  if(box.printInk) {
    if(box.check && !box.keepTick) clearPronunciationTick(c,source,box.x*sx-w/2,box.y*sy-h/2,w,h)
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
function detectPictures(doc) {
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
    const top=rows[i-1],bottom=rows[i]
    if(top.type!=='示意图' || bottom.type!=='示意图' || top.figure || bottom.figure ||
      top.items.filter(v=>/\d\s*(m|米|km)$/i.test(v.text)).length<2 || bottom.items.length<3) continue
    const labels=[...top.items,...bottom.items]
    const pad=bottom.y-top.y
    const l=Math.min(...labels.map(v=>v.x-v.w/2))-pad*.95
    const r=Math.max(...labels.map(v=>v.x+v.w/2))+pad*1.65
    const t=Math.max(top.y-pad*1.1,rows[i-2]?rows[i-2].y+pad*.5:0)
    const b=Math.min(bottom.y+pad*.54,rows[i+1]?rows[i+1].y-pad*.5:h)
    if(t>=top.y || b<=bottom.y) continue
    const box=pictureBox(doc,l,t,r,b)
    reserved.push(box)
    added.push(pictureRow(box))
  }
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')
  ctx.drawImage(source,0,0,w,h)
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
}

function pictureControls(group,row) {
  const bar=document.createElement('div')
  bar.className='picture-tools'
  const edit=document.createElement('button')
  edit.textContent='重新框选'
  edit.onclick=()=>openPicture(row)
  if(!row.redraw) {
    const thumb=pictureCanvas(draft,row.clip,420)
    thumb.className='picture-thumb'
    group.append(thumb)
    bar.append(edit)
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
    hint.textContent='请检查截图里的手写痕迹。图内文字不重复排版。'
    group.append(hint)
  }
}

function openPicture(row) {
  const dialog=$('pictureDialog'),c=$('picturePicker'),pen=c.getContext('2d')
  const doc=draft,apply=$('applyPicture')
  let selection=row?.clip,start
  c.width=doc.w;c.height=doc.h
  function draw() {
    pen.drawImage(source,0,0,c.width,c.height)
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
    if(!row) {
      row=pictureRow(selection)
      const index=doc.rows.push(row)-1
      if(doc.layout) {
        const groups=doc.layout.groups
        const pos=groups.findIndex(g=>doc.rows[g.source].y>row.y)
        groups.splice(pos<0?groups.length:pos,0,pageGroup(row,index))
      } else doc.rows.sort((a,b)=>a.y-b.y)
    } else if(row.figure) row.clip=selection
    else Object.assign(row,pictureRow(selection))
    row.keep=true
    if($('partition').checked) syncRegions()
    paperView='print'
    renderParts()
    recentExams.changed()
    $('parts').children[doc.rows.indexOf(row)].scrollIntoView({block:'nearest'})
  }
  draw()
  dialog.showModal()
}
$('addPicture').onclick=()=>openPicture()
