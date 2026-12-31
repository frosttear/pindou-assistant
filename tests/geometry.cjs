// Serve docs on port 8314. No model or worksheet upload required.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch()
  try{
    const page=await browser.newPage()
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const prompts=await page.evaluate(()=>{
      function measured(text,positions,x) {
        const item={text,x:220,y:100,w:120,h:24,positions}
        promptSquare({text,items:[item],bounds:[]},x,100,20)
        return [item.text,item.positions]
      }
      const rows=[['请在','口内画“✓”'],['在□里画“✓”'],['在里画“×”'],['在田里画图']]
        .map(parts=>({keep:true,type:'题干',items:parts.map(text=>({text}))}))
      instructionSquares(rows)
      instructionSquares(rows)
      return [measured('请在内填数',[170,190,230,250,270],210),
        measured('填写人口总数',[170,190,210,230,250,270],230)[0],...rows.map(r=>r.text)]
    })
    assert.deepEqual(prompts,[['请在□内填数',[170,190,210,230,250,270]],'填写人口总数',
      '请在□内画“✓”','在□里画“✓”','在□里画“×”','在田里画图'])
    const result=await page.evaluate(async()=>{
      const w=900,h=1100
      loadSheet(w,h,c=>{
        c.fillStyle='white';c.fillRect(0,0,w,h)
        c.strokeStyle='#999';c.lineWidth=2
        for(const x of [110,330,550,730]){
          c.beginPath();c.moveTo(x,160);c.lineTo(x+50,260);c.lineTo(x-50,260);c.closePath();c.stroke()
          c.strokeRect(x-13,282,26,26)
        }
        // One faint measurement line with a tiny break and a detached speck.
        c.fillStyle='#e9e9e9';c.fillRect(135,132,210,2);c.fillRect(347,132,270,2)
        c.fillStyle='#aaa';c.fillRect(290,125,2,2)
        c.fillStyle='#111';c.fillRect(325,290,10,10)
        c.strokeRect(110,440,120,90)
        c.beginPath();c.moveTo(320,495);c.lineTo(790,495);c.stroke()
        c.beginPath();c.moveTo(535,460);c.lineTo(535,550);c.stroke()
        c.fillStyle='#aaa';c.fillRect(110,730,140,90);c.fillRect(410,730,140,90)
      })
      const prompt=(text,y)=>({type:'题干',keep:true,y,items:[{x:220,y,w:340,h:24,text}]})
      const doc={w,h,rows:[prompt('1.选择三角形，在里画“✓”。',100),prompt('2.将图形的边展开在射线上。',380),
        prompt('3.长方形的阴影面积是多少？',670),prompt('4.计算下列算式。',930)]}
      detectPictures(doc,source,nativeExam.prepare(source,w,h))
      const pics=doc.rows.filter(r=>r.clip)
      function pixel(box,x,y){
        const c=pictureCanvas(doc,box)
        return c.getContext('2d').getImageData(Math.floor(x-box.x+box.w/2),Math.floor(y-box.y+box.h/2),1,1).data[0]
      }
      const [choice,ray,fill]=pics.map(r=>r.clip)
      const original={...choice,original:true}
      const reference=choice.geometry.strokes.length===1 && pixel(choice,346,133)<200
      const noise=pixel(choice,290,125)>245
      // A repair in one location must not opt the entire crop out of cleaning.
      doc.repairStrokes=[
        {width:10,points:[[470,495]]},
        {width:12,points:[[535,480]],restore:true},
        {width:3,points:[[585,487],[625,487]],geometry:3}
      ]
      const erased=pixel(ray,470,495)>245
      const restored=pixel(ray,535,480)<210
      const added=pixel(ray,610,487)<140
      const clean=pixel(ray,535,510)>245
      delete doc.repairStrokes
      const layout=await nativeExam.sharePage(doc)
      return {reference,noise,erased,restored,added,clean,count:layout.pictures.length,squares:choice.geometry.squares.length,
        blank:pixel(choice,330,295)>245,restore:pixel(original,330,295)<50,
        line:[494,495,496].some(y=>pixel(ray,535,y)<190),arc:pixel(ray,535,475)>245,
        shaded:pixel(fill,140,770)<220,label:doc.rows[0].items[0].text.includes('在□里')}
    })
    assert.deepEqual(result,{reference:true,noise:true,erased:true,restored:true,added:true,clean:true,count:3,squares:4,blank:true,restore:true,line:true,arc:true,shaded:true,label:true})
    // The lower polygon touches its ray via a diagonal pencil stroke.
    // An aligned ray without a matching polygon must not gain a fake one.
    const pairs=await page.evaluate(async()=>{
      const w=900,h=900
      async function scan(lower,shade) {
        loadSheet(w,h,c=>{
          c.strokeStyle='#555';c.lineWidth=2
          c.strokeRect(125,140,100,65)
          if(lower==='broken'){
            for(let i=0;i<6;i++){
              c.strokeRect(150+12*i,280+14*i,4,5)
              c.strokeRect(210-12*i,280+14*i,4,5)
            }
            c.strokeRect(178,354,5,4)
          } else if(lower){
            c.stroke(new Path2D('M140 310 L180 264 L225 310 L212 356 L152 356 Z'))
            c.stroke(new Path2D('M225 310 L274 285 L300 310'))
          }
          c.strokeStyle='#555';c.stroke(new Path2D('M300 175 H760'))
          c.strokeStyle=shade;c.stroke(new Path2D('M300 310 H760'))
        })
        const row={type:'题干',keep:true,y:100,items:[
          {text:'把图形的边展开到直线上。',x:195,y:100,w:300,h:22},
          {text:'36mh',x:430,y:100,w:50,h:22}]}
        const doc={w,h,rows:[row]}
        geometryPictures(doc,nativeExam.prepare(source,w,h))
        const layout=await nativeExam.sharePage(doc)
        const {clip}=layout.pictures[0]
        const c=pictureCanvas(doc,clip)
        const pen=c.getContext('2d')
        function ink(x,y) {
          x=Math.round(x-clip.x+clip.w/2);y=Math.round(y-clip.y+clip.h/2)
          if(x<2||y<2||x>=c.width-2||y>=c.height-2)return false
          return pen.getImageData(x-2,y-2,5,5).data.some((v,i)=>i%4===0&&v<190)
        }
        return [clip.geometry.strokes.length,ink(125,160),ink(710,175),ink(182,356),
          ink(710,310),row.items.length,doc.rows.some(r=>!r.keep&&r.items[0].text==='36mh')]
      }
      return [await scan(true,'#555'),await scan(true,'#e9e9e9'),await scan(false,'#555'),await scan('broken','#555')]
    })
    assert.deepEqual(pairs,[[2,true,true,true,true,1,true],[2,true,true,true,true,1,true],
      [1,true,true,false,false,1,true],[1,true,true,true,true,1,true]])
    console.log('Geometry groups, 4 choices, restoration, construction line and shading passed')
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
