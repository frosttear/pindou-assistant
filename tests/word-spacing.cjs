// A narrow prefix and a wider one should both have one editable space.
// Check Word XML directly, including the continuation and retained tab stops.
const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
const readDocx=require('./read-docx.cjs')
;(async()=>{
  const browser=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK})
  try {
    const p=await browser.newPage()
    await p.goto(process.argv[2]||'http://127.0.0.1:8681/exam.html')
    const [download]=await Promise.all([p.waitForEvent('download'),p.evaluate(async()=>{
      const line=(text,i)=>({type:'题干',keep:true,y:i*28,
        items:[{text,x:240,y:i*28,w:360,h:20,conf:1}]})
      const rows=['1.   甲题','接上行','10.乙题','11.（1）丙题','小题续行','（2）丁题',
        '①第五项','3.14米','12.手调','13.填空（　　）','14.分段文字前半句话。','A.选项甲','B.选项乙'].map(line)
      rows[7].paragraph='plain'
      rows[10].items.push({...rows[10].items[0],text:'后半句。',x:450,w:60})
      const groups=rows.map(pageGroup)
      groups[8].hanging=4
      const doc={w:540,h:960,rows,layout:{groups}}
      const before=JSON.stringify(doc)
      const layout=await nativeExam.sharePage(doc)
      const blob=await examDocx(doc)
      if(before!==JSON.stringify(doc)) throw Error('Word export changed the draft')
      const after=await nativeExam.sharePage(doc)
      if(JSON.stringify(layout.blocks)!==JSON.stringify(after.blocks)) throw Error('Word export changed PDF geometry')
      downloadExamBlob(blob,'.docx','spacing')
    })])
    const xml=readDocx(await download.path(),0)
    const paras=await p.evaluate(xml=>{
      const root=new DOMParser().parseFromString(xml,'application/xml')
      const ns=root.documentElement.lookupNamespaceURI('w')
      return [...root.getElementsByTagNameNS(ns,'p')].map(par=>{
        const ind=par.getElementsByTagNameNS(ns,'ind')[0]
        const attr=name=>Number(ind?.getAttributeNS(ns,name))
        return {text:[...par.getElementsByTagNameNS(ns,'t')].map(t=>t.textContent).join(''),
          tabs:par.getElementsByTagNameNS(ns,'tab').length,left:attr('left'),hanging:attr('hanging')}
      }).filter(p=>p.text)
    },xml)
    assert.deepEqual(paras.map(p=>p.text),['1. 甲题','接上行','10. 乙题','11. （1）丙题','小题续行','（2）丁题',
      '① 第五项','3.14米','12.手调','13. 填空（　　）','14. 分段文字前半句话。后半句。','A. 选项甲','B. 选项乙'])
    for(const [i,par] of paras.entries()) if(i!==8) assert.equal(par.tabs,0,par.text)
    assert.ok(paras[8].tabs>0)
    for(const i of [0,3]) {
      assert.ok(paras[i].hanging>0)
      assert.equal(paras[i].left,paras[i+1].left)
    }
    console.log('DOCX compact numbering, continuation, manual gutter, decimal, blanks and OCR fragments passed')
  } finally {await browser.close()}
})()
