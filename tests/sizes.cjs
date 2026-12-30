const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
 const p=await browser.newPage({viewport:{width:1360,height:900}})
 p.on('pageerror',console.error)
 const assert=require('node:assert/strict')
 await p.goto(process.argv[2]||'file://'+process.cwd()+'/docs/index.html')
 p.setDefaultTimeout(5000)
 const recommendations=await p.evaluate(()=>{
  const sample=makeCanvas(208,208),c=sample.getContext('2d')
  c.fillStyle='white';c.fillRect(0,0,208,208)
  const plain=recommendSize(sample)
  c.fillStyle='black'
  for(let y=0;y<104;y++)for(let x=0;x<104;x++)if((x+y)%2)c.fillRect(x*2,y*2,2,2)
  return [plain,recommendSize(sample),recommendSize(makeCanvas(16,16))]
 })
 assert.deepEqual(recommendations,[24,104,16])
 for(const [w,h] of [[200,100],[100,200],[100,100]]){
 const buf=await p.evaluate(([w,h])=>{
 const c=makeCanvas(w,h),a=c.getContext('2d')
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){a.fillStyle='rgb('+[255*x/w,255*y/h,255*(x+y)/(w+h)]+')';a.fillRect(x,y,1,1)}
 return c.toDataURL().split(',')[1]
 },[w,h])
 await p.setInputFiles('#file',{name:w+'x'+h+'.png',mimeType:'image/png',buffer:Buffer.from(buf,'base64')})
 await p.waitForFunction(name=>$('filename').textContent===name,w+'x'+h+'.png')
 if(h===200)assert.equal(await p.inputValue('#w'),'104')
 await p.getByText('104',{exact:true}).click()
 assert.deepEqual(await p.evaluate(()=>[$('w').value,$('h').value,total,palette.length<=90&&palette.length>64,$('limit').textContent]),['104','104',w===h?10816:5408,true,'90 色'])
 }
 for(const [n,limit] of [[24,8],[32,12],[48,20],[104,90]]){
  await p.getByText(String(n),{exact:true}).click()
  assert.equal(await p.inputValue('#range'),String(limit))
 }
 await p.press('#range','ArrowLeft')
 await p.getByText('32',{exact:true}).click()
 assert.equal(await p.inputValue('#range'),'89')
 await p.click('#autoColors')
 assert.equal(await p.inputValue('#range'),'12')
 await p.fill('#w','160')
 await p.press('#w','Enter')
 assert.equal(await p.inputValue('#range'),'160')
 await p.click('#smart')
 assert.equal(await p.getAttribute('#smart','aria-pressed'),'true')
 assert.ok(Number(await p.inputValue('#w'))<=100)
 console.log('104 board, centered images, counts, automatic and manual colors passed')
 await browser.close()
})().catch(e=>{console.error(e);process.exit(1)})
