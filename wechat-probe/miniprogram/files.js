const {models}=require('./fixtures')
const zipDigest=require('./bundle')
const base='https://frosttear.github.io/pindou-assistant/native/'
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
function clear() {
  const names=models.map(m=>m.file).concat(['LICENSE-paddle.txt','LICENSE-gutenye.txt'])
  for(const name of names) {
    try {fs.unlinkSync(folder+'/'+name)} catch (_) {}
  }
}
async function importZip() {
  const res=await new Promise((success,fail)=>wx.chooseMessageFile({
    count:1,type:'file',extension:['zip'],success,fail
  }))
  const zipFilePath=res.tempFiles[0].path
  if(!await valid(zipFilePath,zipDigest)) throw Error('文件与此版本不符，请选配套的 jzx-models.zip')
  ensureFolder()
  clear()
  await fileCall('unzip',{zipFilePath,targetPath:folder})
  for(const m of models) if(!await cached(m)) throw Error(m.title+'解压校验失败')
}
async function prepare(m,progress) {
  ensureFolder()
  if(await cached(m)) return '缓存'
  const res=await new Promise((success,fail)=>{
    const task=wx.downloadFile({url:base+m.file,timeout:90000,success,fail})
    let last=-1
    task.onProgressUpdate(({progress:n})=>{
      if(n!==last) {last=n;progress('下载 '+n+'%')}
    })
  })
  if(res.statusCode!==200) throw Error('下载 HTTP '+res.statusCode)
  if(!await valid(res.tempFilePath,m.sha1)) throw Error('模型文件校验失败')
  try {fs.unlinkSync(pathFor(m))} catch (_) {}
  await fileCall('copyFile',{srcPath:res.tempFilePath,destPath:pathFor(m)})
  return '下载'
}
module.exports={message,prepare,importZip,clear,pathFor,cached}
