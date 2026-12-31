'use strict'
// Each panel has its own centre: OCR reflow and paper margins change the
// position of the same question. Keep centres in page coordinates.
;(()=>{
  const brand=$('examBrand').textContent.trim()
  const dialog=$('shareDialog'),preview=$('sharePreview'),anchor=$('shareAnchor')
  const zoom=$('shareZoom'),mask=$('shareMask'),status=$('shareStatus')
  const save=$('saveShare'),send=$('sendShare'),inspect=$('inspectShare')
  const pad=28,gap=22,width=844,label=60,top=100
  let page,panels,anchors,mode,drag,file,timer,frame,revision=0

  // Fixed QR v4-M for https://frosttear.github.io/pindou-assistant/exam.html
  // One 33-bit row per number, without the quiet zone. No network request
  // or user data (including the current query string) goes into the code.
  const qr=[
    0x1fc89f67f,0x104de0541,0x1755a1c5d,0x175e7855d,0x1751afb5d,0x105734d41,
    0x1fd55557f,0x001965800,0x17c7f947c,0x0d2f1ba6f,0x064e31c56,0x092954f9f,
    0x0d43074bb,0x1c2ff7ecf,0x074a00dde,0x159e50ee4,0x195e0a6b1,0x142c4f26d,
    0x047279836,0x1fb39fafc,0x15cdd079a,0x1517e7ac9,0x12737c89e,0x15b327d6d,
    0x1f556e5f2,0x0016d7d15,0x1fc334b56,0x105063f1d,0x175b865fb,0x17517a897,
    0x175c091ec,0x10421589c,0x1fdb4a32a
  ].map(row=>row.toString(2).padStart(33,'0'))
  function drawQr(c,cx,cy,size) {
    // Snap modules to whole output pixels, including on downscaled long pages.
    const module=Math.max(1,Math.round(size/(qr.length+8)))
    const side=(qr.length+8)*module
    c.save()
    c.resetTransform()
    c.translate(Math.round(cx-side/2),Math.round(cy-side/2))
    c.fillStyle='white'
    c.fillRect(0,0,side,side)
    c.fillStyle='black'
    qr.forEach((row,y)=>{
      for(let x=0;x<row.length;x++) if(row[x]==='1') c.fillRect((x+4)*module,(y+4)*module,module,module)
    })
    c.restore()
  }

  // Opaque tiles, independent of ink colour. Use a fixed tile pattern for
  // preview and export. Draw on whole pixels so no stroke shows at seams.
  const shades=Array.from({length:512},()=>{
    const g=125+Math.floor(Math.random()*9)*13
    return 'rgb('+g+','+g+','+(g+3)+')'
  })
  function mosaic(c,p,rects) {
    if(!rects.length) return
    const {a,d,e,f}=c.getTransform()
    const step=Math.max(2,Math.round(p.w*a/128))
    c.save()
    c.resetTransform()
    for(const [x,y,w,h,captions] of rects) {
      const l=Math.floor(e+x*a),t=Math.floor(f+y*d)
      const r=Math.ceil(e+(x+w)*a),b=Math.ceil(f+(y+h)*d)
      for(let j=t,row=0;j<b;j+=step,row++) for(let i=l,col=0;i<r;i+=step,col++) {
        c.fillStyle=shades[(row*137+col)%shades.length]
        c.fillRect(i,j,Math.min(step,r-i),Math.min(step,b-j))
      }
      // With no reliable label positions (e.g. an old merged OCR box),
      // restore only the printed field names on top of the opaque cover.
      if(captions?.length) {
        const size=(b-t)*.64
        c.font='600 '+size+'px sans-serif'
        c.textAlign='left'
        for(const [k,label] of captions.entries()) {
          const left=l+(r-l)*(.08+k*.86/captions.length)
          const width=Math.min((r-l)*.65/captions.length,c.measureText(label).width+size*.6)
          c.fillStyle='white';c.fillRect(left,t,width,b-t)
          c.fillStyle='#272335';c.fillText(label,left+size*.2,t+(b-t)*.74,width-size*.4)
        }
      }
    }
    c.restore()
  }
  // Keep printed labels, brackets and blank lines on the electronic sheet.
  function coverText(rects,b,text,at) {
    const labels=identityLabels(text)
    const hide=(from,to)=>{
      const value=text.slice(from,to)
      const first=value.search(/[^\s_:：()（）＿]/)
      if(first<0) return
      const end=value.replace(/[\s_()（）＿]+$/,'').length
      const x=at(text.slice(0,from+first))
      rects.push([x,b.y-b.size*.72,at(text.slice(0,from+end))-x,b.size*1.44])
    }
    if(!labels.length) hide(0,text.length)
    for(const [i,m] of labels.entries()) hide(m.index+m[0].length,labels[i+1]?.index??text.length)
  }
  // Combine OCR with printed label matches. Values stop before the following
  // label. For old records, use the original boxes rather than PDF positions.
  function photoMasks(doc,bands) {
    const rects=[]
    const fields=shapes?.fields
    const first=fields?.indexOf(2)??-1
    let strokes
    if(first>=0) {
      const {w,h,labels}=shapes
      strokes=[Math.floor(first/w)/h,(Math.floor(fields.lastIndexOf(2)/w)+1)/h,labels]
      bands.unshift(strokes)
    }
    for(const band of bands) {
      const [a,b]=band
      const centre=(a+b)/2,labels=[],captions=new Set()
      function add(box) {
        const [l,r]=box
        if(labels.some(q=>q[0]<r && q[1]>l)) return
        labels.push(box)
      }
      for(const [top,bottom,boxes] of bands) {
        if(centre>=top && centre<=bottom) boxes?.forEach(add)
      }
      for(const row of doc.rows) {
        if(row.y/doc.h<a || row.y/doc.h>b || !identityLabel(row)) continue
        const fields=identityLabels(row.text||row.items.map(i=>i.text).join(''))
        for(const field of fields) captions.add(field[0].replace(/\s/g,''))
        if(!row.bounds?.length) continue
        const bounds=row.bounds.slice().sort((i,j)=>i.x-j.x)
        if(fields.length!==bounds.length) continue
        for(const [i,box] of bounds.entries()) {
          const l=box.x-box.w/2
          const length=fields[i][0].trim().length
          add([l/doc.w,(l+Math.min(box.w,box.h*.82*length))/doc.w,(l+box.w)/doc.w,fields[i][0].replace(/\s/g,'')])
        }
      }
      labels.sort((u,v)=>u[0]-v[0])
      if(!labels.length || [...captions].some(caption=>!labels.some(box=>box[3]===caption))) {
        rects.push([a,b,0,1,[...captions]])
        continue
      }
      for(const [i,[l,r,end]] of labels.entries()) {
        if(band===strokes && !strokes[2]?.includes(labels[i])) continue
        const right=Math.min(labels[i+1]?.[0]??1,Math.max(end,r+3.5*(r-l)))
        if(right>r) rects.push([a,b,r,right])
      }
    }
    return rects
  }

  function prepare(doc,layout) {
    page=layout
    panels=[
      {w:source.width,h:source.height,draw:c=>c.drawImage(source,0,0),masks:[]},
      {w:page.pw,h:page.ph,draw:page.draw,masks:[]}
    ]
    // Include older drafts, ignored rows and the original photo's paired
    // label detector. Photo eraser settings do not control share privacy.
    const bands=[...(doc.privacyBands||[]),...identityBands(doc.rows,doc.h,doc.w)]
    const privateIds=new Set()
    panels[1].draw=(c,textMasks)=>page.draw(c,(block,text,at)=>{
      if(mask.checked && privateIds.has(block.id)) coverText(textMasks,block,text,at)
    })
    for(const [a,b,l,r,captions] of photoMasks(doc,bands)) {
      panels[0].masks.push([l*source.width,a*source.height,(r-l)*source.width,(b-a)*source.height,captions])
      // An original-photo crop may also appear in the typeset panel.
      for(const pic of page.pictures) {
        const clip=pic.clip,top=clip.y-clip.h/2,left=clip.x-clip.w/2
        const start=Math.max(top,a*doc.h),end=Math.min(top+clip.h,b*doc.h)
        const x=Math.max(left,l*doc.w),right=Math.min(left+clip.w,r*doc.w)
        if(start<end && x<right) panels[1].masks.push([
          pic.x+(x-left)*pic.w/clip.w,pic.y+(start-top)*pic.h/clip.h,
          (right-x)*pic.w/clip.w,(end-start)*pic.h/clip.h
        ])
      }
    }
    const byId=new Map()
    for(const b of page.blocks) {
      if(!byId.has(b.id)) byId.set(b.id,b.y)
    }
    for(const b of page.pictures) if(!byId.has(b.id)) byId.set(b.id,b.y+b.h/2)
    anchors=[]
    anchor.replaceChildren()
    for(const row of page.groups) {
      const y=byId.get(row.id)
      if(y==null || !Number.isFinite(row.y)) continue
      if(identityLabel(row) || bands.some(([a,b])=>row.y/doc.h>=a && row.y/doc.h<=b)) {
        privateIds.add(row.id)
        continue
      }
      const name=row.items.map(i=>i.text).join(' ').trim().slice(0,26)||row.type
      anchor.add(new Option(name,String(anchors.length)))
      anchors.push([row.y/doc.h*source.height,y])
    }
    if(!anchors.length) {
      anchor.add(new Option('页面中央','0'))
      anchors.push(panels.map(p=>p.h/2))
    }
    anchor.selectedIndex=anchors.reduce((best,a,i)=>Math.abs(a[1]-page.ph/2)<Math.abs(anchors[best][1]-page.ph/2)?i:best,0)
    $('shareMaskRow').hidden=!panels.some(p=>p.masks.length)
    mask.checked=true
    selectMode('detail')
  }
  function reset() {
    zoom.value='105'
    panels.forEach((p,i)=>{p.x=p.w/2;p.y=anchors[anchor.selectedIndex][i]})
    redraw()
  }
  function selectMode(value) {
    mode=value
    for(const b of $('shareModes').children) b.setAttribute('aria-pressed',b.value===mode)
    $('shareCrop').hidden=mode!=='detail'
    preview.classList.toggle('detail',mode==='detail')
    $('shareView').scrollTop=0
    if(panels[0].x==null) reset()
    else redraw()
  }
  function geometry() {
    const side=mode==='pair',detail=mode==='detail'
    const footer=side?350:detail?175:215
    let bottom=top
    for(const [i,p] of panels.entries()) {
      p.left=pad+(side?i*(width+gap):0)
      p.top=(side?top:bottom)+label
      p.height=detail?354:Math.round(width*p.h/p.w)
      p.scale=detail?Math.max(width/p.w,p.height/p.h)*Number(zoom.value)/100:width/p.w
      bottom=Math.max(bottom,p.top+p.height+gap)
    }
    return [side?2*pad+2*width+gap:900,bottom-gap+footer,footer]
  }
  function paint(canvas,scale) {
    const [w,h,footer]=geometry()
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    const c=canvas.getContext('2d')
    c.scale(scale,scale)
    c.imageSmoothingQuality='high'
    const ink='#241943',purple='#643ade'
    const text=(str,x,y,size,color=ink,weight=650,align='left')=>{
      c.font=weight+' '+size+'px system-ui, "Noto Sans CJK SC", sans-serif'
      c.textAlign=align;c.fillStyle=color;c.fillText(str,x,y)
    }
    const bg=c.createLinearGradient(0,0,w,h)
    bg.addColorStop(0,'#f1edff');bg.addColorStop(1,'#ded8ff')
    c.fillStyle=bg;c.fillRect(0,0,w,h)
    c.save()
    c.translate(pad+2,31);c.scale(4,4);c.fillStyle=purple
    c.fill(new Path2D($('examBrand').querySelector('svg path').getAttribute('d')))
    c.restore()
    text(brand+' · 试卷去手写',pad+68,67,37)
    text('写过的试卷，再练一次',w-pad,64,27,purple,650,'right')
    for(const [i,p] of panels.entries()) {
      c.save()
      c.translate(p.left,p.top)
      c.beginPath();c.roundRect(0,-label,width,p.height+label,18);c.clip()
      c.fillStyle='white';c.fillRect(0,-label,width,p.height+label)
      c.fillStyle=i?purple:'#484264';c.beginPath();c.roundRect(15,-49,118,38,10);c.fill()
      text(i?'处理后':'处理前',74,-21,24,'white',700,'center')
      text(i?'电子试卷':'原始照片',150,-20,25)
      c.beginPath();c.rect(0,0,width,p.height);c.clip()
      const offset=(span,n,centre)=>mode!=='detail'?0:Math.min(0,Math.max(span-n*p.scale,span/2-centre*p.scale))
      const x=offset(width,p.w,p.x),y=offset(p.height,p.h,p.y)
      if(mode==='detail') {
        p.x=(width/2-x)/p.scale;p.y=(p.height/2-y)/p.scale
      }
      c.translate(x,y);c.scale(p.scale,p.scale)
      const covers=p.masks.slice()
      c.save();p.draw(c,covers);c.restore()
      if(mask.checked) mosaic(c,p,covers)
      c.restore()
    }
    const factor=footer/175,mid=h-footer/2
    drawQr(c,(w/2-216*factor)*scale,mid*scale,143.5*factor*scale)
    text('扫码打开'+brand,w/2-112*factor,mid-5*factor,36*factor,ink,750)
    text('上传试卷照片，生成可编辑的电子版',w/2-112*factor,mid+38*factor,25*factor,'#5a498e',550)
  }
  // Encode before the tap so file sharing retains the browser's user activation.
  function redraw() {
    const id=++revision
    clearTimeout(timer);cancelAnimationFrame(frame)
    inspect.disabled=save.disabled=send.disabled=true
    file=null
    status.textContent='正在生成…'
    $('sharePercent').textContent=zoom.value+'%'
    frame=requestAnimationFrame(()=>{
      try {
        const [,h]=geometry()
        paint(preview,mode==='detail'?1.25:Math.min(.8,4600/h))
        if(!drag) timer=setTimeout(()=>encode(id),150)
      } catch {status.textContent='绘制失败，请重新打开。'}
    })
  }
  async function encode(id) {
    const out=document.createElement('canvas')
    try {
      const [w,h]=geometry()
      // Limit both the longest edge and total memory on mobile Safari.
      const scale=Math.min(2,7800/Math.max(w,h),Math.sqrt(12000000/(w*h)))
      paint(out,scale)
      const blob=await new Promise(resolve=>out.toBlob(resolve,'image/png'))
      if(id!==revision) return
      if(!blob) throw Error()
      file=new File([blob],brand+'-试卷前后对比.png',{type:'image/png'})
      status.textContent=out.width+' × '+out.height+' PNG'
      inspect.disabled=save.disabled=false
      send.hidden=true
      if(navigator.share && navigator.canShare?.({files:[file]})) send.hidden=false
      send.disabled=false
    } catch {
      if(id===revision) status.textContent='生成失败，请切换版式重试。'
    } finally {out.width=out.height=1}
  }
  $('shareCompare').onclick=async()=>{
    if(!draft || $('downloadPdf').disabled) return
    const id=++revision,doc=draft
    send.hidden=$('shareCrop').hidden=$('shareMaskRow').hidden=$('shareModes').hidden=true
    status.textContent='正在准备排版…'
    preview.hidden=true
    dialog.showModal()
    try {
      const layout=await nativeExam.sharePage(doc)
      if(id!==revision || doc!==draft) return
      $('shareModes').hidden=false
      prepare(doc,layout)
      preview.hidden=false
    } catch(error) {
      if(id===revision) status.textContent=error.message||'无法生成对比图。'
    }
  }
  $('closeShare').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    revision++;clearTimeout(timer);cancelAnimationFrame(frame)
    page=panels=drag=file=null
    inspect.disabled=save.disabled=send.disabled=true
    anchor.replaceChildren()
    preview.width=preview.height=1
  }
  for(const b of $('shareModes').children) b.onclick=()=>selectMode(b.value)
  anchor.onchange=$('shareReset').onclick=reset
  zoom.oninput=mask.onchange=redraw
  preview.onpointerdown=e=>{
    if(mode!=='detail' || !panels || drag || e.button!==0) return
    const box=preview.getBoundingClientRect(),units=900/box.width
    const y=(e.clientY-box.top)*units
    const panel=panels.find(p=>y>=p.top && y<=p.top+p.height)
    if(!panel) return
    preview.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,panel,x:e.clientX,y:e.clientY,step:units/panel.scale}
  }
  preview.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return
    drag.panel.x-=(e.clientX-drag.x)*drag.step
    drag.panel.y-=(e.clientY-drag.y)*drag.step
    drag.x=e.clientX;drag.y=e.clientY
    redraw()
  }
  preview.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId) {drag=null;redraw()}
  }
  const viewer=$('shareImage'),image=$('fullShare')
  inspect.onclick=()=>{
    if(!file) return
    image.src=URL.createObjectURL(file)
    image.classList.remove('enlarged')
    $('enlargeShare').textContent='放大'
    viewer.showModal()
    image.parentElement.scrollTo(0,0)
  }
  $('backShare').onclick=()=>viewer.close()
  $('enlargeShare').onclick=()=>{
    $('enlargeShare').textContent=image.classList.toggle('enlarged')?'适应宽度':'放大'
  }
  viewer.onclose=()=>{
    URL.revokeObjectURL(image.src)
    image.removeAttribute('src')
  }
  save.onclick=()=>{
    if(!file) return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(file);a.download=file.name;a.target='_blank';a.rel='noopener'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }
  send.onclick=async()=>{
    if(!file) return
    try {await navigator.share({files:[file]})}
    catch(error) {
      if(error.name!=='AbortError') status.textContent='分享不可用，请保存后发送。'
    }
  }
})()
