// Serve the repository root. Exercise the packaged JS and real ONNX models
// with a WeChat transport shim. This does not test native iOS/Android APIs.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const root='wechat-probe/miniprogram/'
async function run() {
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
try {
 const p=await browser.newPage()
 p.on('console',m=>console.log(m.text().slice(0,180)))
 await p.goto('http://127.0.0.1:8751/docs/exam.html')
 const result=await p.evaluate(async()=>{
  const root='/wechat-probe/miniprogram/'
  const modules={},files={},storage={}
  function load(file) {
    if(!file.endsWith('.js')) file+='.js'
    if(modules[file])return modules[file].exports
    const mod=modules[file]={exports:{}}
    const xhr=new XMLHttpRequest()
    xhr.open('GET',file,false);xhr.send()
    if(xhr.status!==200) throw Error(file)
    new Function('require','module','exports',xhr.responseText+'\n//# sourceURL='+file)(
      id=>load(new URL(id,location.origin+file).pathname),mod,mod.exports)
    return mod.exports
  }
  const buffer=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer
  for(const m of [...load(root+'fixtures').models,...Object.values(load(root+'generated/fonts'))]) {
    const bytes=await (await fetch('/docs/native/'+m.file)).arrayBuffer()
    files['/data/jzx-probe/'+m.file]=bytes
  }
  const fs={
    accessSync(p){if(!(p in files))throw Error('missing')},mkdirSync(){},
    async getFileInfo({filePath,success}){
      const hash=await crypto.subtle.digest('SHA-1',files[filePath])
      success({digest:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')})
    },
    readFileSync:key=>files[key],writeFileSync:(key,v)=>files[key]=v,
    copyFileSync:(from,to)=>files[to]=files[from],unlinkSync:key=>delete files[key],
    renameSync:(a,b)=>{files[b]=files[a];delete files[a]}
  }
  window.wx={
    env:{USER_DATA_PATH:'/data'},getFileSystemManager:()=>fs,
    getStorageSync:k=>structuredClone(storage[k]),setStorageSync:(k,v)=>storage[k]=structuredClone(v),
    createOffscreenCanvas(){const c=document.createElement('canvas');c.createImage=()=>{
      const img=new Image()
      const src=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
      Object.defineProperty(img,'src',{set(v){src.set.call(img,files[v]||v)}})
      return img
    };return c},
    canvasToTempFilePath({canvas,success}){files.pic=buffer(canvas.toDataURL().split(',')[1]);success({tempFilePath:'pic'})},
    createInferenceSession(opts){
      const worker=new Worker('/docs/exam-infer.mjs',{type:'module'})
      const model=load(root+'fixtures').models.find(m=>opts.model.endsWith(m.file))
      let error,ready,done
      worker.onmessage=({data})=>{
        if(data.error)error(Error(data.error))
        else if(data.ready)ready()
        else done({[model.output]:{shape:data.dims,type:'float32',data:data.data.buffer}})
      }
      worker.postMessage({model:files[opts.model]})
      return {onError:f=>error=f,onLoad:f=>ready=f,destroy:()=>worker.terminate(),
        run(input){return new Promise(resolve=>{
          done=resolve
          const t=input[model.input]
          worker.postMessage({data:new Float32Array(t.data),dims:t.shape})
        })}
      }
    }
  }
  const lib=load(root+'generated/core'),bridge=load(root+'bridge')
  const c=document.createElement('canvas')
  c.width=960;c.height=1320
  const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,960,1320)
  ctx.fillStyle='black';ctx.font='bold 39px sans-serif'
  ctx.fillText('数学练习',396,110)
  ctx.font='28px sans-serif'
  ctx.fillText('1. 小明有12本书，送给同学3本，还剩几本？',86,240)
  ctx.fillText('2. 学校买来36个苹果，平均分给6位同学。',86,610)
  ctx.fillText('每位同学可以分到几个苹果？',114,665)
  ctx.fillText('3. 请计算下面各题。',86,960)
  ctx.fillText('18 + 25 =',116,1050)
  ctx.fillText('24 ÷ 6 =',520,1050)
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  let page
  window.Page=o=>{page=o;o.setData=(patch,cb)=>{Object.assign(o.data,structuredClone(patch));if(cb)cb()}}
  load(root+'pages/paper/index')
  wx.pageScrollTo=()=>{}
  wx.showToast=()=>{}
  wx.showModal=({title,content,success})=>{if(!success) throw Error(title+' '+content);success({confirm:true})}
  wx.openDocument=({filePath,success})=>{check(files[filePath],'missing document');success({})}
  wx.shareFileMessage=({filePath,success})=>{check(files[filePath],'missing share');success({})}
  const event=(data={},value)=>({currentTarget:{dataset:data},detail:{value}})
  page.canvas=document.createElement('canvas')
  page.encoder=document.createElement('canvas')
  wx.createSelectorQuery=()=>({in(){return this},select(){return this},node(){return this},exec(fn){fn([{node:page.canvas},{node:page.encoder}])}})

  page.onLoad();page.onReady()
  const image=c.toDataURL()
  files[image]=image
  const run=page.task.bind(page)
  let job
  page.task=(tip,fn)=>job=run(tip,fn)
  await page.scan(image)
  const doc=page.sheet.doc
  check(doc.rows.length>3,'OCR')
  console.log(JSON.stringify(doc.rows.map(r=>r.items.map(i=>i.text))))
  const count=lib.questions(doc).length
  const second=doc.rows.findIndex(r=>r.items[0].text.includes('36'))
  const first=doc.rows.findIndex(r=>r.items[0].text.includes('12'))
  page.select(second)
  const original=doc.rows[second].items[0].text
  const wrong=original.replace(/.果/,'萃果')
  doc.rows[second].items[0].text=wrong
  page.view(event({id:'regions'}));page.toggle();page.undo()
  check(doc.rows[second].keep,'restore hidden row')
  page.view(event({id:'print'}))
  page.data.model='test';page.secret='ephemeral'
  wx.request=({data,success})=>{
    const entries=JSON.parse(data.messages[1].content)
    const edits=entries.filter(e=>e.text===wrong||e.text.includes('12')).map(e=>({
      id:e.id,before:e.text,after:e.text===wrong?wrong.replace('萃','苹'):e.text.replace('12','99')
    }))
    success({statusCode:200,data:{choices:[{message:{content:JSON.stringify(edits)}}]}})
  }
  page.correct();await job
  check(doc.rows[second].items[0].aiBefore===wrong && doc.rows[first].items[0].text.includes('12'),'correction guards')
  page.restore(event({i:0,prop:'aiBefore'}))
  check(doc.rows[second].items[0].text===wrong,'undo correction')
  page.text(event({i:0},wrong.replace('萃','苹')))
  page.style(event({key:'indent'},1))
  // A cropped illustration must survive both independent file exporters.
  page.view(event({id:'photo'}));page.frame()
  page.markCorner(500,123);page.markCorner(335,63)
  check(page.data.row.clip.w===165 && page.data.mode==='print','manual crop')
  page.style(event({key:'pictureTone'},0))
  check(lib.nativeExam.typeset(doc).pictures.some(p=>p.tone?.strength===0),'original tones')
  await lib.examDocx(doc)
  await lib.nativeExam.pdf(doc)
  check(files.pic,'no embedded picture')
  page.undo();page.undo()
  check(!doc.rows.some(r=>r.clip),'undo manual crop')
  const mock={grids:[{}],items:[{text:'第2周画（35）米（？）'}]}
  page.blank.call({change:fn=>fn(mock)},event({i:0}))
  check(mock.items[0].text==='第2周画（　　）米（　　）','preserve printed units and numbers')
  page.tab(event({id:'choose'}))
  page.checks(event({},['0']));page.add()
  page.home()
  page.open(event({i:0}));await job
  check(page.sheet.doc.rows[second].indent===1,'history')
  const originalId=page.sheet.id,shelf=load(root+'shelf')
  page.rescan(event());await job
  check(page.sheet.id!==originalId && shelf.read(originalId).rows[second].indent===1,'rescan preserves history')
  page.home()
  const oldIndex=page.data.history.findIndex(r=>r.id===originalId)
  const scan=page.scan
  let args
  page.scan=(...input)=>{args=input}
  page.rescan(event({i:oldIndex}));await job
  check(args[0]===page.data.history[oldIndex].path,'rescan selected historical photo')
  page.scan=scan
  const other=shelf.add(image,shelf.read(originalId),0)
  page.edit(other,await bridge.loadImage(image))
  page.tab(event({id:'choose'}));page.checks(event({},['1']));page.add()
  page.book()
  check(page.entries.length===2 && page.entries[0].id!==page.entries[1].id,'cross-paper selection')
  page.editQuestion(event({i:0}));await job
  page.style(event({key:'size'},14))
  page.style(event({key:'space'},48))
  check(page.sheet.doc.layout.groups[0].space===48,'copy spacing')
  page.undo()
  check(page.sheet.doc.layout.groups[0].space!==48,'copy spacing undo')
  page.book()
  page.spacing(event({i:1,key:'pageBreak'},true))
  page.preview();await job
  check(page.data.pages===2,'pagination')
  check(page.output.practicePages[1].blocks.map(b=>b.text).join('').includes('苹果'),'correction lost')
  page.pageMove(event({i:1}))
  for(const type of ['pdf','docx']){
    page.exportFile(event({type}));await job
    page.send();await job
  }
  check(!JSON.stringify(storage).includes('ephemeral'),'key persisted')
  const binary=async blob=>{
    const a=new Uint8Array(await blob.arrayBuffer())
    let s=''
    for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384))
    return btoa(s)
  }
  const word=await binary(new Blob([files['/data/错题集.docx']]))
  const pdf=await binary(new Blob([files['/data/错题集.pdf']]))
  return {word,pdf,count}
 })
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'jzx-native-'))
 console.log(out,result.count)
 assert.ok(result.count>=2)
 for(const [name,key] of [['book.pdf','pdf'],['book.docx','word']]){
  const data=Buffer.from(result[key],'base64')
  assert.ok(data.length>1500)
  assert.equal(data.subarray(0,2).toString(),key==='pdf'?'%P':'PK')
  fs.writeFileSync(path.join(out,name),data)
 }
} finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
