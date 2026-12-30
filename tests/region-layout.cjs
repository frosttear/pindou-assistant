const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    p.setDefaultTimeout(15000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8336/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      source.width=1000;source.height=1400
      const item=(x,y,text,w=120)=>({x:x+w/2,y,w,h:25,text,conf:1})
      const row=(y,...items)=>({type:'题干',y,items,keep:true})
      draft={w:1000,h:1400,rows:[
        row(160,item(170,160,'第一道题目',125)),
        {...row(290,item(55,290,'36×9='),item(340,290,'48×9='),item(770,290,'55×9=')),type:'算式',columns:3},
        {...row(430,item(180,430,'被忽略的字')),keep:false},
        row(730,item(120,730,'A. 左侧'),item(570,730,'第二栏')),
        row(1120,{...item(110,1120,'请填写'),ruleStart:250,underline:280},item(560,1120,'。',25))]}
      renderParts()
    })
    const coords=()=>p.evaluate(()=>$('paperPreview').regions.map(r=>[r.id,r.x,r.y]))
    const original=await coords()
    await p.tap('#showSource')
    await p.tap('#applyRegions')
    const mapped=await coords()
    const close=(a,b)=>assert.ok(Math.abs(a-b)<.2,a+' != '+b)
    assert.equal(mapped.length,8)
    assert.ok(!mapped.some(r=>r[0]===2))
    for(const [i,left] of [170,55,340,770,120,570,110,560].entries())
      close(mapped[i][1],42+left*511.28/1000)
    close(mapped[4][2],42+730*757.89/1400)
    await p.tap('#showLayout')
    assert.equal(await p.inputValue('#paperStyle'),'regions')
    await p.tap('#undoPage')
    assert.deepEqual(await coords(),original)
    await p.selectOption('#paperStyle','regions')
    await p.selectOption('#pageBlock','3')
    await p.getByLabel('左缩进').selectOption('2')
    const edited=await coords()
    assert.ok(edited[4][1]<mapped[4][1])
    assert.deepEqual(edited[1],mapped[1])
    await p.tap('#finishLayout')
    const result=await p.evaluate(async()=>{
      const c=document.createElement('canvas'),ctx=c.getContext('2d')
      const ys=[]
      const move=ctx.moveTo.bind(ctx)
      ctx.moveTo=(x,y)=>{ys.push(y);move(x,y)}
      nativeExam.preview(draft,c)
      const last=c.regions.at(-1)
      const blob=await nativeExam.pdf(structuredClone(draft))
      return [ys.at(-1)-last.y,blob.type]
    })
    assert.ok(result[0]>=6.49)
    assert.equal(result[1],'application/pdf')
    const pics=await p.evaluate(()=>{
      const rows=[150,700].map(x=>pictureRow({x,y:100,w:160,h:120}))
      const c=document.createElement('canvas')
      nativeExam.preview({w:1000,h:1400,rows,layout:{style:'regions',groups:rows.map(pageGroup)}},c)
      return c.regions.map(r=>[r.x+r.width/2,r.y])
    })
    close(pics[0][0],42+150*511.28/1000)
    close(pics[1][0],42+700*511.28/1000)
    close(pics[0][1],pics[1][1])
    assert.deepEqual(errors,[])
    console.log('Region anchors, ignored rows, undo, manual indentation, lowered underline and PDF passed')
  } finally {await browser.close()}
})()
