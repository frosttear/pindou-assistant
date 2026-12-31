// Exercise the page and its wx adapter with real web outputs. No native engine
// is available in Node. Never count this harness as device compatibility.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const os=require('node:os')
const {execFileSync}=require('node:child_process')

module.exports=async function testAdapter(outputs) {
  const {models}=require('../wechat-probe/miniprogram/fixtures')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jzx-wx-'))
  let page,saved,clipboard,mode='',downloads=0,live=0
  const files={
    accessSync:fs.accessSync,
    mkdirSync:p=>fs.mkdirSync(p,{recursive:true}),
    unlinkSync:fs.unlinkSync,
    getFileInfo({filePath,digestAlgorithm,success,fail}) {
      try {success({digest:crypto.createHash(digestAlgorithm).update(fs.readFileSync(filePath)).digest('hex')})}
      catch(e) {fail(e)}
    },
    copyFile({srcPath,destPath,success}) {fs.copyFileSync(srcPath,destPath);success()},
    readFile({filePath,success}) {success({data:fs.readFileSync(filePath)})},
    appendFile({filePath,data,success}) {fs.appendFileSync(filePath,data);success()},
    unzip({zipFilePath,targetPath,success}) {
      execFileSync('python3',['-m','zipfile','-e',zipFilePath,targetPath])
      success()
    }
  }
  global.Page=o=>{page=o;page.setData=patch=>Object.assign(page.data,patch)}
  global.wx={
    env:{USER_DATA_PATH:dir},
    getFileSystemManager:()=>files,
    getSystemInfoSync:()=>({model:'simulated',platform:'devtools'}),
    setStorageSync:(k,value)=>saved=structuredClone(value),
    getStorageSync:()=>saved,
    setClipboardData:({data})=>clipboard=data,
    base64ToArrayBuffer:str=>Uint8Array.from(Buffer.from(str,'base64')).buffer,
    downloadFile({url,success,fail}) {
      downloads++
      assert.equal(url,'https://paper-novo.frosttear.fun/native/'+path.basename(url))
      if(mode==='offline') fail({errMsg:'offline'})
      else success({statusCode:200,tempFilePath:'docs/native/'+path.basename(url)})
      return {onProgressUpdate:()=>{}}
    },
    chooseMessageFile({success}) {
      success({tempFiles:[{path:mode==='wrong'?'docs/exam.html':dir+'/jzx-models.zip'}]})
    },
    createInferenceSession(opts) {
      const m=models.find(m=>m.file===path.basename(opts.model))
      assert.equal(live++,0)
      assert.equal(opts.precisionLevel,4)
      assert.equal(opts.allowQuantize,false)
      let count=0,error
      return {
        onError:fn=>error=fn,
        onLoad:fn=>queueMicrotask(()=>mode==='loadError'?error(Error('load failed')):fn()),
        destroy:()=>live--,
        async run(inputs) {
          const t=inputs[m.input]
          if(count++===0) assert.deepEqual(t.shape,opts.typicalShape[m.input])
          else if(mode==='fixed') throw Error('fixed shape')
          const {tensor,data}=outputs.get(m.id+t.shape.join())
          assert.deepEqual(new Float32Array(t.data),data)
          if(mode==='invalid') return {}
          if(mode==='different') return {[m.output]:{...tensor,data:new ArrayBuffer(tensor.data.byteLength)}}
          return {[m.output]:tensor}
        }
      }
    }
  }
  try {
    require('../wechat-probe/miniprogram/pages/index/index')
    page.onLoad()
    async function run(id) {
      await page.start({currentTarget:{dataset:{id}}})
      assert.equal(live,0)
      assert.equal(page.data.busy,false)
      return saved.results[0]
    }
    await run()
    assert.equal(page.data.passed,4)
    assert.equal(downloads,4)
    page.copy()
    assert.ok(clipboard.includes('变尺寸'))
    mode='offline'
    await run()
    assert.equal(page.data.passed,4)
    assert.equal(downloads,4)
    page.clearModels()
    assert.ok((await run('rec')).fileError)
    mode='wrong'
    await page.importModels()
    assert.match(page.data.tip,/不符/)
    execFileSync('python3',['tools/package-wechat.py',dir])
    mode='offline'
    await page.importModels()
    assert.match(page.data.tip,/已校验/)
    await run()
    assert.equal(page.data.passed,4)
    assert.equal(downloads,5)
    const ink=require('../wechat-probe/miniprogram/generated/handwriting')
    const assets=require('../wechat-probe/miniprogram/files')
    assert.equal(await assets.prepare(ink,()=>{}),'缓存')
    assets.clear()
    mode=''
    assert.equal(await assets.prepare(ink,()=>{}),'下载')
    assert.equal(downloads,7)
    assert.equal(await assets.prepare(ink,()=>{}),'缓存')
    assert.equal(downloads,7)
    for(const [name,status] of [['loadError','failed'],['fixed','fixed'],['different','different'],['invalid','failed']]) {
      mode=name
      const result=await run('rec')
      assert.equal(result.status,status)
      if(name==='fixed') assert.equal(result.loads.length,2)
    }
    console.log('Mock wx lifecycle, cache, ZIP, errors, differing output and fixed-shape fallback passed')
  } finally {
    fs.rmSync(dir,{recursive:true})
    delete global.wx
    delete global.Page
  }
}
