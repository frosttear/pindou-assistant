const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage()
    await p.goto(process.argv[2]||'http://127.0.0.1:8330/exam.html')
    const result=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const marks=[]
      const faint=new Uint8ClampedArray(500*120*4).fill(255)
      for(let x=138;x<345;x++) if(x<234 || x>=239) faint[(118*500+x)*4]=229
      const rules=answerRules({y:106,left:40,items:[{h:26,positions:[55,77,99,123,185,222,363]}]},500,120,faint)
      if(rules.length!==1 || rules[0].r-rules[0].l<180) throw Error("Missing faint broken rule at page edge")
      for(const size of [18,30,44]) {
        const w=500,h=135,c=document.createElement('canvas')
        c.width=w;c.height=h
        const ctx=c.getContext('2d')
        ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)
        const text='春光。好天气',positions=Array.from(text,(_,j)=>40+size*j)
        ctx.fillStyle='#111';ctx.font=size+'px ExamPrint'
        for(const [j,x] of positions.entries()) {
          ctx.fillText(text[j],x-size/2,60+size*.36)
          if([0,2,4,5].includes(j)) {
            ctx.beginPath();ctx.arc(x,60+size*.66,size*.085,0,Math.PI*2);ctx.fill()
          }
        }
        ctx.fillRect(positions[3]-size*.33,60+size*.63,size*.65,2)
        const item={text,positions,x:150,y:60,h:size*1.3}
        examEmphasis.detect(item,w,h,ctx.getImageData(0,0,w,h).data)
        marks.push(item.emphasis?.map(m=>m.index))
      }
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),events=[]
      for(const name of ['fillRect','fillText','strokeRect','arc']) {
        const original=ctx[name].bind(ctx)
        ctx[name]=(...args)=>{events.push(name);original(...args)}
      }
      const item={text:'甲乙丙丁',x:110,y:55,w:100,h:28,emphasis:[{index:0}],
        badgeLength:4,badges:[{start:1,end:3,dark:true}]}
      const doc={w:500,h:800,rows:[{type:'题干',items:[item],keep:true,y:55}]}
      nativeExam.preview(doc,canvas)
      const first=events.slice()
      events.length=0
      // Force two cells into the same column. Suppress conflicting shading.
      doc.rows[0].type='并列题'
      doc.rows[0].columns=2
      item.col=0
      doc.rows[0].items.push({text:'春天',col:0,x:110,y:55,w:60,h:28})
      nativeExam.preview(doc,canvas)
      return {marks,first,overlap:events}
    })
    assert.deepEqual(result.marks,[[0,4,5],[0,4,5],[0,4,5]])
    assert.ok(result.first.includes('arc') && result.first.includes('strokeRect'))
    assert.ok(result.first.lastIndexOf('fillRect')<result.first.indexOf('fillText'))
    assert.ok(!result.overlap.includes('strokeRect') && result.overlap.includes('fillText'))
    console.log('Dots at three scales, punctuation, underline, background ordering and collision fallback passed')
  } finally {await browser.close()}
})()
