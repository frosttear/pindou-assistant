const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    assert.deepEqual(await page.evaluate(()=>{
      const row=(y,cells)=>({y,text:cells.map(c=>c[1]).join(''),items:cells.map(([x,text])=>({text,x,y,w:72,h:22}))})
      const rows=[row(40,[[90,'一、看拼音，写词语。']]),row(80,[[80,'lan tian'],[220,'bai yun'],[360,'xue xi']]),
        row(114,[[360,'学习']]),row(121,[[80,'蓝天'],[220,'白云']]),row(150,[[80,'新题目']])]
      examLanguage.detect(rows,440,700,()=>false)
      return rows.map(r=>r.type||'')
    }),['大题','拼音填空','答题区','答题区',''])
    const result=await page.evaluate(async()=>{
      await nativeExam.fonts()
      const w=800,h=1080,lines=[]
      const item=(x,y,text,width,positions)=>lines.push({x:x+width/2,y,w:width,h:26,text,positions,conf:.96,slope:0})
      item(75,85,'一、看拼音，写词语。',240)
      for(const [j,x] of [100,300,500].entries()) {
        item(x,135,['lan tian','bai yun','xue xi'][j],85)
        item(x,175,'（作答）',95)
      }
      item(80,265,'二、根据题意填空。',220)
      item(80,350,'心情由晴朗变为阴天。',440,[90,110,130,188,221,270,290,366,405,509])
      item(80,440,'请读加点文字部分',170,[90,110,130,150,170,190,210,230])
      lines.sort((a,b)=>a.y-b.y)
      loadSheet(w,h,c=>{
        c.fillStyle='#111'
        c.fillRect(145,362,110,2);c.fillRect(310,362,180,2)
        c.fillRect(185,345,4,14);c.fillRect(400,343,4,13)
        c.fillRect(123,452,105,2)
      })
      draft=examLayout({w,h,lines,ctx:original},source)
      syncRegions()
      renderParts()
      const fields=draft.rows[4].items
      return [draft.rows[1].type,draft.rows[1].columns,draft.rows[2].keep,
        fields.map(i=>i.text),fields.filter(i=>i.answer).map(i=>i.answer.text),draft.rows[5].items[0].text,
        regionsMask.answerLines.length,output.getImageData(186,350,1,1).data[0],output.getImageData(178,362,1,1).data[0]]
    })
    assert.deepEqual(result.slice(0,7),['拼音填空',3,false,['心情由','变为','。'],['晴朗','阴天'],'请读加点文字部分',2])
    assert.ok(result[7]>200 && result[8]<150)
    await page.click('#showSource')
    const hit=()=>page.evaluate(()=>{
      const c=$('paperPreview'),r=c.getBoundingClientRect(),q=draft.rows[4].items[0].answer
      c.dispatchEvent(new MouseEvent('click',{clientX:r.left+q.x*r.width/draft.w,clientY:r.top+q.y*r.height/draft.h}))
      return [regionsMask.answerLines.length,output.getImageData(186,350,1,1).data[0]]
    })
    assert.equal((await hit())[0],1)
    assert.equal((await hit())[0],2)
    await page.click('#showPrint')
    const field=page.locator('#parts input[type=text]').nth(1)
    await field.fill('lán  tiān')
    assert.equal(await page.evaluate(()=>examLanguage.useClip(draft.rows[1].items[0])),false)
    assert.equal(await field.inputValue(),'lán  tiān')
    await page.click('#showLayout')
    await page.locator('#blockTools').getByLabel('字体').selectOption('kai')
    assert.ok(await page.evaluate(async()=> (await nativeExam.pdf(draft)).size>10000))
    assert.deepEqual(errors,[])
    console.log('Pinyin grid, spaces, two inline blanks, protected emphasis, tap restoration, Kai PDF passed')
  } finally {await browser.close()}
})()
