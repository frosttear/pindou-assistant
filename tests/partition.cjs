const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8000/exam.html')
    assert.equal(await page.locator('#partition').count(),0)
    await page.route('**/*.wasm',async route=>{
      await new Promise(resolve=>setTimeout(resolve,1800))
      await route.abort()
    })
    await page.click('#save')
    await page.click('#stopScan')
    await page.waitForSelector('#retryScan')
    await page.click('#retryScan')
    await page.waitForSelector('#stopScan')
    await page.click('#stopScan')
    await page.waitForSelector('#retryScan')
    await page.click('#moreTools summary')
    await page.click('#closeProof')
    assert.ok(await page.isVisible('#rescan'))
    assert.equal(await page.textContent('#returnProof'),'用原图重试')
    await page.evaluate(()=>{
      loadSheet(760,1000,c=>{
        c.fillStyle='black'
        c.fillRect(140,100,30,10)
        c.fillRect(140,200,30,10)
      })
      const rows=[105,205].map((y,i)=>({y,type:i?'答题区':'题干',keep:!i,
        items:[{x:155,y,w:45,h:20,text:'测试',conf:1}]}))
      draft={rows,w:760,h:1000,graphics:[]}
      syncRegions()
      renderParts()
    })
    const pixels=()=>page.evaluate(()=>[105,205].map(y=>output.getImageData(150,y,1,1).data[0]))
    assert.deepEqual(await pixels(),[0,255])
    await page.click('#save')
    await page.locator('#parts input[type=checkbox]').last().check()
    assert.deepEqual(await pixels(),[0,0])
    await page.locator('#parts input[type=checkbox]').last().uncheck()
    assert.deepEqual(await pixels(),[0,255])
    assert.deepEqual(errors,[])
    console.log('Default partition, mask, restoration, stop and retry passed')
  } finally {await browser.close()}
})()
