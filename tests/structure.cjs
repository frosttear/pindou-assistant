const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const data=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const w=1000,h=1400
      const canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
      ctx.fillStyle='black'
      const lines=[]
      const item=(x,y,text,width=96)=>lines.push({x:x+width/2,y,text,w:width,h:24,conf:.99,slope:0})
      const band=(xs,y,labels)=>xs.forEach((x,j)=>item(x,y+j,labels[j]))
      band([80,285,690],100,['7+9=','17×8=','81÷9='])
      band([83,688],142,['4+1=','27÷9='])
      item(72,240,'1.选择正确的答案。',340)
      band([75,325,555,780],290,['A.苹果','B.橘子','C.桃','D.梨'])
      item(74,345,'（Ａ）小  （Ｂ）中  （Ｃ）大',700)
      for(let n=0;n<2;n++) {
        const y=440+45*n
        band([80+n*2,390+n*3,680],y,['语文','数学','英语'])
        for(const x of [185,500,790]) ctx.fillRect(x,y+10,135,2)
      }
      band([60,525],565,['1.求面积','2.求周长'])
      band([61,524],610,['3.求边长','4.求角度'])
      item(60,735,'5.解答问题。',260)
      item(60,865,'6.继续解答。',260)
      item(60,1245,'7.最后一题。',260)
      // A ruled grid has priority even when its cells contain choices.
      for(const y of [1275,1315,1355]) ctx.fillRect(80,y,780,2)
      for(const x of [80,340,600,860]) ctx.fillRect(x,1275,2,81)
      for(const y of [1295,1335]) band([140,405,665],y,['A.甲','B.乙','C.丙'])
      draft=examLayout({lines,w,h,ctx},canvas)
      renderParts()
      const controls=[
        ['3.14米','4.15米'],['6.23米','9.58米'],['A.甲','C.丙'],['A.甲','A.乙']
      ].map((labels,j)=>({y:150+j*36,conf:.98,items:labels.map((text,k)=>({text,x:125+420*k,y:150+j*36,w:88,h:25,conf:1}))}))
      examStructure.detect(controls,w,[])
      return {labels:draft.rows.map(r=>examStructure.label(r)),cols:draft.rows[1].items.map(i=>i.col),
        merged:draft.rows[4].items.map(i=>i.text).join(''),controls:controls.some(r=>r.type)}
    })
    assert.deepEqual(data.labels,['并列算式','并列算式','题干','选项','选项','横线填空','横线填空',
      '并列题','并列题','题干','题干','题干','表格','表格'])
    assert.equal(data.controls,false)
    assert.deepEqual(data.cols,[0,2])
    assert.equal(data.merged,'（Ａ）小  （Ｂ）中  （Ｃ）大')
    const positions=()=>p.evaluate(()=>{
      const at=id=>$('paperPreview').regions.filter(r=>r.id===id)
      return [at(0)[1].x,at(0)[2].x,at(1)[1].x,at(5)[1].x,at(6)[1].x,
        at(10)[0].y-at(9)[0].y,at(11)[0].y-at(10)[0].y]
    })
    const auto=await positions()
    assert.equal(auto[1],auto[2])
    assert.equal(auto[3],auto[4])
    assert.ok(auto[6]>auto[5]*1.8)
    await p.click('#showLayout')
    assert.match(await p.textContent('#detectedLayout'),/3 栏并列算式/)
    await p.selectOption('#paperStyle','uniform')
    const uniform=await positions()
    assert.notEqual(uniform[0],auto[0])
    assert.ok(Math.abs(uniform[5]-uniform[6])<1)
    await p.click('#undoPage')
    assert.deepEqual(await positions(),auto)
    await p.selectOption('#pageBlock','10')
    await p.getByLabel('下方留白').selectOption('0')
    assert.ok((await positions())[6]<30)
    await p.click('#undoPage')
    assert.deepEqual(await positions(),auto)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    assert.deepEqual(errors,[])
    console.log('Mixed sections, missing slots, options, fill-in guides, table priority, measured gaps and overrides passed')
  } finally {await browser.close()}
})()
