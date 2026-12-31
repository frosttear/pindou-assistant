// Run against a local server serving docs/, e.g. python3 -m http.server 8655 -d docs
const {chromium}=require('playwright')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const {inputFor,summarize,compare}=require('../wechat-probe/miniprogram/samples')
const root='wechat-probe/miniprogram/'
const cases=[
  ['number','题号与选项','question-number-v1.onnx','input','output',[
    [[1,1,28,42],'3.'],[[3,1,28,42],'A.']]],
  ['style','字体与拼音','print-style-v1.onnx','input','output',[
    [[1,1,20,48],'dá'],[[4,1,20,48],'拼音']]],
  ['rec','文字识别','ch_PP-OCRv4_rec_infer.onnx','x','softmax_11.tmp_0',[
    [[1,3,48,160],'数学练习'],[[1,3,48,483],'小明有12本书，送给同学3本。']]],
  ['det','文字定位','ch_PP-OCRv4_det_infer.onnx','x','sigmoid_0.tmp_0',[
    [[1,3,192,320],'数学练习  12 + 3'],[[1,3,640,960],'下面各题怎样计算？']]]
]
const update=process.argv.includes('--update')
const url=process.env.EXAM_URL || 'http://127.0.0.1:8655/exam.html'
async function main() {
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const p=await browser.newPage()
    await p.goto(url)
    await p.evaluate(async()=>{
      const font=await new FontFace('sample','url(native/print.ttf)').load()
      document.fonts.add(font)
      const worker=new Worker('exam-infer.mjs',{type:'module'})
      window.callWorker=msg=>new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data)
        worker.onerror=err=>reject(new Error(err.message))
        worker.postMessage(msg)
      })
    })
    const dict=['',...fs.readFileSync('docs/native/ppocr_keys_v1.txt','utf8').trimEnd().split(/\r?\n/),' ']
    const models=[]
    const outputs=new Map()
    const dataPath=root+'fixtures.js'
    const saved=update?null:require('../'+dataPath)
    for(const [id,title,file,input,output,tests] of cases) {
      const bytes=fs.readFileSync('docs/native/'+file)
      const sha1=crypto.createHash('sha1').update(bytes).digest('hex')
      const m={id,title,file,input,output,size:bytes.length,sha1,samples:[]}
      await p.evaluate(async file=>{
        const model=await (await fetch('native/'+file)).arrayBuffer()
        await callWorker({model})
      },file)
      for(const [shape,line] of tests) {
        const sample={shape,line}
        if(id==='det') sample.tileWidth=320
        sample.pixels=update?await p.evaluate(async({id,line,shape})=>{
          const canvas=document.createElement('canvas')
          const w=canvas.width=id==='det'?320:shape[3],h=canvas.height=id==='det'?48:shape[2]
          const c=canvas.getContext('2d')
          c.fillStyle='#fff';c.fillRect(0,0,w,h)
          c.font=(id==='number'?21:id==='style'?17:id==='det'?28:33)+'px sample'
          c.fillStyle='#111';c.textBaseline='middle';c.textAlign='center'
          c.fillText(line,id==='number'?29:w/2,h*.47,w-14)
          if(id==='style') {
            // Match the web classifier's 44 x 18 ink crop with a white margin.
            const ink=c.getImageData(0,0,w,h).data
            let l=w,r=0,t=h,b=0
            for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(ink[(y*w+x)*4]<200) {
              l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b)
            }
            const copy=await createImageBitmap(canvas)
            c.fillStyle='white';c.fillRect(0,0,w,h)
            c.drawImage(copy,l,t,r-l+1,b-t+1,2,1,44,18)
            copy.close()
          }
          const a=c.getImageData(0,0,w,h).data
          let s=''
          for(let i=0;i<a.length;i+=4) s+=String.fromCharCode(a[i])
          return btoa(s)
        },{id,line,shape}):saved.models[models.length].samples[m.samples.length].pixels
        const data=inputFor(sample,s=>Buffer.from(s,'base64'))
        assert.ok(data.every(Number.isFinite))
        const result=await p.evaluate(async({b64,shape})=>{
          const data=new Float32Array(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer)
          const out=await callWorker({data,dims:shape})
          const a=new Uint8Array(out.data.buffer)
          let s=''
          for(let i=0;i<a.length;i+=32768) s+=String.fromCharCode(...a.subarray(i,i+32768))
          return {data:btoa(s),shape:out.dims}
        },{b64:Buffer.from(data.buffer).toString('base64'),shape})
        const b=Buffer.from(result.data,'base64')
        const tensor={shape:result.shape,type:'float32',data:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}
        sample.output=tensor.shape
        outputs.set(id+shape.join(),{tensor,data})
        sample.web=summarize(id,tensor.shape,new Float32Array(tensor.data),dict)
        console.log(id,shape.join('x'),sample.web.label)
        if(id==='det') assert.ok(sample.web.cells.some(Boolean))
        if(id==='rec') assert.equal(sample.web.label,line)
        assert.ok(compare(id,sample,tensor,dict).match)
        m.samples.push(sample)
      }
      models.push(m)
    }
    if(update) fs.writeFileSync(dataPath,'// Generated with tests/wechat-probe.cjs --update\nmodule.exports='+JSON.stringify({models,dict})+'\n')
    else {
      assert.deepEqual({models,dict},saved)
      await require("./wechat-adapter.cjs")(outputs)
    }
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
