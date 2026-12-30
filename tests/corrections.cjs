const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
;(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await b.newPage()
    await page.goto(process.argv[2]||pathToFileURL(process.cwd()+'/docs/exam.html').href)
    const before='分栋一批 36件。',after='分拣一批 36件。'
    const results=await page.evaluate(({before,after})=>{
      const row={type:'题干',y:200,keep:true,items:[{x:300,y:200,w:200,h:30,text:before,conf:1}]}
      draft={w:960,h:1280,rows:[row]}
      renderParts()
      const check=text=>{
        const line={text:before,scores:Array(12).fill(.5)}
        compareReadings(line,{text,conf:1,scores:Array(12).fill(1)})
        return line.text
      }
      return [after,before+'字',before.slice(1),after.replace('36','35'),after.replace('一','二'),after.replace('。','！'),after.replace(' ','个')].map(check)
    },{before,after})
    assert.deepEqual(results,[after,...Array(6).fill(before)])
    await page.click('#save')
    await page.click('#assist summary')
    await page.fill('#reviewReply',JSON.stringify([{id:1,before,after:after+'字'},{id:1,before,after}]))
    await page.click('#readReview')
    assert.equal(await page.locator('#suggestions button').count(),1)
    await page.click('#suggestions button')
    assert.equal(await page.evaluate(()=>draft.rows[0].items[0].text),after)
    await page.evaluate(()=>{
      const item=draft.rows[0].items[0]
      item.text='湘合运算专项练习'
      item.scores=[.4]
      compareReadings(item,{text:'混合运算专项练习',scores:[.93],conf:.98})
      renderParts()
    })
    assert.deepEqual(await page.locator('.reading mark').allTextContents(),['湘','混'])
    assert.deepEqual(await page.evaluate(()=>readingDiff('苹果12个','苹12件').filter(([a,b])=>a!==b)),[['果',null],['个','件']])
    assert.deepEqual(await page.evaluate(()=>readingDiff('红花','红🌸花')), [['红','红'],[null,'🌸'],['花','花']])
    const title=page.locator('#parts input[type=text]')
    assert.equal(await title.inputValue(),'混合运算专项练习')
    await page.click('.reading button')
    assert.equal(await title.inputValue(),'湘合运算专项练习')
    await page.click('.reading button')
    assert.equal(await title.inputValue(),'混合运算专项练习')
    await title.fill('混合运算专项练习2')
    assert.ok(await page.isHidden('.reading button'))
    console.log('Equal-length Chinese correction and protected characters passed')
  } finally {await b.close()}
})()
