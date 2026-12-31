const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK||process.env.CHROME_BIN})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
    p.setDefaultTimeout(10000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      loadSheet(900,1300,c=>{
        c.fillStyle='#111'
        c.fillRect(104,170,6,110)
        c.fillRect(180,195,105,40)
        c.fillRect(650,645,110,120)
      })
      const first=pictureRow({x:240,y:225,w:280,h:140})
      const text={x:150,y:700,w:200,h:24,baseline:0,text:'观察右图',conf:1}
      const caption={type:'题干',keep:true,items:[text],pair:1,left:50,width:200,depth:1,y:700}
      const second=pictureRow({x:700,y:700,w:144,h:144})
      second.figure={onLeft:false};second.pair=1
      draft={w:900,h:1300,rows:[first,caption,second]}
      renderParts()
    })
    const rect=(id=0)=>p.evaluate(id=>{
      const r=$('paperPreview').regions.find(r=>r.id===id && r.image)
      return [r.x,r.width,r.size]
    },id)
    const openCrop=()=>p.tap('#cropPicture')
    await p.locator('#parts .picture-tools button').first().tap()
    const left=p.getByLabel('左侧裁剪像素')
    assert.equal(await left.inputValue(),'0')
    const crop=await p.locator('#cropStage').boundingBox()
    await p.mouse.move(crop.x+4,crop.y+crop.height/2)
    await p.mouse.down()
    await p.mouse.move(crop.x+4+crop.width/20,crop.y+crop.height/2,{steps:5})
    await p.mouse.up()
    assert.ok(Math.abs(Number(await left.inputValue())-14)<=1)
    await left.fill('19')
    await p.getByLabel('左侧增加裁剪').tap()
    assert.equal(await left.inputValue(),'20')
    await p.tap('#applyCrop')
    const initial=await rect()
    assert.ok(Math.abs(initial[1]/initial[2]-260/140)<.001)
    await openCrop()
    assert.equal(await left.inputValue(),'20')
    await p.tap('#resetCrop')
    await p.tap('#cancelCrop')
    assert.deepEqual(await rect(),initial)
    await p.click('#undoPage')
    const full=await rect()
    assert.equal(full[1]/full[2],2)
    await openCrop()
    await left.fill('20')
    await p.tap('#applyCrop')
    assert.deepEqual(await rect(),initial)
    async function corner(name,dx,dy) {
      const grip=p.locator('.pictureCorner.'+name)
      await grip.scrollIntoViewIfNeeded()
      const {x,y,width,height}=await grip.boundingBox()
      await p.mouse.move(x+width/2,y+height/2)
      await p.mouse.down()
      await p.mouse.move(x+width/2+dx,y+height/2+dy,{steps:5})
      await p.mouse.up()
    }
    assert.ok(await p.getByLabel('保持原图比例').isChecked())
    for(const dir of ['nw','ne','sw','se']) {
      const west=dir.endsWith('w')
      await corner(dir,west?-16:16,dir.startsWith('n')?-8:8)
      const [x,w,h]=await rect()
      assert.ok(w>initial[1]+15,dir)
      assert.ok(Math.abs(w/h-260/140)<.001)
      assert.ok(Math.abs(x+(west?w:0)-initial[0]-(west?initial[1]:0))<.1)
      await p.tap('#undoPage')
      assert.deepEqual(await rect(),initial)
    }
    await p.getByLabel('保持原图比例').uncheck()
    await corner('se',19,0)
    const free=await rect()
    assert.ok(free[1]>initial[1]+20 && Math.abs(free[2]-initial[2])<2)
    await p.getByLabel('保持原图比例').check()
    const locked=await rect()
    assert.ok(Math.abs(locked[1]/locked[2]-260/140)<.001)
    await p.locator('.layoutMarker summary').tap()
    await p.getByLabel('标题层级').selectOption('1')
    await p.getByLabel('编号样式').selectOption('paren')
    await p.getByLabel('序号值').fill('4')
    await p.locator('.layoutMarker button').first().tap()
    const number=()=>p.evaluate(()=>{
      const r=$('paperPreview').regions.find(r=>r.imageMarker)
      return r&&[r.x,r.width,r.size]
    })
    const marker=await number()
    assert.ok(marker[0]+marker[1]<(await rect())[0])
    await p.selectOption('#paperScale','150')
    await corner('se',10,5)
    assert.deepEqual(await number(),marker)
    await p.tap('#panSheet')
    assert.equal(await p.locator('.pictureCorner:visible').count(),0)
    await p.tap('#moveItem')
    await p.selectOption('#pageBlock','2')
    await corner('nw',-22,-22)
    const paired=await rect(2)
    assert.equal(paired[1],paired[2])
    assert.ok(await p.evaluate(()=>{
      const r=$('paperPreview').regions.find(r=>r.id===1)
      return r.x+r.width<=$('paperPreview').regions.find(r=>r.id===2).x
    }))
    const before=await rect()
    const saved=await p.evaluate(async()=>{
      const doc=JSON.parse(JSON.stringify(draft))
      const canvas=document.createElement('canvas')
      nativeExam.preview(doc,canvas)
      const r=canvas.regions.find(r=>r.image)
      const images=[],old=HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob=function(...args){
        images.push([this.width,this.height,this.getContext('2d').getImageData(6,60,1,1).data[0]])
        return old.apply(this,args)
      }
      try {await nativeExam.pdf(doc)} finally {HTMLCanvasElement.prototype.toBlob=old}
      return [[r.x,r.width,r.size],images[0],doc.rows[0].clip.w,doc.layout.groups[0].manualMarker.n]
    })
    assert.deepEqual(saved,[before,[260,140,255],280,4])
    await p.selectOption('#pageBlock','0')
    await p.locator('.layoutMarker summary').tap()
    await p.getByRole('button',{name:'无编号'}).tap()
    assert.equal(await number(),undefined)
    await openCrop()
    await p.tap('#resetCrop')
    await p.tap('#applyCrop')
    const restored=await rect()
    assert.equal(restored[1]/restored[2],2)
    // Supplement a partial crop without replacing it or disturbing its edits.
    const add=p.locator('#blockTools').getByText('补选漏图',{exact:true})
    await add.tap()
    await p.tap('#cancelPicture')
    assert.ok(await add.isVisible())
    await add.tap()
    const box=await p.locator('#picturePicker').boundingBox()
    await p.mouse.move(box.x+box.width*.15,box.y+box.height*.26)
    await p.mouse.down()
    await p.mouse.move(box.x+box.width*.7,box.y+box.height*.36,{steps:4})
    await p.mouse.up()
    await p.tap('#applyPicture')
    assert.deepEqual(await p.evaluate(()=>[draft.rows.length,draft.rows[0].clip.w,
      draft.layout.groups.slice(0,2).map(g=>g.source),printableGroups(draft).filter(r=>r.clip).length]),
      [4,280,[0,3],3])
    assert.deepEqual(errors,[])
    console.log('Four corners, zoom, aspect lock, crop, reset, undo, caption, numbering and PDF passed')
  } finally {await browser.close()}
})()
