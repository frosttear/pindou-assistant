const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await page.evaluate(async()=>{
      await nativeExam.fonts()
      loadSheet(900,1200,c=>{c.fillStyle='#222';c.fillRect(100,150,210,88);c.fillRect(600,460,100,120)})
      const clip=pictureRow({x:205,y:194,w:220,h:110})
      const text={x:160,y:510,w:180,h:21,baseline:0,text:'请参考示意图',conf:1}
      const body={type:'题干',keep:true,items:[text],pair:1,left:70,width:180,depth:1,y:510}
      const diagram=pictureRow({x:650,y:520,w:110,h:140})
      diagram.figure={onLeft:false};diagram.pair=1
      draft={w:900,h:1200,rows:[clip,body,diagram]}
      renderParts()
    })
    await page.click('#showLayout')
    await page.click('#snapMove')
    const x=id=>page.evaluate(id=>$('paperPreview').regions.find(r=>r.id===id).x,id)
    async function drag(id,dist){
      const [left,y,scale]=await page.evaluate(id=>{
        const c=$('paperPreview'),s=c.parentElement,r=c.regions.find(r=>r.id===id)
        $('proofBody').scrollIntoView({block:'center'})
        const k=c.clientWidth*2/c.width,x=(r.x+r.width/2)*k,y=r.y*k
        s.scrollTop=y-s.clientHeight/2;s.scrollLeft=x-s.clientWidth/2
        const box=c.getBoundingClientRect()
        return [box.left+x,box.top+y,k]
      },id)
      await page.mouse.move(left,y)
      await page.mouse.down()
      await page.mouse.move(left+dist*scale,y,{steps:6})
      await page.mouse.up()
    }
    const start=await x(0),paired=await x(2)
    await drag(0,38)
    assert.ok(Math.abs(await x(0)-start-38)<2)
    const moved=await x(0)
    await page.keyboard.press('ArrowLeft')
    assert.equal(await x(0),moved-1)
    await page.click('#undoPage')
    assert.equal(await x(0),moved)
    await page.click('#resetMove')
    assert.equal(await x(0),start)
    await page.selectOption('#paperScale','150')
    await drag(2,-28)
    assert.ok(Math.abs(await x(2)-paired+28)<2)
    const saved=await page.evaluate(async()=>{
      const doc=JSON.parse(JSON.stringify(draft)),c=document.createElement('canvas')
      nativeExam.preview(doc,c)
      const r=c.regions.find(r=>r.id===2),body=c.regions.find(r=>r.id===1)
      const pdf=await nativeExam.pdf(doc)
      return [r.x,body.x+body.width<=r.x,pdf.type]
    })
    assert.deepEqual(saved,[await x(2),true,'application/pdf'])
    assert.deepEqual(errors,[])
    console.log('Picture drag, caption reflow, zoom, nudge, reset, undo and PDF passed')
  }finally{await browser.close()}
})()
