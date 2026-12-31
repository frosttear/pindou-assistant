const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(15000)
    await page.goto(process.argv[2]||'http://127.0.0.1:8655/exam.html')
    await page.evaluate(async()=>{
      await nativeExam.fonts()
      loadSheet(800,1080,c=>{c.fillStyle='black';c.fillRect(10,90,165,15)})
      function clue(text,x,y,options) {
        const item={text,x,y,w:160,h:30,conf:.95}
        return {...item,phonetic:{...item,printInk:true,options}}
      }
      const options=['da','dá'].map((value,j)=>({from:60+j*45,to:105+j*45,value,use:false,y:100}))
      const first=clue('答（da',110,100,options)
      const items=[first,...[1,2,3].map(i=>({text:'例词'+i,x:110+i*190,y:100,w:150,h:30,conf:1}))]
      draft={w:800,h:1080,rows:[
        {type:'拼音选择',y:100,columns:4,keep:true,items},
        {type:'拼音填空',y:160,columns:2,keep:true,items:[clue('bái  yun',120,160),clue('a',430,160)]}
      ]}
      renderParts()
    })
    const tap=async(row,part,option,fraction=.5,side)=>{
      const [x,y]=await page.evaluate(([row,part,option,fraction,side])=>{
        const c=$('paperPreview'),item=draft.rows[row].items[part]
        const target=option==null?item:item.phonetic.options[option]
        const region=c.regions.find(r=>r.item===target && r.answerSide===side)
        $('proofBody').scrollIntoView({block:'center'})
        const box=c.getBoundingClientRect()
        return [box.left+(region.x+region.width*fraction)*2*box.width/c.width,box.top+region.y*2*box.height/c.height]
      },[row,part,option,fraction,side])
      await page.touchscreen.tap(x,y)
    }
    const options=()=>page.evaluate(()=>draft.rows[0].items[0].phonetic.options.map(o=>[o.value,o.use]))
    await tap(0,0,0)
    assert.deepEqual(await options(),[['da',true],['dá',false]])
    assert.equal(await page.locator('.locatedField').getAttribute('aria-label'),'第 1 个拼音')
    await page.locator('.phoneticOptions .toneChoices button').nth(2).tap()
    assert.deepEqual(await options(),[['dǎ',true],['dá',false]])
    await page.tap('#showLayout')
    await tap(0,0,1)
    assert.equal((await options())[1][1],false)
    const choose=(name,value)=>page.locator('#blockTools label').filter({hasText:name}).locator('select').selectOption(value)
    await choose('每行栏数','2')
    await choose('字体','kai')
    await choose('字重','bold')
    await page.waitForFunction(()=>!$('paperPreview').loadingFace)
    const styles=()=>page.evaluate(async()=>{
      const layout=await nativeExam.sharePage(draft)
      return layout.blocks.filter(b=>b.id===0).map(b=>[b.text,b.face,b.bold])
    })
    const styled=await styles()
    assert.deepEqual(styled.map(a=>a[0]),['dǎ','例词1','例词2','例词3'])
    assert.ok(styled.every(([,font,bold])=>font==='kai' && bold))
    await page.getByRole('button',{name:'校对拼音',exact:true}).tap()
    assert.equal(await page.locator('.locatedField').getAttribute('aria-label'),'第 2 个拼音')
    assert.deepEqual(await options(),[['dǎ',true],['dá',true]])
    assert.ok(await page.evaluate(()=>examLanguage.useClip(draft.rows[0].items[0])))
    await tap(1,0,null,.83)
    assert.ok(await page.evaluate(()=>draft.rows[1].items[0].asText))
    const line=page.locator('#parts>div').nth(1)
    assert.equal(await line.locator('.toneChoices button').first().textContent(),'一声yūn')
    await line.locator('.toneChoices button').nth(1).tap()
    assert.equal(await line.locator('input[type=text]').first().inputValue(),'bái  yún')
    await tap(1,1,null,.5,0)
    assert.ok(await page.evaluate(()=>!draft.rows[1].items[1].asText))
    await tap(1,1)
    await page.waitForTimeout(100)
    assert.ok(await page.isHidden('#operatorPicker'))
    assert.ok(await page.evaluate(()=>draft.rows[1].items[1].asText))
    const pdf=await page.evaluate(async()=>{
      const blob=await nativeExam.pdf(structuredClone(draft))
      const doc=await PDFLib.PDFDocument.load(await blob.arrayBuffer())
      return doc.getPage(0).node.Resources().lookup(PDFLib.PDFName.of('Font')).keys().length
    })
    assert.ok(pdf>=2)
    assert.deepEqual(errors,[])
    console.log('Mobile pinyin editing, option isolation, reflow, font and weight, single vowels and embedded PDF fonts passed')
  } finally {await browser.close()}
})()
