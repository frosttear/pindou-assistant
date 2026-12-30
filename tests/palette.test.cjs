const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {swatches,matchMard}=vm.runInNewContext(fs.readFileSync(__dirname+'/../docs/mard.js','utf8')+';({swatches,matchMard})')
assert.equal(swatches.length,221)
for(const {id,hex} of swatches){
 const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16))
 assert.equal(matchMard([{rgb,n:1}],12)[0].id,id)
}
const points=Array.from({length:256},(_,i)=>({rgb:[i,255-i,i%31],n:i+1}))
for(const limit of [2,12,32,48,64,90,160,221]){
 const colors=matchMard(points,limit)
 assert.ok(colors.length<=limit)
 assert.equal(colors.length,new Set(colors.map(c=>c.id)).size)
 assert.equal(colors.reduce((sum,c)=>sum+c.n,0),32896)
 assert.ok(points.every(p=>colors.includes(p.color)))
}
assert.equal(matchMard([],12).length,0)
assert.equal(matchMard([{rgb:[255,255,255],n:1},{rgb:[254,254,254],n:3}],12)[0].n,4)
console.log('221 swatches, limits, counts, empty and merged inputs passed')
