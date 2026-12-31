// Run with docs/ served locally. Exercise the actual worker, erasure model,
// cache, and failed-download fallback independently of the OCR vocabulary.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage()
    const url=process.argv[2]||'http://127.0.0.1:8314/exam.html'
    await p.goto(url)
    const result=await p.evaluate(async()=>{
      const c=document.createElement('canvas')
      c.width=600;c.height=1064
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,600,1064)
      ctx.fillStyle='red';ctx.fillRect(298,100,6,890)
      ctx.fillStyle='black';ctx.fillRect(10,280,580,1)
      // Classify only red pixels. The test line crosses every tile seam.
      const calls=[]
      const mask=await examHandwriting.segment(c,async({data,dims})=>{
        calls.push(dims)
        const n=data.length/3
        const a=new Float32Array(4*n)
        for(let i=0;i<n;i++) {
          const color=data[i]-data[i+n]>.4?2:data[i]<0?3:0
          a[i+color*n]=10
        }
        return {data:a,dims:[1,4,dims[2],dims[3]]}
      },()=>{},{})
      const before=examHandwriting.unpack(mask)
      examHandwriting.flip(mask)
      const after=examHandwriting.unpack(JSON.parse(JSON.stringify(mask)))
      examHandwriting.flip(mask)
      const cleaned=examHandwriting.paint(c,mask).getContext('2d')
      const pixel=(c,x,y)=>Array.from(c.getImageData(x,y,1,1).data).slice(0,3)
      return {calls:calls.length,flipped:before.every((v,i)=>after[after.length-1-i]===v),
        print:pixel(cleaned,300,280),source:pixel(ctx,298,101),background:pixel(cleaned,298,101)}
    })
    assert.equal(result.calls,6)
    assert.equal(result.flipped,true)
    assert.deepEqual(result.print,[0,0,0])
    assert.deepEqual(result.source,[255,0,0])
    assert.deepEqual(result.background,[255,255,255])
    let requests=0
    await p.route('**/handwriting-v1.onnx.part*',r=>{requests++;return r.continue()})
    const run=(skip=false)=>p.evaluate(async skip=>{
      const canvas=document.createElement('canvas')
      canvas.width=420;canvas.height=680
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,420,680)
      ctx.fillStyle='black';ctx.font='22px Arial'
      ctx.fillText('1. 300 + 25 =',45,180)
      const log=[]
      const signal=new AbortController().signal
      const ink=new AbortController()
      const scan=await nativeExam.recognize(canvas,m=>{
        log.push(m)
        if(skip && m.startsWith('请求手写'))ink.abort()
      },signal,null,true,ink.signal)
      const doc=scan.words||scan.layout
      return {erase:log.findIndex(s=>s.startsWith('擦除手写')),ocr:log.findIndex(s=>s.startsWith('整页分析')),
        cached:log.some(s=>/缓存读取手写/.test(s)),clean:!!doc.cleanMask,failed:!!doc.cleanFailed,
        text:doc.rows.flatMap(r=>r.items.map(i=>i.text)).join('')}
    },skip)
    const first=await run()
    assert.ok(first.clean && first.erase>=0 && first.ocr>first.erase)
    assert.match(first.text,/300/)
    const second=await run()
    assert.equal(second.cached,true)
    assert.equal(requests,2)
    await p.evaluate(()=>caches.delete('pindou-exam-ocr-v1'))
    const skipped=await run(true)
    assert.ok(!skipped.failed && !skipped.clean && skipped.ocr>=0)
    assert.match(skipped.text,/300/)
    await p.route('**/handwriting-v1.onnx.part*',r=>r.abort())
    const failed=await run()
    assert.ok(failed.failed && !failed.clean && failed.ocr>=0)
    assert.match(failed.text,/300/)
    console.log('Ink mask, rotation, clean-first OCR, cached model and fallback passed')
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
