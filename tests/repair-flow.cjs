const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    page.on('dialog',d=>d.accept())
    await page.goto(process.argv[2]||'http://127.0.0.1:8000/exam.html')
    const ready=()=>page.waitForFunction(()=>draft && !scanController)
    const repair=async()=>{
      if(!await page.locator('#moreTools').evaluate(el=>el.open)) await page.click('#moreTools summary')
      await page.click('#closeProof')
    }
    // Record which pixels reach OCR, including manual brush changes.
    await page.evaluate(async()=>{
      window.calls=[]
      nativeExam.recognize=async(canvas,report,signal)=>{
        calls.push([canvas===source,canvas.getContext('2d').getImageData(105,210,1,1).data[0]])
        if(window.outcome==='stop') return new Promise((resolve,reject)=>{
          signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
        })
        if(window.outcome==='error') throw Error('Simulated recognition error')
        const text=canvas===source?'原图题干':'修补题干'
        const row={type:'题干',keep:true,y:60,items:[{x:120,y:60,w:140,h:22,text,conf:1}]}
        const picture=pictureRow({x:105,y:210,w:60,h:60,geometry:{l:0,t:0,panels:[],strokes:[],squares:[]}})
        return {privacyBands:canvas===source?[[.02,.06]]:[],words:{w:400,h:540,rows:window.outcome==='empty'?[]:[row,picture]}}
      }
      const c=document.createElement('canvas')
      c.width=400;c.height=540
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,400,540)
      ctx.fillStyle='black';ctx.fillRect(100,205,12,10)
      const file=new File([await new Promise(resolve=>c.toBlob(resolve))],'sheet.png',{type:'image/png'})
      await openFile(file)
    })
    await ready()
    const edits=()=>page.evaluate(()=>[draft.rows[0].items[0].text,draft.layout.margin])
    await page.fill('#parts input[type=text]','已校对内容')
    await page.click('#showLayout')
    await page.selectOption('#paperMargin','60')
    await repair()
    await page.getByText('橡皮擦',{exact:true}).click()
    const result=page.locator('#result')
    await result.scrollIntoViewIfNeeded()
    const box=await result.boundingBox()
    await page.mouse.click(box.x+box.width*105/400,box.y+box.height*210/540)
    await page.click('#returnProof')
    assert.deepEqual(await edits(),['已校对内容',60])
    assert.deepEqual(await page.evaluate(()=>calls),[[true,0]])
    for(const outcome of ['stop','empty','error','ok']) {
      await repair()
      await page.evaluate(value=>window.outcome=value,outcome)
      await page.click('#rescan')
      await page.click('#confirmScan')
      if(outcome==='stop') {
        assert.ok(await page.isDisabled('#rescanOriginal'))
        await page.click('#stopScan')
      }
      await ready()
      assert.deepEqual(await page.evaluate(()=>calls.at(-1)),[false,255])
      if(outcome!=='ok') {
        assert.match(await page.textContent('#proofStatus'),/已保留/)
        assert.deepEqual(await edits(),['已校对内容',60])
      }
    }
    assert.deepEqual(await page.evaluate(()=>[draft.fromRepair,draft.rows[0].items[0].text]),[true,'已校对内容'])
    assert.deepEqual(await page.evaluate(()=>draft.privacyBands),[[.02,.06]])
    // Retain only the previously detected crop which the brush touched,
    // even if its new contour disappears from the detector.
    assert.deepEqual(await page.evaluate(()=>{
      const old={rows:[105,310].map(x=>pictureRow({x,y:210,w:60,h:60}))}
      examRescan.track(old)
      const next={rows:[],w:400,h:540,repairPhoto:draft.repairPhoto}
      examRescan.inherit(old,next)
      return next.rows.map(r=>r.clip.x)
    }),[105])
    assert.ok(await page.evaluate(()=>draft.repairStrokes.length && draft.repairStrokes!==strokes))
    assert.equal(await page.evaluate(()=>!!draft.rows[1].clip.original),false)
    // Older repaired drafts disabled cleanup implicitly. Re-enable it only
    // for legacy brush contacts. A new explicit user choice must survive.
    assert.deepEqual(await page.evaluate(()=>[true,false].map(legacy=>{
      const old=structuredClone(draft),next=structuredClone(draft)
      if(legacy)delete old.repairStrokes
      old.rows[1].clip.original=true
      examRescan.inherit(old,next)
      return !!next.rows[1].clip.original
    })),[false,true])
    // The original remains an independent reference. Crops and exports must
    // read the immutable repair, even after the working canvas changes.
    const pixels=()=>page.evaluate(async()=>{
      const box={x:105,y:210,w:60,h:60}
      const doc=structuredClone(draft)
      await nativeExam.sharePage(doc)
      return [draft,doc].map(d=>pictureCanvas(d,box,200,null).getContext('2d').getImageData(30,30,1,1).data[0])
    })
    const photoPixel=()=>page.evaluate(()=>$('paperPreview').getContext('2d').getImageData(105,210,1,1).data[0])
    await page.click('#showOriginal')
    assert.equal(await photoPixel(),0)
    await page.click('#showRepair')
    assert.equal(await photoPixel(),255)
    await page.evaluate(()=>output.drawImage(source,0,0))
    assert.deepEqual(await pixels(),[255,255])
    await page.evaluate(async()=>{
      await recentExams.save()
      await openFile(null,history.state.examId)
    })
    await ready()
    assert.equal(await photoPixel(),255)
    assert.deepEqual(await pixels(),[255,255])
    await page.click('#rescanOriginal')
    await page.check('#freshScan')
    await page.click('#confirmScan')
    await ready()
    assert.deepEqual(await page.evaluate(()=>[calls.at(-1),!!draft.fromRepair,draft.rows[0].items[0].text]),[[true,0],false,'原图题干'])
    assert.equal(await page.isVisible('#showRepair'),false)
    await page.click('#undoScan')
    await page.waitForFunction(()=>draft?.repairPhoto && !$('showRepair').hidden)
    assert.deepEqual(await pixels(),[255,255])
    await page.click('#undoScan')
    await page.waitForFunction(()=>draft && !draft.fromRepair && $('showRepair').hidden)
    // Old photo-only records used to store an opt-out. They need a first scan too.
    await page.evaluate(async()=>{
      await recentExams.save()
      const read=recentExams.read
      recentExams.read=async(...args)=>{
        const saved=await read(...args)
        saved.data.options.push(['partition',false])
        saved.data.draft=null
        return saved
      }
      calls.length=0
      await openFile(null,history.state.examId)
      recentExams.read=read
    })
    await ready()
    assert.deepEqual(await page.evaluate(()=>calls),[[true,0]])
    assert.deepEqual(errors,[])
    console.log('Original upload, repair pixels, return, abort, empty, failure and both rescan paths passed')
  } finally {await browser.close()}
})()
