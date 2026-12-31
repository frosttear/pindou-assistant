// Exercise real touch targets, including the narrower editor inside a tablet layout.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    p.setDefaultTimeout(12000)
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8681/exam.html')
    const check=async(width,ready)=>{
      await p.setViewportSize({width,height:width<350?640:844})
      const problems=await p.evaluate(ready=>{
        const errors=[]
        const groups=['nav','#recent>summary','#moreTools>summary']
        if(ready) groups.push('.proof-head','.sheet-actions','.sheet-exports','.proof-paper>.group',
          '#moveTools','.move-scope','.move-step','#editModes')
        for(const s of groups) {
          const el=document.querySelector(s)
          const rect=el.getBoundingClientRect()
          if(!rect.width || rect.left<-.5 || rect.right>innerWidth+.5 || el.scrollWidth>el.clientWidth+1)
            errors.push(s+' overflows')
          for(const b of el.querySelectorAll('button:not([hidden]),select')) {
            const box=b.getBoundingClientRect()
            if(box.left<rect.left-1 || box.right>rect.right+1 || box.height<32 || b.scrollWidth>b.clientWidth+1)
              errors.push(b.id+' clipped or too small')
          }
        }
        const sameRow=(a,b)=>Math.abs($(a).getBoundingClientRect().top-$(b).getBoundingClientRect().top)<1
        if(innerWidth<=800 && !sameRow('recent','moreTools')) errors.push('unpaired tools')
        if(ready) {
          if(!sameRow('downloadWord','downloadPdf') || !sameRow('shareCompare','openPractice') ||
            !sameRow('shareCompare','rescanOriginal')) errors.push('split actions')
          if($('layoutStatus').getClientRects().length) errors.push('duplicate status')
          if($('paperPair').getBoundingClientRect().height<50) errors.push('preview obstructed')
        }
        if(document.documentElement.scrollWidth>innerWidth) errors.push('page overflow')
        return errors
      },ready)
      assert.deepEqual(problems,[],width+'px '+problems.join(', '))
    }
    const widths=[320,360,375,390,414,430,768,801,1024,1280]
    for(const width of widths) await check(width,false)
    await p.setViewportSize({width:390,height:844})
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      $('name').textContent='试卷'.repeat(35)+'.jpeg'
      $('recentCount').textContent='5'
      $('modelStatus').textContent='校对完成'
      nativeExam.recognize=async()=>({words:{w:540,h:960,rows:[{type:'题干',y:90,keep:true,
        items:[{text:'1. 请写出算式。',x:200,y:90,h:25,w:230,conf:1}]}]}})
    })
    await p.tap('#save')
    await p.waitForFunction(()=>draft && !scanController)
    assert.ok(await p.isHidden('#comparePdf'))
    assert.ok(await p.isHidden('#skipClean'))
    await p.tap('#showCompare')
    assert.ok(await p.isVisible('#comparePdf'))
    await p.tap('#showPrint')
    await p.tap('#showLayout')
    await p.selectOption('#paperScale','200')
    await p.evaluate(()=>{$('moveAmount').textContent='-123.5 pt'})
    for(const width of widths) await check(width,true)
    await p.setViewportSize({width:320,height:640})
    await p.tap('#finishLayout')
    await p.tap('#moreTools summary')
    assert.ok(await p.isVisible('#configureModel'))
    await p.tap('#moreTools summary')
    await p.tap('#openPractice')
    assert.ok(await p.evaluate(()=>$('practiceDialog').scrollWidth<=$('practiceDialog').clientWidth))
    await p.tap('#closePractice')
    assert.deepEqual(errors,[])
    console.log('Responsive header, upload tools, PDF/Word actions, zoomed layout and practice controls passed')
  } finally {await browser.close()}
})()
