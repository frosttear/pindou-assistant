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
  for(const m of [...load(root+'fixtures').models,load(root+'generated/handwriting'),...Object.values(load(root+'generated/fonts'))]) {
    const parts=await Promise.all((m.parts||[m.file]).map(async file=>(await fetch('/docs/native/'+file)).arrayBuffer()))
    files['/data/jzx-probe/'+m.file]=await new Blob(parts).arrayBuffer()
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
  const detectorShapes=[]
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
      const model=[...load(root+'fixtures').models,load(root+'generated/handwriting')].find(m=>opts.model.endsWith(m.file))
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
          if(model.id==='det')detectorShapes.push(t.shape.slice(-2))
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
  check(page.sheet.doc.cleanMask && page.data.hasClean,'missing handwriting pass')
  page.view(event({id:'clean'}));page.view(event({id:'print'}))
  page.autoClean(event({},false))
  const doc=page.sheet.doc
  check(doc.rows.length>3,'OCR')
  {
    const before=JSON.stringify(doc)
    let summary
    wx.setClipboardData=({data,success})=>{summary=data;success({})}
    page.view(event({id:'regions'}))
    page.checkTables();await job
    console.log(summary)
    check(summary.includes('自检 2×3合 · 斜率正常') && summary.includes('v67 同画布 无'),'table control')
    check(!summary.includes('数学') && !summary.includes('小明') && JSON.stringify(doc)===before,'private read-only replay')
    page.view(event({id:'print'}))
  }
  check(detectorShapes.length>=3 && detectorShapes[0][0]>640 &&
    detectorShapes[0][1]<detectorShapes[1][1] && detectorShapes[1][0]===640,'overview then detail strips')
  const {inherit}=load(root+'rescan')
  const stale={w:600,h:900,rows:[{type:'题干',keep:true,y:230,items:[{x:250,y:230,w:280,h:22,text:'过时的分区'}]}]}
  const recovered={w:600,h:900,rows:[{type:'表格',keep:true,y:230,grids:[{xs:[110,250,390],ys:[230,260,290]}],
    items:[{x:185,y:245,w:134,h:24,text:'数量'}]}]}
  inherit(stale,recovered)
  check(recovered.rows.length===1 && recovered.rows[0].grids,'discard stale OCR over recovered grid')
  console.log(JSON.stringify(doc.rows.map(r=>r.items.map(i=>i.text))))
  const grid={type:'表格',keep:true,left:100,width:300,y:1150,depth:2,
    grids:[{xs:[100,250,400],ys:[1150,1190,1230],top:1150,offset:0,count:4,cuts:[[false,true]]}],
    items:['长度','第一周','（36）米',''].map((text,i)=>({text,x:175+i%2*150,y:1170+40*Math.floor(i/2),w:146,h:36}))}
  page.change(()=>doc.rows.push(grid))
  const gridIndex=doc.rows.length-1
  page.select(gridIndex)
  check(page.targets.filter(t=>t.i===gridIndex && t.cell!=null).length===4,'empty and filled cell targets')
  page.editCell(event({i:2}))
  check(!page.data.cellEdit.sides[0].visible,'merged edge hidden')
  page.cellClear(event({blank:1}));page.cellBorder(event({i:0}));page.applyCell()
  check(doc.rows.at(-1).items[2].text==='（　　）米' &&
    page.targets.find(t=>t.cell===0).sides[2].visible,'edit shared edge and blank')
  page.openCell(0);page.cellClear(event());page.applyCell()
  page.openCell(0);page.cellClear(event());page.applyCell()
  check(doc.rows.at(-1).items[0].text==='长度','restore cell')
  page.undo();page.undo();page.undo();page.undo()
  check(!doc.rows.some(r=>r.grids),'undo grid')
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
  page.rescan(event())
  check(page.data.keepScan && page.data.scanDialog,'keep corrections by default')
  page.confirmScan();await job
  check(page.sheet.id===originalId && shelf.list().length===1 && page.data.canRollback,'update one record')
  check(page.sheet.doc.rows[second].indent===1 && page.sheet.doc.rows[second].items[0].text.includes('苹果'),'inherit text and indent')
  page.select(second);page.style(event({key:'indent'},4))
  page.rollback();await job
  check(!page.data.canRollback && shelf.read(originalId).rows[second].indent===1,'rollback restores previous layout')
  page.home()
  const oldIndex=page.data.history.findIndex(r=>r.id===originalId)
  const scan=page.scan
  let args
  page.scan=(...input)=>{args=input}
  page.rescan(event({i:oldIndex}));page.keepScan(event({},false));page.confirmScan();await job
  check(args[0]===page.data.history[oldIndex].path && args[4]===false,'rescan selected historical photo')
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
  if(key==='pdf')assert.ok(data.length>1000000,'CJK fonts must be fully embedded like the web PDF')
  assert.equal(data.subarray(0,2).toString(),key==='pdf'?'%P':'PK')
  fs.writeFileSync(path.join(out,name),data)
 }
} finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
