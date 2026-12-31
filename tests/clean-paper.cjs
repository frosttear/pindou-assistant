// Serve docs locally. No photos, fonts or model downloads required.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const b=await chromium.launch()
  try {
    const p=await b.newPage()
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const result=await p.evaluate(()=>{
      const w=800,h=900
      loadSheet(w,h,c=>{
        const paper=c.createLinearGradient(0,0,w,0)
        paper.addColorStop(0,'#999');paper.addColorStop(1,'#eee')
        c.fillStyle=paper;c.fillRect(0,0,w,h)
        c.fillStyle='#242424'
        c.fillRect(0,860,w,40) // desk outside sheet
        c.fillRect(155,90,55,3)
        c.fillRect(234,86,10,7)
        c.fillRect(225,100,86,2)
        c.fillRect(230,210,4,17)
        c.fillRect(320,307,6,9)
        c.fillStyle='#949494';c.fillRect(180,214,30,1)
        c.fillStyle='#aaa';c.fillRect(550,460,120,76)
      })
      const prompt=(type,text,x,y,width)=>({type,keep:true,y,items:[{x,y,w:width,h:22,text}]})
      const clip=pictureBox({w,h},520,434,700,564)
      clip.geometry={l:520,t:434,shaded:true,panels:[{l:540,r:680,t:450,b:546,filled:true}],strokes:[],squares:[]}
      const doc={w,h,privacyBands:[[.082,.122,[[.19,.26,.39,'班级']]]],
        rows:[prompt('信息栏','班级：',220,93,200),prompt('题干','12. 3÷4',220,218,160),pictureRow(clip)]}
      const read=(x,y,c=output)=>c.getImageData(x,y,1,1).data[1]
      const checks=()=>[read(105,370),read(699,370),read(320,310),read(60,859),read(232,213),
        read(193,214),read(593,490),read(166,91),read(237,88),read(250,101)]
      draft=doc
      syncRegions()
      const untreated=read(105,370)
      let runs=''
      for(let y=300;y<330;y++)runs+=String.fromCharCode(y+64,310+64,345+64)
      doc.cleanMask={w,h,runs}
      syncRegions()
      const normalized=checks()
      const brush={width:24,restore:true}
      const point=[322,310]
      paint(brush,point,point)
      const restored=[read(322,310),read(316,310)]
      paint({...brush,restore:false},point,point)
      const erased=read(322,310)
      paperView='repair'
      refreshPaper()
      const shown=!$('whiteOption').hidden
      const preview=$('paperPreview').getContext('2d')
      $('whitePaper').click()
      return {untreated,normalized,restored,erased,shown,old:read(105,370,preview),raw:read(105,370,original)}
    })
    assert.deepEqual(result.normalized.slice(0,4),[255,255,255,255])
    const [print,thin,grey,label,value,rule]=result.normalized.slice(4)
    assert.ok(print<100 && thin<240 && grey>45 && grey<235)
    assert.ok(label<120 && value===255 && rule<120)
    assert.ok(result.restored[0]<110 && result.restored[1]===255 && result.erased===255)
    assert.ok(result.shown && result.raw<200 && result.raw===result.old && result.old===result.untreated)

    const captions=await p.evaluate(()=>{
      const w=900,h=640
      loadSheet(w,h,c=>{
        c.fillStyle='#888'
        for(const x of [100,340,580])c.fillRect(x,182,140,95)
      })
      const ctx=nativeExam.prepare(source,w,h)
      return ['notes','print','numbered'].map(mode=>{
        const intro={keep:true,type:'题干',y:130,items:[{x:230,y:130,h:24,w:380,text:'下列长方形的面积相等吗？'}]}
        const row={keep:true,type:'题干',y:160,items:[170,410,650].map((x,i)=>({
          x,y:160,w:116,h:20,text:mode==='numbered'?'图'+(i+1):'结果不同',
          slope:[.05,-.03,.01][i],conf:mode==='print'?.99:[.9,.6,.75][i]}))}
        const doc={w,h,rows:[intro,row]}
        geometryPictures(doc,ctx)
        return [row.keep,doc.rows.includes(row),doc.rows.some(r=>r.clip?.geometry?.shaded)]
      })
    })
    assert.deepEqual(captions,[[false,true,true],[true,true,true],[true,true,true]])
    console.log('Paper illumination, brush restore, labels, thin lines, filled diagrams and recoverable notes passed')
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
