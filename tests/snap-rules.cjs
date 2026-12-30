const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    p.setDefaultTimeout(15000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e))
    await p.goto(process.argv[2]||'http://127.0.0.1:8338/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      source.width=1000;source.height=1400
      const item=(x,y,text)=>({x,y,text,w:80,h:25,conf:1})
      const rows=[120,190].map(y=>({type:'题干',y,keep:true,items:[item(140,y,'横向对齐')]}))
      rows.push({type:'题干',y:260,keep:true,items:[{...item(140,260,'填写'),underline:170},item(380,260,'。')]})
      rows.push({type:'填空',y:340,columns:2,keep:true,items:[.3,.6].map((ruleRatio,col)=>({
        ...item(140+col*480,340,'提示'),ruleRatio,col}))})
      draft={w:1000,h:1400,vocabulary:true,rows,layout:{groups:rows.map(pageGroup),itemMoves:{'0:0':24}}}
      renderParts()
    })
    await p.click('#showLayout')
    const data=()=>p.evaluate(()=>{
      const c=$('paperPreview')
      return {x:c.regions.map(r=>r.x),width:c.rules.map(r=>r.width)}
    })
    const move=async(rule,delta)=>{
      const [x,y,k]=await p.evaluate(rule=>{
        const c=$('paperPreview'),r=rule?c.rules[0]:c.regions[0],s=c.parentElement
        $('proofBody').scrollIntoView({block:'center'})
        const k=c.getBoundingClientRect().width*2/c.width
        const x=(r.x+r.width*(rule?1:.5))*k,y=r.y*k
        s.scrollLeft=x-s.clientWidth/2;s.scrollTop=y-s.clientHeight/2
        const rect=c.getBoundingClientRect()
        return [rect.left+x,rect.top+y,k]
      },rule)
      await p.mouse.move(x,y)
      await p.mouse.down()
      await p.mouse.move(x+k*delta,y,{steps:5})
      await p.waitForTimeout(100)
      if(!rule) assert.ok(await p.evaluate(()=>{
        const c=$('paperPreview'),x=Math.round(c.regions[1].x*2)
        const pixels=c.getContext('2d').getImageData(x-2,10,5,1).data
        return pixels.some((v,i)=>i%4===0 && v<160 && pixels[i+1]>v+40)
      }),'visible snapped guide')
      await p.mouse.up()
    }
    const near=(v,w)=>assert.ok(Math.abs(v-w)<.1,v+' != '+w)
    const before=await data()
    near(before.width[2],before.width[1]*2)
    for(const zoom of ['100','200']) {
      await p.selectOption('#paperScale',zoom)
      await move(false,before.x[1]-before.x[0]-1)
      const {x}=await data()
      near(x[0],x[1])
      await p.keyboard.press('ArrowRight')
      near((await data()).x[0],x[1]+1)
      await p.keyboard.press('ArrowLeft')
      near((await data()).x[0],x[1])
      for(let i=0;i<3;i++) await p.click('#undoPage')
      near((await data()).x[0],before.x[0])
    }
    await move(true,-20)
    const shorter=await data()
    assert.ok(Math.abs(shorter.width[0]-before.width[0]+20)<2)
    near(shorter.x[3]-before.x[3],shorter.width[0]-before.width[0])
    const field=p.getByLabel('横线长度（pt）')
    const plus=p.getByRole('button',{name:'加长横线 1 pt'})
    const minus=p.getByRole('button',{name:'缩短横线 1 pt'})
    await plus.tap()
    await plus.tap()
    near((await data()).width[0],shorter.width[0]+2)
    await minus.tap()
    near((await data()).width[0],shorter.width[0]+1)
    await field.press('ArrowUp')
    await field.press('ArrowDown')
    await field.press('ArrowDown')
    near((await data()).width[0],shorter.width[0])
    await field.fill('1')
    await field.press('Enter')
    assert.ok(await minus.isDisabled())
    await field.fill('9999')
    await field.press('Enter')
    assert.ok(await plus.isDisabled())
    await field.fill('135')
    await field.press('Tab')
    near((await data()).width[0],135)
    const saved=await p.evaluate(async()=>{
      const copy=JSON.parse(JSON.stringify(draft)),c=document.createElement('canvas')
      nativeExam.preview(copy,c)
      return [c.rules[0].width,(await nativeExam.pdf(copy)).type]
    })
    assert.deepEqual(saved,[135,'application/pdf'])
    await p.getByText('恢复自动长度',{exact:true}).click()
    assert.deepEqual(await data(),before)
    assert.deepEqual(errors,[])
    console.log('Guide, snap, keyboard, proportional rules, resize, restore and PDF passed')
  } finally {await browser.close()}
})()
