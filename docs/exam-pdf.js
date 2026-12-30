'use strict'
const nativeExam=(()=>{
  const base=new URL('native/',document.baseURI)
  const scripts=new Map()
  function script(file) {
    if(!scripts.has(file)) scripts.set(file,new Promise((resolve,reject)=>{
      const s=document.createElement('script')
      s.src=new URL(file,base)
      s.onload=resolve
      s.onerror=()=>{scripts.delete(file);reject(new Error('组件加载失败，请检查网络并重试。'))}
      document.head.append(s)
    }))
    return scripts.get(file)
  }
  async function asset(file) {
    const response=await fetch(new URL(file,base))
    if(!response.ok) throw new Error('识别资源加载失败，请检查网络并重试。')
    return response
  }
  function surface(w,h) {
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    return c.getContext('2d',{willReadFrequently:true})
  }
  function tensor(ctx,det) {
    const {width:w,height:h}=ctx.canvas,n=w*h
    const p=ctx.getImageData(0,0,w,h).data
    const a=new Float32Array(3*n)
    for(let c=0;c<3;c++) {
      const mean=det?[.485,.456,.406][c]:.5
      const std=det?[.229,.224,.225][c]:.5
      for(let i=0;i<n;i++) a[c*n+i]=(p[i*4+2-c]/255-mean)/std
    }
    return new ort.Tensor('float32',a,[1,3,h,w])
  }
  async function run(session,ctx,det) {
    const outputs=await session.run({[session.inputNames[0]]:tensor(ctx,det)})
    return outputs[session.outputNames[0]]
  }
  // Fit a baseline through each connected region in the detector heatmap.
  function regions({data,dims}) {
    const [h,w]=dims.slice(-2),queue=new Int32Array(w*h),lines=[]
    for(let p=0;p<data.length;p++) {
      if(data[p]<.3) continue
      queue[0]=p
      let n=1,l=w,r=0,sx=0,sy=0,xx=0,xy=0,sum=data[p]
      data[p]=0
      for(let i=0;i<n;i++) {
        const k=queue[i],x=k%w,y=Math.floor(k/w)
        l=Math.min(l,x);r=Math.max(r,x)
        sx+=x;sy+=y;xx+=x*x;xy+=x*y
        for(const q of [k-w,k+w,k-1,k+1]) if(data[q]>=.3 && Math.abs(q%w-x)<=1) {
          sum+=data[q];data[q]=0;queue[n++]=q
        }
      }
      if(n<12 || sum/n<.46 || r-l<3) continue
      let slope=(xy-sx*sy/n)/(xx-sx*sx/n)
      if(Math.abs(slope)>.18 || r-l<25) slope=0
      let t=h,b=0
      for(let i=0;i<n;i++) {
        const k=queue[i],y=Math.floor(k/w)-slope*(k%w-sx/n)
        t=Math.min(t,y);b=Math.max(b,y)
      }
      const pad=Math.max(3,(b-t+1)*.8*(r-l)/(r-l+b-t+1))
      lines.push({x:(l+r)/2,y:(t+b)/2,w:r-l+2*pad,h:b-t+2*pad,slope})
    }
    return lines.sort((a,b)=>a.y-b.y)
  }
  function prepare(canvas,w,h) {
    const ctx=surface(w,h)
    ctx.drawImage(canvas,0,0,w,h)
    const frame=ctx.getImageData(0,0,w,h),d=frame.data
    const bg=new Uint8Array(w*h)
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      let v=0
      for(let i=Math.max(0,x-15);i<=Math.min(w-1,x+15);i+=3) v=Math.max(v,d[(y*w+i)*4+1])
      bg[y*w+x]=v
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const k=(y*w+x)*4
      let peak=0
      for(let j=Math.max(0,y-12);j<=Math.min(y+12,h-1);j+=3) peak=Math.max(peak,bg[j*w+x])
      const v=255-(peak-d[k+1]-13)*2.3
      d[k]=d[k+1]=d[k+2]=v
    }
    ctx.putImageData(frame,0,0)
    return ctx
  }
  async function recognize(canvas,progress) {
    await script('ort.wasm.min.js')
    ort.env.wasm.wasmPaths=base.href
    ort.env.wasm.numThreads=1
    ort.env.wasm.proxy=true
    const model=async kind=>ort.InferenceSession.create(await (await asset('ch_PP-OCRv4_'+kind+'_infer.onnx')).arrayBuffer(),{executionProviders:['wasm']})
    const scale=Math.min(960/Math.min(canvas.width,canvas.height),1664/Math.max(canvas.width,canvas.height))
    const w=Math.max(32,Math.round(canvas.width*scale/32)*32),h=Math.max(32,Math.round(canvas.height*scale/32)*32)
    const ctx=prepare(canvas,w,h)
    progress('定位题干和算式…')
    const det=await model('det')
    let boxes
    try {boxes=regions(await run(det,ctx,true))} finally {await det.release()}
    const chars=['',...(await (await asset('ppocr_keys_v1.txt')).text()).trimEnd().split(/\r?\n/),' ']
    const rec=await model('rec')
    const lines=[]
    try {
      for(const [i,box] of boxes.entries()) {
        progress('识别文字 '+(i+1)+' / '+boxes.length)
        const {x,y,slope}=box
        const sw=Math.max(16,Math.min(1800,Math.round(box.w*(box.w>box.h*10?37:48)/box.h)))
        const crop=surface(sw,48)
        crop.fillStyle='white';crop.fillRect(0,0,sw,48)
        crop.translate(sw/2,24)
        crop.scale(sw/box.w,48/box.h)
        crop.rotate(-Math.atan(slope))
        crop.drawImage(ctx.canvas,-x,-y)
        const {data,dims}=await run(rec,crop,false)
        let text='',last=0,conf=0
        const count=dims.at(-1)
        for(let j=0;j<data.length;j+=count) {
          let index=0
          for(let k=1;k<count;k++) if(data[j+k]>data[j+index]) index=k
          if(index && index!==last) {text+=chars[index]||'';conf+=data[j+index]}
          last=index
        }
        conf/=text.length||1
        if(text.trim() && conf>.36) lines.push({...box,text:text.trim(),conf})
      }
    } finally {await rec.release()}
    return {lines,w,h,ctx}
  }
  let fontBytes
  async function fonts() {
    if(fontBytes) return
    const bytes=await (await asset('print.ttf')).arrayBuffer()
    const face=new FontFace('ExamPrint',bytes)
    document.fonts.add(await face.load())
    fontBytes=bytes
  }
  // One shared layout for the white-paper preview and PDF text operators.
  function typeset(doc) {
    const {w,h,rows,graphics}=doc
    const [pw,ph]=w>h?[841.89,595.28]:[595.28,841.89]
    const active=rows.filter(row=>row.keep && row.items.some(i=>i.text.trim()))
    const first=Math.min(...active.map(r=>r.y),...graphics.map(g=>g[1]),h*.2)
    const last=Math.max(...active.map(r=>r.y),...graphics.map(g=>g[3]),h*.65)
    const sx=(pw-48)/w,sy=(ph-154)/Math.max(last-first,h*.69)
    const X=x=>24+x*sx,Y=y=>42+(y-first)*sy
    const blocks=[]
    for(const row of active) for(const item of row.items) {
      if(!item.text.trim()) continue
      const left=Math.max(22,X(item.x-item.w/2))
      const next=row.items.find(i=>i.x>item.x)
      let size=({标题:15,信息栏:10,表格:10,示意图:9,算式:11})[row.type]||11
      const maxHeight=Math.max(6,Math.min(...active.filter(r=>r!==row).map(r=>Math.abs(r.y-row.y)*sy*.83)))
      size=Math.min(size,maxHeight)
      const center=['标题','信息栏','表格','示意图'].includes(row.type)
      const natural=(row.type==='题干' && row.items.length===1)?pw-24-left:item.w*sx
      const available=Math.max(5,Math.min(pw-18-left,natural,next?X(next.x-next.w/2)-left-2:pw))
      blocks.push({item,text:item.text,size,center,x:left,y:Y(item.y),available})
    }
    return {pw,ph,blocks,lines:graphics.map(([x,y,u,v])=>[X(x),Y(y),X(u),Y(v)])}
  }
  function preview(doc,canvas) {
    const {pw,ph,blocks,lines}=typeset(doc)
    canvas.width=Math.round(pw*2);canvas.height=Math.round(ph*2)
    const c=canvas.getContext('2d')
    canvas.symbols=[]
    c.scale(2,2)
    c.fillStyle='white';c.fillRect(0,0,pw,ph)
    c.fillStyle='#111';c.lineWidth=.7
    for(const [x,y,u,v] of lines) {
      c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
    }
    for(const b of blocks) {
      c.font=b.size+'px ExamPrint, sans-serif'
      c.textAlign=b.center?'center':'left'
      const width=c.measureText(b.text).width
      const scale=Math.min(1,b.available/(width||1))
      const left=b.x+(b.center?Math.max(0,b.available-width)/2:0)
      for(let index=0;index<b.text.length;index++) if(operators.includes(b.text[index])) {
        const radius=c.measureText(b.text[index]).width*scale/2
        canvas.symbols.push({item:b.item,index,x:left+c.measureText(b.text.slice(0,index)).width*scale+radius,y:b.y,radius:Math.max(4,radius)})
      }
      c.fillText(b.text,b.x+(b.center?b.available/2:0),b.y+b.size*.36,b.available)
    }
  }
  async function pdf(doc) {
    await Promise.all([script('pdf-lib.min.js'),script('fontkit.umd.min.js'),fonts()])
    const {pw,ph,blocks,lines}=typeset(doc)
    if(!blocks.length) throw new Error('没有要导出的文字，请先勾选题干。')
    const file=await PDFLib.PDFDocument.create()
    file.registerFontkit(fontkit)
    const font=await file.embedFont(fontBytes,{subset:false})
    const page=file.addPage([pw,ph])
    page.setFont(font)
    for(const [x,y,u,v] of lines) page.drawLine({start:{x,y:ph-y},end:{x:u,y:ph-v},thickness:.7})
    for(const b of blocks) {
      const text=b.text.replace(/[\r\n\t]/g,' ')
      const width=font.widthOfTextAtSize(text,b.size)
      const x=b.x+(b.center?Math.max(0,b.available-width)/2:0)
      page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(Math.min(1,b.available/(width||1)),0,0,1,x,0))
      page.drawText(text,{size:b.size,x:0,y:ph-b.y-b.size*.36})
      page.pushOperators(PDFLib.popGraphicsState())
    }
    return new Blob([await file.save()],{type:'application/pdf'})
  }
  return {recognize,preview,pdf,fonts,prepare}
})()
