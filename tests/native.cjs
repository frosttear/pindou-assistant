const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    page.setDefaultTimeout(120000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8000/exam.html')
    const data=await page.evaluate(()=>source.toDataURL().split(',')[1])
    await page.setInputFiles('#file',{name:'demo.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})
    await page.waitForFunction(()=>!!draft)
    await page.click('#save')
    await page.click('#showOriginal')
    const matchesSource=()=>page.evaluate(()=>$('paperPreview').toDataURL()===source.toDataURL())
    assert.ok(await matchesSource())
    await page.selectOption('#paperScale','200')
    await page.evaluate(()=>{const pane=$('paperPreview').parentElement;pane.scrollTop=90})
    await page.click('#showSource')
    assert.equal(await matchesSource(),false)
    await page.click('#showOriginal')
    assert.ok(await matchesSource())
    assert.ok(await page.evaluate(()=>{
      const pane=$('paperPreview').parentElement
      return pane.scrollTop>80 && $('paperScale').value==='200' &&
        $('showOriginal').getBoundingClientRect().bottom<=pane.getBoundingClientRect().top
    }))
    await page.selectOption('#paperScale','100')
    await page.click('#showPrint')
    const enabled=page.locator('#parts input[type=text]:enabled')
    assert.ok(await enabled.count()>3)
    await enabled.first().fill('练习卷')
    await page.click('#downloadPdf',{trial:true})
    const download=page.waitForEvent('download')
    await page.click('#downloadPdf')
    const file=await download
    assert.equal(file.suggestedFilename(),'demo-电子试卷.pdf')
    const bytes=require('node:fs').readFileSync(await file.path())
    assert.ok(bytes.toString('ascii',0,5)==='%PDF-')
    const meta=await page.evaluate(async()=>{
      const doc=await PDFLib.PDFDocument.load(await (await nativeExam.pdf(draft)).arrayBuffer())
      const page=doc.getPage(0)
      return [doc.getPageCount(),Math.round(page.getWidth()),Math.round(page.getHeight()),page.node.Resources().lookup(PDFLib.PDFName.of('Font')).keys().length]
    })
    assert.deepEqual(meta,[1,595,842,1])
    // Exercise both a warm browser back and a cold page reconstruction.
    await page.route('**/*.onnx',route=>route.abort())
    await page.goto('about:blank')
    await page.goBack()
    await page.waitForFunction(()=>draft && !$('proofBody').hidden)
    assert.equal(await enabled.first().inputValue(),'练习卷')
    await page.reload()
    await page.waitForFunction(()=>draft && !$('proofBody').hidden)
    assert.equal(await enabled.first().inputValue(),'练习卷')
    assert.equal(await page.evaluate(()=>fileName),'demo')
    assert.deepEqual(errors,[])
    console.log('Automatic recognition, review and A4 PDF passed')
  } finally {await browser.close()}
})()
