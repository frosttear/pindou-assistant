const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const page=await browser.newPage()
    page.setDefaultTimeout(100000)
    const files=[]
    await page.route(/\.(onnx|wasm|ttf|txt)$/,route=>{
      files.push(route.request().url().split('/').pop())
      return files.length<=5?route.continue():route.abort()
    })
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    for(let i=0;i<2;i++) {
      if(i) {
        const url=new URL(page.url())
        url.searchParams.set("v","1.2")
        await page.goto(url.href)
      }
      await page.evaluate(()=>startLayout())
      assert.ok(await page.evaluate(()=>draft?.rows.length>0))
      assert.equal(files.length,5)
    }
    console.log('Two OCR scans across page query changes, one request per binary',files)
  } finally {await browser.close()}
})()
