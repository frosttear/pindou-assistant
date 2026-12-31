// Store scans separately so opening history does not deserialize every page.
const fs=wx.getFileSystemManager()
const root=wx.env.USER_DATA_PATH+'/papers'
const key='papernovo-history'
const list=()=>wx.getStorageSync(key)||[]
const name=id=>root+'/'+id+'.json'
function directory() {
  try {fs.accessSync(root)} catch (_) {fs.mkdirSync(root,true)}
}
function write(id,value) {
  directory()
  const file=name(id)
  fs.writeFileSync(file+'.new',JSON.stringify(value),'utf8')
  fs.renameSync(file+'.new',file)
}
function read(id) {return JSON.parse(fs.readFileSync(name(id),'utf8'))}
function remove(path) {try{fs.unlinkSync(path)}catch(_){}}
function save(sheet) {
  const {id,doc,turn,path}=sheet
  const title=(doc.rows.find(r=>r.keep && r.type==='标题')?.items.map(i=>i.text).join('')||'未命名试卷').slice(0,42)
  const row={id,title,path,turn,digest:sheet.digest,date:new Date().toLocaleDateString()}
  write(id,doc)
  wx.setStorageSync(key,[row,...list().filter(r=>r.id!==id)])
  return row
}
function digest(filePath) {
  return new Promise(resolve=>fs.getFileInfo({filePath,digestAlgorithm:'sha1',
    success:r=>resolve(r.digest),fail:()=>resolve('')}))
}
function add(path,doc,turn,digest='') {
  directory()
  const id=String(Date.now())
  const target=root+'/'+id+'.'+(path.split('.').pop().match(/^(png|webp|jpeg|jpg|heic)$/i)||['jpg'])[0]
  fs.copyFileSync(path,target)
  try {return {...save({id,path:target,doc,turn,digest}),doc}}
  catch(e) {remove(target);remove(name(id));throw e}
}
function drop(row) {
  wx.setStorageSync(key,list().filter(v=>v.id!==row.id))
  remove(row.path);remove(name(row.id))
}
function book() {
  try {fs.accessSync(name('book'))}catch(_){return []}
  return read('book')
}
module.exports={digest,list,add,save,read,drop,book,saveBook:items=>write('book',items)}
