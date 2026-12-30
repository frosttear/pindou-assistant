const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const b=await chromium.launch()
  try {
    const p=await b.newPage({viewport:{width:390,height:844}})
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await p.evaluate(()=>{
      draft={w:960,h:1280,graphics:[],rows:['【Unit 12】','12. 计算','3.14 是圆周率的近似值','300 米'].map((text,i)=>({
        y:200+i*60,type:i?'题干':'单元',keep:true,items:[{x:300,y:200+i*60,w:200,h:30,text,conf:1}]
      }))}
      renderParts()
    })
    await p.click('#save')
    const field=i=>p.locator('#parts input[type=text]').nth(i).inputValue()
    async function set(i,pattern,number) {
      const m=p.locator('.marker').nth(i)
      const original=await field(i)
      await m.locator('summary').click()
      await m.locator('select').selectOption(pattern)
      if(number) await m.locator('input').fill(number)
      assert.equal(await field(i),original)
      await m.locator('button').click()
    }
    await set(0,'[#]')
    assert.equal(await field(0),'[Unit 12]')
    await set(1,'（#）')
    assert.equal(await field(1),'（12） 计算')
    await set(1,'①')
    assert.equal(await field(1),'⑫ 计算')
    await set(2,'#.','8')
    assert.equal(await field(2),'8. 3.14 是圆周率的近似值')
    await set(2,'none')
    assert.equal(await field(2),'3.14 是圆周率的近似值')
    assert.equal(await field(3),'300 米')
    console.log('Heading and question style selection, preview and decimal preservation passed')
  } finally {await b.close()}
})()
