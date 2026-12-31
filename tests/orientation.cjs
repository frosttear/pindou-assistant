const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const b=await chromium.launch()
  try {
    const p=await b.newPage({viewport:{width:390,height:844}})
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    assert.ok(await p.isHidden('#ink') && await p.isHidden('#tools'))
    const angles=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const c=document.createElement('canvas')
      c.width=900;c.height=630
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,900,630)
      ctx.fillStyle='black';ctx.font='24px ExamPrint'
      for(let i=1;i<12;i++)ctx.fillText(i+'. 计算下面各题，请在括号里填写合适的单位。',70,i*50)
      return [-1,0,1,2].map(turn=>{
        const copy=document.createElement('canvas')
        copy.width=turn%2?630:900;copy.height=turn%2?900:630
        drawTurn(copy.getContext('2d'),c,900,630,turn)
        return {side:sideways(copy),url:copy.toDataURL().split(',')[1]}
      })
    })
    assert.deepEqual(angles.map(a=>a.side),[true,false,true,false])
    for(const i of [0,2]) {
      await p.setInputFiles('#file',{name:'turn'+i+'.png',mimeType:'image/png',buffer:Buffer.from(angles[i].url,'base64')})
      await p.waitForFunction(i=>fileName==='turn'+i && draft && !scanController,i,{timeout:100000})
      assert.ok(await p.evaluate(()=>source.width===900 && draft.w>draft.h && draft.rows.some(r=>r.text.includes('计算下面各题'))))
    }
    await p.click('#moreTools summary')
    assert.equal(await p.locator('#partition').count(),0)
    p.on('dialog',d=>d.accept())
    await p.click('#turnRight')
    assert.equal(await p.evaluate(()=>source.width),630)
    await p.click('#turnLeft')
    assert.equal(await p.evaluate(()=>source.width),900)
    await p.waitForFunction(()=>draft && !scanController,null,{timeout:100000})
    await p.click('#moreTools summary')
    await p.waitForSelector('#tools',{state:'hidden'})
    console.log('Sideways uploads, manual rotation and collapsed tools passed')
  } finally {await b.close()}
})()
