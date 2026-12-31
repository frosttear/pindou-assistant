const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    p.setDefaultTimeout(15000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8337/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      source.width=900;source.height=1200
      const row=(type,y,texts)=>({type,y,keep:true,columns:texts.length,
        items:texts.map((text,col)=>({x:145+col*200,y,w:140,h:30,conf:1,text,col}))})
      draft={w:900,h:1200,rows:[row('拼音选择',130,['春风','夏雨','秋霜','冬雪']),row('拼音填空',230,['chūn','xià','qiū','dōng'])]}
      renderParts()
    })
    await p.tap('#showLayout')
    await p.tap('#snapMove') // Measure raw drag distances without magnetic alignment.
    const coords=()=>p.evaluate(()=>$('paperPreview').regions.map(r=>r.x))
    const point=async i=>p.evaluate(i=>{
      const c=$('paperPreview'),r=c.regions[i],pane=c.parentElement
      $('proofBody').scrollIntoView({block:'center'})
      const scale=c.clientWidth*2/c.width
      const x=(r.x+r.width/2)*scale,y=r.y*scale
      pane.scrollTop=y-pane.clientHeight/2;pane.scrollLeft=x-pane.clientWidth/2
      const box=c.getBoundingClientRect()
      return [box.left+x,box.top+y,scale]
    },i)
    const drag=async(i,dx,touch=false)=>{
      const [x,y,scale]=await point(i)
      if(touch) {
        const session=await p.context().newCDPSession(p)
        for(const [type,offset] of [['touchStart',0],['touchMove',dx/2],['touchMove',dx],['touchEnd',dx]])
          await session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+offset,y}]})
        await session.detach()
      } else {
        await p.mouse.move(x,y)
        await p.mouse.down()
        await p.mouse.move(x+dx,y,{steps:4})
        await p.mouse.up()
      }
      await p.waitForTimeout(80)
      return Math.round(dx/scale)
    }
    const check=(a,b,delta)=>assert.ok(Math.abs(a-b-delta)<1.1,JSON.stringify({a,b,delta}))
    assert.ok(await p.isHidden('#panSheet'))
    assert.ok(await p.evaluate(()=>{
      const event=new Event('dragstart',{bubbles:true,cancelable:true})
      return !$('examBrand').dispatchEvent(event) && getComputedStyle(document.documentElement).overscrollBehavior==='none'
    }))
    const orig=await coords()
    await p.tap('#moveLine')
    const left=await drag(1,-10)
    const first=await coords()
    first.forEach((v,i)=>check(v,orig[i],i<4?left:0))
    await p.tap('#moveItem')
    await p.selectOption('#paperScale','200')
    const right=await drag(1,22,!process.env.WK)
    const second=await coords()
    second.forEach((v,i)=>check(v,first[i],i===1?right:0))
    await p.tap('#undoPage')
    assert.deepEqual(await coords(),first)
    const delta=await drag(7,15)
    const third=await coords()
    third.forEach((v,i)=>check(v,first[i],i===7?delta:0))
    await p.tap('#moveRight')
    check((await coords())[7],third[7],2)
    await p.tap('#resetMove')
    assert.deepEqual(await coords(),first)
    const leftMark=await drag(8,10,!process.env.WK)
    assert.match(await p.textContent('.selectedBand'),/左括号/)
    const rightMark=await drag(9,-10)
    assert.match(await p.textContent('.selectedBand'),/右括号/)
    const change=i=>i===8?leftMark:i===9?rightMark:0
    ;(await coords()).forEach((v,i)=>check(v,first[i],change(i)))
    await p.tap('#moveRight')
    check((await coords())[9],first[9],rightMark+2)
    check((await coords())[8],first[8],leftMark)
    await p.tap('#undoPage')
    const saved=await coords()
    const snapshot=await p.evaluate(()=>draft)
    await p.tap('#moveLine')
    const shift=await drag(8,14)
    ;(await coords()).forEach((v,i)=>check(v,first[i],change(i)+(i>=5 && (i-4)%3?shift:0)))
    await p.tap('#undoPage')
    assert.deepEqual(await coords(),saved)
    await p.tap('#moveItem')
    await p.tap('#resetMove')
    await p.tap('#undoPage')
    await p.tap('#undoPage')
    await p.tap('#undoPage')
    assert.deepEqual(await coords(),first)
    await p.tap('#panSheet')
    await drag(1,10)
    assert.deepEqual(await coords(),first)
    await p.selectOption('#paperScale','100')
    assert.ok(await p.isHidden('#panSheet'))
    assert.equal(await p.getAttribute('#moveItem','aria-pressed'),'true')
    await p.tap('#finishLayout')
    assert.deepEqual(await coords(),first)
    const restored=await p.evaluate(async snapshot=>{
      const copy=JSON.parse(JSON.stringify(snapshot)),canvas=document.createElement('canvas')
      nativeExam.preview(copy,canvas)
      const pdf=await nativeExam.pdf(copy)
      return [canvas.regions.map(r=>r.x),pdf.type]
    },snapshot)
    assert.deepEqual(restored,[saved,'application/pdf'])
    // Generated answer lines keep separate offsets at any column count,
    // including an incomplete second band. Older saved offsets start linked.
    const bands=await p.evaluate(()=>{
      const results=[]
      for(const columns of [2,3,6]) {
        const items=Array.from({length:columns+1},(_,col)=>({col,x:50+col*70,y:90,w:50,h:25,text:'提示'}))
        const row={type:'题干',answerLine:'parentheses',columns,y:90,items,keep:true}
        const group={...pageGroup(row,0),lineMoves:{1:6}}
        const copy={w:900,h:1200,rows:[row],layout:{groups:[group],itemMoves:{['0:'+columns]:5}}}
        restoreAnswerPositions(copy)
        const c=document.createElement('canvas')
        nativeExam.preview(copy,c)
        const orig=c.regions.map(r=>r.x)
        group.lineMoves['answer:1']+=8
        nativeExam.preview(copy,c)
        const changed=c.regions.filter((r,i)=>Math.abs(r.x-orig[i])>0.1)
        results.push([c.regions.length,changed.length,changed[0].line,copy.layout.answerMoves['0:'+columns]])
      }
      return results
    })
    assert.deepEqual(bands,[[9,2,'answer:1',5],[12,2,'answer:1',5],[21,2,'answer:1',5]])
    assert.deepEqual(errors,[])
    console.log('Drag line, single item, zoom, pinyin parentheses, undo, nudge, reset and PDF passed')
  } finally {await browser.close()}
})()
