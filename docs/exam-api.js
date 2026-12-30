'use strict'
const modelReview=(()=>{
  let config,request
  const history=[]
  const dialog=$('modelConfig'),key=$('modelKey'),url=$('modelUrl'),model=$('modelName')
  function status(message) {
    $('configureModel').textContent='大模型校对 · '+(config?'已开启':'未开启')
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
  function validate() {
    const u=endpoint()
    $('modelHost').textContent=u?'密钥和文字将发送至 '+u.origin:'请填写完整 HTTPS 地址，不含查询参数。'
    $('enableModel').disabled=!u || !model.value.trim() || !/^[!-~]+$/.test(key.value.trim())
  }
  url.oninput=()=>{key.value='';validate()}
  model.oninput=key.oninput=validate
  $('configureModel').onclick=$('proofModel').onclick=()=>{
    url.value=config?.url || ''
    model.value=config?.model || ''
    key.value=''
    validate()
    dialog.showModal()
  }
  dialog.onclose=()=>{key.value=''}
  $('closeModel').onclick=()=>dialog.close()
  function cancel() {
    if(!request) return
    request.abort()
    request=null
    $('downloadPdf').disabled=false
  }
  function reset() {
    cancel()
    history.length=0
    showHistory()
    status(config?'已开启，识别后自动校对。':'')
  }
  function disable() {
    cancel()
    config=null
    key.value=url.value=model.value=''
    dialog.close()
    status('已停用，密钥已清除。')
  }
  $('clearModel').onclick=disable
  window.addEventListener('pagehide',disable)
  $('enableModel').onclick=()=>{
    validate()
    if($('enableModel').disabled) return
    cancel()
    config={url:endpoint().href,model:model.value.trim(),key:key.value.trim()}
    key.value=''
    dialog.close()
    status('已开启，识别后自动校对。')
    run()
  }
  function showHistory() {
    const panel=$('modelChanges')
    panel.hidden=!history.length
    const list=panel.querySelector('div')
    list.replaceChildren()
    for(const {before,after} of history) {
      const line=document.createElement('p')
      line.textContent=before+' → '+after
      list.append(line)
    }
  }
  function setText(input,text) {
    input.value=text
    input.dispatchEvent(new Event('input',{bubbles:true}))
  }
  $('undoModel').onclick=()=>{
    let count=0
    for(const {item,before,after} of history.reverse()) {
      const input=tokenViews.get(item)
      if(input?.value!==after) continue
      setText(input,before)
      count++
    }
    history.length=0
    showHistory()
    status('已撤销 '+count+' 条模型修改，保留后续手动编辑。')
  }
  async function run() {
    if(!config || !draft || scanController || request) return
    if($('downloadPdf').disabled) return status('请在导出完成后点击重新校对。')
    const entries=collectEntries()
    if(!entries.length) return status('没有可校对的标题或题干。')
    const job=request=new AbortController()
    $('downloadPdf').disabled=true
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
        history.push({item:entry.item,before:edit.before,after:edit.after})
        setText(entry.input,edit.after)
        count++
      }
      showHistory()
      message='模型已修正 '+count+' 条，跳过 '+(edits.length-count)+' 条。请对照原图确认。'
    } catch {
      // Provider errors may echo credentials or exam text. Only show local messages.
    } finally {
      clearTimeout(timer)
      if(request===job) {
        request=null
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
  return {reset,run,get busy(){return !!request}}
})()
