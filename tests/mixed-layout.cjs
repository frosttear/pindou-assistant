const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch()
  try {
    const p=await browser.newPage()
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await p.evaluate(()=>{
      function sample(scale,onLeft,mode='print') {
        const x=onLeft?135:660
        const item=(x,y,text,w=98)=>({x:x*scale,y:y*scale,text,w:w*scale,h:22*scale,conf:mode==='faint'?.56:.98})
        const bodyX=onLeft?450:360
        const lines=[item(bodyX,110,'一群小朋友去公园。',340),item(bodyX-195,114,'5.',40),
          item(bodyX,145,'请比较两种不同的方法。',340),item(bodyX,180,'你有什么发现？',340)]
        if(mode!=='prose') lines.push(item(x+10,108,'235',72),item(x,128,'×24'),item(x,148,'940'),
          item(x-12,168,'470',75),item(x,188,'5640'))
        const dark=(u,v)=>mode!=='unruled' && Math.abs(u/scale-x)<=50 && (Math.abs(v/scale-138)<1 || Math.abs(v/scale-178)<1)
        const rows=printedExamples(lines,900*scale,dark)
        if(!rows.length) return []
        const canvas=document.createElement('canvas'),doc={w:900*scale,h:1200*scale,rows}
        nativeExam.preview(doc,canvas)
        const caption=canvas.regions.find(i=>i.id===0),figure=canvas.regions.find(i=>i.id===1)
        rows[1].keep=false
        nativeExam.preview(doc,canvas)
        return [rows[0].items[0].text,rows[0].depth,figure.x<caption.x,canvas.regions.length]
      }
      return [sample(.8,true),sample(1.4,false),sample(1,false,'prose'),sample(1,false,'unruled'),sample(1,false,'faint')]
    })
    assert.deepEqual(result,[['5.',3,true,4],['5.',3,false,4],[],[],[]])
    console.log('Left/right figures, scale, reading order, independent visibility and negative samples passed')
  } finally {await browser.close()}
})()
