const gridCheck=require('../../grid-check')
const bridge=require('../../bridge')
const lib=require('../../generated/core')
const {nativeExam,practiceBook}=lib
const shelf=require('../../shelf')
const {inherit}=require('../../rescan')
const {message}=require('../../files')
const {providers,suggest}=require('../../review')
const bookSettings={space:52,margin:36,direction:'portrait',title:'错题集',showSource:false}
const align=['','left','center','right']
const faces=['','sans','serif','kai']
const filledBlank=/([（(])\s*[0-9０-９?？]+(?:[.．]\d+)?\s*([）)])/
const clone=bridge.structuredClone
const action=(name,params)=>new Promise((success,fail)=>wx[name]({...params,success,fail}))
const ask=async(content,title='请确认')=>(await action('showModal',{title,content})).confirm
const index=e=>Number(e.currentTarget.dataset.i)
const toast=title=>wx.showToast({title,icon:'none'})
const bookInfo=entries=>entries.map(({title,label,space,pageBreak})=>({title,label,space,pageBreak}))
function itemInfo(row,i) {
  return {type:row.type,i,keep:row.keep,text:row.clip?'题目配图':row.items.map(v=>v.text).join(' ')||'空白行',
    ai:row.items.some(v=>v.aiBefore)}
}
Page({
  data:{
    autoClean:true,screen:'home',tip:'',busy:false,ratio:1.414,history:[],book:[],mode:'print',panel:'text',rows:[],selected:0,
    providers:providers.map(p=>p[0]),provider:0,model:'',ai:false,
    aligns:['自动','左对齐','居中','右对齐'],faces:['自动','黑体','宋体','楷体'],
    tabs:[{id:'text',name:'文字校对'},{id:'style',name:'调整排版'},{id:'choose',name:'选入错题集'}],
    views:[{id:'print',name:'电子版'},{id:'photo',name:'原版'},{id:'regions',name:'分区'}]
  },
  noop(){},
  onLoad() {
    this.entries=shelf.book()
    this.secret=''
    this.setData({history:shelf.list(),book:bookInfo(this.entries)})
  },
  onReady() {
    const q=wx.createSelectorQuery().in(this)
    q.select('#preview').node()
    q.select('#encoder').node()
    q.exec(([p,c])=>{this.canvas=p.node;bridge.attach(c.node);if(this.sheet)this.render()})
  },
  onHide(){if(this.dirty)this.save()},
  onUnload(){if(this.signal)this.stop();this.secret=''},
  async task(tip,work) {
    if(this.data.busy)return
    this.setData({busy:true,tip})
    try{await work()}catch(e){
      if(!/cancel|已取消/i.test(message(e)))wx.showModal({title:'操作未完成',content:message(e).slice(0,300),showCancel:false})
    }finally{this.signal=null;this.setData({busy:false,tip:'',scanning:false})}
  },
  stop(){if(this.signal){this.signal.aborted=true;this.signal.cancelDownload?.();this.skipClean();this.setData({tip:'正在停止…'})}},
  diagnostics(){wx.navigateTo({url:'/pages/index/index'})},
  checkTables(){
    this.task('正在本机对照格线',async()=>{
      const content=gridCheck.report(this.image,this.sheet.doc,this.gridStages)
      const copy=await action('showModal',{title:'表格诊断',content,confirmText:'复制结果',cancelText:'关闭'})
      if(copy.confirm)await action('setClipboardData',{data:content})
    })
  },
  choose(e) {
    this.task('选取试卷',async()=>{
      const res=await action('chooseMedia',{count:1,sizeType:['original'],mediaType:['image'],sourceType:[e.currentTarget.dataset.source]})
      const path=res.tempFiles[0].tempFilePath
      const digest=await shelf.digest(path)
      const saved=digest && shelf.list().find(row=>row.digest===digest)
      if(saved && await ask('打开之前校对的版本？取消将新建一份试卷。','发现相同照片')) {
        this.edit({...saved,doc:shelf.read(saved.id)},await bridge.loadImage(saved.path,saved.turn))
        return
      }
      await this.scan(path,undefined,digest)
    })
  },
  skipClean(){
    if(!this.inkSignal)return
    this.inkSignal.aborted=true
    this.inkSignal.cancelDownload?.()
    this.setData({erasing:false})
  },
  async scan(path,turn,digest,current,keep=true) {
    const signal=this.signal={aborted:false}
    this.setData({scanning:true,tip:'读取照片'})
    let input=await bridge.loadImage(path,turn)
    const auto=turn==null
    if(auto) {
      turn=lib.sideways(input)?3:0
      if(turn) input=await bridge.loadImage(path,turn)
    }
    if(signal.aborted)return
    const flip=()=>{
      const copy=bridge.document.createElement()
      copy.width=input.width;copy.height=input.height
      const c=copy.getContext('2d')
      c.translate(copy.width,copy.height);c.rotate(Math.PI);c.drawImage(input,0,0)
      input.getContext('2d').drawImage(copy,0,0)
      turn=(turn+2)%4
    }
    const ink=this.inkSignal={aborted:false}
    this.setData({erasing:this.data.autoClean})
    const done=()=>{this.inkSignal=null;this.setData({erasing:false})}
    const scan=await nativeExam.recognize(input,tip=>this.setData({tip}),signal,auto?flip:null,this.data.autoClean,ink,done)
    this.inkSignal=null
    if(signal.aborted)return
    const doc=scan.words||scan.layout
    if(!doc.rows.length)throw Error('未找到题干，请把整张卷子拍清楚后重试。')
    if(!scan.words)lib.detectPictures(doc,input,scan.ctx)
    else lib.examFormat.measure(doc,scan.ctx.getImageData(0,0,doc.w,doc.h).data)
    lib.examRescan.track(doc)
    const count=rows=>(rows||[]).reduce((total,r)=>total+(r.grids?.length||0),0)
    const stages=[count(scan.grids),count(doc.rows)]
    if(!current)return this.edit(shelf.add(path,doc,turn,digest),input,-1,stages)
    if(!doc.rows.some(row=>row.keep))throw Error('没有识别到可用内容，已保留原卷。')
    const previous={...current.doc}
    delete previous.previousVersion
    const summary=keep?inherit(previous,doc):'已全新识别。'
    doc.previousVersion=previous
    const saved=shelf.save({...current,doc})
    this.edit({...saved,doc},input,-1,stages)
    this.setData({scanSummary:summary})
  },
  rescan(e) {
    const home=this.data.screen==='home'
    const sheet=home?this.data.history[index(e)]:this.sheet
    if(!sheet || (!home && this.data.inBook))return
    if(!home && !this.save())return
    this.pendingSheet=sheet
    this.setData({scanDialog:true,keepScan:true})
  },
  autoClean(e){this.setData({autoClean:e.detail.value})},
  keepScan(e){this.setData({keepScan:e.detail.value})},
  cancelScan(){this.pendingSheet=null;this.setData({scanDialog:false})},
  confirmScan(){
    const sheet=this.pendingSheet
    if(!sheet)return
    this.cancelScan()
    this.task('重新识别',async()=>{
      const current=sheet.doc?sheet:{...sheet,doc:shelf.read(sheet.id)}
      await this.scan(current.path,current.turn,current.digest,current,this.data.keepScan)
    })
  },
  rollback(){
    if(this.data.inBook || !this.sheet?.doc.previousVersion)return
    this.task('回退识别',async()=>{
      if(!await ask('恢复上一次识别前的文字和排版？本次识别后的修改会丢失。'))return
      const doc=this.sheet.doc.previousVersion
      const saved=shelf.save({...this.sheet,doc})
      this.edit({...saved,doc},this.image)
    })
  },
  rotate() {
    this.task('旋转后重新识别',async()=>{
      if(!this.save())return
      if(await ask('将向右旋转 90°，识别为新试卷。原卷和校对记录会保留。'))await this.scan(this.sheet.path,(this.sheet.turn+1)%4)
    })
  },
  open(e) {
    const row=this.data.history[index(e)]
    this.task('打开历史试卷',async()=>{
      const doc=shelf.read(row.id)
      this.edit({...row,doc},await bridge.loadImage(row.path,row.turn))
    })
  },
  async remove(e) {
    const row=this.data.history[index(e)]
    if(this.entries.some(v=>v.id===row.id))return toast('请先移除错题集中的关联题目')
    if(await ask('删除本机的照片和校对记录？',row.title)) {
      shelf.drop(row)
      this.setData({history:shelf.list()})
    }
  },
  edit(sheet,input,bookIndex=-1,stages=null) {
    this.gridStages=stages && [...stages,sheet.doc.rows.flatMap(row=>row.grids||[]).length]
    this.sheet=sheet;this.image=input;this.bookIndex=bookIndex
    this.dirty=false
    this.secret=''
    lib.setSource(input)
    this.undoStack=[]
    this.setData({screen:'edit',framing:false,corner:null,inBook:bookIndex>=0,mode:'print',panel:'text',ai:false,exported:'',
      hasClean:!!sheet.doc.cleanMask,cleanFailed:!!sheet.doc.cleanFailed,
      canRollback:!!sheet.doc.previousVersion,scanSummary:'',rows:sheet.doc.rows.map(itemInfo),selected:0,canUndo:false,title:sheet.title})
    this.select(0)
    this.render()
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  select(i) {
    const row=this.sheet.doc.rows[i]
    if(!row)return
    const changes=row.items.map(item=>{
      if(!item.aiBefore)return []
      const before=Array.from(item.aiBefore)
      return Array.from(item.text).map((ch,k)=>({ch,changed:ch!==before[k]}))
    })
    this.setData({selected:i,row,changes,blanks:row.grids?row.items.map(item=>filledBlank.test(item.text)):[],alignment:Math.max(0,align.indexOf(row.align)),face:Math.max(0,faces.indexOf(row.face)),
      previous:i===0,next:i===this.sheet.doc.rows.length-1})
  },
  moveRow(e){this.select(this.data.selected+index(e))},
  pickRow(e){this.select(Number(e.detail.value))},
  tab(e) {
    const panel=e.currentTarget.dataset.id
    if(panel==='choose') {
      this.questions=lib.questions(this.sheet.doc)
      this.setData({choices:this.questions.map((q,i)=>({i,text:q.items.map(p=>p.text).join(' ').slice(0,110)})),checked:[]})
    }
    this.secret=''
    this.setData({panel,ai:false})
  },
  view(e){this.setData({mode:e.currentTarget.dataset.id,framing:false,corner:null});this.render()},
  frame(){
    this.setData({framing:!this.data.framing,corner:null})
    this.render()
  },
  markCorner(x,y){
    const a=this.data.corner
    if(!a){
      this.setData({corner:{x,y}})
      this.render()
      return
    }
    const doc=this.sheet.doc
    const clip=lib.pictureBox(doc,Math.min(a.x,x),Math.min(a.y,y),Math.max(a.x,x),Math.max(a.y,y))
    if(clip.w<12 || clip.h<12)return toast('范围太小，请点另一个对角')
    const row=lib.pictureRow(clip)
    this.setData({mode:'print',panel:'text',framing:false,corner:null,ai:false})
    this.change(()=>{
      const pos=doc.rows.findIndex(r=>r.y>row.y)
      if(doc.layout?.groups){
        const groups=doc.layout.groups
        const k=groups.findIndex(g=>doc.rows[g.source].y>row.y)
        groups.splice(k<0?groups.length:k,0,lib.pageGroup(row,doc.rows.length))
        doc.rows.push(row)
      }else doc.rows.splice(pos<0?doc.rows.length:pos,0,row)
      this.setData({selected:doc.rows.indexOf(row)})
    })
  },
  render() {
    const canvas=this.canvas
    if(!canvas) return
    const doc=this.sheet.doc
    const layout=this.data.screen==='preview'?this.output.practicePages[this.data.page]:null
    const print=layout||this.data.mode==='print'
    const page=print?(layout||nativeExam.typeset(doc)):null
    const w=print?page.pw:doc.w,h=print?page.ph:doc.h
    const scale=Math.min(1300/w,1900/h)
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    this.setData({ratio:h/w})
    this.viewSize={w,h}
    const c=canvas.getContext('2d')
    c.scale(scale,scale)
    this.targets=[]
    if(print){
      nativeExam.paintSheet(doc,page,c,null)
      if(layout)return
      for(const b of [...page.blocks,...page.pictures]) {
        const row=page.groups.find(r=>r.id===b.id)
        if(!row)continue
        if(b.cell){
          const cell=doc.rows[row.source].items.indexOf(b.item)
          if(cell>=0){
            const {x,width,size,sides}=b.cell
            this.targets.push({i:row.source,cell,sides,x,y:b.y-size/2,w:width,h:size})
            continue
          }
        }
        const height=b.h||b.size*1.4
        this.targets.push({i:row.source,x:b.x,y:b.h?b.y:b.y-height/2,w:b.w||b.available,h:height})
      }
    } else {
      const clean=this.data.mode==='clean' && doc.cleanMask
      c.drawImage(clean?lib.cleanPreview(doc):this.image,0,0,w,h)
      if(this.data.framing && this.data.corner){
        const {x,y}=this.data.corner
        c.fillStyle='#6942dc'
        c.fillRect(x-16,y-2,32,4)
        c.fillRect(x-2,y-16,4,32)
      }
      if(this.data.mode==='regions')doc.rows.forEach((row,i)=>{
        for(const item of row.clip?[row.clip]:row.items){
          const {x,y,w,h}=item
          if(!w||!h)continue
          const l=x-w/2,t=y-h/2
          c.fillStyle=row.keep?'rgba(0,172,123,.22)':'rgba(238,53,84,.28)'
          c.fillRect(l,t,w,h)
          this.targets.push({i,x:l,y:t,w,h})
        }
      })
    }
  },
  touch(e){
    const t=e.touches[0]
    this.point=t && {x:t.x,y:t.y}
  },
  tap(e) {
    if(this.data.screen!=='edit'||(!this.targets.length && !this.data.framing))return
    wx.createSelectorQuery().in(this).select('#preview').boundingClientRect(box=>{
      if(!box)return
      const x=(this.point?.x??e.detail.x)*this.viewSize.w/box.width
      const y=(this.point?.y??e.detail.y)*this.viewSize.h/box.height
      if(this.data.framing)return this.markCorner(x,y)
      const hit=this.targets.filter(t=>x>=t.x-2 && x<=t.x+t.w+2 && y>=t.y-2 && y<=t.y+t.h+2)
        .sort((a,b)=>a.w*a.h-b.w*b.h)[0]
      if(!hit)return
      this.secret=''
      this.select(hit.i)
      this.setData({panel:'text',ai:false})
      if(hit.cell!=null)this.openCell(hit.cell)
      else if(this.data.mode==='regions')this.toggle()
    }).exec()
  },
  editCell(e){
    if(this.data.mode!=='print'){this.setData({mode:'print',framing:false,corner:null});this.render()}
    this.openCell(index(e))
  },
  openCell(i){
    const row=this.data.selected
    const target=this.targets.find(t=>t.i===row && t.cell===i)
    const item=this.sheet.doc.rows[row].items[i]
    const sides=(target?.sides||[]).map(({key,visible},j)=>({key,visible,label:['上','右','下','左'][j]}))
    this.setData({cellEdit:{i,sides,label:item.label||'单元格',text:item.text,backup:item.cellBackup||item.text,
      filled:filledBlank.test(item.text)}})
  },
  cellValue(e){
    const text=e.detail.value
    this.setData({cellEdit:{...this.data.cellEdit,text,filled:filledBlank.test(text)}})
  },
  cellClear(e){
    const {text,backup}=this.data.cellEdit
    const value=e.currentTarget.dataset.blank?text.replace(new RegExp(filledBlank,'g'),'$1　　$2'):text?'':backup
    this.cellValue({detail:{value}})
  },
  cellBorder(e){
    const cell=this.data.cellEdit
    const sides=cell.sides.map((s,i)=>i===index(e)?{...s,visible:!s.visible,changed:!s.changed}:s)
    this.setData({cellEdit:{...cell,sides}})
  },
  closeCell(){this.setData({cellEdit:null})},
  applyCell(){
    const {i,text,sides}=this.data.cellEdit
    this.closeCell()
    this.change(row=>{
      const item=row.items[i]
      if(item.text!==text){
        if(!text)item.cellBackup=item.text
        item.text=text;item.manual=true;item.asText=true;delete item.aiBefore
      }
      for(const side of sides)if(side.changed){
        row.borders={...row.borders,[side.key]:side.visible}
        for(const g of this.sheet.doc.layout?.groups||[])
          if(g.source===this.data.selected)g.borders=row.borders
      }
    })
  },
  change(fn) {
    const doc=this.sheet.doc,i=this.data.selected
    this.undoStack.push(clone({rows:doc.rows,layout:doc.layout}))
    if(this.undoStack.length>10)this.undoStack.shift()
    fn(doc.rows[i])
    this.changed()
  },
  changed(){
    this.dirty=true
    this.setData({rows:this.sheet.doc.rows.map(itemInfo),canUndo:!!this.undoStack.length,exported:''})
    this.select(Math.min(this.data.selected,this.sheet.doc.rows.length-1))
    this.render()
    this.save()
  },
  undo(){if(this.undoStack.length){Object.assign(this.sheet.doc,this.undoStack.pop());this.changed()}},
  toggle(){this.change(r=>{r.keep=!r.keep})},
  text(e){
    const i=index(e),value=e.detail.value
    if(e.currentTarget.dataset.row!=null && Number(e.currentTarget.dataset.row)!==this.data.selected)return
    if(this.sheet.doc.rows[this.data.selected].items[i]?.text===value)return
    this.change(r=>{
      const item=r.items[i]
      if(r.grids && !value)item.cellBackup=item.text
      item.text=value;item.asText=true;item.manual=true;delete item.aiBefore
    })
  },
  blank(e) {
    const i=index(e)
    this.change(row=>{
      const item=row.items[i]
      item.text=item.text.replace(new RegExp(filledBlank,'g'),'$1　　$2')
      item.manual=true;item.asText=true;delete item.aiBefore
    })
  },
  restore(e) {
    const i=index(e),prop=e.currentTarget.dataset.prop
    this.change(r=>{
      const item=r.items[i]
      if(prop==='cellBackup' && item.text) {item.cellBackup=item.text;item.text=''}
      else if(item[prop]!=null){item.text=item[prop];delete item[prop]}
      item.manual=true;item.asText=true
    })
  },
  originalDiagram(e){this.change(row=>{row.clip.original=e.detail.value})},
  style(e) {
    const k=e.currentTarget.dataset.key,v=Number(e.detail.value)
    this.change(row=>{
      const x=k==='pictureTone'?{strength:v}:k==='face'?faces[v]:k==='align'?align[v]:v
      const groups=this.sheet.doc.layout?.groups?.filter(g=>g.source===this.data.selected)||[]
      for(const obj of [row,...groups]){
        if(x==='' || (!v && k==='size'))delete obj[k]
        else obj[k]=x
      }
    })
  },
  save(){
    if(!this.dirty)return true
    try {
      if(this.bookIndex>=0){
        const entry=this.entries[this.bookIndex]
        entry.doc=this.sheet.doc
        entry.label=entry.doc.rows.filter(r=>r.keep && !r.practiceHeading).flatMap(r=>r.items.map(i=>i.text)).join(' ').slice(0,65)
        this.saveEntries()
      } else Object.assign(this.sheet,shelf.save(this.sheet))
      this.dirty=false
      return true
    } catch(e){toast('保存失败，请检查本机可用空间');return false}
  },
  home() {
    if(!this.save())return
    this.setData({screen:'home',history:shelf.list(),ai:false,exported:''})
    this.secret='';this.output=null;this.sheet=null;this.image=null;lib.setSource(null)
    this.undoStack=[];this.questions=null
  },
  toggleAI(){this.secret='';this.setData({ai:!this.data.ai})},
  provider(e){this.secret='';this.setData({provider:+e.detail.value,model:'',ai:false},()=>this.setData({ai:true}))},
  config(e){if(e.currentTarget.dataset.secret)this.secret=e.detail.value;else this.setData({model:e.detail.value})},
  correct(){
    this.task('等待校对建议',async()=>{
      const {provider,model}=this.data
      if(!await ask('将向'+providers[provider][0]+'发送保留的标题和题干文字。请先检查个人信息，不发送照片。确认后自动应用符合等字数限制的修改。','发送文字校对？'))return
      const secret=this.secret
      this.secret=''
      this.setData({ai:false})
      const changes=await suggest(this.sheet.doc,provider,model,secret)
      if(!changes.length)return toast('没有可应用的修改')
      this.change(()=>{
        for(const [item,after] of changes){item.aiBefore=item.text;item.text=after}
      })
      this.select(this.sheet.doc.rows.findIndex(r=>r.items.some(i=>i.aiBefore)))
      this.setData({ai:false,panel:'text'});this.secret=''
      toast('已修改 '+changes.length+' 处，可逐条撤销')
    })
  },
  checks(e){this.setData({checked:e.detail.value.map(Number)})},
  add(){
    if(!this.save())return
    const {id,turn,path,title}=this.sheet
    const additions=this.data.checked.map(i=>{
      const q=this.questions[i],keys=new Set(q.items.flatMap(p=>p.refs.map(r=>r.join(':'))))
      const doc=practiceBook.editable({sheet:this.sheet,q,keys,style:{}},bookSettings)
      return {id,title,turn,path,label:q.text.slice(0,65),doc,space:52,pageBreak:false}
    })
    this.entries.push(...additions)
    this.saveEntries()
    this.setData({panel:'text'})
    toast('已加入 '+additions.length+' 题')
  },
  saveEntries(){shelf.saveBook(this.entries);this.setData({book:bookInfo(this.entries),exported:''})},
  book(){
    if(!this.save())return
    this.secret='';this.output=null;this.image=null;this.sheet=null
    this.questions=null;this.undoStack=[];lib.setSource(null)
    this.setData({screen:'book',exported:'',ai:false})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  editQuestion(e) {
    const i=index(e),entry=this.entries[i]
    this.task('读取原题',async()=>this.edit({...entry},await bridge.loadImage(entry.path,entry.turn),i))
  },
  reorder(e){
    const i=index(e),delta=Number(e.currentTarget.dataset.delta)
    const [entry]=this.entries.splice(i,1)
    if(delta)this.entries.splice(i+delta,0,entry)
    this.saveEntries()
  },
  spacing(e) {this.entries[index(e)][e.currentTarget.dataset.key]=e.detail.value;this.saveEntries()},
  preview() {
    this.task('编排错题集',async()=>{
      const sheets=new Map()
      const entries=this.entries.map(v=>{
        if(!sheets.has(v.id))sheets.set(v.id,{...v,crops:new Map()})
        const sheet=sheets.get(v.id)
        return {sheet,q:{},edited:v.doc,style:{space:v.space,pageBreak:v.pageBreak}}
      })
      this.output=await practiceBook.build(entries,bookSettings,()=>true)
      this.sheet={doc:this.output}
      this.setData({page:0,screen:'preview',pages:this.output.practicePages.length,exported:''})
      this.render()
    })
  },
  pageMove(e){this.setData({page:this.data.page+index(e)});this.render()},
  exportFile(e){
    const type=e.currentTarget.dataset.type
    this.task(type==='pdf'?'生成 PDF · 首次使用需下载字体':'生成可编辑 Word',async()=>{
      const doc=this.sheet.doc
      if(!doc.practicePages && !doc.rows.some(row=>row.keep))throw Error('请先保留题目')
      if(!doc.practicePages){
        const layout=nativeExam.typeset(doc)
        if(!layout.blocks.length && !layout.pictures.length)throw Error('没有可导出的内容，请检查分区。')
      }
      const result=await (type==='pdf'?nativeExam.pdf(doc):lib.examDocx(doc))
      const path=wx.env.USER_DATA_PATH+'/'+(doc.practicePages?'错题集':'卷知新')+'.'+type
      wx.getFileSystemManager().writeFileSync(path,await result.arrayBuffer())
      this.setData({exported:path})
      await this.openFile()
    })
  },
  openFile(){return action('openDocument',{filePath:this.data.exported,showMenu:true})},
  send(){this.task('打开分享',async()=>{
    if(!wx.shareFileMessage)return this.openFile()
    const filePath=this.data.exported
    try {await action('shareFileMessage',{filePath,fileName:filePath.split('/').pop()})}
    catch(e) {if(!/cancel/i.test(message(e)))await this.openFile()}
  })}
})
