const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:375,height:812},hasTouch:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    p.setDefaultTimeout(15000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8329/exam.html')
    const variants=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const clue=(text,y)=>({x:240,y,w:180,h:30,text,phonetic:{text,x:240,y,w:180,h:30,printInk:true}})
      const mixed=clue('绿（lv）',215)
      mixed.phonetic.options=[{value:'lǜ',from:85,to:160,use:false,y:215}]
      const items=[clue('Tiān  shuǐ　liú',100),mixed]
      draft={w:600,h:800,rows:items.map(item=>({type:'题干',y:item.y,keep:true,items:[item]}))}
      renderParts()
      return examTypography.toneChoices('mā lv nue\u0300 nU:3 Lüè liu shui ou 绿（diao）').map(x=>x.variants[2])
    })
    assert.deepEqual(variants,['mǎ','lǚ','nǚ','Lüě','liǔ','shuǐ','ǒu','diǎo'])
    const editor=p.locator('.toneEditor').first()
    await editor.locator('.toneTokens button').nth(1).tap()
    const choices=editor.locator('.toneChoices button')
    assert.deepEqual(await choices.allTextContents(),['一声shuī','二声shuí','三声shuǐ','四声shuì','轻声shui'])
    await choices.nth(3).tap()
    const text=p.locator('#parts input[type=text]').first()
    assert.equal(await text.inputValue(),'Tiān  shuì　liú')
    assert.ok(await p.evaluate(()=>draft.rows[0].items[0].asText))
    await text.focus()
    await text.evaluate(el=>{el.setSelectionRange(1,1);el.dispatchEvent(new Event('keyup'))})
    await choices.last().tap()
    assert.equal(await text.inputValue(),'Tian  shuì　liú')
    const options=p.locator('.phoneticOptions')
    await options.locator('.toneTokens button').tap()
    await options.locator('.toneChoices button').nth(1).tap()
    assert.deepEqual(await p.evaluate(()=>{
      const item=draft.rows[1].items[0],o=item.phonetic.options[0]
      return [item.text,o.use,o.value,!!examLanguage.useClip(item)]
    }),['绿（lv）',true,'lǘ',true])
    assert.ok(await p.evaluate(()=>document.querySelector('#parts').scrollWidth<=document.querySelector('#parts').clientWidth+1))
    // A tick may leave just one of a pair of readings as unrecognized ink.
    await p.evaluate(()=>{
      const item=draft.rows[1].items[0]
      item.phonetic.options.push({from:160,to:180,value:'',use:false,y:215})
      renderParts()
      const c=$('paperPreview'),r=c.getBoundingClientRect(),o=item.phonetic.options[1]
      const hit=c.regions.find(region=>region.item===o)
      c.dispatchEvent(new MouseEvent('click',{clientX:r.left+(hit.x+hit.width/2)*2*r.width/c.width,
        clientY:r.top+hit.y*2*r.height/c.height}))
    })
    assert.equal(await p.locator('.locatedField').getAttribute('aria-label'),'第 2 个拼音')
    await options.getByRole('button',{name:'lǚ',exact:true}).tap()
    const readings=()=>p.evaluate(()=>{
      const item=draft.rows[1].items[0]
      const values=[]
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
      const draw=ctx.fillText.bind(ctx)
      ctx.fillText=(text,...args)=>{values.push(text);draw(text,...args)}
      nativeExam.preview(draft,canvas)
      return item.phonetic.options.map(o=>values.includes(o.value))
    })
    assert.deepEqual(await readings(),[true,true])
    await options.getByLabel('替换第 2 个拼音').uncheck()
    assert.deepEqual(await readings(),[true,false])
    const bands=await p.evaluate(()=>{
      const box=(l,y,w,text,h=30)=>({x:l+w/2,y,w,h,text,conf:.96})
      const lines=[box(40,62,320,'一、选择正确的读音。'),
        box(445,113,125,'回声（hui sheng）'),box(45,117,295,'清风（qing feng）'),
        box(128,128,23,'PP',17),box(245,129,95,'白云（bai'),box(340,129,42,'yun）'),
        box(45,158,140,'清风（qing feng）'),box(245,159,135,'白云（bai yun）'),
        box(445,160,130,'回声（hui sheng）')]
      const canvas=document.createElement('canvas')
      canvas.width=650;canvas.height=800
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,650,800)
      const doc=examLayout({w:650,h:800,lines,ctx},canvas)
      return doc.rows.slice(1).map(row=>[row.type,row.items.map(i=>i.text)])
    })
    const expected=['拼音选择',['清风（qing feng）','白云（bai yun）','回声（hui sheng）']]
    assert.deepEqual(bands,[expected,expected])
    assert.deepEqual(errors,[])
    console.log('Mobile tone selection, spacing, caret, ü, neutral tone and independent options passed')
  } finally {await browser.close()}
})()
