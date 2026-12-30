const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
;(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await b.newPage({viewport:{width:390,height:844}})
    await page.goto(process.argv[2]||pathToFileURL(process.cwd()+'/docs/exam.html').href)
    await page.evaluate(()=>{
      draft={w:960,h:1280,graphics:[],rows:[{y:200,type:'算式',keep:true,
        items:[{x:300,y:200,w:200,h:30,text:'68+185+5+32',conf:1}]}]}
      renderParts()
    })
    await page.click('#save')
    await page.locator('.formula button').nth(1).click()
    await page.locator('#operatorChoices').getByText('÷',{exact:true}).click()
    assert.equal(await page.locator('#parts input[type=text]').inputValue(),'68+185÷5+32')
    assert.equal(await page.evaluate(()=>draft.rows[0].items[0].text),'68+185÷5+32')
    await page.locator('.formula button').first().click()
    await page.click('#cancelSymbol')
    assert.equal(await page.locator('#parts input[type=text]').inputValue(),'68+185÷5+32')
    console.log('Single symbol replacement and cancel passed')
  } finally {await b.close()}
})()
