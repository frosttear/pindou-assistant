const {models}=require('./fixtures')
const ink=require('./generated/handwriting')
const legacyDigest='daa1b57b383feab3025a500c2924d1b60baaec9e'
const zipDigest=require('./bundle')
const base='https://paper-novo.frosttear.fun/native/'
const fs=wx.getFileSystemManager()
const folder=wx.env.USER_DATA_PATH+'/jzx-probe'
const pathFor=m=>folder+'/'+m.file

function message(e) {
  return e && (e.errMsg || e.message) || JSON.stringify(e) || '未知错误'
}
function fileCall(name,options) {
  return new Promise((success,fail)=>fs[name](Object.assign({},options,{success,fail})))
}
function ensureFolder() {
  try {fs.accessSync(folder)} catch (_) {fs.mkdirSync(folder,true)}
}
async function valid(filePath,sha1) {
  const info=await fileCall('getFileInfo',{filePath,digestAlgorithm:'sha1'})
  return info.digest.toLowerCase()===sha1
}
async function cached(m) {
  try {return await valid(pathFor(m),m.sha1)} catch (_) {return false}
}
function clear(legacy=false) {
  const names=models.map(m=>m.file).concat(['LICENSE-paddle.txt','LICENSE-gutenye.txt'])
  if(!legacy)names.push(ink.file,'NOTICE-handwriting.txt','LICENSE-handwriting.txt')
  for(const name of names) {
    try {fs.unlinkSync(folder+'/'+name)} catch (_) {}
  }
}
async function importZip() {
  const res=await new Promise((success,fail)=>wx.chooseMessageFile({
    count:1,type:'file',extension:['zip'],success,fail
  }))
  const zipFilePath=res.tempFiles[0].path
  const legacy=!await valid(zipFilePath,zipDigest)
  if(legacy && !await valid(zipFilePath,legacyDigest)) throw Error('文件与此版本不符，请选配套的 jzx-models.zip')
  ensureFolder()
  clear(legacy)
  await fileCall('unzip',{zipFilePath,targetPath:folder})
  for(const m of legacy?models:[...models,ink]) if(!await cached(m)) throw Error(m.title+'解压校验失败')
  return !legacy
}
async function prepare(m,progress,signal) {
  ensureFolder()
  if(await cached(m)) return '缓存'
  const parts=m.parts||[m.file]
  async function download(url,i) {
    if(signal?.aborted) throw Error('已取消')
    try {
      const res=await new Promise((success,fail)=>{
        const task=wx.downloadFile({url:url+parts[i],timeout:90000,success,fail})
        if(signal) signal.cancelDownload=()=>task.abort?.()
        let last=-1
        task.onProgressUpdate(({progress:n})=>{
          if(n!==last) {last=n;progress('下载 '+Math.floor((100*i+n)/parts.length)+'%')}
        })
      })
      if(res.statusCode!==200) throw Error('下载 HTTP '+res.statusCode)
      return res.tempFilePath
    } finally {if(signal) signal.cancelDownload=null}
  }
  const dest=pathFor(m)
  try {fs.unlinkSync(dest)} catch (_) {}
  try {
    for(let i=0;i<parts.length;i++) {
      let path
      try {path=await download(base,i)}
      catch(e) {
        if(m.id!=='ink'||signal?.aborted)throw e
        path=await download('https://frosttear.github.io/pindou-assistant/native/',i)
      }
      if(signal?.aborted)throw Error('已取消')
      if(!i)await fileCall('copyFile',{srcPath:path,destPath:dest})
      else {
        const {data}=await fileCall('readFile',{filePath:path})
        await fileCall('appendFile',{filePath:dest,data})
      }
    }
    if(!await valid(dest,m.sha1)) throw Error('模型文件校验失败')
  } catch(e) {
    try {fs.unlinkSync(dest)} catch (_) {}
    throw e
  }
  return '下载'
}
module.exports={base,message,prepare,importZip,clear,pathFor,cached}
