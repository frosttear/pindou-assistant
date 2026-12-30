const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await page.evaluate(async()=>{
      await nativeExam.fonts()
      const row=(y,...texts)=>({type:'题干',keep:true,y,items:texts.map((text,i)=>({text,x:100+i*70,y,w:50,h:20,conf:1}))})
      const paired=row(120,'16.','（1）先计算','请列式')
      paired.pair=1;paired.depth=2;paired.items[2].baseline=1
      paired.items[0].baseline=paired.items[1].baseline=0
      const figure={...row(120,'123'),type:'示意图',pair:1,figure:{onLeft:false},clip:{x:620,y:120,w:100,h:70}}
      draft={w:900,h:1200,rows:[paired,figure,row(180,'(2）计算 5+6'),row(210,'续行'),
        row(240,'（3）','第三题'),row(270,'（  ）。'),row(310,'17.新题'),row(340,'3.14米'),row(380,'18.（1）同行'),row(420,'19.6元/本'),row(460,'20.下一题')]}
      const ctx=$('paperPreview').getContext('2d'),paint=ctx.fillText.bind(ctx),pos={}
      ctx.fillText=(text,x,y,w)=>{pos[text]=x;paint(text,x,y,w)}
      renderParts()
      return {pos,operator:$('paperPreview').symbols[0].index,original:draft.rows[2].items[0].text}
    })
    const {pos}=result
    assert.equal(result.operator,result.original.indexOf('+'))
    assert.equal(result.original,'(2）计算 5+6')
    assert.ok(pos['16.']<pos['（1）'] && pos['（1）']<pos['先计算'])
    for(const n of ['（2）','（3）']) assert.equal(pos[n],pos['（1）'])
    for(const s of ['请列式','计算 5+6','续行','第三题','（　　）。','同行']) assert.equal(pos[s],pos['先计算'])
    assert.equal(pos['16.'],pos['17.'])
    assert.equal(pos['3.14米'],pos['新题'])
    assert.equal(pos['19.'],pos['17.'])
    assert.equal(pos['6元/本'],pos['新题'])
    await page.click('#showLayout')
    await page.selectOption('#pageBlock','3')
    await page.getByLabel('序号段落').selectOption('plain')
    const left=()=>page.evaluate(()=>$('paperPreview').regions.find(r=>r.id===3).x)
    assert.equal(await left(),pos['16.'])
    await page.click('#undoPage')
    assert.equal(await left(),pos['续行'])
    console.log('Nested numbering, mixed punctuation, image, continuation, decimal, editing and undo passed')
  } finally {await browser.close()}
})()
