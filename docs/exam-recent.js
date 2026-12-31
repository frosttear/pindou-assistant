'use strict'
// Only the content key goes into navigation history. Keep the photo separate
// from the draft so each keystroke need not copy a multi-megabyte image.
const recentExams=(()=>{
  const limit=5
  const controls=['shape','identity','ticks','boxes','ink','pen','pencil','strength','sensitivity']
  const list=$('recentList'),notice=$('recentNotice')
  let current,timer,connection,previousVersion
  function unavailable() {
    notice.textContent='本机记录不可用，请检查浏览器存储权限和剩余空间。'
  }
  function database() {
    if(!connection) connection=new Promise((resolve,reject)=>{
      const request=indexedDB.open('pindou-exam-recent',1)
      request.onupgradeneeded=()=>{
        request.result.createObjectStore('photos')
        request.result.createObjectStore('papers',{keyPath:'id'}).createIndex('time','time')
      }
      request.onerror=()=>reject(request.error)
      request.onblocked=()=>reject(new Error('记录数据库被占用'))
      request.onsuccess=()=>{
        const db=request.result
        db.onversionchange=()=>{db.close();connection=null}
        db.onclose=()=>{connection=null}
        resolve(db)
      }
    })
    return connection
  }
  async function transaction(mode,work) {
    const db=await database()
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['papers','photos'],mode)
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
      try {work(tx.objectStore('papers'),tx.objectStore('photos'))}
      catch(error) {tx.abort();reject(error)}
    })
  }
  async function digest(bytes) {
    const hash=await crypto.subtle.digest('SHA-256',bytes)
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
  }
  function remember(id) {
    try {history.replaceState({...history.state,examId:id},'')} catch { /* list still works */ }
  }
  function setBackup(version) {
    previousVersion=version
    $('undoScan').hidden=!version
  }
  function attach(id,bytes,type,version) {
    setBackup(version)
    clearTimeout(timer);timer=null
    current=id?{id,bytes,type}:null
    remember(id)
  }
  async function read(id,withPhoto) {
    let data,photo
    await transaction('readonly',(papers,photos)=>{
      papers.get(id).onsuccess=e=>{data=e.target.result}
      if(withPhoto) photos.get(id).onsuccess=e=>{photo=e.target.result}
    })
    return data && (!withPhoto || photo)?{data,photo}:null
  }
  function changed() {
    clearTimeout(timer);timer=null
    if(current) timer=setTimeout(save,400)
  }
  // Deliberately exclude previousVersion here. A paper has only one backup.
  function snapshot() {
    const pane=$('paperPreview').parentElement
    return {turn:sheetTurn,draft,practice:practiceSet.snapshot(draft),strokes:structuredClone(strokes),paperView,scale:$('paperScale').value,
      left:pane.scrollLeft,top:pane.scrollTop,proofTop:$('proofList').scrollTop,
      block:pageEditor.active?$('pageBlock').value:null,
      options:controls.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value])}
  }
  async function save() {
    clearTimeout(timer);timer=null
    const entry=current
    if(!entry || scanController || (!draft && !$('retryScan').hidden)) return
    const data={id:entry.id,time:Date.now(),name:$('name').textContent,...snapshot(),previousVersion}
    try {
      await transaction('readwrite',(papers,photos)=>{
        if(entry.bytes) photos.put({bytes:entry.bytes,type:entry.type},entry.id)
        papers.put(data)
        let n=0
        papers.index('time').openKeyCursor(null,'prev').onsuccess=e=>{
          const cursor=e.target.result
          if(!cursor) return
          if(++n>limit) {papers.delete(cursor.primaryKey);photos.delete(cursor.primaryKey)}
          cursor.continue()
        }
      })
      entry.bytes=null
      if(entry===current) refresh()
      return true
    } catch {unavailable();return false}
  }
  function restoreOptions(data) {
    for(const [id,value] of data.options) {
      if(!controls.includes(id)) continue
      if($(id).type==='checkbox') $(id).checked=value
      else $(id).value=value
    }
    settings()
  }
  async function restore(data) {
    strokes=data.strokes
    draft=data.draft
    if(!draft) {
      redraw()
      layoutMessage('已恢复照片处理记录。')
      return
    }
    const loading=draft
    await restoreRepairPhoto(loading)
    if(draft!==loading)return
    practiceSet.restore(draft,data.practice)
    restoreAnswerPositions(draft)
    // Existing edits take priority when opening a pre-crop draft.
    if(!draft.picturesChecked) {
      for(const row of draft.rows) if(row.figure && !row.clip) {
        registerFigure(draft,row)
        row.redraw=true
      }
      draft.picturesChecked=true
    }
    syncRegions()
    if(!draft.formatMeasured) {
      const {w,h}=draft
      examFormat.measure(draft,nativeExam.prepare(source,w,h).getImageData(0,0,w,h).data)
    }
    const restored=draft
    try {await nativeExam.fonts()} catch { /* preview can use system fonts */ }
    if(draft!==restored) return
    paperView=data.paperView
    $('paperScale').value=data.scale
    $('paperPreview').style.width=data.scale+'%'
    renderParts()
    modelReview.restore()
    if(data.block!==null) {
      pageEditor.open()
      $('pageBlock').value=data.block
      $('pageBlock').dispatchEvent(new Event('change'))
    }
    const pane=$('paperPreview').parentElement
    pane.scrollTo(data.left,data.top)
    $('proofList').scrollTop=data.proofTop
    layoutMessage(draft.repairPhoto?'已恢复修补图和电子版。':draft.fromRepair?'旧记录未保存修补图，可在照片修补中重新识别。':'已恢复上次校对和排版，可继续修改或下载 PDF。')
  }
  $('undoScan').onclick=async()=>{
    if(!previousVersion || !draft || scanController) return
    if(!confirm('回退到上次识别前的校对和排版？当前版本将保留，可再次切换。')) return
    const version=previousVersion
    setBackup(snapshot())
    resetLayout()
    restoreTurn(version.turn)
    restoreOptions(version)
    await restore(version)
    if(draft!==version.draft) return
    layoutMessage('已回退到上一版，可再次点击切换回来。')
    save()
  }
  async function remove(id) {
    if(!confirm(id?'删除这份试卷的本机记录？':'清空所有最近试卷和校对记录？')) return
    if(!id || current?.id===id) attach(null)
    try {
      await transaction('readwrite',(papers,photos)=>{
        for(const store of [papers,photos]) id?store.delete(id):store.clear()
      })
      refresh()
    } catch {unavailable()}
  }
  // Derive from saved edits at display time, including older records.
  function paperTitle(doc) {
    const rows=doc?.rows?.filter(r=>r.keep && r.items.length)
    if(!rows?.length) return ''
    const text=row=>row.items.map(i=>i.text?.trim()).filter(Boolean).join(' ').replace(/\s+/g,' ')
    const title=rows.find(r=>r.type==='标题' && text(r))
    if(title) return text(title)
    // Older sheets without a name strip sometimes classified a centered
    // heading as a question. Avoid using ordinary body text as a title.
    const first=rows[0],line=text(first)
    if(first.type==='题干' && first.y<doc.h*.18 && first.width>doc.w*.2 &&
       Math.abs(first.left+first.width/2-doc.w/2)<doc.w*.08 &&
       /试卷|练习|测试|检测|测验|复习|考卷|考试/.test(line) && !/[。？！：]/.test(line)) return line
    return ''
  }
  // Read drafts without opening them in the editor or changing recency.
  async function practicePapers() {
    const rows=[]
    await transaction('readonly',papers=>{
      papers.index('time').openCursor(null,'prev').onsuccess=e=>{
        const cursor=e.target.result
        if(!cursor) return
        const {id,name,draft,turn}=cursor.value
        if(draft && id!==current?.id) rows.push({id,name,title:paperTitle(draft),draft,turn})
        cursor.continue()
      }
    })
    return rows
  }
  async function practicePhoto(id) {
    let photo
    await transaction('readonly',(_,photos)=>{
      photos.get(id).onsuccess=e=>{photo=e.target.result}
    })
    if(!photo) throw Error('试卷原图已被删除，请重新选题。')
    return new Blob([photo.bytes],{type:photo.type})
  }
  async function refresh() {
    const rows=[]
    try {
      await transaction('readonly',papers=>{
        papers.index('time').openCursor(null,'prev').onsuccess=e=>{
          const cursor=e.target.result
          if(!cursor) return
          const {id,name,time}=cursor.value
          rows.push({id,name,time,title:paperTitle(cursor.value.draft),ready:!!cursor.value.draft})
          cursor.continue()
        }
      })
    } catch {unavailable();return}
    $('recentCount').textContent=rows.length
    const first=rows.find(row=>row.ready)
    $('recentPractice').hidden=!first
    $('recentPractice').onclick=async()=>{
      if(scanController) return
      if(!draft && first) await openFile(null,first.id)
      if(draft) $('openPractice').click()
    }
    $('clearRecent').hidden=!rows.length
    list.replaceChildren()
    if(!rows.length) list.textContent='暂无记录'
    for(const {id,name,time,title} of rows) {
      const row=document.createElement('div'),open=document.createElement('button')
      const del=document.createElement('button'),date=document.createElement('small')
      open.textContent=title || name
      open.title=title?title+' · '+name:name
      date.textContent=new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
      if(title) date.prepend(name+' · ')
      open.append(date)
      open.onclick=()=>openFile(null,id)
      del.textContent='删除'
      del.setAttribute('aria-label','删除 '+(title || name))
      del.onclick=()=>remove(id)
      row.append(open,del)
      list.append(row)
    }
  }
  $('clearRecent').onclick=()=>remove()
  $('parts').addEventListener('input',changed)
  for(const id of [...controls,'paperScale']) $(id).addEventListener('change',changed)
  for(const id of ['showCompare','showOriginal','showRepair','showSource','showPrint','showLayout','finishLayout','undo','clear','insertLine'])
    $(id).addEventListener('click',changed)
  result.addEventListener('lostpointercapture',changed)
  document.addEventListener('visibilitychange',()=>{if(document.hidden && timer) save()})
  window.addEventListener('pagehide',()=>{if(timer) save()})
  return {practicePapers,practicePhoto,paperTitle,matches:id=>current?.id===id,attach,snapshot,setBackup,read,digest,restoreOptions,restore,save,changed,refresh,unavailable}
})()
if(!questionFrame) {
  recentExams.refresh()
  if(history.state?.examId) openFile(null,history.state.examId)
}
