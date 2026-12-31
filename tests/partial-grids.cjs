const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const grids=await page.evaluate(()=>{
      const c=document.createElement('canvas')
      const w=c.width=900,h=c.height=1160
      const pen=c.getContext('2d',{willReadFrequently:true})
      function sample(xs,rows,slope,closed=true,faint=false) {
        pen.fillStyle='white';pen.fillRect(0,0,w,h)
        pen.save()
        pen.transform(1,slope,-slope,1,0,300)
        function line(x,y,u,v,color='#555') {
          pen.strokeStyle=faint?'#e2e2e2':color;pen.lineWidth=1.6
          pen.beginPath();pen.moveTo(x,y);pen.lineTo(u,v);pen.stroke()
        }
        const end=rows.length*48+48
        for(const y of [0,end]) line(xs[0],y,xs.at(-1),y)
        for(const [i,row] of rows.entries()) for(const [j,draw] of row.entries()) {
          if(draw) line(xs[j],48*(i+1),xs[j+1],48*(i+1),'#aaa')
        }
        for(const x of xs.slice(0,closed?xs.length:-1)) line(x,0,x,end)
        line(xs[1]-34,5,xs[1]-23,12)
        line(xs[1]-23,12,xs[1]+3,-8)
        pen.restore()
        return ruledGrids(pen,w,h)
      }
      return [
        sample([90,240,433,655,802],[[false,true,true,true]],.01),
        sample([140,320,498,735],[[true,true,false]],-.04),
        sample([120,330,520,730],[[false,true,true],[true,true,true],[true,true,true]],0),
        sample([90,315,610,740],[[true,true,true]],.03,false),
        sample([100,360,600],[],.02),
        sample([105,310,520,710],[[true,true,true]],.01,true,true),
        sample([105,310,520,710],[[true,true,true]],.01,false,true)
      ]
    })
    assert.deepEqual(grids.map(v=>v.length),[1,1,1,0,0,1,0])
    assert.equal(grids[5][0].xs.length,4)
    assert.deepEqual(grids[0][0].cuts,[[false,true,true,true]])
    assert.deepEqual(grids[1][0].cuts,[[true,true,false]])
    assert.deepEqual(grids[2][0].cuts,[[false,true,true],[true,true,true],[true,true,true]])
    const result=await page.evaluate(async grid=>{
      await nativeExam.fonts()
      const canvas=document.createElement('canvas')
      const w=canvas.width=900,h=canvas.height=1160
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.fillStyle='white'
      ctx.fillRect(0,0,w,h)
      const lines=['合计','时间','速度','路程','（100）米','3分','20米/分','60米'].map((text,k)=>{
        const j=k%4
        const x=(grid.xs[j]+grid.xs[j+1])/2
        return {text,x,y:324+48*Math.floor(k/4)+.01*x,w:76,h:24,conf:1}
      })
      const scan=await readGrids([grid],lines,ctx,()=>{throw Error('unexpected reread')},()=>{})
      const doc=examLayout({...scan,w,h,ctx},canvas)
      const preview=document.createElement('canvas')
      const pen=preview.getContext('2d'),strokes=[]
      let start
      pen.moveTo=(x,y)=>{start=[x,y]}
      pen.lineTo=(x,y)=>{if(start[1]===y) strokes.push([start[0],x,y])}
      nativeExam.preview(doc,preview)
      const row=doc.rows.find(r=>r.grids)
      const hits=preview.regions
      const crosses=j=>strokes.some(([x,u,y])=>{
        const center=hits[j].x+hits[j].width/2
        return x<center && u>center && y>hits[j].y && y<hits[j+4].y
      })
      return {count:regionBoxes(row).length,hits:hits.length,free:scan.lines.length,
        dividers:[0,1,2,3].map(crosses),value:row.items[4].text}
    },grids[0][0])
    assert.deepEqual(result,{count:7,hits:8,free:0,dividers:[false,true,true,true],value:'（100）米'})
    console.log('Sloped grids, partial dividers, merged region, independent lines, printed digits and open frames passed')
  }finally{await browser.close()}
})()
