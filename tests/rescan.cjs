// Deterministic changes in OCR geometry let us check layout references
// independently of the browser's model and fonts.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    p.setDefaultTimeout(15000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('dialog',d=>d.accept())
    await p.goto(process.argv[2]||'http://127.0.0.1:8000/exam.html')
    const ready=()=>p.waitForFunction(()=>draft && !scanController && !$('proofBody').hidden)
    await p.evaluate(async()=>{
      let calls=0
      nativeExam.recognize=async()=>{
        const newer=++calls>1
        const row=(y,text)=>({keep:true,type:'题干',y,items:[{x:120,y,text,w:150,h:22,conf:1}]})
        const rows=[row(60,'第一段'),row(110,newer?'第二段新':'第二段旧'),row(160,'隐藏行')]
        if(newer) {
          rows[0].keep=false // Reclassification must not hide the corrected question.
          rows.unshift(row(20,'新发现的行'))
        }
        rows.push({keep:true,type:'表格',y:200,top:200,left:40,width:300,depth:2,
          grids:[{xs:[40,190,340],ys:[200,250,300],top:200,count:4,offset:0}],
          items:['单价','数量','12',newer?'18':'16'].map((text,i)=>({
            x:115+i%2*150,y:225+Math.floor(i/2)*50,text,w:146,h:46,conf:1,label:'单元格'+i
          }))})
        return {words:{w:400,h:540,rows,formatMeasured:true}}
      }
      const c=document.createElement('canvas')
      c.width=400;c.height=540
      await openFile(new File([await new Promise(r=>c.toBlob(r))],'worksheet.png',{type:'image/png'}))
    })
    await ready()
    assert.ok(await p.isHidden('#undoScan'))
    await p.locator('#parts input[type=text]').first().fill('人工校对')
    await p.locator('#parts>div').nth(2).locator('input[type=checkbox]').first().uncheck()
    await p.locator('.cellControl button').nth(2).tap()
    await p.tap('#insertLine')
    await p.locator('#parts input[type=text]').last().fill('人工补充')
    await p.tap('#showLayout')
    await p.selectOption('#paperMargin','60')
    await p.evaluate(()=>{
      draft.layout.groups[0].manualMarker={style:'none'}
      draft.layout.groups[3].borders={'0:h:1:0':false}
      draft.layout.itemMoves={'0:0':7}
      draft.layout.groups.unshift(draft.layout.groups.splice(1,1)[0])
    })
    const scan=async fresh=>{
      await p.tap('#rescanOriginal')
      assert.ok(await p.isChecked('#keepScan'))
      if(fresh) await p.check('#freshScan')
      await p.tap('#confirmScan')
      await ready()
    }
    const contents=()=>p.evaluate(()=>draft.rows.map(r=>r.items.map(i=>i.text).join('|')))
    const rollback=async()=>{
      await p.tap('#undoScan')
      await p.waitForFunction(()=>$('proofStatus').textContent.includes('已回退'))
    }
    const expected=['新发现的行','人工校对','第二段新','隐藏行','单价|数量||18','人工补充']
    await scan(false)
    assert.deepEqual(await contents(),expected)
    assert.deepEqual(await p.evaluate(()=>[
      draft.rows[1].keep,draft.rows[3].keep,draft.rows[4].items[2].cellBackup,draft.layout.margin,
      draft.layout.itemMoves,draft.layout.groups.map(g=>g.source),
      draft.layout.groups[2].manualMarker,draft.layout.groups[4].borders,
      collectEntries(true).map(e=>e.text)
    ]),[true,false,'12',60,{'1:0':7},[0,2,1,3,4,5],{style:'none'},{'0:h:1:0':false},['新发现的行','第二段新']])
    await rollback()
    assert.ok(await p.isVisible('#pageEditor'))
    assert.equal((await contents())[1],'第二段旧')
    await rollback()
    assert.deepEqual(await contents(),expected)
    await scan(true)
    assert.deepEqual(await contents(),['新发现的行','第一段','第二段新','隐藏行','单价|数量|12|18'])
    assert.equal(await p.evaluate(()=>draft.layout),undefined)
    await p.evaluate(async()=>{
      await recentExams.save()
      nativeExam.recognize=async()=>({words:{rows:[]}})
    })
    await scan(false)
    assert.match(await p.textContent('#proofStatus'),/已保留/)
    const stored=await p.evaluate(async()=>{
      await recentExams.save()
      const {data}=await recentExams.read(history.state.examId)
      return [data.previousVersion.draft.rows.length,'previousVersion' in data.previousVersion]
    })
    assert.deepEqual(stored,[6,false])
    await p.reload()
    await ready()
    await rollback()
    assert.deepEqual(await contents(),expected)
    assert.equal(await p.evaluate(()=>draft.layout.margin),60)
    assert.equal(await p.evaluate(async()=> (await nativeExam.pdf(structuredClone(draft))).type),'application/pdf')
    await rollback()
    assert.equal((await contents())[1],'第一段')
    // Older saved records have no edit baseline. Preserve text even if
    // recognition now disagrees or has split the previous item in two.
    assert.deepEqual(await p.evaluate(()=>{
      const old={rows:[{type:'题干',keep:true,y:50,items:[{x:100,y:50,w:120,h:20,text:'旧版校对'}]}]}
      const update=structuredClone(old)
      update.rows[0].items[0].text='新识别'
      examRescan.track(update)
      const message=examRescan.inherit(old,update)
      const split=structuredClone(old)
      split.rows[0].items=[70,130].map(x=>({x,y:50,w:60,h:20,text:'拆分'}))
      examRescan.track(split)
      const warning=examRescan.inherit(update,split)
      return [message.includes('旧版'),warning.includes('请核对'),split.rows[0].items.map(i=>i.text)]
    }),[true,true,['旧版校对']])
    assert.deepEqual(errors,[])
    console.log('Rescan default, new rows, table edits, layout remapping, fresh scan, failed scan, persistent rollback and PDF passed')
  } finally {await browser.close()}
})()
