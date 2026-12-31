const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    page.setDefaultTimeout(120000)
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const titles=await page.evaluate(()=>{
      const box=(text,x=80,w=80,y=50)=>({text,x,y,w,h:22})
      const cases=['【Unit1】','[Unit 12]','［unit 7］','Unit 8','（Unit 23）','【Unit 3】fifteen','Unit 6】','【Unit 99']
      const separate=[box('【',34,10),box('】',126,10)]
      return [...cases.map(t=>wordHeading(box(t),[]).text),
        wordHeading(box('Unit 9'),separate).text,
        wordHeading(box('Unit 5'),[box('【',34,10,82),box('】',200,10)]).text]
    })
    assert.deepEqual(titles,['【Unit 1】','[Unit 12]','［Unit 7］','Unit 8','（Unit 23）','【Unit 3】','Unit 6】','【Unit 99','【Unit 9】','Unit 5'])
    // A weak reading below a check mark should not truncate a column.
    assert.deepEqual(await page.evaluate(()=>{
      const c=document.createElement('canvas')
      c.width=400;c.height=350
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle='black'
      const lines=[{text:'单词练习',x:80,y:22,w:90,h:24},{text:'Unit 1',x:72,y:60,w:80,h:24}]
      for(const y of [96,132,168,204]) {
        ctx.fillRect(32,y-10,18,20)
        if(y===132) continue
        ctx.fillRect(65,y+10,120,2)
        lines.push({text:'词',x:42,y,w:20,h:25})
      }
      return wordGrid(lines,c.width,c.height,ctx)[0].prompts.map(p=>p.row)
    }),[0,1,2,3])
    const counts=[2,4,1,3,5]
    const sheet=await page.evaluate(async counts=>{
      await nativeExam.fonts()
      const c=document.createElement('canvas')
      c.width=960;c.height=1440
      const ctx=c.getContext('2d')
      ctx.fillStyle='white'
      ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle='black'
      ctx.font='32px ExamPrint'
      ctx.fillText('英语单词默写练习',345,80)
      for(const [i,n] of counts.entries()) {
        const top=155+i*249
        ctx.font='26px ExamPrint'
        ctx.fillText('Unit '+(i+1),60,top)
        ctx.font='24px ExamPrint'
        for(let row=0;row<4;row++) for(let col=0;col<n;col++) {
          if(row===3 && n>1 && col===n-1) continue
          const x=60+col*840/n,y=top+(row+1)*42
          ctx.fillText(['学生','学校','科学','故事'][row],x,y)
          ctx.fillRect(x+54,y+3,840/n-85,2)
        }
      }
      return c.toDataURL().split(',')[1]
    },counts)
    await page.setInputFiles('#file',{name:'mixed.png',mimeType:'image/png',buffer:Buffer.from(sheet,'base64')})
    await page.waitForFunction(()=>draft && !scanController)
    const result=await page.evaluate(async()=>{
      const rows=draft.rows.filter(r=>r.type==='填空')
      const positions=[]
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d')
      const paint=ctx.fillText.bind(ctx)
      ctx.fillText=(text,x,...args)=>{
        if(['学生','故事'].includes(text)) positions.push(x)
        paint(text,x,...args)
      }
      nativeExam.preview(draft,canvas)
      const pdf=await nativeExam.pdf(draft)
      return {titles:draft.rows.filter(r=>r.type==="单元").map(r=>r.items[0].text),rows:rows.map(r=>[r.columns,r.items.length]),positions,
        lines:regionsMask.rules.length,pdf:pdf.type,ratios:canvas.rules.map(r=>[r.item.ruleRatio,r.width])}
    })
    const expected=counts.flatMap(n=>[[n,n],[n,n],[n,n],[n,Math.max(1,n-1)]])
    assert.deepEqual(result.titles,counts.map((_,i)=>"Unit "+(i+1)))
    assert.deepEqual(result.rows,expected)
    assert.equal(result.lines,56)
    assert.equal(result.ratios.length,56)
    assert.ok(result.ratios.every(([ratio,width])=>ratio>0 && ratio<=1 && width>0))
    assert.equal(result.pdf,'application/pdf')
    const xs=counts.flatMap(n=>[n,Math.max(1,n-1)].flatMap(length=>
      Array.from({length},(_,i)=>42+i*(595.28-84)/n)))
    assert.equal(result.positions.length,xs.length)
    assert.ok(xs.every((x,i)=>Math.abs(result.positions[i]-x)<.01))
    console.log('Mixed 1–5 columns, 56 blanks, partial rows, preview alignment and PDF passed')
  } finally {await browser.close()}
})()
