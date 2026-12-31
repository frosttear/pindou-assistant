// Exercise grid recognition and editing independently of OCR accuracy.
// Use the separate grid-audit runner for actual OCR and PDF contents.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.setDefaultTimeout(12000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const lost=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const c=document.createElement('canvas')
      c.width=900;c.height=1200
      const ctx=c.getContext('2d',{willReadFrequently:true})
      const xs=[40,230,420,610,800],ys=[90,170,250,330,410,490]
      const lost=[]
      for(const family of ['sans-serif','serif','monospace','ExamPrint','"Noto Sans CJK SC"','"Noto Serif CJK SC"']) {
        for(const weight of [400,700,'italic 400','italic 700']) for(let k=0;k<10;k++){
          ctx.fillStyle='#fff';ctx.fillRect(0,0,900,1200)
          ctx.fillStyle='#222';ctx.textAlign='center';ctx.textBaseline='middle'
          const lines=[]
          for(const [i,y] of ys.slice(1).entries()) for(const [j,x] of xs.slice(1).entries()){
            const big=i===2 && j===1
            const text=i===0?String(j+1):big?String(k):String(100+i*7+j)
            ctx.font=big?weight+' 46px '+family:'26px sans-serif'
            ctx.fillText(text,x-95,y-40)
            lines.push({x:x-95,y:y-40,w:68,h:40,text,conf:1})
          }
          const scan=await readGrids([{xs,ys}],lines,ctx,()=>{throw Error('unexpected reread')},()=>{})
          if(scan.grids[0].items.some((cell,index)=>cell.text!==lines[index].text)) lost.push([family,weight,k])
        }
      }
      return lost
    })
    assert.deepEqual(lost,[],'Enlarged printed numerals must survive')
    // Same hand-drawn 2, with both the high-confidence and cell OCR
    // paths. A printed 2 in another cell must stay. When the reference
    // grid is too sparse, leave this decision to the editor.
    const paths=await p.evaluate(async()=>{
      const c=document.createElement('canvas')
      c.width=480;c.height=320
      const ctx=c.getContext('2d',{willReadFrequently:true})
      const xs=[8,148,288,428],ys=[8,78,148,218,288]
      const results=[]
      for(const mode of ['direct','reread','sparse']){
        ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
        ctx.fillStyle='black';ctx.textAlign='center';ctx.font='24px sans-serif'
        const lines=[]
        for(let i=1;i<4;i++) for(let j=0;j<3;j++){
          const x=xs[j]+70,y=ys[i]+35
          if(i===2 && j===1){
            ctx.save();ctx.translate(x,y)
            ctx.lineWidth=3
            ctx.stroke(new Path2D('M-12 -9 Q-3 -25 8 -16 Q18 -8 -12 16 L14 11'))
            ctx.restore()
            if(mode==='reread') continue
          }else{
            if(mode==='sparse' && j!==0) continue
            ctx.fillText('2',x,y+8)
          }
          lines.push({x,y,w:30,h:40,text:'2',conf:.999})
        }
        const scan=await readGrids([{xs,ys}],lines,ctx,async()=>({text:'2',conf:.99}),()=>{})
        const cells=scan.grids[0].items
        results.push([cells[7].text,cells[7].cellBackup||'',cells[6].text])
      }
      return results
    })
    assert.deepEqual(paths,[['','2','2'],['','2','2'],['2','','2']])
    await p.evaluate(async()=>{
      source.width=900;source.height=1200
      const ctx=source.getContext('2d',{willReadFrequently:true})
      ctx.fillStyle='#fff';ctx.fillRect(0,0,900,1200)
      const xs=[50,250,450,650],ys=[90,160,230,300]
      const lines=['项目','份数','合计','果汁','12','60','红茶','15','75'].map((text,i)=>({
        x:150+i%3*200,y:125+Math.floor(i/3)*70,text,w:40,h:20,conf:1
      }))
      const scan=await readGrids([{xs,ys}],lines,ctx,()=>{},()=>{})
      draft=examLayout({...scan,w:900,h:1200,ctx},source)
      renderParts()
    })
    const cells=p.locator('#parts input[placeholder="空白"]')
    const buttons=p.locator('.cellControl button')
    const values=()=>cells.evaluateAll(inputs=>inputs.map(i=>i.value))
    const before=await values()
    assert.equal(before.length,9)
    await buttons.nth(4).tap()
    const cleared=before.slice()
    cleared[4]=''
    assert.deepEqual(await values(),cleared)
    assert.equal(await buttons.nth(4).textContent(),'恢复 12')
    const clickCell=async()=>{
      const [x,y]=await p.evaluate(()=>{
        const c=$('paperPreview'),r=c.regions[4],pane=c.parentElement
        const scale=c.clientWidth*2/c.width
        $('proofBody').scrollIntoView({block:'center'})
        pane.scrollTop=r.y*scale-pane.clientHeight/2
        const box=c.getBoundingClientRect()
        if(r.width<30) throw Error('Blank cell is not selectable')
        return [box.left+(r.x+.15*r.width)*scale,box.top+r.y*scale]
      })
      await p.touchscreen.tap(x,y)
      assert.equal(await cells.nth(4).evaluate(e=>e.classList.contains('locatedField')),true)
    }
    await p.evaluate(()=>renderParts())
    await clickCell()
    assert.ok(await p.isVisible('#cellPicker'))
    assert.ok(await p.isDisabled('#clearCellValue'))
    assert.equal(await p.textContent('#restoreCellValue'),'恢复 12')
    await p.tap('#restoreCellValue')
    assert.deepEqual(await values(),before)
    await clickCell()
    await p.fill('#cellValue','88')
    await p.tap('#cancelCell')
    assert.deepEqual(await values(),before)
    await clickCell()
    await p.tap('#clearCellValue')
    assert.deepEqual(await values(),cleared)
    await clickCell()
    await p.fill('#cellValue','23')
    await p.tap('#cellForm .primary')
    assert.equal(await cells.nth(4).inputValue(),'23')
    await clickCell()
    await p.tap('#restoreCellValue')
    assert.deepEqual(await values(),before)
    await cells.nth(4).fill('96')
    await cells.nth(4).fill('')
    await buttons.nth(4).tap()
    assert.equal(await cells.nth(4).inputValue(),'96')
    const mixed='第2组（32）米（？）共100米'
    await cells.nth(4).fill(mixed)
    await cells.nth(4).tap()
    assert.equal(await p.inputValue('#cellValue'),mixed)
    assert.equal(await p.textContent('#cellTitle'),await cells.nth(4).getAttribute('data-cell'))
    await p.tap('#clearCellDigits')
    assert.equal(await cells.nth(4).inputValue(),'第2组（　　）米（？）共100米')
    await clickCell()
    assert.ok(await p.isHidden('#clearCellDigits'))
    await p.tap('#restoreCellValue')
    assert.equal(await cells.nth(4).inputValue(),mixed)
    await cells.nth(5).tap()
    await p.fill('#cellValue','8+6')
    await p.tap('#cellForm .primary')
    await cells.nth(5).press('Enter')
    await p.tap('#cellSymbol')
    await p.locator('#operatorChoices button').filter({hasText:'÷'}).tap()
    assert.equal(await cells.nth(5).inputValue(),'8÷6')
    await p.click('#showLayout')
    await p.getByRole('button',{name:'编辑单元格'}).tap()
    assert.equal(await p.inputValue('#cellValue'),'8÷6')
    await p.tap('#cancelCell')
    await p.click('#finishLayout')
    assert.equal(await cells.nth(4).inputValue(),mixed)
    const toggle=p.locator('#parts input[type=checkbox]').first()
    await toggle.uncheck()
    assert.ok(await buttons.nth(4).isDisabled())
    await toggle.check()
    assert.ok(await buttons.nth(4).isEnabled())
    await p.click('#showSource')
    const coords=await p.evaluate(()=>{
      const c=$('paperPreview'),pane=c.parentElement
      pane.scrollTop=0
      const r=c.getBoundingClientRect()
      return [r.left+r.width*550/900,r.top+r.height*195/1200]
    })
    await p.touchscreen.tap(...coords)
    assert.ok(await toggle.isChecked())
    assert.ok(await cells.nth(5).evaluate(e=>e.classList.contains('locatedField')))
    assert.deepEqual(errors,[])
    console.log('240 enlarged printed digits, direct and reread OCR paths, sparse grid, single-cell clear, blank hit, restore and editing passed')
  } finally {await browser.close()}
})()
