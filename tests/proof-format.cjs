const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844}})
    p.setDefaultTimeout(12000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const before='小明买了一个苹累和一个桔了。',after='小明买了一个苹果和一个桔子。'
    await p.route('https://model.example/**',route=>route.fulfill({json:{choices:[{message:{
      content:JSON.stringify([{id:2,before,after}])
    }}]}}))
    await p.evaluate(async before=>{
      await nativeExam.fonts()
      const w=900,h=1300,canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
      const rows=['数学练习',before,'这是一段文字','这是下一段','日期与时间','请仔细观察','计算结果','最后一行'].map((text,i)=>{
        const size=i?28:50,y=80+i*150,span=text.length*size
        const left=i===0?(w-span)/2:i===4?w-80-span:i===2?136:80
        ctx.fillStyle='black';ctx.font=size+'px ExamPrint'
        ctx.fillText(text,left,y+size*.35)
        return {type:i?'题干':'标题',keep:true,y,items:[{x:left+span/2,y,w:span,h:size+8,text,conf:1}]}
      })
      nativeExam.recognize=async()=>({words:{w,h,rows},ctx})
      await openFile(new File([await new Promise(r=>canvas.toBlob(r))],'example.png',{type:'image/png'}))
    },before)
    await p.waitForFunction(()=>draft && !scanController)
    const formats=await p.evaluate(()=>{
      const rows=printableGroups(draft)
      examFormat.apply(rows,draft)
      return [rows[0].autoAlign,rows[0].autoBold,rows[2].autoIndent,rows[4].autoAlign]
    })
    assert.deepEqual(formats,['center',true,2,'right'])
    await p.click('#proofModel')
    await p.fill('#modelUrl','https://model.example/v1')
    await p.fill('#modelName','mock')
    await p.fill('#modelKey','only-for-test')
    await p.click('#enableModel')
    await p.waitForFunction(()=>document.querySelectorAll('.modelDiff mark').length===2)
    const green=()=>p.evaluate(()=>{
      const canvas=$('paperPreview')
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      let count=0
      for(let i=0;i<pixels.length;i+=4) if(pixels[i]===128 && pixels[i+1]===237 && pixels[i+2]===208) count++
      return count
    })
    const changed=await green()
    assert.ok(changed>0)
    await p.click('#showCompare')
    const coords=()=>p.evaluate(()=>['paperPreview','comparePhoto'].map(id=>{
      const el=$(id).parentElement,r=el.getBoundingClientRect()
      return [r.x,r.y,r.width,r.height,el.scrollTop]
    }))
    const phone=await coords()
    assert.ok(phone[1][1]>phone[0][1] && phone[0][3]>80)
    await p.selectOption('#paperScale','200')
    await p.evaluate(()=>$('paperPreview').parentElement.scrollTop=330)
    await p.waitForFunction(()=>$('comparePhoto').parentElement.scrollTop>150)
    await p.evaluate(()=>$('comparePhoto').parentElement.scrollTop=620)
    await p.waitForFunction(()=>$('paperPreview').parentElement.scrollTop>490)
    await p.setViewportSize({width:1300,height:900})
    const desktop=await coords()
    assert.ok(desktop[1][0]>desktop[0][0])
    await p.click('#modelChanges summary')
    await p.locator('#modelChanges button').first().click()
    assert.equal(await p.locator('.modelDiff mark').count(),1)
    assert.ok(await green()>0 && await green()<changed)
    assert.equal(await p.evaluate(()=>draft.rows[1].items[0].text),before.replace('累','果'))
    await p.evaluate(()=>recentExams.save())
    await p.reload()
    await p.waitForFunction(()=>draft && paperView==='compare' && document.querySelector('.modelDiff mark'))
    assert.equal(await p.locator('#modelChanges button').count(),1)
    await p.click('#undoModel')
    assert.equal(await p.evaluate(()=>draft.rows[1].items[0].text),before)
    assert.equal(await p.locator('.modelDiff').count(),0)
    assert.equal(await green(),0)
    const wide=await p.evaluate(async()=>{
      const file=await nativeExam.pdf(draft,source)
      const pdf=await PDFLib.PDFDocument.load(await file.arrayBuffer())
      return [pdf.getPageCount(),Math.round(pdf.getPage(0).getWidth())]
    })
    assert.deepEqual(wide,[1,1191])
    await p.click('#showPrint')
    await p.click('#showLayout')
    await p.getByLabel('字体',{exact:false}).first().selectOption('serif')
    await p.getByLabel('左缩进').selectOption('2')
    assert.ok(await p.evaluate(async()=> (await nativeExam.pdf(draft)).size>10000))
    assert.deepEqual(errors,[])
    console.log('Format detection, linked comparison, highlighted individual undo, reload and export passed')
  } finally {await browser.close()}
})()
