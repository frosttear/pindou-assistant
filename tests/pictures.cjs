const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const routes=await page.evaluate(()=>{
      const input=document.createElement('canvas')
      input.width=900;input.height=600
      const pen=input.getContext('2d')
      pen.fillStyle='white';pen.fillRect(0,0,900,600)
      pen.fillStyle='#aaa';pen.fillRect(100,230,500,2)
      function sample(mid,second,fragment){
        const line=(type,y,labels)=>({type,y,keep:true,items:labels.map(([x,text])=>({x,y,text,w:65,h:20}))})
        const doc={w:900,h:600,rows:[
          line('算式',215,[[240,'1.5km'],[480,second]]),
          line('答题区',230,[[355,mid]]),
          line('题干',250,[[100,'甲站'],[360,'乙站'],[600,'丙站']]),
          line('题干',310,[[200,'请计算路程。']])
        ]}
        if(fragment){
          doc.rows[1].keep=false
          Object.assign(doc.rows[1].items[0],fragment)
        }
        detectPictures(doc,input)
        return printableGroups(doc).map(r=>r.type)
      }
      return [sample('##','800米'),sample('另起一题','800米'),sample('##','12+3'),
        sample('A b.','800米',{w:18,h:7,conf:.57}),
        sample('A b.','800米',{w:18,h:20,conf:.57}),
        sample('A b.','800米',{w:18,h:7,conf:.98}),
        sample('A b.','800米',{w:18,h:7,conf:.57,x:800})]
    })
    assert.deepEqual(routes[0],['配图','题干'])
    assert.ok(!routes[1].includes('配图') && !routes[2].includes('配图'))
    assert.deepEqual(routes[3],routes[0])
    assert.ok(routes.slice(4).every(rows=>!rows.includes('配图')))
    const count=await page.evaluate(async()=>{
      await nativeExam.fonts()
      loadSheet(960,1280,c=>{
        c.fillStyle='black'
        c.font='20px sans-serif'
        c.fillText('图中有几个三角形？',110,100)
        c.lineWidth=3
        for(const [x,color] of [[100,'#222'],[380,'#aaa'],[660,'#b00020']]) {
          c.strokeStyle=color
          c.strokeRect(x,140,180,130)
          c.beginPath();c.moveTo(x,140);c.lineTo(x+180,270);c.stroke()
        }
      })
      const row=(x,y,w,text)=>({type:'题干',keep:true,y,items:[{text,x,y,w,h:23,conf:1}]})
      draft={w:960,h:1280,rows:[row(200,93,180,'图中有几个三角形？'),row(185,190,20,'A')]}
      detectPictures(draft)
      renderParts()
      return [draft.rows.filter(r=>r.clip).length,printableGroups(draft).length]
    })
    assert.deepEqual(count,[1,2])
    const check=page.locator('#parts>div').filter({has:page.locator('.picture-thumb')}).locator('input[type=checkbox]')
    await check.uncheck()
    assert.equal(await page.evaluate(()=>printableGroups(draft).at(-1).items[0].text),'A')
    await page.click('#addPicture')
    const box=await page.locator('#picturePicker').boundingBox()
    await page.mouse.move(box.x+box.width*.62,box.y+box.height*.25)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width*.36,box.y+box.height*.08,{steps:5})
    await page.mouse.up()
    await page.click('#applyPicture')
    const result=await page.evaluate(async()=>{
      const blob=await nativeExam.pdf(JSON.parse(JSON.stringify(draft)))
      const file=await PDFLib.PDFDocument.load(await blob.arrayBuffer())
      return [draft.rows.filter(r=>r.clip&&r.keep).length,file.getPage(0).node.Resources().lookup(PDFLib.PDFName.of('XObject')).keys().length]
    })
    assert.deepEqual(result,[1,1])
    assert.deepEqual(errors,[])
    console.log('Automatic crop, light and coloured exclusions, manual selection and PDF image passed')
  } finally {await browser.close()}
})()
