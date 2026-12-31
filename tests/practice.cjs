// Select original OCR references, including merged groups and edited cells.
// Only the recognizer is stubbed. Use the real preview and PDF renderer.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const fs=require('node:fs')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.setDefaultTimeout(20000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8655/exam.html')
    const ready=()=>p.waitForFunction(()=>draft && !scanController && !$('proofBody').hidden)
    await p.evaluate(async()=>{
      const line=(text,y,type='题干')=>({keep:true,y,type,items:[{text,x:240,y,w:360,h:22,conf:1}]})
      const rows=[line('期末练习',28,'标题'),line('姓名：测试',60,'信息栏'),line('一、解决问题',100,'大题'),
        line('1. 商店有水果。',140),line('（1）苹果有多少？',170),line('（2）梨有多少？',200),line('请写出算式。',230),
        {...line('作答',260,'答题区'),keep:false},pictureRow({x:170,y:350,w:150,h:60}),
        line('2. 根据路线图回答。',400),line('3. 请填表。',460),
        {keep:true,type:'表格',y:500,top:500,left:40,width:300,depth:2,
          grids:[{xs:[40,190,340],ys:[500,550,600],top:500,count:4,offset:0}],
          items:['单价','数量','12',''].map((text,i)=>({
            x:115+i%2*150,y:525+Math.floor(i/2)*50,text,w:146,h:46,conf:1,label:'格'+i
          }))},
        line('四、正确的一项是',650,'大题'),...['A. 甲','B. 乙','C. 丙','D. 丁'].map((text,i)=>line(text,680+i*25)),
        line('五、计算',810,'大题'),{type:'算式',columns:2,keep:true,y:850,items:['23+5=','42÷6='].map((text,i)=>({
          text,x:120+220*i,y:850,w:130,h:25,conf:1,col:i
        }))}]
      nativeExam.recognize=async()=>({words:{w:540,h:960,formatMeasured:true,rows}})
      const c=document.createElement('canvas')
      c.width=540;c.height=960
      const pen=c.getContext('2d')
      pen.fillStyle='white';pen.fillRect(0,0,c.width,c.height)
      pen.fillStyle='black';pen.fillRect(100,340,140,10)
      await openFile(new File([await new Promise(r=>c.toBlob(r))],'样张.png',{type:'image/png'}))
    })
    await ready()
    await p.locator('.cellControl button').nth(2).tap()
    await p.evaluate(()=>{
      draft.layout={margin:60,groups:draft.rows.map(pageGroup)}
      draft.layout.groups[10].face='kai'
      draft.layout.groups[11].borders={'0:h:1:1':false}
      draft.layout.groups[8].crop={x:170,y:350,w:135,h:50}
      window.before=JSON.stringify(draft)
      const pdf=nativeExam.pdf
      nativeExam.pdf=async(doc,...args)=>{
        const pages=await Promise.all(doc.practicePages.map((_,i)=>nativeExam.sharePage(doc,i)))
        const blocks=pages.flatMap(l=>l.blocks),groups=pages.flatMap(l=>l.groups),pictures=pages.flatMap(l=>l.pictures)
        window.exported={
          pages:pages.length,text:blocks.map(b=>b.text).join(''),sources:groups.map(g=>g.source),
          crop:pictures[0]?.clip.w,face:groups.find(g=>g.source===10)?.face,
          border:groups.find(g=>g.source===11)?.borders['0:h:1:1'],margin:doc.layout.margin
        }
        return pdf(doc,...args)
      }
    })
    const [docx]=await Promise.all([p.waitForEvent('download'),p.tap('#downloadWord')])
    assert.equal(docx.suggestedFilename(),'样张-电子试卷.docx')
    const xml=require('./read-docx.cjs')(await docx.path(),1)
    assert.match(xml,/<w:tbl>.*单价.*数量.*<\/w:tbl>/s)
    assert.match(xml,/w:bottom w:val="nil"/)
    assert.match(xml,/期末练习/)
    assert.doesNotMatch(xml,/作答|>12</)
    await p.tap('#openPractice')
    const cards=p.locator('#practiceList>div')
    assert.equal(await cards.count(),5)
    assert.ok(await p.isDisabled('#savePractice'))
    assert.doesNotMatch(await p.innerText('#practiceList'),/姓名|作答|期末练习/)
    await cards.nth(0).locator('summary').tap()
    await cards.nth(0).locator('details label').filter({hasText:'梨有多少'}).tap()
    assert.equal(await cards.nth(0).locator('details input:checked').count(),3)
    assert.ok(await cards.nth(0).locator('input').first().evaluate(b=>b.indeterminate))
    for(const i of [2,1,3]) await cards.nth(i).locator('label').first().tap()
    await cards.nth(4).locator('summary').tap()
    await cards.nth(4).locator('details label').filter({hasText:'42÷6'}).tap()
    await p.selectOption('#practiceGap','80')
    await p.waitForFunction(()=>!$('savePractice').disabled)
    assert.equal(await p.innerText('#practiceCount'),'已选 5 / 5 题')
    await p.tap('#practiceZoom')
    assert.ok(await p.evaluate(()=>$('practicePreview').width>0 && $('practicePreview').parentElement.scrollWidth>$('practicePreview').parentElement.clientWidth))
    const [download]=await Promise.all([p.waitForEvent('download'),p.tap('#savePractice')])
    assert.equal(download.suggestedFilename(),'样张-错题集.pdf')
    assert.equal(fs.readFileSync(await download.path()).subarray(0,5).toString(),'%PDF-')
    const exported=await p.evaluate(()=>window.exported)
    assert.equal(exported.pages,2)
    assert.equal(exported.crop,135)
    assert.equal(exported.face,'kai')
    assert.equal(exported.border,false)
    assert.equal(exported.margin,60)
    assert.equal(exported.sources.filter(n=>n===2).length,1)
    assert.match(exported.text,/错题集.*解决问题.*商店.*梨有多少.*请写出算式.*路线图.*请填表.*单价.*甲.*乙.*丙.*丁.*42÷6/)
    assert.doesNotMatch(exported.text,/姓名|作答|期末练习|苹果|12|23\+5/)
    await p.tap('#closePractice')
    assert.ok(await p.evaluate(()=>JSON.stringify(draft)===before))
    await p.reload()
    await ready()
    await p.tap('#openPractice')
    assert.equal(await p.inputValue('#practiceGap'),'80')
    assert.equal(await p.innerText('#practiceCount'),'已选 5 / 5 题')
    await p.tap('#practiceClear')
    assert.ok(await p.isDisabled('#savePractice'))
    await p.tap('#practiceAll')
    assert.equal(await p.locator('#practiceList input:not(:checked)').count(),0)
    await p.tap('#closePractice')
    assert.equal(await p.evaluate(()=>draft.rows[11].items[2].text),'')
    assert.deepEqual(errors,[])
    console.log('Practice PDF, original numbering, shared stem, nested choices, diagram, table, columns, reload and isolated edits passed')
  } finally {await browser.close()}
})()
