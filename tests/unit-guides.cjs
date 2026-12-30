const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    await p.goto(process.argv[2]||'http://127.0.0.1:8339/exam.html')
    const result=await p.evaluate(async()=>{
      await nativeExam.fonts()
      const row=(type,y,xs,labels,center=false)=>({type,y,keep:true,columns:xs.length,
        items:xs.map((x,col)=>{
          const w=labels[col].length*19
          return {x:center?x:x+w/2,y,col,w,h:25,conf:1,text:labels[col]}
        })})
      const rows=[
        row('拼音选择',130,[90,390,720],['春风','云','花朵']),
        row('拼音选择',180,[92,388,718],['小雨点','竹林深处','星']),
        row('拼音选择',230,[89,721],['月','芳草']),
        row('拼音选择',280,[180,560],['新的','一组']),
        row('拼音填空',400,[140,335,555,838],['xià','cǎo yuán','yún','kōng'],true),
        row('拼音填空',480,[142,333,554,839],['hǎo rén','rì','shān shuǐ','lín'],true),
        row('选项',600,[200,450,810],['甲','第二项','丙'],true),
        row('选项',640,[202,449,811],['第一项','乙','第三项'],true)
      ]
      const doc={rows,w:1000,h:1400,layout:{groups:rows.map(pageGroup)}}
      const paper=document.createElement('canvas')
      const measure=()=>{
        nativeExam.preview(doc,paper)
        return rows.map((_,i)=>paper.regions.filter(r=>r.id===i).map(r=>[r.x,r.x+r.width/2,r.x+r.width]))
      }
      const before=JSON.stringify(doc),auto=measure(),same=before===JSON.stringify(doc)
      doc.layout.itemMoves={'1:1':6}
      const manual=measure()
      doc.layout.itemMoves={}
      doc.layout.style='uniform'
      const uniform=measure()
      return {auto,manual,uniform,same}
    })
    const {auto:a,manual:m,uniform:u}=result
    const equal=(x,y)=>assert.ok(Math.abs(x-y)<.1,x+' vs '+y)
    assert.ok(result.same)
    for(let j=0;j<3;j++){
      equal(a[0][j][0],a[1][j][0])
      equal(a[6][j][1],a[7][j][1])
      equal(m[1][j][0],a[1][j][0]+(j===1?6:0))
    }
    equal(a[0][0][0],a[2][0][0])
    equal(a[0][2][0],a[2][1][0])
    assert.ok(Math.abs(a[3][0][0]-a[0][0][0])>15)
    assert.ok(Math.abs(u[0][1][0]-u[1][1][0])>4)
    for(let j=0;j<12;j+=3){
      equal(a[4][j][1],a[5][j][1])
      equal(a[4][j][1],(a[4][j+1][1]+a[4][j+2][1])/2)
      equal(a[5][j][1],(a[5][j+1][1]+a[5][j+2][1])/2)
      if(j)assert.ok(a[4][j-1][2]<a[4][j+1][0])
    }
    console.log('Aligned edges and centres, missing column, new grid, answer pairs and manual edits passed')
  }finally{await browser.close()}
})()
