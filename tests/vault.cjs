const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    page.setDefaultTimeout(8000)
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(e))
    await page.route('https://model.example/**',route=>{
      requests.push(route.request().headers().authorization)
      return route.fulfill({json:{choices:[{message:{content:'[]'}}]}})
    })
    const pass='test password for vault',secret='fake-key-for-vault-test'
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await page.locator('#moreTools summary').click()
    await page.click('#configureModel')
    await page.fill('#modelUrl','https://model.example/v1')
    await page.fill('#modelName','mock-id')
    await page.fill('#modelKey',secret)
    await page.check('#rememberConfig')
    await page.fill('#savePassword',pass)
    await page.fill('#repeatPassword',pass)
    await page.click('#enableModel')
    await page.waitForSelector('#modelConfig',{state:'hidden'})
    const stored=await page.evaluate(()=>JSON.stringify(localStorage))
    assert.ok(stored.includes('exam.model.encrypted'))
    for(const s of [pass,secret,'model.example','mock-id']) assert.ok(!stored.includes(s))
    await page.reload()
    await page.evaluate(()=>document.querySelector('#moreTools').open=true)
    await page.click('#configureModel')
    await page.fill('#unlockPassword','wrong-pass')
    await page.click('#unlockConfig')
    await page.waitForFunction(()=>document.querySelector('#vaultNotice').textContent.includes('无法解锁'))
    assert.ok(await page.isDisabled('#enableModel'))
    await page.fill('#unlockPassword',pass)
    await page.click('#unlockConfig')
    await page.waitForSelector('#enableModel:enabled')
    assert.equal(await page.inputValue('#modelKey'),'')
    assert.equal(await page.inputValue('#modelName'),'mock-id')
    assert.equal(requests.length,0)
    await page.click('#enableModel')
    await page.evaluate(()=>{
      draft={w:760,h:1000,graphics:[],rows:[{type:'题干',keep:true,y:200,items:[{x:200,y:200,w:200,h:20,text:'练习',conf:1}]}]}
      renderParts()
      return modelReview.run()
    })
    assert.deepEqual(requests,['Bearer '+secret])
    await page.click('#configureModel')
    page.once('dialog',d=>d.accept())
    await page.click('#forgetConfig')
    assert.equal(await page.evaluate(()=>localStorage.getItem('exam.model.encrypted.v1')),null)
    const urls={
      openai:'https://api.openai.com/v1/chat/completions',
      minimax:'https://api.minimax.cn/v1/chat/completions',
      kimi:'https://api.moonshot.cn/v1/chat/completions',
      deepseek:'https://api.deepseek.com/chat/completions'
    }
    await page.reload()
    await page.evaluate(()=>document.querySelector('#moreTools').open=true)
    for(const [id,url] of Object.entries(urls)) {
      await page.click('#configureModel')
      await page.selectOption('#modelProvider',id)
      assert.equal(await page.inputValue('#modelUrl'),url)
      assert.equal(await page.inputValue('#modelKey'),'')
      await page.fill('#modelName',id+'-test')
      await page.fill('#modelKey',secret+id)
      await page.check('#rememberConfig')
      await page.fill('#savePassword',pass+id)
      await page.fill('#repeatPassword',pass+id)
      await page.click('#enableModel')
      await page.waitForSelector('#modelConfig',{state:'hidden'})
    }
    await page.reload()
    await page.evaluate(()=>document.querySelector('#moreTools').open=true)
    await page.click('#configureModel')
    for(const [id,url] of Object.entries(urls)) {
      await page.selectOption('#modelProvider',id)
      assert.ok(await page.isDisabled('#enableModel'))
      await page.fill('#unlockPassword',pass+id)
      await page.click('#unlockConfig')
      await page.waitForSelector('#enableModel:enabled')
      assert.equal(await page.inputValue('#modelName'),id+'-test')
      assert.equal(await page.inputValue('#modelUrl'),url)
    }
    await page.selectOption('#modelProvider','kimi')
    page.once('dialog',d=>d.accept())
    await page.click('#forgetConfig')
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('exam.model.encrypted.')).length),3)
    assert.deepEqual(errors,[])
    console.log('Encrypted save, reload, wrong password, unlock, mock usage, removal passed')
  } finally {await browser.close()}
})()
