'use strict'
const questionFrame=window.frameElement?.id==='practiceEditor'
const $ = id => document.getElementById(id)
document.querySelectorAll('[data-i]').forEach(el => el.insertAdjacentHTML('afterbegin',icons[el.dataset.i]))
const source = $('source'), result = $('result')
const original = source.getContext('2d',{willReadFrequently:true})
const output = result.getContext('2d')
const clean = document.createElement('canvas')
const panes = [...document.querySelectorAll('.pane')]
const scrolls = [...document.querySelectorAll('.scroll')]
let strokes = [], tool = 0, view = 2, zoom = 1, drag, fileName = '示例试卷'
let regionsMask, shapes, raw, paper, columns, tile, pending

// Estimate paper tint and illumination from the brightest pixels in each tile.
function measurePaper(raw) {
  const {width:w,height:h}=raw
  const tile = Math.max(24,Math.round(Math.max(w,h)/48))
  const columns = Math.ceil(w/tile)
  const paper = new Uint8ClampedArray(columns*Math.ceil(h/tile)*3)
  const d = raw.data
  for(let y=0;y<h;y+=tile) for(let x=0;x<w;x+=tile) {
    const samples=[]
    for(let j=y;j<Math.min(h,y+tile);j+=2) for(let i=x;i<Math.min(w,x+tile);i+=2)
      samples.push((j*w+i)*4)
    samples.sort((a,b)=>d[a+1]-d[b+1])
    const k=samples[Math.floor(samples.length*.65)]
    paper.set(d.subarray(k,k+3),3*(y/tile*columns+x/tile))
  }
  return {tile,columns,paper}
}

const shapeHint=$('shapeTip').textContent
function processSheet() {
  clearTimeout(pending)
  pending=null
  const ink=$('ink').checked, pencil=$('pencil').checked
  const pen=$('pen').checked, minBlue=Number($('sensitivity').value)/255
  const shape=$('shape').checked
  const identity=$('identity').checked,ticks=$('ticks').checked
  const zone=regionsMask,structured=shape || !!zone
  $('extraOptions').hidden=!structured
  if(structured && (!shapes || (shape && !shapes.mask))) shapes=handwritingMask(source,shape)
  $('shapeTip').textContent=shape?'请核对姓名、学号和题号。叠在一起的笔画可能残留或误擦。':shapeHint
  const cutoff=0.66-Number($('strength').value)*0.0044
  const white=!!zone?.cleanMask && $('whitePaper').checked
  renderClean(clean,zone,shapes,{white,restore:white?cleanPaper:null,shape,ink,pencil,pen,minBlue,identity,ticks,cutoff,boxes:$('boxes').checked})
  if(white) {
    originalPattern=output.createPattern(cleanPaper,'no-repeat')
    paperPattern='#fff'
  } else if(paperPattern==='#fff') resetPatterns()
  redraw()
}

// The editable repair layer and both clean previews share the same second
// pass. Protect print and diagrams, remove remaining answer regions.
function renderClean(clean,zone,shapes,{shape=false,ink=true,pencil=true,pen=true,minBlue=10/255,
  identity=true,ticks=true,cutoff=.462,boxes:fixBoxes=true,white=!!zone?.cleanMask,restore}={}) {
  const {width:w,height:h,data:d}=raw
  const frame=clean.getContext('2d').createImageData(w,h)
  const out=frame.data,structured=shape || !!zone
  if(white)normalizeSheet(raw,out,zone)
  else out.set(d)
  if(restore)restore.getContext('2d').putImageData(frame,0,0)
  const ai=zone?.cleanMask
  const overlay=ai && examHandwriting.unpack(ai)
  // Keep the soft edges of dark print. Colored cores take precedence over
  // the adjacent ink halo so a check mark can cross a printed rule.
  const marks=new Uint8Array(w*h)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=y*w+x,k=i*4,t=3*(Math.floor(y/tile)*columns+Math.floor(x/tile))
    const r=d[k]/(paper[t]||1),g=d[k+1]/(paper[t+1]||1),b=d[k+2]/(paper[t+2]||1)
    const color=Math.max(r,g,b)-Math.min(r,g,b)
    const light=.3*r+.59*g+.11*b
    // Compare blue excess to ink coverage, so antialiased edges of
    // blue-black strokes still match as they fade into the local paper.
    const coverage=1-light
    const blueBlack=pen && coverage>.06 && color<.42*coverage &&
      b-r>minBlue*coverage && b-g>.22*minBlue*coverage && g>=r-.025*coverage
    const position=structured && Math.floor((y+.5)*shapes.h/h)*shapes.w+Math.floor((x+.5)*shapes.w/w)
    const handwritten=shape && shapes.mask[position]
    const region=zone && zone.mask[Math.floor((y+.5)*zone.h/h)*zone.w+Math.floor((x+.5)*zone.w/w)]
    if(zone?.rules) {
      const tone=region===2 || (r-g>.07 && r-b>.025)?255:white?out[k]:255-(1-light-.075)*610
      out[k]=out[k+1]=out[k+2]=tone
      continue
    }
    if(region===2 || (white && region===4)) {marks[i]=2;continue}
    if((region===1 || region===3) && zone.pronunciation) {marks[i]=1;continue}
    if(structured) {
      if(region!==3 && shapes.fields[position]) {
        if(identity) marks[i]=shapes.fields[position]
        continue
      }
      if(shapes.checks[position]) {
        if(ticks) marks[i]=shapes.checks[position]
        continue
      }
      if(region===1 || region===3) {marks[i]=1;continue}
    }
    if(ai && overlay[Math.floor((y+.5)*ai.h/h)*ai.w+Math.floor((x+.5)*ai.w/w)]) {
      marks[i]=2
      continue
    }
    if(zone && !shape && !region && color>.15 && light>.55) continue
    if(shape) {
      if(handwritten || (ink && color>.15)) marks[i]=2
      continue
    }
    if(blueBlack) marks[i]=2
    else if(color>.095) marks[i]=ink?2:0
    else if(light<cutoff) marks[i]=1
    else if(pencil && light<.955) marks[i]=3
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=y*w+x,k=i*4
    if(marks[i]<2) continue
    if(marks[i]===3 && (marks[i-1]===1 || marks[i+1]===1 || marks[i-w]===1 || marks[i+w]===1)) continue
    if(white) {out[k]=out[k+1]=out[k+2]=255;continue}
    const t=3*(Math.floor(y/tile)*columns+Math.floor(x/tile))
    out[k]=paper[t];out[k+1]=paper[t+1];out[k+2]=paper[t+2]
  }
  if(white) {
    clearPhotoEdges(frame,zone,d)
    if(identity)clearRuledFields(frame,zone)
  }
  clean.getContext('2d').putImageData(frame,0,0)
  if(zone?.answerLines?.length || zone?.answerCells?.length) {
    const ctx=clean.getContext('2d')
    ctx.save()
    ctx.scale(w/zone.w,h/zone.h)
    ctx.strokeStyle='#444'
    ctx.lineWidth=Math.max(1.8,1.25*zone.w/w)
    ctx.fillStyle='#333'
    ctx.textBaseline='middle'
    for(const cell of zone.answerCells) {
      ctx.font=cell.h*.66+'px serif'
      ctx.fillText('(',cell.x-cell.w*.4,cell.y)
      ctx.fillText(')',cell.x+cell.w*.32,cell.y)
    }
    for(const [l,y,r,end] of zone.answerLines) {
      ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(r,end);ctx.stroke()
    }
    ctx.restore()
  }
  if(zone?.rules) {
    const pen=clean.getContext('2d')
    pen.save()
    pen.scale(w/zone.w,h/zone.h)
    pen.strokeStyle='#555'
    pen.lineWidth=1.4
    pen.beginPath()
    for(const [a,y,b] of zone.rules) {pen.moveTo(a,y);pen.lineTo(b,y)}
    pen.stroke()
    pen.restore()
  } else if(structured && fixBoxes) {
    const boxes=zone?shapes.boxes.filter(b=>{
      const x=Math.floor((b.left+b.right)*zone.w/(2*shapes.w))
      const y=Math.floor((b.top+b.bottom)*zone.h/(2*shapes.h))
      return zone.mask[y*zone.w+x]!==2
    }):shapes.boxes
    repairBoxes(clean.getContext('2d'),{...shapes,boxes},ticks,(x,y)=>{
      const t=3*(Math.floor(y/tile)*columns+Math.floor(x/tile))
      return white?[255,255,255]:Array.from(paper.subarray(t,t+3))
    })
  }
  if(ai) {
    // Put back the original panels before cleaning construction lines.
    const ctx=clean.getContext('2d')
    for(const box of zone.diagrams) {
      const x=(box.x-box.w/2)*w/zone.w,y=(box.y-box.h/2)*h/zone.h
      const width=box.w*w/zone.w,height=box.h*h/zone.h
      if(white) {
        const crop=pictureCanvas(zone,box,Math.max(width,height),undefined,{source,raw,paper,columns,tile})
        ctx.drawImage(crop,x,y,width,height)
      } else if(box.geometry && !box.original) {
        const crop=document.createElement('canvas')
        crop.width=Math.ceil(width);crop.height=Math.ceil(height)
        crop.getContext('2d').drawImage(source,x,y,width,height,0,0,crop.width,crop.height)
        const k=3*(Math.floor(box.y*h/zone.h/tile)*columns+Math.floor(box.x*w/zone.w/tile))
        const tint='#'+Array.from(paper.subarray(k,k+3),v=>v.toString(16).padStart(2,'0')).join('')
        cleanGeometry(crop,box,tint,0,constructionMask(box,zone,source))
        ctx.drawImage(crop,x,y,width,height)
      } else ctx.drawImage(source,x,y,width,height,x,y,width,height)
    }
  }
}

// Estimate illumination on the unmodified page. A sliding window avoids
// a full-resolution integral image and the seams of per-tile thresholds.
// Use the local spread to compensate for dark type biasing the mean.
// Keep continuous tones at stroke edges, especially around thin rules.
function normalizeSheet({width:w,height:h,data:d},out,zone) {
  const radius=Math.max(6,Math.round(Math.min(w,h)*.011))
  const sum=new Float64Array(w),sq=new Float64Array(w)
  function row(y,sign) {
    for(let x=0,k=y*w*4;x<w;x++,k+=4) {
      const g=(d[k]+2*d[k+1]+d[k+2])*.25
      sum[x]+=sign*g;sq[x]+=sign*g*g
    }
  }
  for(let i=0;i<Math.min(radius,h);i++)row(i,1)
  for(let y=0;y<h;y++) {
    if(y+radius<h)row(y+radius,1)
    if(y>radius)row(y-radius-1,-1)
    const ny=Math.min(h,y+radius+1)-Math.max(0,y-radius)
    const line=Math.floor((y+.5)*zone.h/h)*zone.w
    let total=0,squares=0
    for(let x=0;x<Math.min(radius,w);x++){total+=sum[x];squares+=sq[x]}
    for(let x=0,k=4*y*w;x<w;x++,k+=4) {
      if(x+radius<w){total+=sum[x+radius];squares+=sq[x+radius]}
      if(x>radius){total-=sum[x-radius-1];squares-=sq[x-radius-1]}
      const n=ny*(Math.min(w,x+radius+1)-Math.max(0,x-radius))
      const mean=total/n,sd=Math.sqrt(Math.max(0,squares/n-mean*mean))
      const light=Math.min(255,mean+.48*sd)
      const g=(d[k]+2*d[k+1]+d[k+2])*.25
      const region=zone.mask[line+Math.floor((x+.5)*zone.w/w)]
      const print=region===1 || region===3
      const contrast=(light-g)*220/Math.max(100,light)
      // Sharpen only on the dark side of a confirmed ink edge. A global
      // unsharp mask would amplify grain and show-through on blank paper.
      let edge=0
      if(print && contrast>22 && x>0 && x<w-1 && y>0 && y<h-1) {
        const near=(d[k-3]+d[k+5]+d[k+1-4*w]+d[k+1+4*w])*.25
        edge=Math.min(20,Math.max(0,near-g)*.3)
      }
      const gain=Math.max(1.16,2.1-sd*.014)
      const tone=255-(contrast-(print?11:26))*gain-edge
      out[k]=out[k+1]=out[k+2]=tone
      out[k+3]=255
    }
  }
}

// Ignore the desk past the top or bottom of a photographed page. Require
// both a broad dark margin and a clear gutter before any detected content.
function clearPhotoEdges({data:d,width:w,height:h},zone,photo) {
  for(const step of [1,-1]) {
    let outside=false,gap=0
    for(let n=0;n<h*.14;n++) {
      const y=step===1?n:h-1-n
      const row=Math.floor((y+.5)*zone.h/h)*zone.w
      if(zone.mask.subarray(row,row+zone.w).some(v=>v===1 || v===3))break
      let dark=0,ink=0
      for(let k=4*y*w+1;k<4*(y+1)*w;k+=4) {
        if(photo[k]<75)dark++
        if(d[k]<205)ink++
      }
      if(n<h*.025 && dark>w*.18)outside=true
      if(n===0 && ink>w*.02 && ink<w*.1)outside=true
      if(!outside)continue
      gap=ink===0 && dark<w*.01?gap+1:0
      if(gap>=Math.max(4,w*.008)){
        if(step===1)d.fill(255,0,4*y*w)
        else d.fill(255,4*y*w)
        break
      }
    }
  }
}

// A ruled header can include more than the two fields recognised by
// shape. Start after each OCR label and require an actual long underline.
// Work above the rule only, leaving the label and the printed line intact.
function clearRuledFields({data:d,width:w,height:h},zone) {
  for(const [a,b,labels] of zone.headers||[]) {
    if(!labels)continue
    const top=Math.max(0,Math.round(a*h))
    for(const [l,r,end] of labels) {
      const size=(r-l)*w
      const x=Math.ceil(r*w+size*.42),right=Math.min(w,Math.floor(end*w))
      if(right-x<size)continue
      for(let y=Math.min(h-1,Math.floor(b*h));y>(a+b)*h/2;y--) {
        let count=0
        for(let i=x;i<right;i++)if(d[4*(y*w+i)+1]<204)count++
        if(count<(right-x)*.8)continue
        const bottom=y-Math.max(1,Math.round(h/600))
        for(let j=top;j<bottom;j++)d.fill(255,4*(j*w+x),4*(j*w+right))
        break
      }
    }
  }
}

function cleanRegions(doc) {
  const zone=buildRegionMask(doc,source)
  if(zone && doc.cleanMask) {
    zone.cleanMask=doc.cleanMask
    zone.headers=(doc.privacyBands||[]).filter(([a,b])=>doc.rows.some(row=>
      row.keep && row.type==='信息栏' && row.y/doc.h>=a && row.y/doc.h<=b))
    zone.diagrams=doc.rows.filter(r=>r.keep && r.clip).map(r=>r.clip)
  }
  return zone
}

function paint(stroke,a,b,pen=output,restore=originalPattern,erase=paperPattern) {
  pen.lineCap='round'
  pen.lineWidth=stroke.width
  if(stroke.geometry) {
    if(a===b) return
    pen.strokeStyle='#333'
    pen.beginPath()
    if(stroke.geometry===4) pen.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1])
    else {
      pen.moveTo(...a)
      pen.lineTo(...b)
      pen.stroke()
    }
    return
  }
  pen.strokeStyle=stroke.restore?restore:erase
  pen.beginPath()
  if(a===b) {
    pen.fillStyle=pen.strokeStyle
    pen.arc(...a,stroke.width/2,0,Math.PI*2)
    pen.fill()
  } else {
    pen.moveTo(...a)
    pen.lineTo(...b)
    pen.stroke()
  }
}
let originalPattern, paperPattern
const cleanPaper=document.createElement('canvas')
function redraw() {
  output.drawImage(clean,0,0)
  for(const s of strokes) s.points.forEach((p,i)=>paint(s,s.points[i-1]||p,p))
  $('undo').disabled=$('clear').disabled=!strokes.length
}
function resetPatterns() {
  const background=cleanPaper.getContext('2d')
  for(let i=0;i<paper.length;i+=3) {
    background.fillStyle='rgb('+paper.slice(i,i+3).join(',')+')'
    background.fillRect((i/3%columns)*tile,Math.floor(i/3/columns)*tile,tile,tile)
  }
  originalPattern=output.createPattern(source,'no-repeat')
  paperPattern=output.createPattern(cleanPaper,'no-repeat')
}
function loadSheet(w,h,draw) {
  for(const canvas of [source,result,clean,cleanPaper]) {
    canvas.width=w
    canvas.height=h
  }
  original.fillStyle='white'
  original.fillRect(0,0,w,h)
  draw(original)
  raw=original.getImageData(0,0,w,h)
  regionsMask=null
  shapes=null
  ;({tile,columns,paper}=measurePaper(raw))
  resetPatterns()
  strokes=[]
  drag=null
  processSheet()
  setTool(0)
  setView(innerWidth<1050?1:2)
}

// Local projections still show text bands on a tilted page. Compare both
// axes in square patches instead of relying on the camera aspect ratio.
function sideways(img) {
  const scale=Math.min(1,1080/Math.max(img.width,img.height))
  const c=document.createElement('canvas')
  c.width=Math.round(img.width*scale)
  c.height=Math.round(img.height*scale)
  const {width:w,height:h}=c
  if(Math.min(w,h)<180) return false
  const ctx=c.getContext('2d')
  ctx.drawImage(img,0,0,w,h)
  const data=ctx.getImageData(0,0,w,h).data
  let score=0,count=0,totalInk=0
  const size=96
  for(let y=Math.floor(h%size/2);y+size<=h;y+=size) {
    for(let x=Math.floor(w%size/2);x+size<=w;x+=size) {
      let peak=0
      for(let j=0;j<size;j+=4) for(let i=0;i<size;i+=4)
        peak=Math.max(peak,data[4*((y+j)*w+x+i)+1])
      const rows=new Uint8Array(size),cols=new Uint8Array(size)
      let ink=0
      for(let j=0;j<size;j++) for(let i=0;i<size;i++) {
        if(peak-data[4*((y+j)*w+x+i)+1]<48) continue
        rows[j]++;cols[i]++;ink++
      }
      if(ink<100 || ink>size*size*.35) continue
      const variance=a=>a.reduce((sum,n)=>sum+(n-ink/size)**2,0)
      const r=variance(rows),s=variance(cols)
      totalInk+=ink
      score+=(s-r)/(s+r||1)
      count++
    }
  }
  return count>=5 && totalInk>w*h*.009 && score/count>.16
}
let checkDirection=false,sheetTurn=0
function sheetSize(img) {
  const scale=Math.min(1,4096/Math.max(img.width,img.height),Math.sqrt(12000000/(img.width*img.height)))
  return {w:Math.max(1,Math.round(img.width*scale)),h:Math.max(1,Math.round(img.height*scale))}
}
function drawTurn(c,img,w,h,turn) {
  c.save()
  c.translate(c.canvas.width/2,c.canvas.height/2)
  c.rotate(turn*Math.PI/2)
  c.drawImage(img,-w/2,-h/2,w,h)
  c.restore()
}
function rotateSheet(turn) {
  sheetTurn=(sheetTurn+turn+4)%4
  const {width:w,height:h}=source
  const snapshot=document.createElement('canvas')
  snapshot.width=w;snapshot.height=h
  snapshot.getContext('2d').drawImage(source,0,0)
  const edits=strokes
  loadSheet(turn===2?w:h,turn===2?h:w,c=>drawTurn(c,snapshot,w,h,turn))
  snapshot.width=snapshot.height=0
  for(const stroke of edits) stroke.points=stroke.points.map(([x,y])=>
    turn===2?[w-x,h-y]:turn===1?[h-y,x]:[y,w-x])
  strokes=edits
  redraw()
  $('status').textContent=(turn===2?'已自动转正':'已手动旋转')+' · '+source.width+' × '+source.height
}
function restoreTurn(target) {
  const delta=(target-sheetTurn+4)%4
  if(delta) rotateSheet(delta===3?-1:delta)
}
function manualTurn(turn) {
  if(draft && !confirm('旋转后将全新识别，成功后可回退到旋转前的版本。继续吗？')) return
  checkDirection=false
  startLayout(source,false,turn)
}
$('turnLeft').onclick=()=>manualTurn(-1)
$('turnRight').onclick=()=>manualTurn(1)

let upload=0
async function openFile(file,key) {
  if(!file && !key) return
  const id=++upload
  let url,bytes,saved
  $('status').textContent='正在读取试卷…'
  try {
    await recentExams.save()
    if(id!==upload) return
    try {
      if(file) {
        bytes=await file.arrayBuffer()
        key=await recentExams.digest(bytes)
        if(id!==upload) return
        if(scanController && recentExams.matches(key)) {
          $('status').textContent='这份试卷正在识别，无需重复上传。'
          return
        }
      }
      saved=await recentExams.read(key,!file)
    } catch {
      recentExams.unavailable()
      key=null
    }
    if(id!==upload) return
    if(!file && !saved) {
      $('status').textContent='本机记录已失效，请重新上传试卷。'
      recentExams.refresh()
      return
    }
    const data=saved?.data
    const name=file?.name??data.name
    const image=file||new Blob([saved.photo.bytes],{type:saved.photo.type})
    const img=new Image()
    url=URL.createObjectURL(image)
    img.src=url
    await img.decode()
    if(id!==upload) return
    resetLayout()
    recentExams.attach(key,saved?null:bytes,image.type,data?.previousVersion)
    $('recent').open=false
    const {w,h}=sheetSize(img)
    sheetTurn=data?.turn??(sideways(img)?3:0)
    checkDirection=!data
    if(data) recentExams.restoreOptions(data)
    loadSheet(sheetTurn%2?h:w,sheetTurn%2?w:h,c=>drawTurn(c,img,w,h,sheetTurn===3?-1:sheetTurn))
    fileName=name.replace(/\.[^.]+$/,'')
    $('name').textContent=name
    $('status').textContent=(data?'已从本机打开 · ':sheetTurn?'已自动旋转 · ':w<img.width || h<img.height?'已缩小至 ':'')+source.width+' × '+source.height+' · 点击可换图'
    if(data) {
      await recentExams.restore(data)
      if(id!==upload) return
      // Older photo-only entries have no electronic draft to restore.
      if(draft) {recentExams.save();return}
    }
    startLayout()
  } catch {
    if(id===upload) $('status').textContent='无法读取图片，请换一张 JPG、PNG 或 WebP。'
  } finally {if(url) URL.revokeObjectURL(url)}
}
$('drop').onclick=()=>$('file').click()
$('file').onchange=e=>{openFile(e.target.files[0]);e.target.value=''}
// Keep file drops from outside the page, never drag links or selected text.
document.addEventListener('dragstart',e=>e.preventDefault())
document.ondragover=e=>{e.preventDefault();document.body.classList.add('over')}
document.ondragleave=()=>document.body.classList.remove('over')
document.ondrop=e=>{
  e.preventDefault()
  document.body.classList.remove('over')
  if(e.dataTransfer.files.length) openFile(e.dataTransfer.files[0])
}
function settings() {
  const shape=$('shape').checked
  $('toneOptions').hidden=shape
  const identity=$('identity').checked,ticks=$('ticks').checked
  if(shape && !shapes) $('shapeTip').textContent='正在分析笔画和排版，请稍候…'
  $('pen').disabled=$('pencil').disabled=shape
  $('sensitivity').disabled=shape || !$('pen').checked
  $('value').textContent=$('strength').value+'%'
  $('strength').disabled=shape || !$('pencil').checked
  clearTimeout(pending)
  if(!questionFrame) pending=setTimeout(processSheet,120)
}
for(const id of ['shape','identity','ticks','boxes','ink','pen','sensitivity','pencil','strength']) $(id).oninput=settings
$('width').oninput=()=>$('pixels').textContent=$('width').value+' px'
$('width').oninput()
settings()

function select(group,index) {
  Array.from($(group).children).forEach((button,i)=>button.setAttribute('aria-pressed',i===index))
}
function setView(index) {
  view=index
  select('views',index)
  panes.forEach((pane,i)=>pane.hidden=index!==2 && i!==index)
  if(index===0) setTool(0)
  resize(1)
}
$('moreTools').ontoggle=()=>{
  const open=$('moreTools').open
  $('manualBar').hidden=!open
  if(!open) setTool(0)
}
function setTool(index) {
  if(index && view===0) setView(1)
  tool=index
  select('tools',index)
  result.style.touchAction=zoom===1 && !tool?'pan-y':'none'
  result.classList.toggle('draw',!!index)
}
Array.from($('views').children).forEach((b,i)=>b.onclick=()=>setView(i))
Array.from($('tools').children).forEach((b,i)=>b.onclick=()=>setTool(i))
function resize(multiplier) {
  zoom=Math.min(8,Math.max(1,multiplier))
  const box=scrolls[view===0?0:1]
  if(!box.offsetWidth || !box.offsetHeight) return
  const scale=Math.min((box.offsetWidth-30)/source.width,(box.offsetHeight-28)/source.height)*zoom
  for(const canvas of [source,result]) {
    canvas.style.width=source.width*scale+'px'
    canvas.style.height=source.height*scale+'px'
  }
  for(const s of scrolls) s.scrollTo((s.scrollWidth-s.clientWidth)/2,(s.scrollHeight-s.clientHeight)/2)
  for(const canvas of [source,result]) canvas.style.touchAction=zoom===1 && !(canvas===result && tool)?'pan-y':'none'
  $('fit').textContent=Math.round(zoom*100)+'%'
  $('minus').disabled=zoom===1
  $('plus').disabled=zoom===8
}
new ResizeObserver(()=>resize(zoom)).observe($('stage'))
$('minus').onclick=()=>resize(zoom/1.5)
$('plus').onclick=()=>resize(zoom*1.5)
$('fit').onclick=()=>resize(1)
scrolls.forEach((s,i)=>s.onscroll=()=>{
  if(view===2) scrolls[1-i].scrollTo(s.scrollLeft,s.scrollTop)
})
function point(e) {
  const r=result.getBoundingClientRect()
  return [(e.clientX-r.left)*result.width/r.width,(e.clientY-r.top)*result.height/r.height]
}
for(const canvas of [source,result]) {
  canvas.onpointerdown=e=>{
    if(drag || e.button!==0) return
    canvas.setPointerCapture(e.pointerId)
    const box=canvas.parentElement
    drag={id:e.pointerId,x:e.clientX+box.scrollLeft,y:e.clientY+box.scrollTop}
    if(canvas===result && tool) {
      const p=point(e)
      drag.stroke={points:[p],restore:tool===2,width:Number($('width').value)*result.width/result.getBoundingClientRect().width}
      if(tool>=3) {
        drag.stroke.geometry=tool
        drag.stroke.width=Math.max(1,Math.min(result.width,result.height)/720)
      }
      strokes.push(drag.stroke)
      paint(drag.stroke,p,p)
      $('undo').disabled=$('clear').disabled=false
    }
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return
    const s=drag.stroke
    if(!s) return canvas.parentElement.scrollTo(drag.x-e.clientX,drag.y-e.clientY)
    const p=point(e)
    if(s.geometry) {
      s.points[1]=p
      return redraw()
    }
    paint(s,s.points.at(-1),p)
    s.points.push(p)
  }
  canvas.onlostpointercapture=e=>{if(drag?.id===e.pointerId) drag=null}
}
$('undo').onclick=()=>{strokes.pop();redraw()}
$('clear').onclick=()=>{strokes=[];redraw()}
// The example goes through the same pixel processing as an uploaded photo.
if(!questionFrame) loadSheet(1000,1380,c=>{
  function print(text,x,y,size=34,bold=false) {
    c.fillStyle='#222222'
    c.font=(bold?'bold ':'')+size+'px "Noto Sans CJK SC",serif'
    c.fillText(text,x,y)
  }
  function line(path,color='#252525',width=2) {
    c.strokeStyle=color
    c.lineWidth=width
    c.lineJoin=c.lineCap='round'
    c.stroke(new Path2D(path))
  }
  print('数 学 单 元 练 习 卷',245,121,55,true)
  print('班级 __________       姓名 __________       得分 __________',101,208,31)
  line('M80 248H920')
  print('一、直接写出得数。',82,338,39,true)
  print('36 + 48 =',112,440,42)
  print('72 ÷ 8 =',554,440,42)
  print('15 × 6 =',112,548,42)
  print('93 − 27 =',554,548,42)
  print('二、填空题。',82,679,39,true)
  print('1.    3 千米 =（                           ）米',112,778,38)
  print('2.    一个正方形的边长是 5 厘米，它的周长是',112,875,36)
  print('（             ）厘米。',155,955,36)
  print('三、解决问题。',82,1082,39,true)
  print('一本故事书有 96 页，小明每天看 8 页，几天能看完？',112,1175,33)
  const blue='#3054b7',blueBlack='#192131',red='#e34445'
  line('M365 406 C419 356 307 382 368 416 S329 457 365 406 M426 380 L398 421 L445 415 M431 392 L425 446 M772 404 C789 358 736 387 742 408 Q751 422 772 398 L755 446',blue,6)
  line('M362 511 C380 470 315 496 332 520 Q351 533 363 504 L344 553 M398 490 C361 514 384 573 407 534 Q423 493 398 490 M774 486 Q716 548 757 548 C789 534 758 496 741 530 M827 485 Q771 547 805 543 C836 534 812 495 790 530',blue,6)
  c.save()
  c.translate(-55,0)
  line('M431 727 Q492 704 440 744 Q492 752 428 786 M497 723 C457 745 483 817 510 753 Q518 712 497 723 M548 721 C506 764 541 807 559 752 Q567 713 548 721 M602 719 C561 745 586 813 615 746 Q619 716 602 719',blueBlack,6)
  c.restore()
  line('M214 914 Q240 868 258 909 Q260 928 213 955 L260 949 M301 895 C262 912 272 982 309 936 Q322 893 301 895',blueBlack,6)
  line('M445 455 l32 21 68 -102 M804 451 l24 21 63 -97 M431 559 l24 20 73 -92 M846 557 l20 19 64 -91 M680 758 l36 33 100 -108 M414 947 l29 29 94 -103',red,8)
  line('M210 1240 Q205 1200 182 1233 Q173 1267 210 1240 L197 1288 M266 1216 Q203 1283 248 1284 C275 1266 250 1233 231 1260 M300 1252 l54 -3 M327 1228 l1 2 M324 1274 l1 2 M408 1247 C467 1185 344 1230 406 1253 S365 1310 408 1247 M475 1237 l43 -2 M475 1260 l43 -3 M559 1230 l18 -14 -9 68 M608 1227 Q639 1189 646 1230 L605 1283 L649 1276','#999999',6)
})
