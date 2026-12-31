const assert=require('node:assert/strict')
const {chromium,webkit}=require('playwright')
;(async()=>{
  const b=await (process.env.WK?webkit:chromium).launch({executablePath:process.env.WK||process.env.CHROME_BIN})
  try {
    const p=await b.newPage({viewport:{width:390,height:844}})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(process.argv[2]||'http://127.0.0.1:8655/exam.html')
    await p.evaluate(async()=>{
      await nativeExam.fonts()
      const rows=[]
      function add(type,...texts) {
        const y=90+rows.length*36
        const items=texts.map((text,i)=>({text,x:80+200*i+text.length*9,y,w:text.length*18,h:24,conf:.99}))
        rows.push({type,y,items,keep:true})
      }
      add('大题','一、下列各项中读音相同的一项是')
      for(const letter of 'ABCD') add('题干',letter+'. 第一列','第二列')
      add('大题','二、下列用法不正确的一项是','（Ｄ）')
      for(const letter of 'ABCD') add('题干',letter+'．另一道题目的选项。')
      add('题干','3. 选择正确的答案（  ）。')
      add('选项','A. 甲','B. 乙','C. 丙')
      add('题干','4. 请把（　　）中的词语填入下文。')
      add('选项','A. 甲','B. 乙')
      add('题干','5. 举例说明。')
      add('题干','A. 普通列表')
      add('题干','B. 不应自动添加括号')
      loadSheet(900,1250,()=>{})
      draft={rows,w:900,h:1250}
      renderParts()
    })
    const slots=()=>p.evaluate(async()=>{
      const {blocks}=await nativeExam.sharePage(draft)
      return blocks.filter(b=>/^（　　）/.test(b.text)).map(b=>[b.id,b.text,Math.round(b.x+b.available)])
    })
    const expected=await slots()
    assert.deepEqual(expected.map(x=>x.slice(0,2)),[[0,'（　　）'],[5,'（　　）'],[10,'（　　）。']])
    assert.equal(expected[0][2],expected[1][2])
    assert.ok(await p.evaluate(async()=>!(await nativeExam.sharePage(draft)).blocks.some(b=>b.text.includes('Ｄ'))))
    const toggle=p.getByRole('checkbox',{name:/保留选择题答题括号/}).first()
    await toggle.uncheck()
    assert.deepEqual(await slots(),expected.slice(1))
    await p.evaluate(()=>renderParts())
    assert.ok(!await toggle.isChecked())
    await toggle.check()
    assert.deepEqual(await slots(),expected)
    assert.deepEqual(errors,[])
    console.log('Missing, handwritten and existing choice blanks, alignment, inline gaps and per-question override passed')
  } finally {await b.close()}
})()
