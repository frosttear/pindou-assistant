const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {execFileSync}=require('node:child_process')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK||process.env.CHROME_BIN})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    p.setDefaultTimeout(12000)
    await p.goto(process.argv[2]||'http://127.0.0.1:8655/exam.html')
    assert.deepEqual(await p.evaluate(()=>[
      identityLabel({text:'Name: Test'}),identityLabel({before:'学 号：123'}),
      identityLabel({text:'My name is Alex.'}),identityLabel({text:'请写出作者的姓名。'})
    ]),[true,true,false,false])
    assert.match(await p.title(),/卷知新 PaperNovo v\d+ · 旧卷焕新，错题再练。 Refresh your papers\. Renew your learning\./)
    assert.equal(await p.textContent('#examSlogan'),'旧卷焕新，错题再练。')
    assert.equal(await p.textContent('#examBrand'),'卷知新 PaperNovo')
    assert.ok(await p.evaluate(()=>$('examLogo').naturalWidth>0 &&
      document.querySelector('link[rel="icon"]').href===$('examLogo').src))
    await p.evaluate(async()=>{
      Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false})
      loadSheet(500,700,c=>{
        c.fillStyle='white';c.fillRect(0,0,500,700)
        c.fillStyle='#108956';c.fillRect(50,60,36,20);c.fillRect(240,60,36,20)
        c.fillStyle='#df2121';c.fillRect(96,60,60,20);c.fillRect(290,60,60,20)
        c.fillRect(160,130,65,20)
        c.fillRect(170,200,80,20)
        c.fillStyle='#184099';c.fillRect(0,300,500,40)
        c.fillStyle='black';c.fillRect(20,370,350,5)
      })
      const rows=['信息栏','题干','题干'].map((type,i)=>{
        const y=[70,320,490][i]
        return {type,y,keep:true,items:[{x:240,y,w:380,h:22,conf:1,text:['班级（　　） 姓名（示例）','1. 求两个数的和。','2. 求两个数的积。'][i]}]}
      })
      // One split label on an ignored row, another dropped by layout.
      rows.push({type:'答题区',keep:false,y:140,items:['姓','名：示例'].map((text,i)=>({x:110+i*55,y:140,w:50,h:22,text,conf:1}))})
      const privacyBands=identityBands([
        {text:'班级：示例',positions:[60,80,100,120,140],x:100,y:70,w:110,h:22},
        {text:'姓名：示例',positions:[250,270,290,310,330],x:290,y:70,w:110,h:22},
        {text:'姓 名：示例',y:210,h:22}
      ],700,500)
      draft={w:500,h:700,rows,privacyBands}
      await nativeExam.fonts()
      renderParts()
    })
    const ready=()=>p.waitForFunction(()=>!$('saveShare').disabled)
    const pixels=()=>p.evaluate(()=>$('sharePreview').toDataURL())
    await p.fill('#parts input[type=text]:enabled >> nth=1','1. 计算下列各题。')
    await p.click('#showSource')
    const initial=await p.evaluate(()=>{
      const fill=CanvasRenderingContext2D.prototype.fillText
      window.painted=[]
      CanvasRenderingContext2D.prototype.fillText=function(...args){
        if(this.canvas===$('sharePreview')) painted.push(args[0])
        return fill.apply(this,args)
      }
      return [paperView,source.toDataURL(),JSON.stringify(draft)]
    })
    await p.click('#shareCompare')
    await ready()
    assert.ok(await p.isHidden('#sendShare'))
    assert.match(await p.textContent('#shareStatus'),/1800 × 2250/)
    assert.ok(await p.evaluate(()=>painted.join('').includes('计算下列各题')))
    // CHECK_QR=1 uses OpenCV to read the actual PNGs, not a mock of the drawing API.
    async function checkFooter(download,enabled=true) {
      assert.ok(await p.evaluate(()=>painted.includes('PaperNovo') && painted.includes('Refresh your papers. Renew your learning.') && painted.includes('卷知新') && painted.includes('旧卷焕新，错题再练。')))
      assert.equal(await p.isChecked('#shareQr'),enabled)
      assert.equal(await p.evaluate(()=>painted.includes('扫码打开卷知新')),enabled)
      assert.ok(await p.evaluate(()=>!painted.some(s=>s.includes('github.io'))))
      assert.ok(await p.evaluate(()=>$('shareDialog').scrollWidth<=$('shareDialog').clientWidth))
      if(!process.env.CHECK_QR) return
      if(!download) [download]=await Promise.all([p.waitForEvent('download'),p.click('#saveShare')])
      const url=execFileSync('python3',['-c',`
import cv2,sys
image=cv2.imread(sys.argv[1],cv2.IMREAD_GRAYSCALE)
print(cv2.QRCodeDetector().detectAndDecode(image)[0])
`,await download.path()],{encoding:'utf8'})
      assert.equal(url.trim(),enabled?'https://frosttear.github.io/pindou-assistant/exam.html':'')
    }
    await checkFooter()
    // The document icon must survive canvas rendering, including on WebKit.
    assert.ok(await p.evaluate(()=>{
      const ctx=$('sharePreview').getContext('2d')
      const pixels=ctx.getImageData(35,30,67,67).data
      let purple=0
      for(let i=0;i<pixels.length;i+=4) if(pixels[i]<170 && pixels[i+2]>190 && pixels[i+1]<125) purple++
      return purple>1200
    }))
    const before=await pixels()
    const box=await p.locator('#sharePreview').boundingBox()
    await p.mouse.move(box.x+box.width/2,box.y+box.height*.25)
    await p.mouse.down()
    await p.mouse.move(box.x+box.width/2,box.y+box.height*.35,{steps:4})
    await p.mouse.up()
    await ready()
    assert.ok(before!==await pixels())
    await p.click('#shareReset')
    await ready()
    assert.ok(before===await pixels())
    await p.selectOption('#shareAnchor','1')
    await p.fill('#shareZoom','200')
    await ready()
    assert.equal(await p.textContent('#sharePercent'),'200%')
    await p.click('#inspectShare')
    await p.waitForFunction(()=>$('fullShare').naturalWidth===1800)
    await p.click('#enlargeShare')
    assert.equal(await p.evaluate(()=>$('fullShare').clientWidth),1800)
    await p.click('#backShare')
    await p.click('#shareModes [value=stack]')
    await ready()
    const red=()=>p.evaluate(()=>{
      const c=$('sharePreview'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      let count=0
      for(let i=0;i<d.length;i+=4) if(d[i]>180 && d[i+1]<75) count++
      return count
    })
    assert.equal(await red(),0)
    // Printed labels stay green. Check multiple opaque grey tiles in the
    // same strip, independent of the handwritten red test strokes.
    assert.ok(await p.evaluate(()=>{
      const c=$('sharePreview'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      let green=0
      const tiles=new Set()
      for(let k=0;k<d.length;k+=4) {
        if(d[k]<40 && d[k+1]>110 && d[k+2]<100) green++
        if(d[k]===d[k+1] && d[k+2]===d[k]+3 && d[k]>=125 && d[k]<=229) tiles.add(d[k])
      }
      return green>1900 && tiles.size>=5
    }))
    // The electronic sheet (second half of the stacked comparison) must
    // be pixel-identical with privacy on/off, even for a filled label.
    const electronic=()=>p.evaluate(()=>{
      const c=$('sharePreview'),copy=document.createElement('canvas')
      copy.width=c.width;copy.height=Math.floor(c.height/2)
      copy.getContext('2d').drawImage(c,0,copy.height-c.height)
      return copy.toDataURL()
    })
    const masked=await electronic()
    await p.uncheck('#shareMask')
    await ready()
    assert.ok(await red()>1000)
    assert.ok(masked===await electronic())
    const [download]=await Promise.all([p.waitForEvent('download'),p.click('#saveShare')])
    assert.equal(download.suggestedFilename(),'卷知新-试卷前后对比.png')
    await checkFooter(download)
    const data=fs.readFileSync(await download.path())
    assert.equal(data.toString('ascii',1,4),'PNG')
    assert.equal(data.readUInt32BE(16),1800)
    assert.ok(data.readUInt32BE(20)>5000)
    await p.evaluate(()=>{
      Object.defineProperty(navigator,'canShare',{configurable:true,value:data=>data.files.length===1})
      Object.defineProperty(navigator,'share',{configurable:true,value:async({files,title,text})=>{
        window.caption=[title,text]
        const file=files[0],view=new DataView(await file.arrayBuffer())
        window.sent=[file.type,view.getUint32(16),view.getUint32(20)]
      }})
    })
    await p.click('#shareModes [value=pair]')
    await ready()
    await checkFooter()
    await p.click('#sendShare')
    await p.waitForFunction(()=>window.sent)
    const [mime,width,height]=await p.evaluate(()=>sent)
    assert.deepEqual(await p.evaluate(()=>caption),['卷知新 PaperNovo','旧卷焕新，错题再练。 Refresh your papers. Renew your learning.'])
    assert.equal(mime,'image/png')
    assert.ok(width>3000 && height>2000 && width*height<=12010000)
    await p.evaluate(()=>{painted.length=0;window.sent=null})
    await p.uncheck('#shareQr')
    await ready()
    await checkFooter(null,false)
    await p.click('#sendShare')
    await p.waitForFunction(()=>window.sent)
    const [,cleanWidth,cleanHeight]=await p.evaluate(()=>sent)
    assert.ok(cleanHeight/cleanWidth<height/width)
    await p.click('#shareModes [value=stack]')
    await ready()
    await checkFooter(null,false)
    assert.equal(await p.isChecked('#shareMask'),false)
    await p.click('#closeShare')
    assert.ok(await p.evaluate(([view,photo,doc])=>paperView===view && source.toDataURL()===photo && JSON.stringify(draft)===doc,initial))
    await p.click('#shareCompare')
    await ready()
    assert.ok(await p.isChecked('#shareMask'))
    assert.equal(await p.getAttribute('#shareModes [value=detail]','aria-pressed'),'true')
    await checkFooter(null,false)
    assert.match(await p.textContent('#shareStatus'),/1800 × 1956/)
    await p.check('#shareQr')
    await ready()
    await checkFooter()
    assert.ok(before===await pixels())
    await p.uncheck('#shareQr')
    await p.reload()
    assert.equal(await p.isChecked('#shareQr'),false)
    assert.deepEqual(errors,[])
    console.log('Share layouts, edits, independent drag, mask, optional QR, zoom, high-res preview, PNG and simulated file share passed')
  } finally {await browser.close()}
})()
