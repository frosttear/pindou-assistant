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
    await p.evaluate(async()=>{
      nativeExam.recognize=async()=>({words:{w:400,h:540,rows:[1,2].map(n=>({type:n===1?'标题':'题干',y:n*60,keep:true,items:[{text:'例题'+n,x:80,y:n*60,w:100,h:20,conf:1}]}))}})
      window.files=await Promise.all(Array.from({length:6},async(_,i)=>{
        const c=document.createElement('canvas')
        c.width=400;c.height=540
        c.getContext('2d').fillRect(60,50,35+i,16)
        return new File([await new Promise(r=>c.toBlob(r))],'试卷.png',{type:'image/png'})
      }))
      await openFile(files[0])
    })
    await p.waitForFunction(()=>draft&&!scanController&&$('recentCount').textContent==='1')
    await p.waitForFunction(()=>$('recentList').textContent.includes('例题1'))
    await p.locator('#parts input[type=text]').first().fill('修改后')
    await p.waitForFunction(()=>$('recentList').textContent.includes('修改后'))
    await p.locator('#parts input[type=checkbox]').last().uncheck()
    await p.click('#showLayout')
    await p.selectOption('#paperMargin','60')
    await p.click('#showOriginal')
    await p.selectOption('#paperScale','150')
    await p.evaluate(()=>openFile(new File([files[0]],'改名.png',{type:'image/png'})))
    const state=()=>p.evaluate(()=>[fileName,draft.rows[0].items[0].text,draft.rows[1].keep,draft.layout.margin,paperView,$('paperScale').value,$('recentCount').textContent])
    const expected=['改名','修改后',false,60,'original','150','1']
    assert.deepEqual(await state(),expected)
    await p.evaluate(async()=>{await openFile(files[1])})
    await p.waitForFunction(()=>draft&&!scanController&&$('recentCount').textContent==='2')
    await p.click('#recent summary')
    assert.ok(await p.locator('#recentList').getByRole('button',{name:/修改后.*改名.png/}).count())
    await p.getByText('改名.png',{exact:false}).last().click()
    await p.waitForFunction(()=>fileName==='改名'&&paperView==='original')
    expected[6]='2'
    assert.deepEqual(await state(),expected)
    await p.reload()
    await p.waitForFunction(()=>draft && paperView==='original')
    assert.deepEqual(await state(),expected)
    await p.evaluate(async()=>{
      nativeExam.recognize=async input=>({words:{w:input.width,h:input.height,rows:[]}})
      for(let i=0;i<6;i++) {
        const c=document.createElement('canvas')
        c.width=300+i;c.height=420
        await openFile(new File([await new Promise(r=>c.toBlob(r))],'x.png',{type:'image/png'}))
        while(scanController) await new Promise(r=>setTimeout(r,10))
        await recentExams.save()
      }
      await recentExams.save()
      await recentExams.refresh()
    })
    assert.equal(await p.locator('#recentList>div').count(),5)
    p.on('dialog',d=>d.accept())
    assert.ok((await p.textContent('#recentList')).includes('x.png'))
    await p.click('#recent summary')
    await p.locator('#recentList>div button:last-child').first().click()
    await p.waitForFunction(()=>$('recentCount').textContent==='4')
    await p.click('#clearRecent')
    await p.waitForFunction(()=>$('recentCount').textContent==='0')
    assert.deepEqual(errors,[])
    console.log('Renamed duplicate, different file, reopen, reload, edits, eviction and deletion passed')
  } finally {await browser.close()}
})()
