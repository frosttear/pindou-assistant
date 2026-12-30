const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(pathToFileURL(process.cwd()+'/docs/exam.html').href)
    await page.locator('#moreTools summary').click()
    const data=await page.evaluate(()=>{
      const c=document.createElement('canvas')
      c.width=760
      c.height=1060
      const ctx=c.getContext('2d')
      ctx.fillStyle='#f5f5f5'
      ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle=ctx.strokeStyle='#222'
      for(let i=0;i<4;i++) {
        ctx.font=(15+i*2)+'px "Noto Sans CJK SC", sans-serif'
        ctx.fillText('小明今天买了三本书，一共花了多少钱？  24 + 18 = （      ）',90,120+i*48)
      }
      ctx.lineWidth=1.8
      ctx.stroke(new Path2D('M90 440 L105 459 L140 416 M180 456 L196 434 L192 467 M219 434 Q190 453 215 464 Q228 463 217 450 L207 449 M173 474 L316 477'))
      return c.toDataURL().split(',')[1]
    })
    await page.setInputFiles('#file',{name:'test.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})
    await page.waitForFunction(()=>raw.width===760)
    await page.check('#shape')
    await page.waitForFunction(()=>pending===null)
    const removed=await page.evaluate(()=>{
      const resultPixels=output.getImageData(0,0,760,1060).data
      function ratio(start,end) {
        let dark=0,removed=0
        for(let k=start*760*4;k<end*760*4;k+=4) if(raw.data[k]<130) {
          dark++
          if(resultPixels[k]>180) removed++
        }
        return removed/dark
      }
      return [ratio(60,300),ratio(400,470),ratio(471,500)]
    })
    console.log('Removed fraction for print, handwriting and rule',removed)
    assert.ok(removed[0]<.05 && removed[1]>.9 && removed[2]<.05)
    await page.uncheck('#shape')
    await page.waitForFunction(()=>pending===null)
    assert.ok(await page.isEnabled('#pen'))
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
})()
