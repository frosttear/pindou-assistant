const {dict}=require('./fixtures')
const {inputFor,compare}=require('./samples')
const {message,prepare,pathFor}=require('./files')

// Retry a failed shape change in a fresh session. This is reported separately.
async function probe(m,progress) {
  const result={model:m.file,source:'',loads:[],runs:[],status:'failed'}
  let session,raise,stage='文件'
  const started=Date.now()
  function release() {
    if(session) {
      try {session.destroy()} catch (_) {}
      session=null
    }
  }
  async function timed(work) {
    let timer
    try {
      return await new Promise((resolve,reject)=>{
        raise=reject
        timer=setTimeout(()=>reject(Error('等待超过 45 秒')),45000)
        work(resolve,reject)
      })
    } finally {clearTimeout(timer);raise=null}
  }
  async function load(shape) {
    stage='加载'
    progress('加载模型')
    const start=Date.now()
    await timed(resolve=>{
      const current=wx.createInferenceSession({
        model:pathFor(m),typicalShape:{[m.input]:shape.slice()},
        precisionLevel:4,allowNPU:false,allowQuantize:false
      })
      session=current
      current.onError(e=>{if(session===current && raise) raise(e)})
      current.onLoad(()=>resolve())
    })
    result.loads.push(Date.now()-start)
  }
  async function run(sample,mode) {
    const shape=sample.shape
    const entry={mode,shape,sample:sample.line}
    result.runs.push(entry)
    try {
      stage='推理'
      progress(mode+' · '+shape.join('×'))
      const data=inputFor(sample,s=>wx.base64ToArrayBuffer(s))
      const start=Date.now()
      const out=await timed((resolve,reject)=>{
        session.run({[m.input]:{type:'float32',data:data.buffer,shape:shape.slice()}}).then(resolve,reject)
      })
      entry.ms=Date.now()-start
      stage='输出'
      const tensor=out[m.output]
      if(!tensor) throw Error('缺少 '+m.output+'，返回 '+Object.keys(out).join(','))
      entry.output=tensor.shape
      Object.assign(entry,compare(m.id,sample,tensor,dict))
    } catch (e) {
      entry.error=stage+' · '+message(e)
      throw e
    }
  }
  try {
    result.source=await prepare(m,progress)
    result.fileMs=Date.now()-started
    await load(m.samples[0].shape)
    await run(m.samples[0],'首次')
    try {
      await run(m.samples[1],'变尺寸')
    } catch (_) {
      release()
      await load(m.samples[1].shape)
      await run(m.samples[1],'单独重载')
    }
    result.status=result.runs.some(r=>r.match===false)?'different':
      result.runs.length===3?'fixed':'passed'
  } catch (e) {
    result.error=stage+' · '+message(e)
    result.fileError=stage==='文件'
  } finally {
    release()
    result.totalMs=Date.now()-started
  }
  return result
}
module.exports={probe}
