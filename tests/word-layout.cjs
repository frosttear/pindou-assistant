// Compare the Word structure with real PDF layout coordinates. No OCR or
// third-party converter is needed to exercise these two export paths.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const readDocx=require('./read-docx.cjs')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844}})
    await p.goto(process.argv[2]||'http://127.0.0.1:8681/exam.html')
    const geometry=await p.evaluate(async()=>{
      loadSheet(900,1300,c=>{
        c.fillStyle='#111'
        c.fillRect(100,260,280,90)
        c.fillRect(650,645,110,120)
      })
      const row=(y,values,boxes)=>({type:'算式',keep:true,columns:values.length,choiceBoxes:boxes,y,
        items:values.map((text,i)=>({text,x:120+230*i,y,w:140,h:25,col:i,conf:1}))})
      const photo=pictureRow({x:240,y:305,w:280,h:90})
      photo.manualMarker={n:7,style:'number',level:0}
      photo.pictureMove=-80
      const caption={type:'题干',keep:true,pair:1,left:50,width:200,depth:1,y:700,
        items:[{x:150,y:700,w:200,h:24,baseline:0,text:'观察右图',conf:1}]}
      const beside=pictureRow({x:700,y:700,w:144,h:144})
      beside.figure={onLeft:false};beside.pair=1
      const rows=[row(100,['18÷3','9×2','7+3'],true),row(140,['8-7','2+1'],false),photo,caption,beside]
      window.sheet={w:900,h:1300,rows}
      const page=await nativeExam.sharePage(sheet)
      const {pw,lines,word,pictures}=page
      window.book={practicePages:[{...page,wordParts:[{word,dy:12}],pictures:pictures.map(pic=>({...pic,y:pic.y+12,bitmap:pictureCanvas(sheet,pic.clip)}))}]}
      return {lineCount:lines.length,width:Math.round((pw-84)*20),
        boxCentres:[0,4,8].map(i=>(lines[i][0]+lines[i][2])/2),
        imageX:pictures[0].x,imageWidth:pictures[0].w}
    })
    assert.equal(geometry.lineCount,12)
    for(const book of [false,true]) {
      const [download]=await Promise.all([p.waitForEvent('download'),p.evaluate(async book=>{
        downloadExamBlob(await examDocx(book?window.book:sheet),'.docx','layout')
      },book)])
      const xml=readDocx(await download.path(),2)
      assert.doesNotMatch(xml,/<v:line/)
      assert.equal(xml.match(/<wp:inline /g)?.length,1)
      assert.equal(xml.match(/<wp:anchor /g)?.length,1)
      assert.equal(xml.match(/>7\.<\/w:t>/g)?.length,1)
      const tables=Array.from(xml.matchAll(/<w:tbl>.*?<\/w:tbl>/gs),m=>m[0])
      assert.equal(tables.length,3)
      const widths=t=>Array.from(t.matchAll(/<w:gridCol w:w="(\d+)"/g),m=>Number(m[1]))
      for(const t of tables) {
        assert.equal(widths(t).reduce((a,b)=>a+b),geometry.width)
        assert.match(t,/<w:tblLayout w:type="fixed"/)
        assert.match(t,/<w:cantSplit\/>/)
      }
      const content=t=>Array.from(t.matchAll(/<w:t [^>]*>(.*?)<\/w:t>/g),m=>m[1].replaceAll(' ',''))
      assert.deepEqual(content(tables[0]),['18÷3','□','9×2','□','7+3','□'])
      assert.deepEqual(content(tables[1]),['8-7','2+1'])
      for(const [i,cx] of geometry.boxCentres.entries()) {
        const x=42+widths(tables[0]).slice(0,2*i+1).reduce((a,b)=>a+b)/20
        assert.ok(cx-x>4 && cx-x<9)
      }
      assert.match(tables[2],/>7\.<\/w:t>.*<wp:inline /s)
      assert.ok(Math.abs(widths(tables[2])[0]/20+42-geometry.imageX)<.1)
      assert.match(tables[2],new RegExp('<wp:extent cx="'+Math.round(geometry.imageWidth*12700)+'"'))
    }
    const [long]=await Promise.all([p.waitForEvent('download'),p.evaluate(async()=>{
      const rows=['1.'+'自动适配'.repeat(12),'同题续行','2.'+'手动字号'.repeat(12)].map((text,i)=>({
        type:'题干',keep:true,y:100+i*24,items:[{text,x:300,y:100+i*24,w:500,h:20,conf:1}]
      }))
      const groups=rows.map(pageGroup)
      groups[2].size=13
      const doc={w:600,h:960,rows,layout:{groups}}
      const first=(await nativeExam.sharePage(doc)).word.blocks[0]
      window.originalSize=Math.round(first.size*2)
      downloadExamBlob(await examDocx(doc),'.docx','long')
    })])
    const sizes=Array.from(readDocx(await long.path(),0).matchAll(/<w:sz w:val="(\d+)"/g),m=>Number(m[1]))
    assert.equal(sizes.length,7)
    assert.ok(sizes[0]<await p.evaluate(()=>window.originalSize))
    assert.deepEqual(sizes.slice(0,4),Array(4).fill(sizes[0]))
    assert.deepEqual(sizes.slice(4),[26,26,26])
    console.log('PDF column coordinates, editable squares, inline numbered image, side crop and practice offsets passed')
  } finally {await browser.close()}
})()
