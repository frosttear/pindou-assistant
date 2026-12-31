// Test the shared detector geometry with no model download or private photos.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage()
    await p.route('**/exam-pdf.js*',async route=>{
      const response=await route.fetch()
      const body=(await response.text()).replace('return {recognize,preview','return {overview,mergeGrids,reconcile,recognize,preview')
      await route.fulfill({response,body})
    })
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await p.evaluate(async()=>{
      const c=document.createElement('canvas')
      c.width=1080;c.height=1920
      const ctx=c.getContext('2d',{willReadFrequently:true})
      ctx.fillStyle='#bebebe';ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle='#838383'
      for(const x of [120,300,480,660,840])ctx.fillRect(x,700,1,141)
      for(const y of [700,840])ctx.fillRect(120,y,721,1)
      ctx.fillRect(300,770,541,1)
      for(const y of [950,1020,1090])ctx.fillRect(120,y,721,1)
      // Simulate a mobile resampler losing every border in resized canvases.
      const saved=ruledGrids
      ruledGrids=()=>[]
      let plan
      try {
        plan=await nativeExam.overview(c,928,1664,async small=>{
          const {width:w,height:h}=small.canvas
          const data=new Float32Array(w*h)
          for(let y=294;y<305;y++)data.fill(.9,y*w+40,y*w+175)
          return {data,dims:[1,1,h,w]}
        },()=>{},{})
      } finally {ruledGrids=saved}
      const boxes=nativeExam.reconcile([],plan,true,[520])
      const repeated=nativeExam.reconcile(boxes.slice(),plan,true,[520])
      const table=plan.grids[0]
      const fine={xs:[100,200,300],ys:[30,60,90],cuts:[[false,true]]}
      const merged=nativeExam.mergeGrids([fine],[{xs:[100,150,200,300],ys:fine.ys}])
      const prompts=['请勾画““','在合适的选项后画“”','用“√”选择','计算√9','根号用“√”表示','请填写“”'].map(text=>({
        keep:true,type:'题干',items:[{text}]
      }))
      instructionTicks([prompts[0],{choiceBoxes:true},{choiceBoxes:true},prompts[1],{choiceBoxes:true},{choiceBoxes:true},...prompts.slice(2)])
      return [plan.grids.length,table?.xs.length,table?.ys.length,table?.cuts,
        boxes.length,repeated.length,merged[0].xs.length,prompts.map(r=>r.items[0].text)]
    })
    assert.deepEqual(result,[1,5,3,[[false,true,true,true]],1,1,3,
      ['请勾画“✓”','在合适的选项后画“✓”','用“✓”选择','计算√9','根号用“√”表示','请填写“”']])
    console.log('Source hairlines, merged and open borders, seam recovery, ticks and radicals passed')
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
