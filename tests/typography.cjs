const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage()
    await p.goto(process.argv[2]||'http://127.0.0.1:8327/exam.html')
    const result=await p.evaluate(async()=>{
      const {env,InferenceSession,Tensor}=await import('./native/ort.wasm.min.mjs')
      env.wasm.numThreads=1
      env.wasm.wasmPaths=new URL('native/',document.baseURI).href
      const session=await InferenceSession.create('./native/print-style-v1.onnx',{executionProviders:['wasm']})
      const w=640,h=540,rows=[]
      const canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const c=canvas.getContext('2d')
      c.fillStyle='white';c.fillRect(0,0,w,h)
      for(const [index,name] of ['print','serif','kai'].entries()) {
        const font=await new FontFace('Test'+name,'url(native/'+name+'.ttf)').load()
        document.fonts.add(font)
        const text='清晨窗外阳光明媚树叶随风摇动',y=index*55+45
        const item={text,x:230,y,w:420,h:38,positions:Array.from(text,(_,j)=>35+30*j)}
        examTypography.remember(item)
        c.font='30px Test'+name
        c.fillStyle='black'
        c.fillText(text,20,y+11)
        rows.push({keep:true,items:[item],type:'题干',ink:{}})
      }
      for(const [j,label] of ['lǜ','mā','huǒ','xué','dòng'].entries()) {
        c.font='21px Testprint'
        const width=c.measureText(label).width+4,x=35+j*100
        c.fillText(label,x,230)
        const text=label.normalize('NFD').replace(/[^a-z]/g,'')
        rows.push({keep:true,items:[{x:x+width/2-2,y:222,w:width,h:28,text,phonetic:{text}}]})
      }
      for(const [i,x] of [27,123].entries()) {
        const y=320+70*i,text='试读材料春天来了'
        c.font='22px Testprint'
        c.fillStyle='#444';c.fillRect(x,y-14,92,28)
        c.fillStyle='white';c.fillText(text.slice(0,4),x+2,y+8)
        c.fillStyle='black';c.fillText(text.slice(4),x+96,y+8)
        const item={text,x:x+94,y,w:188,h:38,positions:Array.from(text,(_,j)=>x+13+23*j)}
        examTypography.remember(item)
        rows.push({items:[item],keep:true,type:'题干',ink:{}})
      }
      await examTypography.refine({w,h,rows},canvas,async(data,dims)=>
        (await session.run({input:new Tensor('float32',data,dims)})).output.data)
      return rows.map(r=>[r.ink?.face,r.items[0].text,r.items[0].badges])
    })
    const checks=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const item={text:'画“√”或✓，计算√9',x:200,y:100,w:350,h:30}
      const preview=document.createElement('canvas')
      nativeExam.preview({w:500,h:700,rows:[{items:[item],type:'题干',keep:true,y:100}]},preview)
      return [preview.regions.length,preview.symbols.map(s=>s.index).sort((a,b)=>a-b)]
    })
    assert.deepEqual(checks,[3,[2,5,9]])
    assert.deepEqual(result.slice(0,3).map(r=>r[0]),['sans','serif','kai'])
    assert.ok(result.slice(0,3).every(r=>!r[2]))
    assert.deepEqual(result.slice(3,8).map(r=>r[1]),['lǜ','mā','huǒ','xué','dòng'])
    for(const r of result.slice(8)) assert.deepEqual(r[2]?.[0],{start:0,end:4,dark:true})
    console.log('Three typefaces, five toned syllables, shifted reversed labels, editable ticks and math radical passed')
  } finally {await browser.close()}
})()
