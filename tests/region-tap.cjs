const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    page.setDefaultTimeout(16000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await page.evaluate(async()=>{
      await nativeExam.fonts()
      const w=760,h=1000
      loadSheet(w,h,c=>{
        c.fillStyle='black'
        c.fillRect(212,893,7,15)
        c.fillRect(290,893,7,15)
      })
      const box=(x,y,text,conf=.43,width=18)=>({x,y,w:width,h:20,text:trimReading(text),conf})
      const lines=[box(290,90,'  数学应用题  ',1,480),box(290,135,'两种方法计算',1,480),
        box(290,180,'根据题意填空',1,480),box(345,335,'  ）'),box(315,420,'（　 ） 。'),
        box(215,900,'('),box(295,900,'  ）。')]
      draft=examLayout({w,h,lines,ctx:original},source)
      const last=draft.rows.at(-1)
      renderParts()
      const boxes=$('paperPreview').regions.slice(-2)
      return [draft.rows.map(r=>r.keep),last.items.map(i=>i.text),draft.rows[3].items[0].text,
        boxes[1].x-boxes[0].x-boxes[0].width]
    })
    assert.deepEqual(result[0],Array(6).fill(true))
    assert.deepEqual(result[1],['(','  ）。'])
    assert.equal(result[2],'  ）')
    assert.ok(result[3]>12)
    const check=page.locator('#parts input[type=checkbox]').last()
    await check.uncheck()
    await page.click('#showSource')
    await page.selectOption('#paperScale','200')
    const tap=async x=>{
      const point=await page.evaluate(x=>{
        const c=$('paperPreview'),pane=c.parentElement
        pane.scrollTop=pane.scrollHeight
        pane.scrollLeft=80
        const r=c.getBoundingClientRect()
        return [r.left+x*r.width/draft.w,r.top+900*r.height/draft.h]
      },x)
      await page.touchscreen.tap(...point)
    }
    await tap(295)
    await page.waitForFunction(()=>draft.rows.at(-1).keep)
    assert.ok(await check.isChecked())
    assert.equal(await page.evaluate(()=>output.getImageData(215,900,1,1).data[0]),0)
    await tap(215)
    await page.waitForFunction(()=>!draft.rows.at(-1).keep)
    assert.ok(!await check.isChecked())
    await tap(295)
    await page.waitForFunction(()=>draft.rows.at(-1).keep)
    await page.click('#showPrint')
    assert.equal(await page.evaluate(()=>printableGroups(draft).at(-1).items.length),2)
    assert.deepEqual(errors,[])
    console.log('Low-confidence blanks, leading spaces, mobile tap, zoom, mask and reflow passed')
  } finally {await browser.close()}
})()
