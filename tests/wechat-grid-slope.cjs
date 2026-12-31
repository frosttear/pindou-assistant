// Run after package-wechat.py. Model the loss of a per-iteration binding
// explicitly, without relying on a specific version of WeChat DevTools.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const web='docs/exam-tables.js'
function detector(file,lower) {
  let code=fs.readFileSync(file,'utf8')
  code=code.slice(code.indexOf('function ruledGrids('),code.indexOf('function cellInk('))
  if(lower) {
    assert.match(code,/const slope=k\*tilt\/steps/)
    code=code.replace('const slope=k*tilt/steps','var slope=k*tilt/steps')
  }
  return Function("'use strict';\n"+code+'\nreturn {gridStrokes,ruledGrids}')()
}
const old=detector(web,true)
const fixed=detector('wechat-probe/miniprogram/generated/core.js',true)
const reference=detector(web,false)
const w=400,h=240
const horizontal=d=>d.gridStrokes(w,h,(_,y)=>y===100,80,.08)[0]
const bad=horizontal(old)
assert.equal(bad,undefined)
for(const slope of [-.025,0,.025]) {
  const data=new Uint8ClampedArray(w*h*4).fill(255)
  for(let x=40;x<=360;x++) {
    const top=40+Math.round((x-40)*slope)
    for(let j=0;j<=120;j++) {
      if(j===0||j===120||j===60&&x>=140||[40,140,260,360].includes(x))data[4*((top+j)*w+x)]=0
    }
  }
  const ctx={getImageData:()=>({data})}
  const line=fixed.gridStrokes(w,h,(x,y)=>y===100+Math.round((x-w/2)*slope),80,.08)[0]
  assert.ok(Math.abs(line.slope-slope)<.006)
  assert.ok(Math.abs(line.at(w)-line.at(0)-line.slope*w)<.001)
  if(slope===.025)assert.deepEqual(old.ruledGrids(ctx,w,h),[])
  const result=fixed.ruledGrids(ctx,w,h)
  assert.deepEqual(result,reference.ruledGrids(ctx,w,h))
  assert.equal(result.length,1)
  assert.deepEqual(result[0].cuts,[[false,true,true]])
}
console.log('Reproduced lost horizontal line. Flat and tilted merged tables match the untransformed detector.')
