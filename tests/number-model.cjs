// Exercise the shipped model on rendered margins with the leading
// marker deliberately omitted from the supplied OCR transcription.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}})
    await page.goto(process.argv[2]||'http://127.0.0.1:8314/exam.html')
    const results=await page.evaluate(async()=>{
      await nativeExam.fonts()
      const worker=new Worker('exam-infer.mjs',{type:'module'})
      const call=msg=>new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.data)
        worker.onerror=e=>reject(Error(e.message))
        worker.postMessage(msg)
      })
      await call({model:await (await fetch('native/question-number-v1.onnx')).arrayBuffer()})
      const infer=(data,dims)=>call({data,dims})
      const results={}
      for(const style of ['number','comma','cn','cnCircle','cnParen','letter','letterCircle','circle','paren','double','plain']){
        const ctx=document.createElement('canvas').getContext('2d')
        const w=ctx.canvas.width=800,h=ctx.canvas.height=1100
        ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
        ctx.font='24px "Noto Sans CJK SC",sans-serif'
        const rows=[]
        for(let i=0;i<4;i++){
          const y=90+145*i
          const marker=style==='plain'?'':examNumbers.format(style==='double'?'number':style,style==='double'?10+i:i+1)
          const body=style==='plain'?['5天可以完成','一个图书架','3.14米的长度','一共有多少'][i]:'这是待校对的题目'
          ctx.fillStyle='black'
          if(style==='cnCircle'){
            ctx.font='18px "Noto Sans CJK SC",sans-serif'
            ctx.fillText(marker.normalize('NFKC'),82,y+7)
            ctx.beginPath();ctx.arc(91,y,13,0,2*Math.PI);ctx.stroke()
            ctx.font='24px "Noto Sans CJK SC",sans-serif'
          }else ctx.fillText(marker,79,y+9)
          ctx.fillText(body,132,y+9)
          if(i!==0 && style!=='plain'){
            ctx.strokeStyle='#555';ctx.lineWidth=1.6
            ctx.beginPath();ctx.moveTo(76,y+4);ctx.lineTo(90,y+16);ctx.lineTo(104,y-18);ctx.stroke()
          }
          const text=i===0?marker+body:body
          const left=i===0?79:132
          rows.push({type:'题干',keep:true,y,items:[{text,y,x:left+text.length*12,w:text.length*24,h:26,conf:1}]})
        }
        const doc={rows,w,h}
        await examNumbers.refine(doc,nativeExam.prepare(ctx.canvas,w,h),infer)
        results[style]=rows.map(r=>{
          const m=examNumbers.resolved(r)
          return m?examNumbers.format(m.style,m.n):''
        })
      }
      worker.terminate()
      return results
    })
    console.log(results)
    assert.deepEqual(results,{
      number:['1.','2.','3.','4.'],comma:['1、','2、','3、','4、'],
      cn:['一、','二、','三、','四、'],cnCircle:['㊀','㊁','㊂','㊃'],
      cnParen:['（一）','（二）','（三）','（四）'],letter:['A.','B.','C.','D.'],
      letterCircle:['Ⓐ','Ⓑ','Ⓒ','Ⓓ'],circle:['①','②','③','④'],
      paren:['（1）','（2）','（3）','（4）'],double:['10.','11.','12.','13.'],
      plain:['','','','']
    })
  }finally{await browser.close()}
})()
