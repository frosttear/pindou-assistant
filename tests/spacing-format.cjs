const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const render=(text,mode,positions)=>{
        const item={text,positions,h:24}
        examTypography.remember(item)
        return examFormat.numbers(text,item,0,mode)?.out??text
      }
      const row=(y,text,face,height)=>({type:'题干',keep:true,y,
        ink:{face,height,straight:.35,contrast:1.12,weight:height/300},
        items:[{text,y,x:330,w:500,h:32,conf:1}]})
      draft={formatMeasured:true,w:900,h:1200,rows:[
        {type:'信息栏',keep:true,text:'班级（甲）姓名（乙）学号（19）',y:60,
          items:[{x:420,y:60,w:400,h:22,conf:1,text:'班级 __________     姓名 __________     学号 __________'}]},
        row(110,'4.每分钟行520m，', 'serif',22),
        row(150,'走了90分钟。','sans',35),
        row(188,'请问共走多少米？','serif',23),
        row(230,'5.一共有3个','kai',26),
        row(266,'每个重25千克。','kai',29),
        {type:'算式',y:370,keep:true,items:[{text:'68+185÷5+32',x:250,y:370,w:210,h:32,conf:1}]}
      ]}
      const c=$('paperPreview'),ctx=c.getContext('2d'),paint=ctx.fillText.bind(ctx)
      window.paintLog=[]
      ctx.fillText=(s,...args)=>{window.paintLog.push([s,ctx.font]);paint(s,...args)}
      renderParts()
      return {
        header:examHeaderFields('姓 名(某) 班 级（甲 学号：___'),
        formats:[1,2,3,4,5].map(i=>c.formats.get(i)),
        printed:window.paintLog.map(a=>a[0]),
        symbols:c.symbols.filter(s=>s.item===draft.rows[6].items[0]).map(s=>s.index),
        examples:[render('3.14米，12:30，2024-12-30'),render('看 12个（   ） dā  dá','wide'),
          render('1234','',[5,16,52,63]),render('1 23','',[5,10,16,27]),
          render('1 23','source',[5,10,16,27]),render('42÷（2+5）=6')]
      }
    })
    assert.deepEqual(result.header,['姓名（　　　）','班级（　　　）','学号： __________'])
    assert.deepEqual(result.examples,['3.14 米，12:30，2024-12-30','看  12  个（   ） dā  dá','12    34','123','1 23','42 ÷ （2 + 5） = 6'])
    assert.ok(result.printed.includes('班级（　　　）     姓名（　　　）     学号（　　　）'))
    assert.ok(result.printed.includes('每分钟行 520 m，'))
    assert.ok(result.printed.includes('68 + 185 ÷ 5 + 32'))
    assert.deepEqual(result.symbols,[2,6,8])
    assert.deepEqual(result.formats.map(f=>f.autoFace),['serif','serif','serif','kai','kai'])
    assert.equal(new Set(result.formats.slice(0,3).map(f=>f.autoSize)).size,1)
    assert.ok(result.formats.slice(0,3).every(f=>!f.autoBold))
    await p.click('#showLayout')
    const last=pattern=>p.evaluate(pattern=>window.paintLog.findLast(([s])=>s.includes(pattern)),pattern)
    await p.selectOption('#pageBlock','0')
    await p.getByLabel('信息栏格式').selectOption('lines')
    assert.match((await last('班级'))[0],/姓名 ___/)
    await p.click('#undoPage')
    assert.match((await last('班级'))[0],/姓名（　+）/)
    await p.selectOption('#numberSpacing','source')
    assert.equal((await last('68'))[0],'68+185÷5+32')
    await p.selectOption('#numberSpacing','wide')
    assert.equal((await last('68'))[0],'68  +  185  ÷  5  +  32')
    await p.selectOption('#pageBlock','2')
    await p.getByLabel('字体',{exact:false}).first().selectOption('sans')
    assert.match((await last('走了'))[1],/ExamPrint/)
    assert.equal(await p.evaluate(()=>draft.rows[6].items[0].text),'68+185÷5+32')
    assert.ok(await p.evaluate(async()=> (await nativeExam.pdf(draft)).size>10000))
    assert.deepEqual(errors,[])
    console.log('Digit gaps, units, operators, field style, question fonts, overrides and PDF passed')
  } finally {await browser.close()}
})()
