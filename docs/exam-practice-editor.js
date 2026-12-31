'use strict'
// Run the same editor in a separate document. Its draft, undo stack, photo
// and event handlers never replace those of the worksheet hosting the book.
const questionEditor=(()=>{
  if(questionFrame) {
    document.body.classList.add('question-frame')
    return {
      async load(doc,image) {
        source.width=image.width
        source.height=image.height
        original.drawImage(image,0,0)
        raw=original.getImageData(0,0,source.width,source.height)
        ;({tile,columns,paper}=measurePaper(raw))
        draft=structuredClone(doc)
        await nativeExam.fonts()
        renderParts()
      },
      async read() {
        if(!printableGroups(draft).some(g=>!draft.rows[g.source].practiceHeading)) return
        await nativeExam.sharePage(draft)
        return structuredClone(draft)
      }
    }
  }
  const dialog=$('questionDialog'),apply=$('applyQuestion'),status=$('questionStatus')
  $('cancelQuestion').onclick=()=>dialog.close()
  async function open(entry,settings,accept) {
    if(dialog.open) return
    const frame=document.createElement('iframe')
    frame.id='practiceEditor'
    frame.title='错题集单题校对及版面调整'
    status.textContent='正在打开本题…'
    apply.disabled=true
    dialog.showModal()
    const active=()=>dialog.open && frame.isConnected
    dialog.onclose=()=>{
      apply.onclick=null
      frame.remove()
    }
    const ready=new Promise(resolve=>{frame.onload=resolve})
    frame.src='exam.html?question-editor=61'
    dialog.append(frame)
    try {
      const doc=practiceBook.editable(entry,settings)
      const [image]=await Promise.all([practiceBook.editorSource(entry.sheet),ready])
      if(!active()) return
      const editor=frame.contentWindow.questionEditor
      await editor.load(doc,image)
      if(!active()) return
      status.textContent='仅修改此题副本。纸张和页边距在整份排版中调整。'
      apply.disabled=false
      apply.onclick=async()=>{
        apply.disabled=true
        try {
          const edited=await editor.read()
          if(!active()) return
          if(!edited) {
            status.textContent='请至少保留一行题目，或取消后移除本题。'
            return
          }
          accept(structuredClone(edited))
          dialog.close()
        } catch {
          if(active()) status.textContent='无法应用，请检查本题文字与配图。'
        } finally {if(active()) apply.disabled=false}
      }
    } catch(error) {
      console.warn('无法打开本题',error)
      if(active()) status.textContent='无法打开本题，请检查是否保留了原卷。'
    }
  }
  return {open}
})()
if(questionFrame) window.questionEditor=questionEditor
