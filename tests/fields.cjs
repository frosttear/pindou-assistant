const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage()
    page.on('pageerror',console.error)
    await page.goto(process.argv[2]||pathToFileURL(process.cwd()+'/docs/exam.html').href)
    await page.locator('#moreTools summary').click()
    await page.evaluate(()=>{
      loadSheet(760,1050,c=>{
        c.fillStyle='#111'
        c.font='18px "Noto Serif CJK SC", serif'
        c.fillText('姓名',150,90)
        c.fillText('学号',315,90)
        c.fillText('55',380,90)
        c.fillText('小明',210,90)
        c.lineWidth=1
        c.strokeStyle='#333'
        c.strokeRect(300.5,180.5,20,20)
        c.strokeRect(300.5,240.5,20,20)
        c.fillStyle='#fff'
        c.fillRect(307,239,5,3)
        c.lineWidth=2
        c.stroke(new Path2D('M304 190 L310 196 L318 177'))
      })
    })
    await page.check('#shape')
    await page.waitForFunction(()=>pending===null)
    const stats=()=>page.evaluate(()=>{
      const count=(x,y,w,h)=>output.getImageData(x,y,w,h).data.filter((v,i)=>i%4===0 && v<160).length
      return {name:count(210,70,40,25),id:count(380,70,30,25),label:count(150,70,40,25),
        tick:count(303,183,15,15),gap:count(307,239,5,3)}
    })
    const s=await stats()
    console.log(s)
    assert.ok(s.name===0 && s.id===0 && s.label>30)
    assert.equal(s.tick,0)
    assert.ok(s.gap>=5)
    // Simulate an identity-field guess that also overlaps a printed line.
    await page.evaluate(()=>{
      const item={x:230,y:82,w:42,h:24,text:'请填空'}
      regionsMask=buildRegionMask({w:760,h:1050,rows:[{type:'题干',keep:true,items:[item]}]},source)
      processSheet()
    })
    const protectedLine=await stats()
    assert.ok(protectedLine.name>20 && protectedLine.id===0 && protectedLine.tick===0)
    await page.evaluate(()=>{regionsMask=null})
    for(const id of ['identity','ticks','boxes']) await page.uncheck('#'+id)
    await page.waitForFunction(()=>pending===null)
    const original=await stats()
    assert.ok(original.name>20 && original.id>10 && original.tick>5 && original.gap===0)
    for(const tool of ['补线','补框']) {
      await page.getByText(tool,{exact:true}).click()
      const r=await page.locator('#result').boundingBox()
      await page.mouse.move(r.x+r.width*.3,r.y+r.height*.4)
      await page.mouse.down()
      await page.mouse.move(r.x+r.width*.6,r.y+r.height*.6)
      await page.mouse.up()
      const changed=()=>page.evaluate(()=>output.getImageData(200,400,300,300).data.some((v,i)=>i%4===0 && v<210))
      assert.ok(await changed())
      await page.click('#undo')
      assert.ok(!await changed())
    }
  } finally {await browser.close()}
})()
