const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
 const p=await browser.newPage({viewport:{width:1360,height:900}})
 p.on('pageerror',console.error)
 const assert=require('node:assert/strict')
 await p.goto(process.argv[2]||'file://'+process.cwd()+'/docs/index.html')
 p.setDefaultTimeout(5000)
 for(const [w,h] of [[200,100],[100,200],[100,100]]){
 const buf=await p.evaluate(([w,h])=>{
 const c=makeCanvas(w,h),a=c.getContext('2d')
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){a.fillStyle='rgb('+[255*x/w,255*y/h,255*(x+y)/(w+h)]+')';a.fillRect(x,y,1,1)}
 return c.toDataURL().split(',')[1]
 },[w,h])
 await p.setInputFiles('#file',{name:w+'x'+h+'.png',mimeType:'image/png',buffer:Buffer.from(buf,'base64')})
 await p.waitForFunction(name=>$('filename').textContent===name,w+'x'+h+'.png')
 await p.getByText('104',{exact:true}).click()
 assert.deepEqual(await p.evaluate(()=>[$('w').value,$('h').value,total,palette.length,$('limit').textContent]),['104','104',w===h?10816:5408,48,'48 色'])
 }
 for(const [n,limit] of [[24,8],[32,12],[48,20],[104,48]]){
  await p.getByText(String(n),{exact:true}).click()
  assert.equal(await p.inputValue('#range'),String(limit))
 }
 await p.press('#range','ArrowLeft')
 await p.getByText('32',{exact:true}).click()
 assert.equal(await p.inputValue('#range'),'47')
 await p.click('#autoColors')
 assert.equal(await p.inputValue('#range'),'12')
 await p.fill('#w','160')
 await p.press('#w','Enter')
 assert.equal(await p.inputValue('#range'),'64')
 console.log('104 board, centered images, counts, automatic and manual colors passed')
 await browser.close()
})().catch(e=>{console.error(e);process.exit(1)})
