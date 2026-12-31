// Exercise per-question controls in both tabs, and compare actual page
// positions and the exported Word paragraph spacing, in twips.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const readDocx=require('./read-docx.cjs')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    p.setDefaultTimeout(15000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8681/exam.html')
    await p.evaluate(async()=>{
      const rows=['1.甲题','2.乙题','3.丙题'].map((text,i)=>({type:'题干',y:50+i*60,keep:true,
        items:[{text,x:200,y:50+i*60,w:250,h:22,conf:1}]}))
      nativeExam.recognize=async()=>({words:{w:400,h:560,formatMeasured:true,rows}})
      const c=document.createElement('canvas')
      c.width=400;c.height=560
      await openFile(new File([await new Promise(r=>c.toBlob(r))],'题后留白.png',{type:'image/png'}))
    })
    const open=async()=>{
      await p.waitForFunction(()=>draft&&!scanController&&!$('downloadPdf').disabled)
      await p.evaluate(()=>{
        const build=practiceBook.build
        practiceBook.build=async(...args)=>window.latest=await build(...args)
        window.savedDraft=JSON.stringify(draft)
      })
      await p.tap('#openPractice')
    }
    await open()
    const positions=async()=>{
      await p.waitForFunction(()=>!$('savePractice').disabled)
      return p.evaluate(()=>latest.practicePages[0].blocks.filter(b=>b.text.includes('题')&&!b.bookLabel).map(b=>b.y))
    }
    const pick=p.locator('#practiceList .question-space select')
    const order=p.locator('#practiceOrder .question-space select')
    assert.equal(await pick.count(),0)
    await p.tap('#practiceAll')
    assert.equal(await pick.count(),3)
    const initial=await positions()
    await pick.first().selectOption('150')
    await pick.nth(1).selectOption('0')
    await p.selectOption('#practiceGap','80')
    const moved=await positions()
    assert.equal(moved[1]-initial[1],150-36)
    assert.equal(moved[2]-initial[2],150-36-36)
    await p.tap('#practiceLayout')
    assert.deepEqual(await order.evaluateAll(nodes=>nodes.map(n=>n.value)),['150','0',''])
    await order.nth(1).selectOption('80')
    assert.equal((await positions())[2]-moved[2],80)
    await p.tap('#practicePick')
    assert.equal(await pick.nth(1).inputValue(),'80')
    const [file]=await Promise.all([p.waitForEvent('download'),p.tap('#savePracticeWord')])
    const xml=readDocx(await file.path(),0)
    const before=Array.from(xml.matchAll(/w:before="(\d+)"/g),m=>Number(m[1]))
    assert.equal(before.at(-2)-before.at(-1),(150-80)*20)
    await p.tap('#closePractice')
    assert.ok(await p.evaluate(()=>JSON.stringify(draft)===window.savedDraft))
    await p.reload()
    await open()
    await positions()
    assert.equal(await pick.first().inputValue(),'150')
    await p.tap('#practiceLayout')
    await p.locator('#practiceOrder>div').first().getByText('下移').tap()
    assert.equal(await order.nth(1).inputValue(),'150')
    await order.nth(1).selectOption('')
    await p.selectOption('#practiceGap','36')
    await positions()
    await p.tap('#practicePick')
    assert.equal(await pick.first().inputValue(),'')
    assert.equal(await pick.nth(1).inputValue(),'80')
    assert.deepEqual(errors,[])
    console.log('Individual answer gaps, shared defaults, positions, Word, reordering and reload passed')
  } finally {await browser.close()}
})()
