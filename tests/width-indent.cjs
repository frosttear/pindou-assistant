const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    p.setDefaultTimeout(12000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8336/exam.html')
    const result=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const row=(type,y,texts)=>({type,y,keep:true,items:texts.map((text,i)=>({text,x:125+180*i,y,h:30,w:140,conf:1}))})
      draft={w:880,h:1230,rows:[row('题干',60,['提示:读题']),row('算式',120,['12+1','16+5','19+9','25+2']),
        {...row('拼音填空',260,['hǎo','lái']),columns:2},{...row('填空',340,['学校','班级']),columns:2}]}
      renderParts()
      return [readingWidths('他说:“你好!”'),readingWidths('时间:12:30，比值3:2'),readingWidths('Part: A'),
        readingWidths('老师提示:读题',[10,30,50,70,81,99,119]),readingWidths('老师提示:读题',[10,30,50,70,82,110,130])]
    })
    assert.deepEqual(result,['他说：“你好！”','时间：12:30，比值3:2','Part: A','老师提示:读题','老师提示：读题'])
    const header=await p.evaluate(()=>{
      const canvas=document.createElement('canvas')
      canvas.width=600;canvas.height=800
      const lines=[{text:'姓名',x:110,w:60},{text:':',x:146,w:9},{text:'学号',x:315,w:60}]
        .map(item=>({...item,y:100,h:28,conf:.99}))
      const doc=examLayout({w:600,h:800,lines,ctx:canvas.getContext('2d')},canvas)
      return doc.rows[0].items[0].text
    })
    assert.equal(header,'姓名： __________     学号 __________')
    await p.locator('.formula button').first().tap()
    await p.locator('#operatorChoices button').filter({hasText:'全角'}).tap()
    assert.equal(await p.locator('#parts input[type=text]').first().inputValue(),'提示：读题')
    assert.equal(await p.locator('.lineIndent:visible').count(),4)
    const x=id=>p.evaluate(id=>$('paperPreview').regions.filter(r=>r.id===id).map(r=>r.x),id)
    const set=(name,v)=>p.getByLabel(name).selectOption(v)
    await p.locator('.lineIndent').nth(1).tap()
    assert.equal(await p.inputValue('#pageBlock'),'1')
    await set('每行栏数','2')
    await set('调整行','1')
    const before=await x(1)
    await set('左缩进','3.5')
    const after=await x(1)
    assert.deepEqual(before.slice(0,2),after.slice(0,2))
    assert.ok(after[2]>before[2]+30)
    await p.click('#undoPage')
    assert.deepEqual(await x(1),before)
    for(const i of [2,3]){
      await p.click('#finishLayout')
      const start=await x(i)
      await p.locator('.lineIndent').nth(i).tap()
      await set('左缩进','2')
      assert.ok((await x(i))[0]>start[0]+10)
    }
    assert.deepEqual(errors,[])
    console.log('Colon width, switching symbols, line shortcuts and independent indents passed')
  }finally{await browser.close()}
})()
