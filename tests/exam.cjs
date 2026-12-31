const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', e=>errors.push(e))
    await page.goto(process.argv[2] || pathToFileURL(process.cwd()+'/docs/index.html').href)
    await page.click('.exam-link')
    await page.locator('#moreTools summary').click()
    // This test isolates the photo editor from the OCR model download.
    await page.evaluate(()=>{nativeExam.recognize=async()=>({words:{rows:[],w:600,h:800}})})
    const data = await page.evaluate(()=>{
      const c=document.createElement('canvas')
      c.width=600
      c.height=800
      const ctx=c.getContext('2d')
      ctx.fillStyle='white'
      ctx.fillRect(0,0,600,800)
      ;['black','#1245bc','#ef3030','#aaa'].forEach((color,i)=>{
        ctx.fillStyle=color
        ctx.fillRect(80+i*120,385,12,30)
      })
      ;['#192131','#171a21','#202327','#222222','#163252','#9b9fa5'].forEach((color,i)=>{
        ctx.fillStyle=color
        ctx.fillRect(40+i*90,280,9,40)
      })
      return c.toDataURL().split(',')[1]
    })
    await page.setInputFiles('#file',{name:'sheet.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('600'))
    if(new URL(page.url()).protocol!=='file:') {
      await page.waitForFunction(()=>draft && !scanController)
      await page.click('#closeProof')
    }
    const pixels=()=>page.evaluate(()=>[86,206,326,446].map(x=>document.querySelector('#result').getContext('2d').getImageData(x,400,1,1).data[0]))
    assert.deepEqual(await pixels(),[0,255,255,255])
    const penPixels=()=>page.evaluate(()=>[44,134,224,314,404,494].map(x=>
      document.querySelector('#result').getContext('2d').getImageData(x,300,1,1).data[0]))
    async function checkPen(expected) {
      await page.waitForFunction(()=>pending===null)
      assert.deepEqual(await penPixels(),expected)
    }
    await page.uncheck('#ink')
    await page.uncheck('#pencil')
    await checkPen([255,255,32,34,255,255])
    await page.selectOption('#sensitivity','5')
    await checkPen([255,255,255,34,255,255])
    await page.uncheck('#pen')
    await checkPen([25,23,32,34,22,155])
    assert.ok(await page.isDisabled('#sensitivity'))
    await page.check('#ink')
    await page.check('#pencil')
    await page.waitForFunction(()=>pending===null)
    let box
    await page.getByText('还原笔',{exact:true}).click()
    box=await page.locator("#result").boundingBox()
    await page.mouse.click(box.x+206/600*box.width,box.y+box.height/2)
    assert.deepEqual(await pixels(),[0,18,255,255])
    await page.click('#undo')
    await page.getByText('橡皮擦',{exact:true}).click()
    box=await page.locator("#result").boundingBox()
    await page.mouse.click(box.x+86/600*box.width,box.y+box.height/2)
    assert.deepEqual(await pixels(),[255,255,255,255])
    await page.uncheck('#ink')
    await page.waitForFunction(()=>pending===null)
    assert.deepEqual(await pixels(),[255,18,239,255])
    await page.click('#clear')
    assert.deepEqual(await pixels(),[0,18,239,255])
    await page.setViewportSize({width:375,height:812})
    if(new URL(page.url()).protocol!=='file:') await page.evaluate(()=>recentExams.save())
    await page.reload()
    if(await page.evaluate(()=>location.protocol!=='file:' && !!history.state?.examId)) {
      await page.waitForFunction(()=>draft && !scanController)
      await page.locator('#moreTools summary').click()
      await page.click('#closeProof')
    }
    await page.click('#plus')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375)
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
})()
