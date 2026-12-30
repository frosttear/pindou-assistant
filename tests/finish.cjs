const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
 const p=await browser.newPage({viewport:{width:1360,height:900}})
 p.on('pageerror',console.error)
 const assert=require('node:assert/strict')
 await p.goto(process.argv[2]||'file://'+process.cwd()+'/docs/index.html')
 p.setDefaultTimeout(5000)
 await p.setViewportSize({width:390,height:844})
 await p.getByText('104',{exact:true}).click()
 await p.screenshot({path:'/tmp/split.png'})
 assert.equal(await p.locator('#pieces button').count(),4)
 await p.click('#pieces button:first-child')
 await p.click('#done');await p.click('#split')
 assert.match(await p.innerText('#progress'),/25%/)
 await p.click('#whole')
 const buf=await p.evaluate(()=>{
  const c=makeCanvas(104,104),a=c.getContext('2d')
  a.fillRect(0,0,104,104)
  a.fillStyle='white';a.fillRect(40,40,1,1);a.fillRect(70,70,3,1)
  return c.toDataURL().split(',')[1]
 })
 await p.setInputFiles('#file',{name:'spots.png',mimeType:'image/png',buffer:Buffer.from(buf,'base64')})
 await p.waitForFunction(()=>$('filename').textContent==='spots.png')
 await p.click('#whole')
 await p.check('#clean')
 assert.deepEqual(await p.evaluate(()=>[total,palette.map(c=>c.n),grid[40*104+40].id]),[10816,[10813,3],'H7'])
 assert.ok(await p.evaluate(()=>{
  const data=ctx.getImageData(canvas.width*.25,canvas.height*.25,canvas.width*.25,canvas.height*.25).data
  return data.every((n,i)=>i%4===3?n===255:n<3)
 }))
 await p.check('#strong')
 assert.deepEqual(await p.evaluate(()=>palette.map(c=>c.n)),[10813,3])
 await p.uncheck('#strong')
 await p.uncheck('#clean')
 assert.equal(await p.evaluate(()=>palette[1].n),4)
 await p.evaluate(()=>{
  src=makeCanvas(104,104)
  const a=src.getContext('2d')
  for(let i=0;i<104*104;i++){
   a.fillStyle=['#233142','#873044','#364355','#5f5872'][i%4]
   a.fillRect(i%104,Math.floor(i/104),1,1)
  }
  a.fillStyle='#e6deed'
  a.fillRect(40,40,1,1);a.fillRect(60,60,2,2)
  convert()
 })
 await p.check('#clean')
 assert.equal(await p.innerText('#removed'),'已替换 1 颗')
 await p.check('#strong')
 assert.equal(await p.innerText('#removed'),'已替换 5 颗')
 assert.equal(await p.evaluate(()=>palette.reduce((s,c)=>s+c.n,0)),10816)
 await p.evaluate(()=>{
  src=makeCanvas(104,104)
  const a=src.getContext('2d')
  a.fillStyle='#999999';a.fillRect(0,0,104,104)
  a.fillStyle='#e8e4ef'
  for(let x=4;x<100;x+=6)for(let y=4;y<100;y+=6){
   a.fillRect(x,y,2,2);a.fillRect(x+2,y+2,1,1)
  }
  convert()
 })
 assert.ok(await p.evaluate(()=>palette[0].n>10000&&palette.reduce((n,c)=>n+c.n,0)===total))
 await p.click('#spec button:first-child')
 assert.equal(await p.innerText('#cm'),'27.04 × 27.04 cm')
 console.log('Sections, progress, solid fills, isolated white cleanup and undo passed')
 await browser.close()
})().catch(e=>{console.error(e);process.exit(1)})
