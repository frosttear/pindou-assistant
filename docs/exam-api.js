'use strict'
function activeModelEdits(doc,item) {
  if(!doc?.modelEdits?.length) return []
  const chars=Array.from(item.text),seen=new Set()
  return doc.modelEdits.filter(c=>c.item===item).reverse().filter(c=>{
    if(seen.has(c.index)) return false
    seen.add(c.index)
    return chars.length===Array.from(c.after).length && chars[c.index]===c.to
  })
}
const modelReview=(()=>{
  let config,request
  let history=[]
  const dialog=$('modelConfig'),key=$('modelKey'),url=$('modelUrl'),model=$('modelName')
  function status(message) {
    $('configureModel').textContent='大模型校对 · '+(config?'已开启 · '+provider.querySelector('option[value="'+config.provider+'"]').textContent.split('（')[0]:savedProvider()?'待解锁':'未开启')
    $('proofModelStatus').textContent=$('modelStatus').textContent=message
    $('runModel').hidden=!config
    $('runModel').textContent=request?'停止校对':'重新校对'
    $('clearModel').hidden=!config
    $('undoModel').hidden=!history.length || !!request
  }
  function endpoint() {
    try {
      const u=new URL(url.value.trim())
      if(u.protocol!=='https:' || u.username || u.password || /[?#]/.test(u.href)) return
      if(/\/v1\/?$/.test(u.pathname)) u.pathname=u.pathname.replace(/\/$/,'')+'/chat/completions'
      return u
    } catch {return}
  }
  const provider=$('modelProvider')
  const presets={
    custom:'',
    openai:'https://api.openai.com/v1/chat/completions',
    minimax:'https://api.minimax.cn/v1/chat/completions',
    deepseek:'https://api.deepseek.com/chat/completions',
    kimi:'https://api.moonshot.cn/v1/chat/completions'
  }
  function storageKey(id=provider.value) {
    return 'exam.model.encrypted.v1'+(id==='custom'?'':'.'+id)
  }
  function savedProvider() {
    return Object.keys(presets).find(id=>saved(id))
  }
  const remember=$('rememberConfig'),password=$('savePassword'),repeat=$('repeatPassword')
  const unlock=$('unlockPassword'),notice=$('vaultNotice'),fields=$('modelFields')
  let pendingKey,operation=0
  function saved(id) {
    try {return localStorage.getItem(storageKey(id))} catch {return null}
  }
  async function crypt(mode,pass,salt,iv,bytes) {
    const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey'])
    const aes=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
      base,{name:'AES-GCM',length:256},false,[mode])
    return crypto.subtle[mode]({name:'AES-GCM',iv},aes,bytes)
  }
  async function seal(data,pass) {
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
    const bytes=new TextEncoder().encode(JSON.stringify(data))
    const encrypted=await crypt('encrypt',pass,salt,iv,bytes)
    return JSON.stringify({salt:[...salt],iv:[...iv],data:[...new Uint8Array(encrypted)]})
  }
  async function unseal(record,pass) {
    const {salt,iv,data}=JSON.parse(record)
    const bytes=await crypt('decrypt',pass,new Uint8Array(salt),new Uint8Array(iv),new Uint8Array(data))
    return JSON.parse(new TextDecoder().decode(bytes))
  }
  function clearInputs() {
    operation++
    fields.disabled=false
    pendingKey=null
    key.value=password.value=repeat.value=unlock.value=''
    key.placeholder='输入 API Key'
    remember.checked=false
    $('passwordFields').hidden=true
    notice.textContent=''
  }
  function validate() {
    const u=endpoint()
    $('modelHost').textContent=u?'密钥和文字将发送至 '+u.origin:'请填写完整 HTTPS 地址，不含查询参数。'
    $('enableModel').disabled=fields.disabled || !u || !model.value.trim() || !/^[!-~]+$/.test(pendingKey || key.value.trim())
    $('unlockConfig').disabled=!unlock.value
  }
  url.oninput=()=>{key.value='';key.oninput()}
  key.oninput=()=>{pendingKey=null;key.placeholder='输入 API Key';validate()}
  model.oninput=unlock.oninput=validate
  remember.onchange=()=>{
    $('passwordFields').hidden=!remember.checked
    password.value=repeat.value=''
    notice.textContent=''
  }
  provider.onchange=()=>{
    clearInputs()
    const current=config?.provider===provider.value?config:null
    $('savedConfig').hidden=!saved()
    url.readOnly=provider.value!=='custom'
    url.value=presets[provider.value] || current?.url || ''
    model.value=current?.model || ''
    validate()
  }
  $('configureModel').onclick=$('proofModel').onclick=()=>{
    provider.value=config?.provider || (saved()?provider.value:savedProvider()) || 'custom'
    provider.onchange()
    dialog.showModal()
  }
  dialog.onclose=clearInputs
  $('closeModel').onclick=()=>dialog.close()
  async function perform(action,error) {
    const id=++operation
    fields.disabled=true
    validate()
    notice.textContent='正在处理本机配置…'
    const active=()=>id===operation && dialog.open
    try {
      await action(active)
    } catch {
      if(active()) notice.textContent=error
    } finally {
      if(active()) {
        fields.disabled=false
        validate()
      }
    }
  }
  $('unlockConfig').onclick=()=>perform(async active=>{
    const record=saved()
    const data=await unseal(record,unlock.value)
    if(!active()) return
    if(record!==saved() || (data.provider || "custom")!==provider.value || (url.readOnly && data.url!==presets[provider.value])) throw new Error()
    clearInputs()
    url.value=data.url
    model.value=data.model
    pendingKey=data.key
    key.placeholder='已解锁 · 修改接口需重新输入密钥'
    $('savedConfig').hidden=true
    notice.textContent='已解锁。请确认接口域名，再点击开启并校对。'
    validate()
  },'无法解锁，请检查密码或本机配置。')
  $('forgetConfig').onclick=()=>{
    if(!confirm('删除「'+provider.selectedOptions[0].textContent+'」的本机配置？其他服务商不受影响。')) return
    try {localStorage.removeItem(storageKey())} catch {
      notice.textContent='无法删除，请检查浏览器存储权限。'
      return
    }
    if(!config || config.provider===provider.value) disable()
    else {
      provider.onchange()
      notice.textContent='已删除该服务商的配置。'
    }
  }
  function cancel() {
    if(!request) return
    request.abort()
    request=null
    showHistory()
    $('downloadPdf').disabled=false
  }
  function reset() {
    cancel()
    history=[]
    showHistory()
    status(config?'已开启，识别后自动校对。':'')
  }
  function disable() {
    cancel()
    config=null
    clearInputs()
    url.value=model.value=''
    dialog.close()
    status(savedProvider()?'已停用，本机配置已锁定。':'已停用，密钥已清除。')
  }
  $('clearModel').onclick=disable
  window.addEventListener('pagehide',disable)
  $('enableModel').onclick=()=>{
    validate()
    if($('enableModel').disabled) return
    const next={provider:provider.value,url:endpoint().href,model:model.value.trim(),key:pendingKey || key.value.trim()}
    if(!remember.checked) return enable(next)
    if(password.value.trim().length<12 || password.value!==repeat.value) {
      notice.textContent='请设置至少 12 位密码，并确保两次输入一致。'
      return
    }
    const previous=saved()
    if(previous && !confirm('覆盖之前保存的本机配置？')) return
    perform(async active=>{
      const record=await seal(next,password.value)
      if(!active()) return
      if(previous!==saved()) throw new Error()
      localStorage.setItem(storageKey(),record)
      enable(next)
    },'加密保存失败，请检查浏览器存储权限或取消勾选后临时使用。')
  }
  function enable(next) {
    cancel()
    config=next
    clearInputs()
    dialog.close()
    status('已开启，识别后自动校对。')
    run()
  }
  function highlight(item,input) {
    const changes=activeModelEdits(draft,item)
    const old=input.nextElementSibling
    if(old?.classList.contains('modelDiff')) old.remove()
    if(!changes.length) return
    const line=document.createElement('div')
    line.className='modelDiff'
    line.append('模型校对　')
    for(const [index,char] of Array.from(item.text).entries()) {
      const change=changes.find(c=>c.index===index)
      if(!change) {line.append(char);continue}
      const mark=document.createElement('mark')
      mark.textContent=change.from+' → '+change.to
      line.append(mark)
    }
    input.after(line)
  }
  function restore() {
    history=draft.modelEdits||[]
    showHistory()
    if(history.length) status('已恢复这份试卷的模型修改记录。')
  }
  function showHistory() {
    const panel=$('modelChanges')
    panel.hidden=!history.length
    $('undoModel').hidden=!history.length || !!request
    panel.querySelector('summary').textContent='查看修改 · '+history.length+' 处（绿色高亮）'
    const list=panel.querySelector('div')
    list.replaceChildren()
    for(const change of history.slice().reverse()) {
      const {item,after,index,from,to}=change
      const line=document.createElement('p'),mark=document.createElement('mark')
      const button=document.createElement('button'),chars=Array.from(activeModelEdits(draft,item).includes(change)?item.text:after)
      const row=draft.rows.findIndex(r=>r.items.includes(item))
      mark.textContent=from+' → '+to
      line.append('第 '+(row+1)+' 行　',chars.slice(0,index).join(''),mark,chars.slice(index+1).join(''))
      button.textContent='撤销此处'
      button.disabled=!!request
      button.onclick=()=>undo([change])
      list.append(line,button)
    }
  }
  function setText(input,text) {
    input.value=text
    input.dispatchEvent(new Event('input',{bubbles:true}))
  }
  function undo(changes) {
    if(request) return
    let count=0
    for(const change of changes) {
      const {item,from,to,index,after}=change
      const input=tokenViews.get(item)
      if(!input || history.slice(history.indexOf(change)+1).some(c=>c.item===item && c.index===index)) continue
      const chars=Array.from(input.value)
      if(chars.length!==Array.from(after).length || chars[index]!==to) continue
      chars[index]=from
      history.splice(history.indexOf(change),1)
      setText(input,chars.join(''))
      count++
    }
    showHistory()
    recentExams.changed()
    status('已撤销 '+count+' 处。'+(changes.length>count?'部分文字已变动或有更新的修改，已保留当前内容。':''))
  }
  $('undoModel').onclick=()=>undo(history.slice().reverse())
  async function run(skipEdits=false) {
    if(!config || !draft || scanController || request) return
    if($('downloadPdf').disabled) return status('请在导出完成后点击重新校对。')
    const entries=collectEntries(skipEdits)
    if(!entries.length) return status('没有可校对的标题或题干。')
    const job=request=new AbortController()
    $('downloadPdf').disabled=true
    showHistory()
    status('正在校对 '+entries.length+' 段文字…')
    const timer=setTimeout(()=>job.abort(),45000)
    let message='无法连接模型，请检查接口地址和网络。'
    try {
      const response=await fetch(config.url,{
        method:'POST',signal:job.signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.key},
        body:JSON.stringify({model:config.model,stream:false,messages:[
          {role:'system',content:reviewInstruction},{role:'user',content:reviewPayload(entries)}
        ]})
      })
      if(!response.ok) {
        message='校对失败（HTTP '+response.status+'），请检查密钥、模型和额度。'
        return
      }
      message='模型回复格式不正确，未应用修改。'
      const data=await response.json()
      const edits=parseReview(data.choices[0].message.content)
      if(request!==job || job.signal.aborted) return
      let count=0
      for(const edit of edits) {
        if(!Number.isInteger(edit?.id)) continue
        const entry=entries[edit.id-1]
        if(!validEdit(entry,edit)) continue
        const chars=Array.from(edit.after)
        const changes=Array.from(edit.before).filter((c,i)=>c!==chars[i]).length
        if(changes>Math.min(3,Math.ceil(chars.length/8))) continue
        if(!changes) continue
        draft.modelEdits=history
        Array.from(edit.before).forEach((from,index)=>{
          if(from!==chars[index]) history.push({item:entry.item,from,to:chars[index],index,after:edit.after})
        })
        setText(entry.input,edit.after)
        count++
      }
      message='模型已修正 '+count+' 条，跳过 '+(edits.length-count)+' 条。请对照原图确认。'
    } catch {
      // Provider errors may echo credentials or exam text. Only show local messages.
    } finally {
      clearTimeout(timer)
      if(request===job) {
        request=null
        showHistory()
        $('downloadPdf').disabled=false
        status(job.signal.aborted?'校对超时，请重试。':message)
      }
    }
  }
  $('runModel').onclick=()=>{
    if(!request) return run()
    cancel()
    status('本次校对已停止。')
  }
  status('')
  return {reset,restore,highlight,run,get busy(){return !!request}}
})()
