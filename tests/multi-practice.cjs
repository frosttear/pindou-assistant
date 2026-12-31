// Same geometry and file name on both originals, different crops and edits.
// Exercise the real history, compositor, preview and PDF writer.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.setDefaultTimeout(25000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8655/exam.html')
    for(const name of ['甲','乙']) {
      await p.evaluate(async name=>{
        const row=(text,y,type='题干')=>({keep:true,y,type,items:[{text,x:200,y,w:260,h:20,conf:1}]})
        const rows=[row(name+'卷练习',35,'标题'),row('姓名：测试',65,'信息栏'),
          row('1. '+name+'图中有几个角？',100),pictureRow({x:180,y:140,w:120,h:50}),
          row('2. '+name+'卷另一题。',350)]
        nativeExam.recognize=async()=>({words:{w:400,h:560,formatMeasured:true,rows}})
        const c=document.createElement('canvas')
        c.width=400;c.height=560
        const ctx=c.getContext('2d')
        ctx.fillStyle='white'
        ctx.fillRect(0,0,c.width,c.height)
        ctx.fillStyle=name==='甲'?'red':'blue'
        ctx.fillRect(164,130,32,20)
        await openFile(new File([await new Promise(r=>c.toBlob(r))],'样张.png',{type:'image/png'}))
      },name)
      await p.waitForFunction(name=>draft?.rows[0].items[0].text.startsWith(name)&&!scanController&& !$('proofBody').hidden,name)
      await p.evaluate(async()=>{
        draft.layout={margin:42,groups:draft.rows.map(pageGroup)}
        draft.layout.groups[3].crop={x:180,y:140,w:85,h:45}
        await recentExams.save()
      })
    }
    await p.evaluate(async()=>{
      window.before=JSON.stringify(draft)
      window.historical=JSON.stringify((await recentExams.practicePapers())[0].draft)
      const pdf=nativeExam.pdf
      nativeExam.pdf=async doc=>{
        const blob=await pdf(doc)
        window.exported={
          pages:(await PDFLib.PDFDocument.load(await blob.arrayBuffer())).getPageCount(),
          data:doc.practicePages.map(({blocks,pictures,pw,ph,bottom})=>{
            const bitmap=pictures[0].bitmap
            const pixel=bitmap.getContext('2d').getImageData(bitmap.width/2,bitmap.height/2,1,1).data
            const block=blocks.find(b=>b.text.includes('图中'))
            return {text:blocks.map(b=>b.text).join(''),rgb:[...pixel].slice(0,3),size:block.size,
              face:block.face,ok:pw>ph && bottom<=ph-60+.01 && blocks[0].x===60}
          })
        }
        return blob
      }
    })
    await p.tap('#recent summary')
    await p.tap('#recentPractice')
    const ready=()=>p.waitForFunction(()=>!$('savePractice').disabled)
    const loaded=()=>p.waitForFunction(()=>$('practiceSource').options.length===2)
    await loaded()
    const first=p.locator('#practiceList>div>label').first()
    await first.tap()
    await p.selectOption('#practiceSource',{index:1})
    assert.match(await first.innerText(),/甲图/)
    await first.tap()
    await p.selectOption('#practiceSource',{index:0})
    assert.equal(await p.innerText('#practiceCount'),'已选 1 / 2 题')
    assert.equal(await p.innerText('#practiceTotal'),'2 份卷 · 2 题')
    await ready()
    await p.tap('#practiceLayout')
    await p.fill('#practiceName','几何复习')
    await p.tap('#practiceSettings>details summary')
    await p.selectOption('#practiceDirection','landscape')
    await p.selectOption('#practiceMargin','60')
    await p.selectOption('#practiceSize','14')
    await p.selectOption('#practiceFace','serif')
    await p.tap('#practiceSettings>details summary')
    const cards=p.locator('#practiceOrder>div')
    await cards.first().getByText('下移').tap()
    assert.match(await cards.first().innerText(),/甲图/)
    await cards.last().locator('summary').tap()
    await cards.last().locator('input').check()
    await cards.last().locator('select').first().selectOption('80')
    await cards.last().locator('select').nth(1).selectOption('16')
    await ready()
    assert.equal(await p.innerText('#practicePage'),'2 / 2')
    await p.tap('#practicePrev')
    assert.equal(await p.innerText('#practicePage'),'1 / 2')
    await p.tap('#practiceNext')
    assert.ok(await p.evaluate(()=>$('practiceDialog').scrollWidth<=$('practiceDialog').clientWidth))
    // Use the same correction and layout UI as the original, here on a
    // historical sheet. Changing this copy must not affect either original.
    await cards.first().getByText('编辑本题').tap()
    await p.waitForFunction(()=>!$('applyQuestion').disabled)
    const editor=p.frameLocator('#practiceEditor')
    const editedText='1. 甲图中有几个角？ A & B < C'
    await editor.locator('#parts input[type=text]').first().fill(editedText)
    await editor.locator('#showLayout').tap()
    await editor.locator('#blockTools label').filter({hasText:'左缩进'}).locator('select').selectOption('2')
    await editor.locator('#blockTools label').filter({hasText:'字号'}).locator('select').selectOption('18')
    await p.tap('#applyQuestion')
    await p.waitForFunction(()=>!$('questionDialog').open && !$('savePracticeWord').disabled)
    assert.match(await cards.first().innerText(),/已编辑/)
    await cards.first().getByText('编辑本题').tap()
    await p.waitForFunction(()=>!$('applyQuestion').disabled)
    assert.equal(await editor.locator('#parts input[type=text]').first().inputValue(),editedText)
    await editor.locator('#parts input[type=text]').first().fill('取消这一改动')
    await p.tap('#cancelQuestion')
    const [word]=await Promise.all([p.waitForEvent('download'),p.tap('#savePracticeWord')])
    assert.equal(word.suggestedFilename(),'几何复习.docx')
    const xml=require('./read-docx.cjs')(await word.path(),2)
    assert.match(xml,/A &amp; B &lt; C/)
    assert.match(xml,/w:pageBreakBefore/)
    assert.match(xml,/w:orient="landscape"/)
    assert.doesNotMatch(xml,/取消这一改动|另一题|姓名/)
    const [download]=await Promise.all([p.waitForEvent('download'),p.tap('#savePractice')])
    assert.equal(await download.failure(),null)
    assert.equal(download.suggestedFilename(),'几何复习.pdf')
    const {pages,data}=await p.evaluate(()=>window.exported)
    assert.equal(pages,2)
    for(const [i,name] of ['甲','乙'].entries()) {
      const d=data[i]
      assert.match(d.text,new RegExp('几何复习.*'+name+'卷练习.*'+name+'图中'))
      assert.doesNotMatch(d.text,/另一题|姓名/)
      assert.deepEqual(d.rgb,i?[0,0,255]:[255,0,0])
      assert.equal(d.face,'serif')
      assert.equal(d.size,i?16:18)
      if(!i) assert.match(d.text,/A & B < C/)
      assert.ok(d.ok)
    }
    await p.tap('#closePractice')
    assert.ok(await p.evaluate(async()=>JSON.stringify(draft)===before &&
      JSON.stringify((await recentExams.practicePapers())[0].draft)===historical))
    // Reenter from recent papers on a fresh page without an open editor.
    await p.evaluate(()=>history.replaceState(null,''))
    await p.reload()
    await p.waitForFunction(()=>$('recentCount').textContent==='2' && !draft)
    await p.tap('#recent summary')
    await p.tap('#recentPractice')
    await loaded()
    await ready()
    await p.tap('#practiceLayout')
    assert.equal(await p.inputValue('#practiceName'),'几何复习')
    assert.match(await cards.first().innerText(),/甲图/)
    assert.equal(await p.innerText('#practicePage'),'1 / 2')
    assert.match(await cards.first().innerText(),/A & B < C/)
    await cards.last().getByText('移除').tap()
    await ready()
    assert.equal(await p.innerText('#practiceTotal'),'1 份卷 · 1 题')
    assert.ok(await p.isHidden('#practicePages'))
    await p.tap('#practicePick')
    await p.selectOption('#practiceSource',{index:1})
    await p.tap('#practiceClear')
    assert.ok(await p.isDisabled('#savePractice'))
    await first.tap()
    await p.tap('#closePractice')
    await p.evaluate(()=>recentExams.save())
    p.on('dialog',d=>d.accept())
    await p.tap('#recent summary')
    await p.getByRole('button',{name:'删除 甲卷练习'}).tap()
    await p.waitForFunction(()=>$('recentCount').textContent==='1')
    await p.tap('#recentPractice')
    await p.waitForSelector('#practiceNotice')
    assert.match(await p.innerText('#practiceNotice'),/已跳过/)
    assert.ok(await p.isDisabled('#savePractice'))
    assert.deepEqual(errors,[])
    console.log('Multi-sheet selection, crop isolation, independent layout, ordering, pages, PDF and persistence passed')
  } finally {await browser.close()}
})()
