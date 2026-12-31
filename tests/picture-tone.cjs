const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK||process.env.CHROME_BIN})
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const check=await page.evaluate(async()=>{
      await nativeExam.fonts()
      loadSheet(840,1120,ctx=>{
        ctx.fillStyle='#c2beba'
        ctx.fillRect(0,0,840,1120)
        ctx.fillStyle='#181818';ctx.fillRect(90,90,25,220)
        ctx.fillStyle='#aba8a5';ctx.fillRect(130,90,5,220)
        ctx.fillStyle='#969696';ctx.fillRect(220,130,280,140)
        ctx.fillStyle='#97b7ef';ctx.fillRect(330,820,120,110)
        ctx.fillStyle='#1650b0';ctx.fillRect(550,150,60,50)
      })
      const first=pictureRow({x:360,y:200,w:600,h:280})
      draft={w:840,h:1120,rows:[first,pictureRow({x:360,y:600,w:600,h:110})]}
      renderParts()
      const crop=pictureCanvas(draft,first.clip)
      const pixel=x=>Array.from(crop.getContext('2d').getImageData(x-60,110,1,1).data).slice(0,3)
      return [pixel(80),pixel(100),pixel(132),pixel(350),pixel(580)]
    })
    const [paper,black,line,fill,blue]=check
    assert.deepEqual(paper,[255,255,255])
    assert.ok(black[1]<45 && line[1]>190 && line[1]<248,JSON.stringify(check))
    assert.ok(fill[1]>135 && fill[1]<210,JSON.stringify(check))
    assert.ok(blue[2]>blue[1]+80 && blue[0]<45)
    const preview=(id=0)=>page.evaluate(id=>{
      const c=$('paperPreview'),r=c.regions.find(r=>r.id===id)
      return Array.from(c.getContext('2d').getImageData(2*(r.x+r.width*.96),2*r.y,1,1).data).slice(0,3)
    },id)
    const original=[194,190,186]
    assert.deepEqual(await preview(),paper)
    await page.getByRole('button',{name:'配图底色'}).first().tap()
    assert.deepEqual(await preview(),paper)
    const range=page.getByLabel('去底强度')
    await range.fill('50')
    assert.deepEqual(await preview(),[224,222,220])
    await page.click('#undoPage')
    assert.equal(await range.inputValue(),'100')
    await page.getByRole('button',{name:'保留原图',exact:true}).tap()
    assert.deepEqual(await preview(),original)
    assert.deepEqual(await preview(1),paper)
    await page.getByLabel('配图底色',{exact:true}).fill('#fff4d4')
    assert.deepEqual(await preview(),[255,244,212])
    await range.fill('125')
    const saved=await page.evaluate(async()=>{
      const doc=JSON.parse(JSON.stringify(draft))
      const c=document.createElement('canvas')
      nativeExam.preview(doc,c)
      const r=c.regions[0]
      const rgb=Array.from(c.getContext('2d').getImageData(2*(r.x+r.width*.96),2*r.y,1,1).data).slice(0,3)
      const samples=[],old=HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob=function(...args){
        samples.push(Array.from(this.getContext('2d').getImageData(12,12,1,1).data).slice(0,3))
        return old.apply(this,args)
      }
      try {await nativeExam.pdf(doc)} finally {HTMLCanvasElement.prototype.toBlob=old}
      return [doc.layout.groups[0].pictureTone,rgb,samples,Array.from(original.getImageData(80,170,1,1).data).slice(0,3)]
    })
    assert.deepEqual(saved,[{strength:125,color:'#fff4d4'},[255,244,212],[[255,244,212],paper],original])
    await page.getByRole('button',{name:'自动白底'}).tap()
    assert.equal(await range.inputValue(),'100')
    assert.deepEqual(await preview(),paper)
    const [scan,embedded,colour]=await page.evaluate(()=>{
      const crop=(x,y)=>Array.from(pictureCanvas(draft,{x,y,w:70,h:50}).getContext('2d').getImageData(30,15,1,1).data).slice(0,3)
      const colour=crop(390,870)
      loadSheet(840,1120,ctx=>{
        ctx.fillStyle='#b4b4b4';ctx.fillRect(150,220,70,50)
      })
      return [crop(50,50),crop(185,245),colour]
    })
    assert.deepEqual(scan,paper)
    assert.deepEqual(embedded,paper)
    assert.ok(colour[2]-colour[0]>65)
    assert.deepEqual(errors,[])
    console.log('Picture background, faint line, shaded fill, colour, original, undo, per-crop settings and PDF passed')
  } finally {await browser.close()}
})()
