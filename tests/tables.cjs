const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage({viewport:{width:390,height:844}})
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    assert.deepEqual(await p.evaluate(async()=>{
      const c=document.createElement('canvas')
      c.width=300;c.height=80
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,300,80)
      const grid={xs:[15,145,275],ys:[15,65],cuts:[[true,true]]}
      const lines=[80,210].map(x=>({x,y:40,w:50,h:20,text:'5×（',conf:.99}))
      const raw=async box=>({text:box.x<145?'5×(  )':'5×（39）'})
      const out=await readGrids([grid],lines,ctx,null,()=>{},raw)
      return out.grids[0].items.map(i=>i.text)
    }),['5×（　　）','5×（'])
    const result=await p.evaluate(async()=>{
      const canvas=document.createElement('canvas')
      const w=canvas.width=960,h=canvas.height=1200
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white'
      ctx.fillRect(0,0,w,h)
      ctx.fillStyle='#555'
      const draw=(xs,ys)=>{
        for(const x of xs) ctx.fillRect(x,ys[0],1,ys.at(-1)-ys[0]+1)
        for(const y of ys) ctx.fillRect(xs[0],y,xs.at(-1)-xs[0]+1,1)
      }
      draw([130,220,280],[200,230,260])
      draw([340,400,450,530],[196,226,256,286])
      draw([140,420],[430,465,500])
      const lines=[{text:'3.',x:85,y:180},{text:'单价',x:175,y:215},{text:'路程',x:490,y:211}]
        .map(v=>({...v,w:30,h:18,conf:1}))
      const scan=await readGrids(ruledGrids(ctx,w,h),lines,ctx,()=>{throw Error('blank cell read')},()=>{})
      draft=examLayout({...scan,w,h,ctx},canvas)
      renderParts()
      const [number,table]=printableGroups(draft)
      return [number.items[0].text,table.grids.length,table.items.length,table.items[0].text,table.items[6].text,
        document.querySelectorAll('#parts input[placeholder="空白"]').length]
    })
    assert.deepEqual(result,['3.',2,13,'单价','路程',13])
    await p.locator('#parts input[placeholder="空白"]').nth(1).fill('数量')
    assert.equal(await p.evaluate(()=>printableGroups(draft)[1].items[1].text),'数量')
    console.log('Side-by-side grids, blank cells and table editing passed')
  } finally {await browser.close()}
})()
