const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await page.evaluate(async()=>{
      await nativeExam.fonts()
      draft={w:900,h:1200,rows:['12.题干','3.14米','一、标题','Ⓐ选项','4正文','补充文字'].map((text,i)=>{
        const y=100+i*60
        return {type:'题干',keep:true,y,items:[{text,x:160,y,w:110,h:22,conf:1}]}
      })}
      draft.rows[4].detectedMarker={style:'number',n:4,bare:'4',offset:1}
      const ctx=$('paperPreview').getContext('2d'),paint=ctx.fillText.bind(ctx)
      window.painted=[]
      ctx.fillText=(text,x,y,w)=>{window.painted.push([text,x]);paint(text,x,y,w)}
      renderParts()
    })
    await page.click('#showLayout')
    const open=async index=>{
      await page.selectOption('#pageBlock',String(index))
      await page.locator('.layoutMarker summary').click()
    }
    const click=async label=>{
      await page.evaluate(()=>window.painted=[])
      await page.locator('.layoutMarker').getByRole('button',{name:label,exact:true}).click()
      return page.evaluate(()=>Object.fromEntries(window.painted))
    }
    async function apply(index,level,style,n,text){
      await open(index)
      await page.getByLabel('标题层级').selectOption(String(level))
      await page.getByLabel('编号样式').selectOption(style)
      await page.getByLabel('序号值').fill(String(n))
      return click('应用 '+text)
    }
    const p=await apply(0,3,'letterCircle',2,'Ⓑ')
    assert.ok(p['Ⓑ']<p['题干'] && p['Ⓐ']<p['Ⓑ'] && !('12.' in p) && '3.14米' in p)
    await open(0)
    const none=await click('无编号')
    assert.ok(!('Ⓑ' in none) && '题干' in none)
    await open(0)
    assert.ok('12.' in await click('恢复自动'))
    await page.click('#undoPage')
    assert.equal(await page.evaluate(()=>draft.layout.groups[0].manualMarker.style),'none')
    await apply(0,0,'cnCircle',3,'㊂')
    await apply(2,1,'cnParen',2,'（二）')
    const result=await apply(4,2,'circle',7,'⑦')
    assert.ok(result['三']<result['（二）'] && result['（二）']<result['⑦'] && '正文' in result)
    const pdf=await page.evaluate(async()=>{
      const blob=await nativeExam.pdf(JSON.parse(JSON.stringify(draft)))
      return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(blob)})
    })
    assert.equal(Buffer.from(pdf,'base64').subarray(0,5).toString(),'%PDF-')
    if(process.env.NUMBER_PDF) require('fs').writeFileSync(process.env.NUMBER_PDF,Buffer.from(pdf,'base64'))
    assert.deepEqual(errors,[])
    console.log('Four levels, replacement, removal, restore, undo, PDF passed')
  } finally {await browser.close()}
})()
