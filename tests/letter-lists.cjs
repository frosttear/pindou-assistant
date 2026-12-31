const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844}})
    await p.goto(process.argv[2]||'http://127.0.0.1:8334/exam.html')
    const result=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const w=900,h=1200,canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
      const lines=[]
      const add=(x,y,text,width=160)=>lines.push({x:x+width/2,y,w:width,h:28,text,conf:.99,slope:0})
      add(60,65,'1.选出正确的描述。',300)
      add(96,110,'a.第一句话')
      add(128,146,'继续说明。')
      add(100,182,'Ｂ．另一句话')
      add(95,222,'（c）最后一句')
      add(60,295,'2.选出合适的搭配。',300)
      for(const [k,letter] of ['D','E','F'].entries()) {
        add(98+k*2,336+k*42,letter+'、左边'+k)
        add(360-k,336+k*42,'中间'+k)
        add(630+k,336+k*42,'右边'+k)
      }
      add(80,520,'A.东');add(310,520,'B.南');add(540,520,'C.西')
      add(80,630,'A.孤立字母');add(80,670,'C.跳号')
      add(80,770,'Apple');add(80,810,'Banana')
      draft=examLayout({lines,w,h,ctx},canvas)
      const ink=$('paperPreview').getContext('2d'),paint=ink.fillText.bind(ink),pos={}
      ink.fillText=(s,x,y,...args)=>{pos[s]=[x,ink.font];paint(s,x,y,...args)}
      renderParts()
      return {pos,labels:draft.rows.map(examStructure.label),original:draft.rows[1].items[0].text}
    })
    const {pos,labels}=result
    assert.equal(labels.filter(l=>l==='字母选项').length,7)
    assert.ok(labels.includes('选项'))
    assert.equal(result.original,'a.第一句话')
    for(const marker of ['Ｂ．','（c）']) assert.deepEqual(pos[marker],pos['a.'])
    for(const body of ['继续说明。','另一句话','最后一句']) assert.deepEqual(pos[body],pos['第一句话'])
    for(const col of ['左边','中间','右边']) for(const i of [1,2]) assert.deepEqual(pos[col+' '+i],pos[col+' 0'])
    assert.ok(pos['左边 0'][0]<pos['中间 0'][0] && pos['中间 0'][0]<pos['右边 0'][0])
    const editor=p.locator('.marker').nth(1)
    await editor.locator('summary').click()
    await editor.locator('select').selectOption('[#]')
    await editor.locator('button').click()
    assert.equal(await p.evaluate(()=>draft.rows[1].items[0].text),'[a] 第一句话')
    await p.click('#showLayout')
    await p.selectOption('#pageBlock','1')
    await p.getByLabel('序号段落').selectOption('plain')
    assert.equal(await p.evaluate(()=>$('paperPreview').regions.filter(r=>r.id===1).length),1)
    await p.getByLabel('序号段落').selectOption('letter')
    assert.equal(await p.evaluate(()=>$('paperPreview').regions.filter(r=>r.id===1).length),2)
    console.log('Letter lists, continuations, full-width, mixed case, three columns, negatives and manual override passed')
  } finally {await browser.close()}
})()
