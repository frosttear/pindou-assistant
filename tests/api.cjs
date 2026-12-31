const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[],calls=[]
    page.on('pageerror',e=>errors.push(e))
    const before='分栋一批 36件。',after='分拣一批 36件。'
    await page.route('https://model.example/**',async route=>{
      const req=route.request()
      calls.push([req.url(),req.headers().authorization,req.postDataJSON()])
      const edits=[after+'字',after.replace('36','35'),after.replace('一','二'),after].map(after=>({id:1,before,after}))
      await route.fulfill({json:{choices:[{message:{content:JSON.stringify(edits)}}]}})
    })
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await page.locator('#moreTools summary').click()
    await page.evaluate(async before=>{
      nativeExam.recognize=async()=>({})
      nativeExam.fonts=async()=>{}
      examLayout=()=>({w:760,h:1000,graphics:[],rows:[before,'学 号 123','答案','隐藏'].map((text,i)=>({
        type:i===2?'答题区':'题干',keep:i!==3,y:100+i*50,items:[{text,x:200,y:100+i*50,w:200,h:25,conf:1}]
      }))})
      await startLayout()
    },before)
    assert.equal(calls.length,0)
    await page.click('#configureModel')
    await page.fill('#modelName','mock')
    await page.fill('#modelUrl','http://model.example/v1')
    await page.fill('#modelKey','test-only')
    assert.ok(await page.isDisabled('#enableModel'))
    await page.fill('#modelUrl','https://model.example/v1')
    assert.equal(await page.inputValue('#modelKey'),'')
    await page.fill('#modelKey','test-only')
    await page.click('#enableModel')
    const wait=()=>page.waitForFunction(()=>document.querySelector('#modelStatus').textContent.includes('已修正 1 条，跳过 3 条'))
    await wait()
    assert.equal(calls[0][0],'https://model.example/v1/chat/completions')
    assert.equal(calls[0][1],'Bearer test-only')
    assert.deepEqual(JSON.parse(calls[0][2].messages[1].content),[{id:1,text:before}])
    assert.equal(await page.inputValue('#modelKey'),'')
    await page.click('#save')
    const field=page.locator('#parts input[type=text]').first()
    assert.equal(await field.inputValue(),after)
    await page.click('#undoModel')
    assert.equal(await field.inputValue(),before)
    await page.evaluate(()=>startLayout())
    await wait()
    assert.equal(calls.length,2)
    await field.fill('手动修改')
    await page.click('#undoModel')
    assert.equal(await field.inputValue(),'手动修改')
    await page.evaluate(()=>startLayout())
    assert.equal(await field.inputValue(),'手动修改')
    assert.equal(calls.length,2)
    await page.evaluate(async()=>{
      const original=window.fetch
      window.fetch=()=>new Promise(resolve=>window.finishOld=()=>resolve({ok:true,json:()=>({choices:[{message:{content:'[]'}}]})}))
      await startLayout(source,false)
      window.fetch=original
      await startLayout(source,false)
    })
    await wait()
    await page.evaluate(()=>finishOld())
    assert.equal(await field.inputValue(),after)
    await page.evaluate(()=>{
      const schedule=window.setTimeout,original=window.fetch
      window.setTimeout=(fn,ms)=>schedule(fn,ms===45000?5:ms)
      window.fetch=(_,opts)=>new Promise((_,reject)=>opts.signal.onabort=()=>reject(new Error()))
      modelReview.run()
      window.setTimeout=schedule
      window.fetch=original
    })
    await page.waitForFunction(()=>document.querySelector('#modelStatus').textContent.includes('超时'))
    assert.ok(await page.isEnabled('#downloadPdf'))
    await page.click('#proofModel')
    await page.click('#clearModel')
    await page.evaluate(()=>startLayout())
    assert.equal(calls.length,3)
    assert.deepEqual(errors,[])
    console.log('Mobile opt-in, filtering, equal length, undo, automatic rerun and disable passed')
  } finally {await browser.close()}
})()
