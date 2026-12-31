const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
    p.setDefaultTimeout(20000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      const w=900,h=1200
      source.width=w;source.height=h
      const ctx=source.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
      const grid={xs:[100,300,500,800],ys:[190,260,330],cuts:[[false,true,true]]}
      const lines=['统计结果','月份','总数','（　）个','一月','60个'].map((text,k)=>({
        text,conf:1,x:[200,400,650][k%3],y:k<3?225:295,w:100,h:28
      }))
      const scan=await readGrids([grid],lines,ctx,()=>({text:'',conf:1}),()=>{})
      const text='已知长度求面积。'
      const line={x:270,y:170,w:360,h:28,text,conf:1,positions:[105,130,160,210,245,280,330,380]}
      ctx.fillStyle='black';ctx.fillRect(188,190,250,2)
      const auto=examLayout({...scan,w,h,ctx,lines:[line]},source)
      if(auto.rows.some(row=>row.items.some(i=>i.underline))) throw Error('Grid border treated as answer rule')
      // Simulate reopening a draft whose top table border swallowed the
      // end of a prompt. The two controls must not change the OCR source.
      const prompt={type:'题干',keep:true,y:165,items:[{...line,text:'已知长度',underline:250,
        answer:{text:'求面积。',l:188,r:438,top:190,end:190,x:313,y:175,w:250,h:30}}]}
      draft={w,h,rows:[prompt,...scan.grids]}
      renderParts()
    })
    await p.click('#showLayout')
    const tap=async target=>{
      const [x,y]=await p.evaluate(target=>{
        const c=$('paperPreview'),pane=c.parentElement
        const r=target==='rule'?c.rules[0]:target==='cell'?c.regions.find(r=>r.sides):c.edges.find(e=>e.key===target)
        const scale=c.getBoundingClientRect().width*2/c.width
        const x=(r.endX==null?r.x+r.width*.5:(r.x+r.endX)/2)*scale
        const y=(r.endY==null?r.y:(r.y+r.endY)/2)*scale
        $('proofBody').scrollIntoView({block:'center'})
        pane.scrollLeft=x-pane.clientWidth/2;pane.scrollTop=y-pane.clientHeight/2
        const rect=c.getBoundingClientRect()
        return [rect.left+x,rect.top+y]
      },target)
      await p.touchscreen.tap(x,y)
    }
    const edge=key=>p.evaluate(key=>$('paperPreview').edges.find(e=>e.key===key).visible,key)
    const count=()=>p.evaluate(()=>$('paperPreview').rules.length)
    await tap('rule')
    await p.getByText('取消横线',{exact:true}).tap()
    assert.equal(await count(),0)
    await p.getByText('恢复横线',{exact:true}).tap()
    assert.equal(await count(),1)
    await p.getByText(/取消横线并还原/).tap()
    assert.equal(await count(),0)
    await tap('cell')
    const middle='0:h:1:0'
    assert.equal(await edge(middle),false)
    await tap(middle)
    assert.equal(await edge(middle),true)
    await p.click('#undoPage')
    assert.equal(await edge(middle),false)
    await p.getByText('补画下边线',{exact:true}).tap()
    assert.equal(await edge(middle),true)
    await p.selectOption('#paperScale','200')
    await tap('0:v:0:1')
    assert.equal(await edge('0:v:0:1'),false)
    assert.equal(await edge('0:v:1:1'),true)
    await p.getByText('补画右边线',{exact:true}).tap()
    const copy=await p.evaluate(async()=>{
      const doc=JSON.parse(JSON.stringify(draft))
      const c=document.createElement('canvas'),painted=[]
      c.getContext('2d').fillText=text=>painted.push(text)
      const pen=c.getContext('2d'),strokes=[]
      let start
      pen.moveTo=(x,y)=>{start=[x,y]}
      pen.lineTo=(x,y)=>strokes.push([...start,x,y])
      nativeExam.preview(doc,c)
      // A complete 2 by 3 table has 17 touch targets but only seven
      // continuous strokes. PDF readers need full border paths.
      return [strokes.length,c.rules.length,c.edges.filter(e=>e.visible).length,painted.includes('已知长度求面积。'),
        doc.rows[0].items[0].text,(await nativeExam.pdf(doc)).type]
    })
    assert.deepEqual(copy,[7,0,17,true,'已知长度','application/pdf'])
    await p.getByText('恢复原表格线',{exact:true}).tap()
    assert.equal(await edge(middle),false)
    assert.deepEqual(errors,[])
    console.log('Mobile line cancellation, text recovery, shared edges, zoom, undo, serialization and PDF passed')
  } finally {await browser.close()}
})()
