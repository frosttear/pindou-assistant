const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    page.setDefaultTimeout(15000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8336/exam.html')
    const align=await page.evaluate(async()=>{
      await nativeExam.fonts()
      const row=(x,y,text,width=440)=>({type:'题干',keep:true,y,ink:{height:24,contrast:1,weight:.1,straight:.5},
        items:[{x:x+width/2,y,w:width,h:30,conf:1,text}]})
      const rows=Array.from({length:20},(_,j)=>row(101+j%3,50+j*40,'第'+j+'行文字'))
      rows[1]=row(148,90,'新的段落')
      rows[2]=row(150,130,'相同的缩进')
      rows[3]=row(295,170,'居中',160)
      rows[4]=row(510,210,'署名',140)
      rows[7]=row(120,330,'A.正文甲')
      rows[8]=row(122,370,'B.正文乙')
      rows[12].items.push({text:'同名文字',x:580,y:530,w:100,h:30,conf:1})
      rows[14].items[0].text='同名文字'
      draft={w:750,h:930,rows}
      renderParts()
      const fm=$('paperPreview').formats
      return [fm.get(1).autoIndent,fm.get(2).autoIndent,fm.get(3).autoAlign,fm.get(4).autoAlign]
    })
    assert.deepEqual(align,[2,2,'center','right'])
    const tap=async(i,j=0)=>{
      const point=await page.evaluate(([i,j])=>{
        const c=$('paperPreview'),pane=c.parentElement
        const r=c.regions.find(r=>r.item===draft.rows[i].items[j])
        const x=(r.x+r.width/2)*2*c.clientWidth/c.width,y=r.y*2*c.clientHeight/c.height
        $('proofBody').scrollIntoView({block:'center'})
        pane.scrollTop=y-pane.clientHeight/2;pane.scrollLeft=x-pane.clientWidth/2
        const b=c.getBoundingClientRect()
        return [b.left+x,b.top+y]
      },[i,j])
      await page.touchscreen.tap(...point)
    }
    const field=i=>page.locator('#parts>div').nth(i).locator('input[type=text]').last()
    const hit=async i=>{
      await page.waitForFunction(i=>document.querySelectorAll('#parts>div')[i].querySelector('input.locatedField'),i)
      assert.ok(await field(i).evaluate(el=>{
        const rect=el.getBoundingClientRect(),list=document.getElementById('proofList').getBoundingClientRect()
        return rect.top>=list.top && rect.bottom<=list.bottom && el.classList.contains('locatedField')
      }))
    }
    await page.selectOption('#paperScale','200')
    await tap(12,1)
    await hit(12)
    await page.click('#showLayout')
    assert.equal(await page.inputValue('#pageBlock'),'12')
    await tap(7)
    await page.waitForFunction(()=>$('pageBlock').value==='7')
    const coords=()=>page.evaluate(()=>$('paperPreview').regions.filter(r=>r.id===7).map(r=>r.x))
    const [before,body]=await coords()
    await page.getByLabel('左缩进').selectOption('4.5')
    await page.getByLabel('编号到正文').selectOption('3')
    const [after,moved]=await coords()
    assert.ok(after>before && moved-after>body-before)
    await page.click('#undoPage')
    await page.click('#finishLayout')
    await hit(7)
    await page.click('#showCompare')
    await tap(14)
    await hit(14)
    assert.ok(await page.isHidden('#editModes'))
    await page.click('#showPrint')
    await page.click('#showLayout')
    assert.equal(await page.getAttribute('#showPrint','aria-pressed'),'true')
    assert.equal(await page.inputValue('#pageBlock'),'14')
    await page.getByLabel('对齐方式').selectOption('right')
    const edge=()=>page.evaluate(()=>{const r=$('paperPreview').regions.find(r=>r.id===14);return r.x+r.width})
    const right=await edge()
    await page.getByLabel('右缩进').selectOption('2.5')
    assert.ok(await edge()<right-20)
    await page.getByRole('button',{name:'上移',exact:true}).click()
    await page.click('#finishLayout')
    await tap(14)
    await hit(14)
    assert.deepEqual(errors,[])
    console.log('Alignment guides, zoomed hit testing, exact item, layout selection, indents, comparison and reordering passed')
  } finally {await browser.close()}
})()
