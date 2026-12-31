// Native WeChat transport for the shared exam pipeline. Only a session's
// active model stays resident. No OCR input goes over the network.
const files=require('./files')
const models=[...require('./fixtures').models,require('./generated/handwriting')]
const fonts=require('./generated/fonts')
const fs=wx.getFileSystemManager()
const document={createElement:()=>wx.createOffscreenCanvas({type:'2d',width:1,height:1})}
const structuredClone=value=>JSON.parse(JSON.stringify(value))
class TextEncoder {
  encode(value) {
    const s=unescape(encodeURIComponent(value))
    const out=new Uint8Array(s.length)
    for(let i=0;i<s.length;i++) out[i]=s.charCodeAt(i)
    return out
  }
}
class Blob {
  constructor(parts) {this.parts=parts}
  async arrayBuffer() {
    const bytes=new Uint8Array(this.parts.reduce((s,v)=>s+v.byteLength,0))
    let i=0
    for(const v of this.parts) {bytes.set(new Uint8Array(v),i);i+=v.byteLength}
    return bytes.buffer
  }
}
let encoder
function attach(canvas) {encoder=canvas}
async function pngBytes(c) {
  encoder.width=c.width;encoder.height=c.height
  encoder.getContext('2d').drawImage(c,0,0)
  const {tempFilePath}=await new Promise((success,fail)=>wx.canvasToTempFilePath({
    canvas:encoder,fileType:'png',destWidth:c.width,destHeight:c.height,success,fail
  }))
  encoder.width=encoder.height=1
  return new Blob([fs.readFileSync(tempFilePath)])
}
async function loadImage(path,turn=0) {
  const canvas=document.createElement()
  const img=canvas.createImage()
  await new Promise((resolve,reject)=>{
    img.onload=resolve; img.onerror=()=>reject(Error('照片读取失败，请重新选图'))
    img.src=path
  })
  const ratio=Math.min(1,2400/Math.max(img.width,img.height))
  const w=Math.round(img.width*ratio),h=Math.round(img.height*ratio)
  canvas.width=turn%2?h:w;canvas.height=turn%2?w:h
  const ctx=canvas.getContext('2d')
  ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(turn*Math.PI/2)
  ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore()
  return canvas
}
async function font(id) {
  const asset=fonts[id]
  await files.prepare(asset,()=>{})
  return new Uint8Array(fs.readFileSync(files.pathFor(asset)))
}
function inference(progress,signal) {
  let session,model,fail,first
  function check() {if(signal.aborted) throw Error('已取消识别')}
  function close() {
    const last=session
    session=null
    if(last) {try{last.destroy()}catch(_){}}
  }
  async function wait(work) {
    let timer
    try {
      return await new Promise((resolve,reject)=>{
        fail=reject
        timer=setTimeout(()=>reject(Error(model.title+'超时')),45000)
        work(resolve,reject)
      })
    } finally {clearTimeout(timer);fail=null}
  }
  async function open(file) {
    close();check()
    model=models.find(m=>m.file===file)
    progress('准备'+model.title)
    await files.prepare(model,p=>progress(model.title+' · '+p),signal)
    check()
  }
  async function run({dims,data},retry=true) {
    check()
    const reuse=!!session
    try {
      if(!session) {
        first=dims.join()
        await wait(resolve=>{
          const current=wx.createInferenceSession({model:files.pathFor(model),
            typicalShape:{[model.input]:dims.slice()},precisionLevel:4,allowNPU:false,allowQuantize:false})
          session=current
          current.onError(e=>{if(current===session && fail) fail(e)})
          current.onLoad(()=>resolve())
        })
      }
      check()
      const out=await wait((resolve,reject)=>session.run({[model.input]:{
        data:data.buffer,type:'float32',shape:dims.slice()
      }}).then(resolve,reject))
      check()
      const t=out[model.output]
      if(!t || t.type!=='float32') throw Error('返回类型异常')
      const [n,,h,w]=dims
      const expected={ink:[n,4,h,w],rec:[n,Math.max(Math.floor(w/8),Math.min(t.shape[1],Math.ceil(w/8))),6625],det:[n,1,h,w],style:[n,428],number:[n,43]}[model.id]
      if(t.shape.join()!==expected.join() || t.data.byteLength!==4*expected.reduce((a,b)=>a*b))
        throw Error('返回尺寸异常 '+t.shape.join('×'))
      return {data:new Float32Array(t.data),dims:t.shape}
    } catch(e) {
      close();check()
      if(reuse && retry && first!==dims.join()) return run({dims,data},false)
      throw Error(model.title+' · '+files.message(e))
    }
  }
  return {open,run,close}
}
module.exports={document,loadImage,inference,font,Blob,TextEncoder,structuredClone,attach,pngBytes}
