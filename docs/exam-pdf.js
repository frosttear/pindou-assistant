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
  // Cache immutable local binaries only. Worker transfers detach the buffers,
  // so read a fresh buffer for every scan. Bump the version with model updates.
  const cacheName='pindou-exam-ocr-v1'
  async function asset(file,label,progress=()=>{},signal) {
    const url=new URL(file,base)
    // Keep every asset below the site's 25 MB limit and reuse a completed
    // first part on a slow or interrupted connection.
    if(file===examHandwriting.file) {
      const bytes=new Uint8Array(44275697)
      bytes.set(new Uint8Array(await asset(file+'.part1',label+' 1/2',progress,signal)))
      if(signal.aborted)throw signal.reason
      bytes.set(new Uint8Array(await asset(file+'.part2',label+' 2/2',progress,signal)),22000000)
      return bytes.buffer
    }
    const partSize=file===examHandwriting.file+'.part1'?22000000:file===examHandwriting.file+'.part2'?22275697:0
    const complete=bytes=>!partSize || bytes.byteLength===partSize
    let cache
    try {
      cache=await caches.open(cacheName)
      const hit=await cache.match(url)
      if(hit) {
        progress('从本机缓存读取'+label+'…')
        const bytes=await hit.arrayBuffer()
        if(complete(bytes) && bytes.byteLength===Number(hit.headers.get('Content-Length'))) return bytes
        await cache.delete(url)
      }
    } catch { /* Private browsing or storage restrictions: use HTTP instead. */ }
    progress('请求'+label+'…')
    const response=await fetch(url,{signal})
    if(!response.ok) throw new Error(label+'加载失败')
    const total=Number(response.headers.get('Content-Length'))
    async function store(buffer) {
      if(!complete(buffer))throw Error(label+'文件不完整')
      if(cache && buffer.byteLength && !signal?.aborted) {
        try {
          await cache.put(url,new Response(buffer,{headers:{'Content-Length':String(buffer.byteLength)}}))
        } catch { /* A full cache must not block recognition. */ }
      }
      return buffer
    }
    if(!response.body) return store(await response.arrayBuffer())
    const reader=response.body.getReader(),chunks=[]
    let size=0,previous=-1
    while(true) {
      const {done,value}=await reader.read()
      if(done) break
      chunks.push(value)
      size+=value.byteLength
      const tenth=Math.floor(size/100000)
      if(tenth!==previous) {
        progress('加载'+label+' · '+(size/1e6).toFixed(1)+(total>=size?' / '+(total/1e6).toFixed(1):'')+' MB')
        previous=tenth
      }
    }
    const bytes=new Uint8Array(size)
    let offset=0
    for(const chunk of chunks) {bytes.set(chunk,offset);offset+=chunk.length}
    return store(bytes.buffer)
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
    return {data:a,dims:[1,3,h,w]}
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
  // The overview never exceeds the pixel budget of one detail strip.
  // Keep only geometry in scan coordinates, never a second page bitmap.
  async function overview(canvas,w,h,run,progress,signal) {
    progress('整页分析 · 定位图文和表格…')
    const scale=Math.min(960/Math.max(w,h),Math.sqrt(512000/(w*h)))
    const width=Math.max(32,Math.round(w*scale/32)*32)
    const height=Math.max(32,Math.round(h*scale/32)*32)
    const sx=w/width,sy=h/height
    const small=prepare(canvas,width,height)
    let bands=[]
    try {
      bands=regions(await run(small,true)).map(b=>({
        x:b.x*sx,y:b.y*sy,w:b.w*sx,h:b.h*sy,slope:b.slope*sy/sx
      }))
    } catch(e) {
      if(signal.aborted) throw e
      // Some native engines only accept the shape of the first inference.
      console.warn('整页定位不可用，继续分块识别',e)
    }
    const frames=mergeGrids(ruledGrids(small,width,height),sourceGrids(canvas,width,height),false)
    const grids=frames.map(g=>({...g,
      xs:g.xs.map(x=>Math.round(x*sx)),ys:g.ys.map(y=>Math.round(y*sy)),
      slope:(g.slope||0)*sy/sx
    }))
    return {bands,grids}
  }

  // Prefer the precise full-size rules. A coarse frame may supply a missed
  // table or a divider only if all existing boundaries are accounted for.
  function mergeGrids(detail,overview,extend=true) {
    const overlaps=(a,b)=>Math.min(a.at(-1),b.at(-1))-Math.max(a[0],b[0])>6
    const contains=(a,b)=>a.every(x=>b.some(v=>Math.abs(v-x)<=6))
    for(const frame of overview) {
      const hits=detail.filter(g=>overlaps(g.xs,frame.xs)&&overlaps(g.ys,frame.ys))
      if(!hits.length){detail.push(frame);continue}
      if(!extend || hits.length!==1) continue
      const g=hits[0]
      if(!contains(g.xs,frame.xs)||!contains(g.ys,frame.ys)||
        frame.xs.length<=g.xs.length && frame.ys.length<=g.ys.length) continue
      // A coarse rule must not split a deliberately merged cell.
      if(g.cuts?.some(row=>row.includes(false))) continue
      const refine=(a,b)=>a.map(x=>b.find(v=>Math.abs(x-v)<=6)??x)
      detail[detail.indexOf(g)]={...frame,xs:refine(frame.xs,g.xs),ys:refine(frame.ys,g.ys)}
    }
    return detail
  }

  // Reconcile the detector views before recognition. Never replace a fine
  // text box or join neighbouring columns. Recover isolated missed lines
  // only where a tile seam crossed an independently detected text band.
  function reconcile(boxes,plan,vertical,seams) {
    const across=(b)=>vertical?b.y:b.x
    const span=(b)=>vertical?b.h:b.w
    const touch=(a,b)=>Math.abs(a.x-b.x)<(a.w+b.w)/2 && Math.abs(a.y-b.y)<(a.h+b.h)/2
    const cells=plan.grids.map(({xs,ys})=>({x:(xs[0]+xs.at(-1))/2,y:(ys[0]+ys.at(-1))/2,
      w:xs.at(-1)-xs[0],h:ys.at(-1)-ys[0]}))
    if(plan.bands.length) for(const box of boxes) {
      if(box.w<box.h*4 && !plan.bands.some(b=>touch(box,b))) box.detailOnly=true
    }
    for(const b of plan.bands) {
      if(b.w<b.h*2 || !seams.some(s=>Math.abs(s-across(b))<span(b)/2) ||
        cells.some(c=>touch(c,b)) || boxes.some(a=>touch(a,b))) continue
      boxes.push(b)
    }
    return boxes.sort((a,b)=>a.y-b.y)
  }
  // Small overlapping strips keep detector activations bounded on phones.
  // Join the heatmaps before locating rows so that seams cannot split text.
  async function detect(ctx,run,progress,plan) {
    const {width:w,height:h}=ctx.canvas
    const vertical=h>=w,extent=Math.max(w,h)
    const span=Math.min(640,extent),count=Math.ceil((extent-span)/(span-96))+1
    const data=new Float32Array(w*h)
    const seams=[]
    const strip=surface(vertical?w:span,vertical?span:h)
    for(let i=0;i<count;i++) {
      const start=count===1?0:Math.round(i*(extent-span)/(count-1)/32)*32
      if(i) seams.push(start)
      if(i<count-1) seams.push(start+span)
      progress('分块定位题干和算式 · 第 '+(i+1)+' / '+count+' 块')
      const x=vertical?0:start,y=vertical?start:0
      strip.drawImage(ctx.canvas,-x,-y)
      const result=await run(strip,true)
      const sw=strip.canvas.width,sh=strip.canvas.height
      for(let j=0;j<sh;j++) for(let k=0;k<sw;k++) {
        const pos=(y+j)*w+x+k
        data[pos]=Math.max(data[pos],result.data[j*sw+k])
      }
    }
    return reconcile(regions({data,dims:[1,1,h,w]}),plan,vertical,seams)
  }
  function transport(progress,signal) {
    const worker=new Worker(new URL('exam-infer.mjs',document.baseURI),{type:'module'})
    let failure,rejectPending
    worker.onerror=()=>{failure=new Error('识别组件启动失败');rejectPending?.(failure)}
    const abort=()=>{worker.terminate();rejectPending?.(signal.reason)}
    signal.addEventListener('abort',abort)
    function call(message,transfer) {
      if(signal.aborted) throw signal.reason
      if(failure) throw failure
      return new Promise((resolve,reject)=>{
        rejectPending=reject
        worker.onmessage=({data})=>{
          rejectPending=null
          if(data.error) reject(new Error(data.error))
          else resolve(data)
        }
        worker.postMessage(message,transfer)
      })
    }
    const load=(file,label)=>asset(file,label,progress,signal)
    async function start(file,label) {
      const model=await load(file,label)
      const wasm=await load('ort-wasm-simd-threaded.wasm','识别引擎')
      progress('启动'+label+'…')
      await call({model,wasm},[model,wasm])
    }
    function close() {
      signal.removeEventListener('abort',abort)
      worker.terminate()
    }
    return {load,call,start,close}
  }
  async function recognize(original,progress,signal,flip,erase=true,inkSignal=signal,afterInk) {
    let canvas=original,cleanMask,cleanFailed=false
    if(erase) {
      // Release the segmentation heap before opening the OCR models.
      const ink=transport(progress,inkSignal)
      try {
        await ink.start(examHandwriting.file,'手写擦除模型')
        const mask=await examHandwriting.segment(original,m=>ink.call(m,[m.data.buffer]),progress,inkSignal)
        if(inkSignal.aborted)throw Error('已跳过擦除')
        canvas=examHandwriting.paint(original,mask)
        cleanMask=mask
      } catch(error) {
        if(signal.aborted) throw error
        if(!inkSignal.aborted) {
          console.warn('手写擦除不可用，继续原图识别',error)
          cleanFailed=true
        }
      } finally {ink.close();afterInk?.()}
    }
    if(signal.aborted)throw signal.reason||Error('已取消')
    const {load,call,start,close}=transport(progress,signal)
    function run(ctx,det) {
      const input=tensor(ctx,det)
      return call(input,[input.data.buffer])
    }
    function result(scan) {
      const doc=scan.layout||scan.words
      if(cleanMask)doc.cleanMask=cleanMask
      if(cleanFailed)doc.cleanFailed=true
      return scan
    }
    try {
      await start('ch_PP-OCRv4_det_infer.onnx','定位模型')
      const scale=Math.min(960/Math.min(canvas.width,canvas.height),1664/Math.max(canvas.width,canvas.height))
      const w=Math.max(32,Math.round(canvas.width*scale/32)*32),h=Math.max(32,Math.round(canvas.height*scale/32)*32)
      // A removed mark can leave a rectangular gap inside a shaded figure.
      // Only the original page is authoritative for grid boundaries.
      const plan=await overview(original,w,h,run,progress,signal)
      let ctx=prepare(canvas,w,h)
      const boxes=await detect(ctx,run,progress,plan)
      const dictionary=await load('ppocr_keys_v1.txt','字典')
      const chars=['',...new TextDecoder().decode(dictionary).trimEnd().split(/\r?\n/),' ']
      const rec=await load('ch_PP-OCRv4_rec_infer.onnx','文字模型')
      progress('启动文字识别…')
      await call({model:rec},[rec])
      const lines=[]
      const crop=surface(1,48)
      async function read(box,alternate,inverted=false,context=ctx) {
        const {x,y,slope}=box
        const sw=Math.max(16,Math.min(1800,Math.round(box.w*(alternate?44:box.w>box.h*10?37:48)/box.h)))
        crop.canvas.width=sw
        crop.fillStyle='white';crop.fillRect(0,0,sw,48)
        crop.translate(sw/2,24)
        crop.scale(sw/box.w,48/box.h)
        crop.rotate((inverted?Math.PI:0)-Math.atan(slope))
        if(alternate) crop.drawImage(canvas,-x,-y,w,h)
        else crop.drawImage(context.canvas,-x,-y)
        const {data,dims}=await run(crop,false)
        const scores=[],positions=[]
        let text='',last=0,conf=0
        const count=dims.at(-1)
        for(let j=0;j<data.length;j+=count) {
          let index=0
          for(let k=1;k<count;k++) if(data[j+k]>data[j+index]) index=k
          if(index && index!==last) {text+=chars[index]||'';conf+=data[j+index];scores.push(data[j+index]);positions.push(x+box.w*((j+count*.5)/data.length-.5))}
          last=index
        }
        conf/=text.length||1
        return {text:readingWidths(text,positions),conf,scores,positions}
      }
      // Reuse detection and a small sample of readings to resolve 180°.
      const samples=new Map()
      if(flip) {
        const candidates=boxes.filter(b=>b.w>=b.h*2 && b.h>=12)
          .sort((a,b)=>b.w/b.h-a.w/a.h).slice(0,5)
        let votes=0,margin=0
        for(const box of candidates) {
          progress('核对文字方向…')
          const a=await read(box,false),b=await read(box,false,true)
          samples.set(box,[a,b])
          const score=r=>r.conf*Math.min(1,r.text.trim().length/4)
          const diff=score(b)-score(a)
          votes+=Math.sign(diff)
          margin+=diff
          if(samples.size>=3 && Math.abs(votes)>=3 && Math.abs(margin)>.8) break
        }
        if(signal.aborted) throw signal.reason
        if(votes>=2 && margin>.25) {
          flip()
          if(cleanMask) {
            examHandwriting.flip(cleanMask)
            canvas=examHandwriting.paint(original,cleanMask)
          }
          for(const g of plan.grids) {
            g.xs=g.xs.reverse().map(x=>w-1-x)
            g.ys=g.ys.reverse().map(y=>h-1-y)
            if(g.cuts) g.cuts=g.cuts.reverse().map(row=>row.reverse())
          }
          ctx=prepare(canvas,w,h)
          for(const box of boxes) {box.x=w-box.x;box.y=h-box.y}
          boxes.sort((a,b)=>a.y-b.y || a.x-b.x)
          for(const pair of samples.values()) pair.reverse()
        }
      }
      for(const [i,box] of boxes.entries()) {
        progress('识别文字 '+(i+1)+' / '+boxes.length)
        const first=samples.get(box)?.[0] || await read(box,false)
        if(first.text.trim() && (first.conf>.36 || blankFragment(first.text) && first.conf>.2)) lines.push({...box,...first})
      }
      // Recover thin rules and diagram strokes independently of the ink mask.
      const reference=cleanMask?prepare(original,w,h):ctx
      const originalPrompt=cleanMask?box=>read(box,false,false,reference):null
      const tables=mergeGrids(ruledGrids(reference,w,h),plan.grids)
      const grid=!tables.length && wordGrid(lines,w,h,reference)
      if(grid) {
        const privacyBands=identityBands(lines,h,w)
        const words=await wordLayout(grid,lines,w,h,read,progress,originalPrompt)
        return result({ctx,words,privacyBands})
      }
      await splitCalculations(lines,w,read,progress)
      const review=lines.filter(line=>line.conf>.6 && line.text.length>=2 &&
        (line.scores.some(v=>v<.97) || /[0-9+×÷]/.test(line.text)))
      for(const [i,line] of review.entries()) {
        progress('自动复核 '+(i+1)+' / '+review.length)
        const other=await read(line,true)
        compareReadings(line,other)
      }
      for(const line of lines) {
        const trimmed=trimReading(line.text)
        const offset=line.text.indexOf(trimmed)
        line.positions=line.positions.slice(offset,offset+trimmed.length)
        line.text=trimmed
        delete line.scores
      }
      const scan={w,h,ctx,privacyBands:identityBands(lines,h,w),...await readGrids(tables,lines,ctx,read,progress,originalPrompt)}
      const layout=examLayout(scan,canvas,!!cleanMask)
      let loaded=false
      try {
        await examTypography.refine(layout,canvas,async(data,dims)=>{
          if(!loaded) {
            const model=await load('print-style-v1.onnx','字体与拼音模型')
            await call({model},[model])
            loaded=true
          }
          return (await call({data,dims},[data.buffer])).data
        })
      } catch(error) {
        if(signal.aborted) throw error
        console.warn('字体与拼音分析失败，保留基础识别结果',error)
      }
      try {
        let ready=false
        await examNumbers.refine(layout,ctx,async(data,dims)=>{
          if(!ready) {
            const model=await load('question-number-v1.onnx','题号与选项模型')
            await call({model},[model])
            ready=true
          }
          progress('复核题号与选项…')
          return (await call({data,dims},[data.buffer])).data
        })
      } catch(error) {
        if(signal.aborted) throw error
        console.warn('题号复核失败，保留原始识别结果',error)
      }
      return result({...scan,layout,ctx:reference})
    } finally {
      close()
    }
  }
  const faces={
    serif:{family:'ExamSerif',label:'宋体'},
    kai:{family:'ExamKai',label:'楷体'}
  }
  function pendingFaces(blocks) {
    const ids=new Set(blocks.map(b=>b.face).filter(id=>faces[id] && !faces[id].bytes))
    return [...ids].map(id=>{
      const face=faces[id]
      if(!face.load) face.load=asset(id+'.ttf',face.label).then(async bytes=>{
        document.fonts.add(await new FontFace(face.family,bytes).load())
        face.bytes=bytes
      }).catch(()=>{face.load=null;throw new Error(face.label+'加载失败，请检查网络后重试。')})
      return face.load
    })
  }
  const faceName=id=>faces[id]?faces[id].family+', ExamPrint':'ExamPrint'
  let fontBytes
  async function fonts(progress,signal) {
    if(fontBytes) return
    const bytes=await asset('print.ttf','排版字体',progress,signal)
    const face=new FontFace('ExamPrint',bytes)
    document.fonts.add(await face.load())
    fontBytes=bytes
  }
  // Leave OCR and operator indices intact. Only widen empty answer slots
  // for printing, using the same text metrics in preview and export.
  function printText(text) {
    return text.replace(/([（(])[ 　]{0,2}(?=[）)])/g,'$1　　')
  }
  // Parse the printed prefixes without editing OCR tokens. A question and
  // its first subquestion may share a token or be detected separately.
  function numberPlan(rows,h) {
    let depth=0,lastY=0,previousNumber
    const markers=[
      /^\s*(?:\d{1,4}(?:[.．](?!\d)|、)|第\d{1,4}题)\s*/,
      /^\s*(?:[（(]\s*\d{1,3}\s*[）)]|\d{1,3}[）)])\s*/,
      /^\s*[①-⑳]\s*/
    ]
    // A dot followed by a digit is usually a decimal. Split only when
    // separate OCR boxes or consecutive aligned neighbours support a marker.
    function mainNumber(row) {
      if(row.type!=='题干' || row.grid || row.columns || row.paragraph==='plain') return
      const item=row.items[0],match=item.text.match(/^\s*(\d{1,4})(?:[.．](?!\d)|、)/)
      if(match) return {n:Number(match[1]),left:item.x-item.w/2}
    }
    for(const [index,row] of rows.entries()) {
      if(!row.grid && !row.columns && ['题干','大题','补充'].includes(row.type)) {
        const m=examNumbers.resolved(row)
        if(m && (row.manualMarker || !['plain','continue'].includes(row.paragraph) && (row.detectedMarker && !row.numbering?.letter || m.style.startsWith('cn') ||
          ['letterCircle','lowerCircle'].includes(m.style) && !row.numbering))) {
          const level=m.level??examNumbers.level(m.style,row.paragraph)
          const text=m.raw || examNumbers.format(m.style,m.n)
          depth=text?level+1:0
          lastY=row.y
          row.numbering={depth,offset:m.offset,prefixes:text?[{level,text}]:[]}
          delete row.autoAlign
          delete row.autoIndent
          delete row.letterStops
          continue
        }
      }
      if(row.numbering?.letter) {depth=0;continue}
      if(row.figure && row.pair) continue
      if(!['题干','补充'].includes(row.type) || row.grid || row.columns || row.align && row.align!=='left' || row.paragraph==='plain') {
        depth=0
        continue
      }
      const first=row.items.filter(i=>!i.baseline)
      const text=first.map(i=>i.text).join('')
      const decimal=text.match(/^\s*(\d{1,4})[.．](?=\d)/)
      let joined=false
      if(decimal) {
        const n=Number(decimal[1]),left=first[0].x-first[0].w/2
        joined=row.paragraph==='main' || first[0].text===decimal[0]
        if(!joined && previousNumber?.n===n-1) {
          const next=rows.slice(index+1).map(mainNumber).find(Boolean)
          joined=next?.n===n+1 && Math.abs(left-previousNumber.left)<first[0].h*.6 &&
            Math.abs(left-next.left)<first[0].h*.6
        }
      }
      previousNumber=mainNumber(row)||previousNumber
      const prefixes=[]
      let offset=0
      if(row.paragraph!=='continue') {
        for(const [level,pattern] of markers.entries()) {
          const match=level===0 && joined?decimal:text.slice(offset).match(pattern)
          if(!match) continue
          prefixes.push({level,text:match[0].trim()})
          offset+=match[0].length
        }
      }
      if(examNumbers.levels.includes(row.paragraph)) {
        const level=examNumbers.levels.indexOf(row.paragraph)
        if(!prefixes.length) prefixes.push({level,text:''})
        else if(prefixes.length===1) prefixes[0].level=level
      }
      if(prefixes.length) depth=prefixes.at(-1).level+1
      else if(row.paragraph==='continue') depth=depth||1
      else if(row.y-lastY>h*.052) depth=0
      lastY=Math.max(...row.items.map(i=>i.y),row.y)
      if(depth) {row.numbering={depth,prefixes,offset};delete row.autoAlign}
    }
  }
  // Allocate space between questions after reserving every printed row.
  function typeset(doc,resize) {
    const {w,h,layout}=doc
    const landscape=layout?.direction?layout.direction==='landscape':w>h
    const [pw,ph]=landscape?[841.89,595.28]:[595.28,841.89]
    const groups=printableGroups(doc).flatMap(row=>{
      const columns=row.grid || row.columns
      if(!columns) return [row]
      const bands=[]
      row.items.forEach((item,i)=>{
        const slot=row.grid?i:item.col??i
        const line=visualLine(row,item,i)
        if(!bands[line]) {
          bands[line]={...lineSettings(row,line),line,columns,items:[],slots:[]}
          if(hasAnswerLine(row)) {
            const key=answerLine(line)
            bands[line].answers={...lineSettings(row,key),line:key}
          }
        }
        if(item.text.trim()) {
          bands[line].items.push(item)
          bands[line].slots.push(slot%columns)
        }
      })
      return bands.filter(b=>b.items.length)
    })
    const margin=layout?.margin||42,width=pw-2*margin,blocks=[],lines=[],pictures=[],rules=[],edges=[]
    const answers=examStructure.choiceAnswers(doc.rows)
    for(const row of groups) row.answerSlot=answers.get(doc.rows[row.source])?.enabled
    examStructure.guides(groups,doc,width)
    examFormat.apply(groups,doc)
    const metrics=surface(1,1)
    examStructure.guideLetters(groups,width,(text,face,size)=>{
      metrics.font=size+'px '+faceName(face)+', sans-serif'
      return metrics.measureText(printText(text)).width
    })
    numberPlan(groups,h)
    examFormat.unify(groups,doc)
    function spacingFor(row,text,item,offset=0) {
      if(!doc.formatMeasured && !layout?.numberSpacing && !item.digitGaps) return
      if(!['题干','算式','并列题','选项','补充'].includes(row.type) || row.grid || item.phonetic) return
      return examFormat.numbers(text,item,offset,layout?.numberSpacing)
    }
    // Pair only neighbouring groups. Moving or hiding either part leaves
    // the remaining text or diagram independently printable.
    const active=[]
    for(const row of groups) {
      if(row.figure && row.pair && active.at(-1)?.pair===row.pair) {
        row.caption=active.pop()
        if(row.space!=null || row.caption.space!=null) row.space=Math.max(row.space||0,row.caption.space||0)
      }
      active.push(row)
    }
    const heights={拼音填空:41,拼音选择:26,单元:32,填空:29,标题:33,信息栏:32,题干:20,表格:25,示意图:24,算式:24}
    // A crop can be a question in its own right. The number stays in
    // the paragraph margin; it is never painted into the source bitmap.
    for(const row of active) {
      if(!(row.clip || row.figure || row.type==='示意图') || !row.manualMarker) continue
      const {style,n,level}=row.manualMarker
      const text=examNumbers.format(style,n)
      if(!text) continue
      metrics.font='12px '+faceName('sans')+', sans-serif'
      const indent=[0,25,62,82][level]||0
      const width=Math.max(20,metrics.measureText(text).width+2)
      row.imageMarker={text,indent,width,gutter:indent+width+5}
    }
    const rowHeights=active.map(rowHeight)
    examStructure.regionIndents(active,doc)
    const availableHeight=ph-margin*2-(layout?.reserveTop||0)
    const measured=examStructure.spacing(active,doc,rowHeights,availableHeight)
    const starts=active.map((row,i)=>{
      const prev=active[i-1]
      if(measured) return i>0 && measured[i-1]>0
      if(!prev || prev.space!=null || prev.workSpace || prev.type==='大题') return false
      const end=prev.grids?Math.max(...prev.grids.map(g=>g.ys.at(-1))):prev.figure?.bottom??prev.y
      return (row.type==='单元' || row.y-end>h*.052 ||
        !row.numbering?.letter && row.numbering?.prefixes[0]?.level===0 && prev.type==='题干')
    })
    const work=(row,i)=>measured?.[i]??row.space??(row.workSpace?96:0)
    function rowHeight(row) {
      const size=row.size||row.autoSize||row.bodySize||0
      if(row.clip && !row.redraw) {
        const {w,h}=row.clip,lane=inset(row,width,1)[1]
        // The automatic size is the 100% reference. Reserve the text lane
        // beside a caption even when a corner is dragged past the page.
        const base=Math.min(lane*(row.caption ? .36:1)/w,210/h,
          Math.max(width/doc.w,Math.min(85/h,120/w)))
        const maxX=lane*(row.caption ? .42:1)/(w*base),maxY=(ph-2*margin)*.72/(h*base)
        const setting=resize?.id===row.id?resize:row
        let sx=Math.min(maxX,setting.pictureScale||1)
        let sy=Math.min(maxY,setting.pictureScaleY||setting.pictureScale||1)
        if(!row.freeAspect) sx=sy=Math.min(sx,sy)
        row.imageSize={w:w*base*sx,h:h*base*sy,sx,sy,maxX,maxY}
        return Math.max(row.imageSize.h+8,row.imageMarker?22:0,row.caption?rowHeight(row.caption):0)
      }
      if(row.figure) return Math.max(row.figure.count*Math.max(16,size*1.45),row.caption?rowHeight(row.caption):0)
      if(row.pair) return row.depth*Math.max(21,size*1.5)
      if(row.grids) return row.depth*Math.max(22,size*1.6)+16
      return Math.max(row.answers?41:heights[row.type]||20,size*1.5)
    }
    const spacing=active.map((row,i)=>{
      const prev=active[i-1],plan=(row.caption||row).numbering
      if(measured || !prev || starts[i] || prev.space!=null || prev.workSpace || !plan?.prefixes.length) return 0
      return plan.prefixes[0].level>0?6:0
    })
    const total=active.reduce((sum,row,i)=>sum+rowHeights[i]+work(row,i)+spacing[i],0)
    const breaks=measured?0:starts.filter(Boolean).length
    const unit=Math.min(1,availableHeight/(total+breaks*10||1))
    const gap=measured?0:Math.max(0,Math.min(87,(availableHeight-total*unit)/(breaks+1)))
    let y=margin,current
    function offsets(values) {
      const result=new Map()
      for(const [key,dx] of Object.entries(values||{})) {
        const [i,j]=key.split(':')
        const item=doc.rows[i]?.items[j]
        if(item) result.set(item,dx)
      }
      return result
    }
    const moves=offsets(layout?.itemMoves),answerMoves=offsets(layout?.answerMoves)
    const widths=offsets(layout?.ruleWidths),hidden=offsets(layout?.hiddenRules)
    const rightMoves=layout?.rightAnswerMoves?offsets(layout.rightAnswerMoves):answerMoves
    function dx(item,side) {
      const offsets=side===1?rightMoves:side===0?answerMoves:moves
      return (current.lineMoves?.[current.line??0]||0)+(offsets.get(item)||0)
    }
    function typeStyle() {
      return {face:current.face||current.autoFace,bold:current.weight?current.weight==='bold':current.autoBold}
    }
    function block(item,x,available,size,center=false,answerSide) {
      x+=dx(item,answerSide)
      const align=current.align || current.autoAlign || (center?'center':'left')
      blocks.push({id:current.id,line:current.line??0,answerSide,item,text:item.text,x,available,y,...typeStyle(),size:(current.size||current.autoSize||size)*unit,center:align==='center',right:align==='right'})
    }
    function pronunciation(item,x,span,size,center) {
      x+=dx(item)
      const clip=item.phonetic
      const height=Math.min(size*unit*1.45,span*clip.h/clip.w)
      const width=height*clip.w/clip.h
      const left=x+(center?(span-width)/2:0)
      const options=clip.keepTick?[]:clip.options?.filter(o=>o.use && o.value.trim())||[]
      const pixels=Math.ceil(clip.w)
      const at=u=>left+u*width/pixels
      function crop(from,to) {
        if(to<=from) return
        const part=from===0 && to===pixels?clip:{...clip,w:(to-from)*clip.w/pixels,
          x:clip.x-clip.w/2+(from+to)*clip.w/(2*pixels)}
        // Keep one continuous image for tick cleanup, but make every
        // unreplaced option independently selectable in the preview.
        const hits=[]
        let start=from
        function hit(end,editor) {
          if(end>start) hits.push({item:editor,x:at(start),width:at(end)-at(start)})
          start=end
        }
        if(!clip.keepTick) for(const o of clip.options||[]) {
          if(o.from<from || o.to>to) continue
          hit(o.from,item)
          hit(o.to,o)
        }
        hit(to,item)
        pictures.push({id:current.id,line:current.line??0,item,hits,clip:part,x:at(from),y:y-height/2,w:at(to)-at(from),h:height})
      }
      let from=0
      for(const o of options) {
        crop(from,o.from)
        const room=at(o.to)-at(o.from)
        blocks.push({id:current.id,line:current.line??0,item:{text:o.value,y:o.y},editor:o,text:o.value,x:at(o.from)+room*.05,available:room*.90,
          y,...typeStyle(),center:true,size:Math.min(size*unit,height*.79)})
        from=o.to
      }
      crop(from,pixels)
    }
    function setMarker(prefix,marker) {
      prefix.text=marker
      if(/^[㊀-㊉]$/.test(marker)) {
        prefix.text=marker.normalize('NFKC')
        prefix.ring=true
        prefix.size*=.74
        prefix.center=true
        prefix.right=false
      }
    }
    // Tell the Word exporter exactly which runs are list labels. Inferring
    // them again from the text would mistake prices and decimals for numbers.
    const wordNumbers=[]
    function textLine(row,items,left,span,baseline=0,indent=0) {
      const start=blocks.length,plan=row.numbering
      layoutText(row,items,left,span,baseline,indent)
      if(!plan) return
      const count=baseline?0:plan.prefixes.filter(p=>p.text).length
      const first=blocks[start+count]
      const auto=row.hanging==null && (row.align||row.autoAlign||'left')==='left'
      // A marker can precede an image or an empty line. Never attach it
      // to an unrelated run, or erase a deliberate horizontal adjustment.
      const compact=auto && first && items.includes(first.item) &&
        (!count || Math.abs(blocks[start+count-1].x+blocks[start+count-1].available+2*unit-first.x)<.1)
      wordNumbers.push({start,end:blocks.length,count,depth:plan.depth,compact,manualSize:!!row.size})
    }
    // Each level has a shared number column. Continuations start at the
    // same body position, including the lines beside a cropped diagram.
    function layoutText(row,items,left,span,baseline,indent) {
      const size=row.size||row.autoSize||row.bodySize||11.8
      const rightPad=Math.min(span*.3,(row.rightIndent??row.autoRight??0)*size*unit)
      span-=rightPad
      const plan=row.numbering
      const slots=(plan?.letter?[0,plan.gutter]:[0,25,62,82,108]).map(v=>v*unit)
      if(plan?.depth && row.hanging!=null) slots[plan.depth]=slots[plan.depth-1]+row.hanging*size*unit
      let shift=0
      if(row.regionIndent!=null) {
        // The region starts at the marker, or at the body on a continuation.
        // Remove the existing level offset before applying the measured one.
        const marker=plan?.prefixes.find(p=>p.text)
        const offset=plan?slots[marker?.level??plan.depth]:0
        shift=Math.min(span*.35,row.regionIndent*size*unit)-offset
        const previous=(!plan || plan.letter)?Math.min(span*.35,(row.autoIndent||0)*size*unit):0
        left+=shift
        span-=shift
        shift-=previous
        indent=0
      } else if(row.indent!=null || ((!row.numbering || row.numbering.letter) && row.autoIndent!=null)) {
        const pad=Math.min(span*.35,(row.indent??row.autoIndent)*size*unit)
        left+=pad
        span-=pad
        indent=0
      }
      let skip=0
      if(plan) {
        indent=slots[plan.depth]
        if(!baseline) {
          skip=plan.offset
          for(const {level,text} of plan.prefixes) {
            if(!text) continue
            const marker=level===1 && /^(?:\(.*）|（.*\))$/.test(text)?'（'+text.slice(1,-1)+'）':text
            block(items[0],left+slots[level],slots[level+1]-slots[level]-2*unit,size)
            setMarker(blocks.at(-1),marker)
          }
        }
      }
      const parts=[]
      for(const item of items) {
        const offset=Math.min(skip,item.text.length)
        skip-=offset
        const tail=hidden.get(item)==='restore'?item.answer?.text||'':''
        if(offset<item.text.length || tail) parts.push({item,offset,text:item.text.slice(offset)+tail})
      }
      metrics.font=(size*unit)+'px '+faceName(row.face||row.autoFace)+', sans-serif'
      let answerSlot
      if(row.answerSlot && !baseline && parts.length) {
        // Reserve a common right-hand gutter independently of the length of
        // the prompt. Remove the recognised choice on display only.
        const raw=parts.map(p=>p.text).join('')
        const suffix=examStructure.answerSuffix(raw)
        let trim=suffix?.[0].length||0
        while(trim && parts.length) {
          const p=parts.at(-1),n=Math.min(trim,p.text.length)
          trim-=n
          p.text=p.text.slice(0,p.text.length-n)
          if(!p.text) parts.pop()
        }
        const slot='（　　）'+(suffix?.[1]||'')
        const room=Math.min(span*.32,Math.max(4*size*unit,metrics.measureText(slot).width))
        answerSlot={text:slot,x:left+span-room,available:room,offset:raw.length}
        span-=room+size*unit*.5
      }
      if(row.letterStops && parts.length===row.letterStops.length+1 && row.letterStops.at(-1)-shift<span-4) {
        const starts=[indent,...row.letterStops.map(x=>x-shift),span]
        parts.forEach(({item,text,offset},j)=>{
          block(item,left+starts[j],Math.max(1,starts[j+1]-starts[j]-4),size)
          Object.assign(blocks.at(-1),{text,offset})
        })
        return
      }
      if(row.blankStops && !parts.some(p=>hidden.has(p.item)) && parts.length===row.blankStops.length && row.blankStops[0][0]-shift>indent+16) {
        let start=plan?indent:0
        parts.forEach(({item,text,offset},j)=>{
          const [from,end]=row.blankStops[j].map(x=>x-shift)
          block(item,left+start,from-start-2,size)
          Object.assign(blocks.at(-1),{text,offset})
          const next=row.blankStops[j+1]
          const limit=next?next[0]-shift-10-Math.max(12,metrics.measureText(parts[j+1].text).width):span
          // Smooth small detection jitter across rows but retain visibly
          // different lengths even when prompts share the same column.
          const measured=item.underline*row.sourceScale
          const stop=Math.abs(measured-(end-from))>(end-from)*.08
            ?Math.min(from+measured,Math.max(end,limit)):end
          const extra=underline(item,left+from,left+stop,size,limit-stop)
          start=Math.max(end,stop+extra)+8
        })
        return
      }
      const gaps=parts.map(({item,text},j)=>{
        if(hidden.has(item)) return 0
        if(item.underline) return item.underline*(row.sourceScale||width/doc.w)+6
        const end=text.match(/[（(](\s*)$/),start=parts[j+1]?.text.match(/^(\s*)[）)]/)
        if(!end || !start) {
          const next=parts[j+1]?.item
          if(!next || /\s$/.test(text) || /^\s/.test(parts[j+1].text)) return 0
          const distance=next.x-item.x-(next.w+item.w)/2
          if(item.phonetic || next.phonetic) return size*unit*.12
          if(row.wordGap!=null) return row.wordGap*size*unit
          if(!row.sourceScale || distance<Math.min(item.h,next.h)*.4) return 0
          return Math.min(size*6,distance*row.sourceScale)*unit
        }
        const padding=metrics.measureText(end[1]+start[1]).width
        const next=parts[j+1].item
        const distance=next.x-item.x-(next.w+item.w)/2
        const measured=distance*(row.sourceScale||0)
        return Math.max(0,Math.max(size*2.2,Math.min(size*7,measured+size*.5))*unit-padding)
      })
      const lengths=parts.map(({item,text,offset},j)=>{
        const length=examLanguage.useClip(item)?size*unit*1.45*item.w/item.h:metrics.measureText(printText(spacingFor(row,text,item,offset)?.out??text)).width
        return length+gaps[j]
      })
      const totalWidth=lengths.reduce((a,b)=>a+b,0)
      const factor=Math.min(1,(span-indent)/(totalWidth||1))
      const slack=Math.max(0,span-indent-totalWidth)
      const align=row.align||row.autoAlign
      let x=left+indent+slack*(align==='center' ? .5 : align==='right'?1:0)
      let spare=slack*(align==='center' ? .5 : align==='right'?0:1)
      parts.forEach(({item,text,offset},j)=>{
        const available=lengths[j]*factor
        const blank=gaps[j]*factor
        if(examLanguage.useClip(item)) pronunciation(item,x,available-blank,size,false)
        else {
          block(item,x,available-blank,size)
          Object.assign(blocks.at(-1),{text,offset})
        }
        if(item.underline && !hidden.has(item)) {
          const extra=underline(item,x+available-blank+2,x+available-4,size,spare)
          if(item.answer?.restore && item.answer.text) {
            block(item,x+available-blank+2,Math.max(1,blank-6+extra),size,true)
            blocks.at(-1).text=item.answer.text
          }
          x+=extra
          spare-=extra
        }
        x+=available
      })
      if(answerSlot) {
        block(items.at(-1),answerSlot.x,answerSlot.available,size)
        Object.assign(blocks.at(-1),{text:answerSlot.text,center:false,right:true,offset:answerSlot.offset})
      }
    }
    // Keep the measured span as the default. Store only explicit overrides,
    // in PDF points, and reserve space for the remainder of the line.
    function underline(item,from,to,em,spare) {
      if(to<=from || hidden.has(item)) return 0
      const x=from+dx(item),base=y+Math.max(6.5,em*.59)*unit
      const auto=to-from,max=Math.max(auto,Math.min(pw-4-x,auto+spare))
      const length=Math.min(max,widths.get(item)||auto)
      rules.push({id:current.id,line:current.line??0,item,x,y:base,width:length,auto,max,size:8})
      lines.push([x,base,x+length,base,1.15])
      return length-auto
    }
    function inset(row,span,scale=unit) {
      const em=(row.size||row.autoSize||12)*scale
      const left=Math.min(span*.35,(row.indent||0)*em)
      const pad=left+(row.imageMarker?.gutter||0)*scale
      return [pad,span-pad-Math.min(span*.3,(row.rightIndent||0)*em)]
    }
    // Keep Word cells and runs before PDF-specific vector decoration.
    const tables=[],boxes=[],wordBorders=new Set()
    const pageMargin=margin,pageWidth=width
    for(const [i,row] of active.entries()) {
      const prev=active[i-1],kind=row.type,items=row.items
      const lineStart=lines.length
      const [pad,width]=kind==='标题' || row.pair && !row.figure && !row.clip?[0,pageWidth]:inset(row,pageWidth)
      const margin=pageMargin+pad
      current=row
      const height=rowHeights[i]*unit
      y+=starts[i]?gap:spacing[i]*unit
      y+=height/2
      let imageNumber
      if(row.imageMarker) {
        const {text,indent,width,gutter}=row.imageMarker
        imageNumber={id:row.id,item:{text,y:items[0].y},editor:items[0],imageMarker:true,
          x:margin-(gutter-indent)*unit,y:y-height/2+10*unit,size:12*unit,available:width*unit,face:'sans'}
        setMarker(imageNumber,text)
        blocks.push(imageNumber)
      }
      // Both lanes use the same column centre. Manual indents and offsets
      // remain independent and are applied after the automatic fit.
      // All geometry for a picture moves together. Beside a caption,
      // reserve a text lane and let it reflow as the picture moves.
      function pictureLeft(origin,span,onLeft) {
        let min=(imageNumber?margin:4)-origin,max=pw-4-span-origin
        if(row.caption) {
          const limit=Math.max(0,width*.48-span-18)
          if(onLeft) max=margin+limit-origin
          else min=margin+width-span-limit-origin
        }
        const desired=resize?.id===row.id?resize.fixedX-(resize.west?span:0)-origin:row.pictureMove||0
        const value=Math.max(min,Math.min(max,desired))
        row.imageRange={min,max,value}
        return origin+value
      }
      function cellAt(index,span) {
        const slot=row.unitSlots?.[index]??row.slots?.[index]??index
        const cell=row.unitCells?.[slot]
        if(cell) return [cell[0]*span/pageWidth,cell[1]*span/pageWidth]
        const pitch=span/(row.columns||items.length)
        if(row.stops) return [row.stops[slot]*span/pageWidth,(row.stops[slot+1]-row.stops[slot])*span/pageWidth]
        return [slot*pitch,pitch]
      }
      if(row.answers || kind==='拼音选择') {
        const mid=y,write=row.answers
        const [answerPad,answerWidth]=write?inset(write,pageWidth):[0,0]
        const center=row.unitCentered??true
        for(const [j,item] of items.entries()) {
          const [offset,cell]=cellAt(j,width)
          const x=margin+offset+3
          y=mid-(write?height*.24:0)
          if(examLanguage.useClip(item)) pronunciation(item,x,cell-6,row.size||12,center)
          else block(item,x,cell-6,12,center)
          if(write) {
            current=write
            y=mid+height*.24
            const [offset,answerCell]=cellAt(j,answerWidth)
            const start=pageMargin+answerPad+offset+3
            for(const [side,char] of ['（','）'].entries()) {
              block(item,start+side*(answerCell-21),15,12,true,side)
              blocks.at(-1).text=char
            }
            current=row
          }
        }
        y=mid
      } else if(kind==='填空') {
        for(const [j,item] of items.entries()) {
          const [offset,cell]=cellAt(j,width)
          const x=margin+offset,space=Math.min(cell*.54,Math.max(19,item.text.length*12*unit))
          block(item,x,space,12)
          const start=x+space+4,room=x+cell-5-start
          const length=item.ruleRatio?Math.min(room,cell*item.ruleRatio):room-7
          underline(item,start,start+length,row.size||13,room-length)
        }
      } else if(row.clip || row.figure || row.pair) {
        const caption=row.figure || row.clip?row.caption:row
        const mid=y
        let textX=margin,textWidth=width
        if(row.clip && !row.redraw) {
          const h=row.imageSize.h*unit,span=row.imageSize.w*unit
          const left=row.figure?.onLeft
          let x=caption?(left?margin:margin+width-span):margin+(width-span)/2
          if(caption && row.pictureX!=null) {
            // Respect the side occupied by the figure and keep at least
            // 60% of the printable area for the accompanying paragraph.
            const offset=Math.max(0,Math.min(width*.4-span,
              (left?row.pictureX:width-row.pictureX)-span/2))
            x+=left?offset:-offset
          }
          x=pictureLeft(x,span,left)
          // Keep the opposite corner still where the flow permits it.
          // Share blank space with neighbouring rows so they cannot overlap.
          const above=i?work(prev,i-1)*unit+(starts[i]?gap:spacing[i]*unit):0
          const below=i+1<active.length?work(row,i)*unit+(starts[i+1]?gap:spacing[i+1]*unit):0
          const room=Math.max(0,(height-h)/2-2*unit)
          const desired=resize?.id===row.id?resize.fixedY+(resize.north?-h:h)/2-mid:row.pictureDy||0
          const dy=Math.max(-room-above/2,Math.min(room+below/2,desired))
          row.imageRange.dy=dy
          if(imageNumber && !caption) imageNumber.y=mid+dy-Math.max(0,h/2-6*unit)
          pictures.push({id:row.id,item:items[0],clip:row.clip,tone:row.pictureTone,image:row.imageSize,x,y:mid-h/2+dy,w:span,h,
            inline:!caption && x>=pageMargin-.01 && x+span<=pw-pageMargin+.01,marker:imageNumber})
          if(left) textX=x+span+18
          textWidth=left?margin+width-textX:x-margin-18
        } else if(row.figure) {
          const {strokes,top,bottom,count,onLeft}=row.figure
          const scale=Math.min(width*.32/row.width,height/(bottom-top))
          const span=row.width*scale
          const origin=pictureLeft(caption?(onLeft?margin:margin+width-span):margin+(width-span)/2,span,onLeft)
          const X=x=>origin+(x-row.left)*scale
          const Y=v=>mid+(v-(top+bottom)/2)*scale
          for(const [x,v,u,z] of strokes) lines.push([X(x),Y(v),X(u),Y(z)])
          const rule=strokes.reduce((a,b)=>b[2]-b[0]>a[2]-a[0]?b:a)
          const columns=Math.max(...items.map(i=>Array.from(i.text).length),1)
          const pitch=(rule[2]-rule[0])/columns
          items.forEach((item,index)=>{
            y=mid-height/2+(index+.5)*height/count
            const chars=Array.from(item.text)
            const shift=Math.max(0,Math.round((rule[2]-item.x-item.w/2)/pitch))
            const start=Math.max(0,columns-shift-chars.length)
            chars.forEach((char,k)=>{
              const col=k===0 && operators.includes(char)?0:start+k
              block(item,X(rule[0]+col*pitch),pitch*scale,10.5,true)
              Object.assign(blocks.at(-1),{text:char,offset:k})
            })
          })
          if(onLeft) textX=origin+span+18
          textWidth=onLeft?margin+width-textX:origin-margin-18
        }
        if(caption) {
          current=caption
          if(caption.numbering) {
            for(let line=0;line<caption.depth;line++) {
              y=mid-height/2+(line+.5)*height/caption.depth
              current={...lineSettings(caption,line),line}
              textLine(current,caption.items.filter(item=>item.baseline===line),textX,textWidth,line)
            }
          } else {
            for(const item of caption.items) {
              const line=item.baseline||0
              current={...lineSettings(caption,line),line}
              const [dx,room]=inset(current,textWidth)
              const scale=Math.min(room/caption.width,height/(caption.depth*32))
              y=mid-height/2+(item.baseline+.5)*height/caption.depth
              block(item,textX+dx+(item.x-item.w/2-caption.left)*scale,item.w*scale,11.8)
            }
          }
        }
        y=mid
      } else if(row.grids) {
        const mid=y,scale=Math.min(row.tableScale??.94,width/row.width)
        const origin=margin+(row.tableX==null?(width-row.width*scale)/2:Math.min(row.tableX,width-row.width*scale))
        const X=x=>origin+(x-row.left)*scale
        for(const [table,{xs,ys,offset,count,top,cuts}] of row.grids.entries()) {
          const depth=ys.length-1+Number(top<ys[0])
          const Y=v=>mid-height/2+6*unit+(v-top)/(ys.at(-1)-top)*(height-16*unit)*depth/row.depth
          // One edge belongs to both adjacent cells. Use grid indices for
          // saved edits so changes to zoom, margins and page size are safe.
          const borders=new Map(),cols=xs.length-1
          function edge(axis,i,j) {
            const key=[table,axis,i,j].join(':')
            if(borders.has(key)) return borders.get(key)
            const horizontal=axis==='h',original=!horizontal || cuts?.[i-1]?.[j]!==false
            const visible=row.borders?.[key]??original
            const x=X(xs[j]),v=Y(ys[i])
            const endX=horizontal?X(xs[j+1]):x,endY=horizontal?v:Y(ys[i+1])
            const segment={id:row.id,key,original,visible,x,y:v,endX,endY}
            edges.push(segment)
            borders.set(key,segment)
            return segment
          }
          // Keep individual hit targets but export uninterrupted rules as
          // single vector lines for PDF table extraction and printing.
          function stroke(segments) {
            let run
            for(const s of segments) {
              if(!s.visible) {run=null;continue}
              if(!run) {
                run=[s.x,s.y,s.endX,s.endY]
                lines.push(run)
              } else {
                run[2]=s.endX
                run[3]=s.endY
              }
            }
          }
          for(let j=0;j<xs.length;j++) stroke(ys.slice(1).map((_,i)=>edge('v',i,j)))
          for(let i=0;i<ys.length;i++) stroke(xs.slice(1).map((_,j)=>edge('h',i,j)))
          // Labels outside multiplication grids are separate from their cells.
          const labelled=top<ys[0]
          const columns=xs.map(X),heights=ys.map(Y)
          if(labelled) {
            const left=items[offset+cols]
            columns.unshift(left?Math.min(columns[0]-12,X(left.x-left.w/2)):columns[0]-12)
            heights.unshift(Y(top))
          }
          const cells=labelled?[null]:[]
          tables.push({columns,heights,cells})
          for(const [k,item] of items.slice(offset,offset+count).entries()) {
            const pos=k-(labelled?cols:0),stride=cols+Number(labelled)
            const i=Math.floor(pos/stride),j=pos%stride-Number(labelled)
            const sides=i>=0 && j>=0?[edge('h',i,j),edge('v',i,j+1),edge('h',i+1,j),edge('v',i,j)]:null
            y=Y(item.gridY??item.y)
            const span=Math.max(1,item.w*scale-2)
            block(item,X(item.x)-span/2,span,10.5,true)
            // Empty cells must remain selectable across the whole interior.
            cells.push(blocks.at(-1))
            blocks.at(-1).cell={sides,table,x:X(item.x)-span/2,width:span,size:Y(item.y+item.h/2)-Y(item.y-item.h/2)}
          }
        }
        y=mid
      } else if(kind==='表格') {
        const cell=width/items.length
        const top=y-height/2,bottom=y+height/2
        const cells=[]
        tables.push({columns:Array.from({length:items.length+1},(_,j)=>margin+j*cell),heights:[top,bottom],cells})
        if(prev?.type!=='表格' || starts[i]) lines.push([margin,top,pw-margin,top])
        lines.push([margin,bottom,pw-margin,bottom])
        for(let j=0;j<=items.length;j++) {
          const x=margin+j*cell
          lines.push([x,top,x,bottom])
          if(j<items.length) {block(items[j],x+4,cell-8,10.5,true);cells.push(blocks.at(-1))}
        }
      } else if(kind==='算式' || kind==='并列题' || kind==='选项' || row.grid) {
        const first=blocks.length
        items.forEach((item,j)=>{
          const [offset,cell]=cellAt(j,width)
          const x=margin+offset
          if(examLanguage.useClip(item)) pronunciation(item,x+4,Math.max(1,cell-8),row.size||12,row.unitCentered??false)
          else if(row.columns || row.stops) block(item,x+4,Math.max(1,cell*(row.choiceBoxes ? .68 : 1)-(row.unitCentered?8:10)),kind==='标题'?17:12,row.unitCentered)
          else block(item,x+cell*.12,cell*.68,12)
          if(row.choiceBoxes) {
            const cx=x+cell*.84+dx(item),r=5.3*unit
            const edges=[[cx-r,y-r,cx+r,y-r],[cx+r,y-r,cx+r,y+r],[cx+r,y+r,cx-r,y+r],[cx-r,y+r,cx-r,y-r]]
            lines.push(...edges)
            // Word can keep a square in the same row as its expression.
            boxes.push({x:cx,y,size:2*r})
            edges.forEach(edge=>wordBorders.add(edge))
          }
        })
        for(let j=first;j<blocks.length;j++) blocks[j].wordColumn=true
      } else if(kind==='示意图') {
        const span=width*.66,left=pictureLeft((pw-span)/2,span)
        const labels=prev?.type==='示意图'
        const step=span/Math.max(1,items.length-(labels?1:0))
        if(labels) lines.push([left,y-height/2,left+span,y-height/2])
        items.forEach((item,j)=>{
          const cx=left+(j+(labels?0:.5))*step
          if(labels) lines.push([cx,y-height/2-3,cx,y-height/2+3])
          block(item,cx-step*.4,step*.8,10,true)
        })
      } else if(kind==='标题' || kind==='信息栏') {
        const cell=width/items.length
        const em=(row.size||row.autoSize||17)*unit
        const pad=kind==='标题'?Math.min(cell*.35,(row.indent??row.autoIndent??0)*em):0
        const rightPad=kind==='标题'?Math.min(cell*.3,(row.rightIndent??row.autoRight??0)*em):0
        items.forEach((item,j)=>{
          block(item,margin+j*cell+pad,cell-pad-rightPad,kind==='标题'?17:11,true)
          if(kind==='信息栏') blocks.at(-1).text=headerText(item,row)
        })
      } else {
        const indent=!row.align && !row.autoAlign && !row.paragraph && prev?.type==='题干' && !starts[i]?16:0
        textLine(row,items,pageMargin,pageWidth,0,indent)
      }
      if(row.grids || kind==='表格') for(let j=lineStart;j<lines.length;j++) wordBorders.add(lines[j])
      y+=height/2+work(row,i)*unit
    }
    // Split at visual boundaries only. Source offsets stay valid for editing.
    const word={blocks,tables,boxes,numbers:wordNumbers,lines:lines.filter(line=>!wordBorders.has(line))}
    const decorated=[],checkSymbols=[]
    for(const b of blocks) {
      const {item,text,size,offset=0}=b
      const styles=item.badges && !item.hideBadges && item.badgeLength===item.text.length?item.badges:[]
      const ticks=new Set()
      for(const m of text.matchAll(/[✓✔√]/g)) {
        const j=m.index
        if(m[0]!=='√' || !/根号|平方根|根式/.test(text) && /[“‘「"'（(]\s*$/.test(text.slice(0,j)) && /^\s*[”’」"'）)]/.test(text.slice(j+1))) ticks.add(j)
      }
      if(!styles.length && !ticks.size) {decorated.push(b);continue}
      metrics.font=size+'px '+faceName(b.face)+', sans-serif'
      const width=s=>metrics.measureText(printText(s)).width
      const full=width(text)||1,scale=Math.min(1,b.available/full)
      const left=b.x+Math.max(0,b.available-full)*(b.center ? .5 : b.right?1:0)
      const at=j=>left+width(text.slice(0,j))*scale
      for(let j=0;j<text.length;) {
        const x=at(j)
        if(ticks.has(j)) {
          const w=at(j+1)-x
          checkSymbols.push({item,index:offset+j,x:x+w/2,y:b.y,radius:Math.max(4,w/2)})
          lines.push([x,b.y,x+w*.34,b.y+size*.32],[x+w*.34,b.y+size*.32,x+w,b.y-size*.42])
          j++
          continue
        }
        const badgeAt=k=>styles.find(s=>s.start<=offset+k && offset+k<s.end)
        const badge=badgeAt(j)
        let end=j+1
        while(end<text.length && !ticks.has(end) && badgeAt(end)===badge) end++
        decorated.push({...b,x,available:at(end)-x,center:!!badge,right:false,offset:offset+j,text:text.slice(j,end),
          badge,size:badge?size*.88:size,bold:badge?false:b.bold})
        j=end
      }
    }
    // If a label collides with another run after reflow, drop the fill
    // and its white foreground together. Keep the text in normal ink.
    for(const b of decorated) if(b.badge) {
      const overlaps=(x,y,w,h)=>x<b.x+b.available-.01 && x+w>b.x+.01 &&
        y<b.y+b.size*.61 && y+h>b.y-b.size*.61
      if(decorated.some(other=>other!==b && overlaps(other.x,other.y-other.size*.55,other.available,other.size*1.1)) ||
        pictures.some(pic=>overlaps(pic.x,pic.y,pic.w,pic.h))) delete b.badge
    }
    const byId=new Map(groups.map(r=>[r.id,r]))
    for(const b of decorated) {
      const row=byId.get(b.id)
      if(row) b.spacing=spacingFor(row,b.text,b.item,b.offset)
    }
    return {pw,ph,bottom:y,word,blocks:decorated,lines,pictures,rules,edges,groups,checkSymbols}
  }
  function displayed(block,end=block.text.length) {
    const s=block.spacing
    return printText(s?s.out.slice(0,s.starts[end]):block.text.slice(0,end))
  }
  function preview(doc,canvas,resize) {
    const layout=typeset(doc,resize)
    const {pw,ph,blocks,rules,edges,groups,checkSymbols}=layout
    canvas.formats=new Map(groups.map(r=>[r.id,{imageRange:r.imageRange,autoSize:r.autoSize,autoIndent:r.regionIndent??(r.numbering && !r.numbering.letter?null:r.autoIndent),autoRight:r.autoRight,numbered:!!r.numbering,autoAlign:r.autoAlign,autoBold:r.autoBold,autoFace:r.autoFace}]))
    if(!canvas.loadingFace) {
      const pending=pendingFaces(blocks)
      if(pending.length) {
        canvas.loadingFace=true
        Promise.all(pending).then(()=>{
          canvas.loadingFace=false
          if(draft && canvas===$('paperPreview') && ['print','compare'].includes(paperView)) refreshPaper()
        }).catch(()=>{canvas.loadingFace=false;layoutMessage('部分字体加载失败，预览暂用默认字体。')})
      }
    }
    canvas.width=Math.round(pw*2);canvas.height=Math.round(ph*2)
    const c=canvas.getContext('2d')
    canvas.symbols=checkSymbols
    canvas.rules=rules
    canvas.edges=edges
    canvas.regions=[]
    c.scale(2,2)
    paintSheet(doc,layout,c,canvas)
  }
  // The share image uses the same page geometry, without editor hits or highlights.
  function paintSheet(doc,{pw,ph,blocks,lines,pictures},c,canvas) {
    c.fillStyle='white';c.fillRect(0,0,pw,ph)
    // Paint the paper and all label backgrounds before any foreground ink.
    c.save()
    for(const b of blocks) {
      if(b.badge) {
        c.fillStyle=b.badge.dark?'#555':'#eee'
        c.fillRect(b.x,b.y-b.size*.61,b.available,b.size*1.22)
        c.lineWidth=.45;c.strokeStyle='#666'
        c.strokeRect(b.x,b.y-b.size*.61,b.available,b.size*1.22)
        c.strokeStyle='#111'
      }
    }
    c.restore()
    for(const {id,line,item,hits,clip,tone,image,x,y,w,h,bitmap} of pictures) {
      c.drawImage(bitmap||picturePreview(doc,clip,Math.ceil(Math.max(w,h)*3),tone),x,y,w,h)
      if(canvas) for(const hit of hits||[{item,image,x,width:w}]) canvas.regions.push({id,line,...hit,y:y+h/2,size:h,sourceY:clip.y})
    }
    c.fillStyle='#111';c.lineWidth=.7
    for(const [x,y,u,v,thickness=.7] of lines) {
      c.lineWidth=thickness
      c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
    }
    const foreground=[]
    for(const b of blocks) {
      c.font=b.size+'px '+faceName(b.face)+', sans-serif'
      c.textAlign='left'
      const width=c.measureText(displayed(b)).width
      const scale=Math.min(1,b.available/(width||1))
      const left=b.x+Math.max(0,b.available-width)*(b.center ? .5 : b.right?1:0)
      if(canvas) canvas.regions.push({id:b.id,line:b.line,imageMarker:b.imageMarker,answerSide:b.answerSide,item:b.editor||b.item,x:left,y:b.y,width:width*scale,size:b.size,...b.cell,sourceY:b.item.y})
      if(canvas) for(let index=0;index<b.text.length;index++) if(operators.includes(b.text[index]) || /[:：]/.test(b.text[index])) {
        const radius=c.measureText(b.text[index]).width*scale/2
        canvas.symbols.push({item:b.item,index:index+(b.offset||0),x:left+c.measureText(displayed(b,index)).width*scale+radius,y:b.y,radius:Math.max(4,radius)})
      }
      if(canvas) for(const edit of activeModelEdits(doc,b.item)) {
        const pos=Array.from(b.item.text).slice(0,edit.index).join('').length-(b.offset||0)
        if(pos<0 || !b.text.startsWith(edit.to,pos)) continue
        const x=left+c.measureText(displayed(b,pos)).width*scale
        c.fillStyle=b.badge?.dark?'#006452':'#80edd0'
        c.fillRect(x,b.y-b.size*.55,c.measureText(edit.to).width*scale,b.size*1.16)
        c.fillStyle='#111'
      }
      foreground.push({b,left,scale,width,font:c.font})
    }
    for(const {b,left,scale,width,font} of foreground) {
      c.font=font
      if(b.bold) {
        c.lineWidth=b.size*.035
        c.strokeText(displayed(b),left,b.y+b.size*.36,b.available)
      }
      examEmphasis.draw(b,s=>c.measureText(displayed(b,s.length)).width*scale,(x,y,r)=>{
        c.beginPath();c.arc(left+x,y,r,0,Math.PI*2);c.fill()
      })
      if(b.badge?.dark) c.fillStyle='white'
      if(b.ring) {
        c.beginPath()
        c.arc(left+Math.min(width,b.available)/2,b.y,b.size*.8,0,Math.PI*2)
        c.lineWidth=.65
        c.strokeStyle='#111'
        c.stroke()
      }
      c.fillText(displayed(b),left,b.y+b.size*.36,b.available)
      c.fillStyle='#111'
    }
  }
  async function printLayout(doc) {
    await restoreRepairPhoto(doc)
    await fonts()
    let layout=typeset(doc)
    const pending=pendingFaces(layout.blocks)
    if(pending.length) {
      await Promise.all(pending)
      layout=typeset(doc)
    }
    if(!layout.blocks.length && !layout.pictures.length) throw new Error('没有要导出的文字，请先勾选题干。')
    return layout
  }
  async function sharePage(doc,index=0) {
    const layout=doc.practicePages?.[index]||await printLayout(doc)
    return {...layout,draw:ctx=>paintSheet(doc,layout,ctx,null)}
  }
  async function pdf(doc,original=null) {
    const photo=original && new Promise(resolve=>original.toBlob(resolve,'image/jpeg',.94))
    const [pages]=await Promise.all([doc.practicePages||printLayout(doc).then(layout=>[layout]),script('pdf-lib.min.js'),script('fontkit.umd.min.js')])
    const file=await PDFLib.PDFDocument.create()
    file.registerFontkit(fontkit)
    const font=await file.embedFont(fontBytes,{subset:false})
    const embedded={}
    for(const id of new Set(pages.flatMap(layout=>layout.blocks.map(b=>b.face)))) if(faces[id]) {
      const face=await file.embedFont(faces[id].bytes,{subset:false})
      embedded[id]={face,chars:new Set(face.getCharacterSet())}
    }
    const latin=doc.vocabulary?await file.embedFont(PDFLib.StandardFonts.Helvetica):null
    // A single font dictionary is shared by all practice pages.
    for(const layout of pages) await writePage(file,layout,doc,{font,embedded,latin},photo)
    return new Blob([await file.save()],{type:'application/pdf'})
  }
  async function writePage(file,{pw,ph,blocks,lines,pictures},doc,{font,embedded,latin},photo) {
    const page=file.addPage([photo?pw*2:pw,ph])
    if(photo) {
      const image=await file.embedJpg(await (await photo).arrayBuffer())
      const scale=Math.min(pw/image.width,ph/image.height)
      const width=image.width*scale,height=image.height*scale
      page.drawImage(image,{x:pw+(pw-width)/2,y:(ph-height)/2,width,height})
      page.drawLine({start:{x:pw,y:0},end:{x:pw,y:ph},color:PDFLib.grayscale(.85),thickness:.7})
    }
    for(const b of blocks) {
      if(b.badge) page.drawRectangle({x:b.x,y:ph-b.y-b.size*.61,width:b.available,height:b.size*1.22,
        color:PDFLib.grayscale(b.badge.dark ? .33 : .93),borderColor:PDFLib.grayscale(.4),borderWidth:.45})
    }
    let currentFont=font
    page.setFont(font)
    for(const {clip,tone,x,y,w,h,bitmap} of pictures) {
      const crop=bitmap||pictureCanvas(doc,clip,2200,tone)
      const png=await new Promise(resolve=>crop.toBlob(resolve,'image/png'))
      const image=await file.embedPng(await png.arrayBuffer())
      page.drawImage(image,{x,y:ph-y-h,width:w,height:h})
    }
    for(const [x,y,u,v,thickness=.7] of lines) page.drawLine({start:{x,y:ph-y},end:{x:u,y:ph-v},thickness})
    for(const b of blocks) {
      const text=displayed(b).replace(/[\r\n\t]/g,' ')
      // Keep Latin unit numbers copyable while using CJK glyphs for brackets.
      const heading=latin && !embedded[b.face] && text.match(/^([【［\[（(]?)(Unit\s*\d+)([】］\]）)]?)$/i)
      const candidate=embedded[b.face]
      // The bundled CJK font substitutes wide, non-copyable digit glyphs
      // in Latin runs (e.g. 520m). Shape those numbers separately. A
      // missing glyph also falls back locally, never for the whole line.
      function textRuns(value) {
        const runs=[]
        const mixed=/[a-zA-Z]/.test(value) && /[0-9]/.test(value)
        let numeric
        for(const c of value) {
          const f=candidate?.chars.has(c.codePointAt(0))?candidate.face:font
          const digit=mixed && /[0-9]/.test(c)
          if(f===runs.at(-1)?.[1] && digit===numeric) runs.at(-1)[0]+=c
          else runs.push([c,f])
          numeric=digit
        }
        return runs
      }
      const runs=heading?[[heading[1],font],[heading[2],latin],[heading[3],font]]:textRuns(text)
      const measure=parts=>parts.reduce((sum,[s,f])=>sum+(s?f.widthOfTextAtSize(s,b.size):0),0)
      const width=measure(runs)
      const x=b.x+Math.max(0,b.available-width)*(b.center ? .5 : b.right?1:0)
      if(b.ring) page.drawCircle({x:x+Math.min(width,b.available)/2,y:ph-b.y,size:b.size*.8,
        borderColor:PDFLib.grayscale(0),borderWidth:.65})
      page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(Math.min(1,b.available/(width||1)),0,0,1,x,0))
      if(!heading) examEmphasis.draw(b,s=>measure(textRuns(displayed(b,s.length))),(x,y,r)=>{
        page.drawCircle({x,y:ph-y,size:r})
      })
      if(b.bold) page.pushOperators(PDFLib.setLineWidth(b.size*.035),PDFLib.setTextRenderingMode(2))
      let offset=0
      for(const [part,face] of runs) {
        if(!part) continue
        if(currentFont!==face) {page.setFont(face);currentFont=face}
        page.drawText(part,{color:PDFLib.grayscale(b.badge?.dark?1:0),size:b.size,x:offset,y:ph-b.y-b.size*.36})
        offset+=face.widthOfTextAtSize(part,b.size)
      }
      page.pushOperators(PDFLib.popGraphicsState())
    }
  }
  return {recognize,preview,sharePage,pdf,fonts,prepare,numberPlan,displayed}
})()
