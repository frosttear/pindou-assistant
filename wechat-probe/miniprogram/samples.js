// Fixed 8-bit rasters keep device fonts and canvas scaling out of the comparison.
function inputFor(sample, decode) {
  const [batch,channels,h,w]=sample.shape
  const plane=w*h
  const data=new Float32Array(batch*channels*plane)
  const pixels=new Uint8Array(decode(sample.pixels))
  if(channels===1) {
    for(let i=0;i<data.length;i++) data[i]=1-pixels[i%pixels.length]/255
  } else {
    const det=sample.tileWidth
    for(let c=0;c<3;c++) {
      const mean=det?[.485,.456,.406][c]:.5, std=det?[.229,.224,.225][c]:.5
      for(let i=0;i<plane;i++) {
        const x=i%w,y=Math.floor(i/w)
        const p=det ? (y%96>=48 || x%det>=det-16 ? 255 : pixels[y%96*det+x%det]) : pixels[i]
        data[c*plane+i]=(p/255-mean)/std
      }
    }
  }
  return data
}

function best(a,start,n) {
  let k=start
  for(let i=start+1;i<start+n;i++) if(a[i]>a[k]) k=i
  return k-start
}

// Compare task outputs, not just successful session creation or tensor sizes.
function summarize(id,shape,a,dict) {
  if(shape.reduce((n,k)=>n*k,1)!==a.length || !a.length) throw Error('输出长度错误')
  for(let i=0;i<a.length;i++) if(!Number.isFinite(a[i])) throw Error('输出包含非有限值')
  if(id==='det') {
    // The web detector thresholds at .3. Compare spatial coverage in 8 x 8 tiles.
    const h=shape[2],w=shape[3],cells=Array(64).fill(0)
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      if(a[y*w+x]>=.3) cells[Math.floor(y*8/h)*8+Math.floor(x*8/w)]++
    }
    return {cells,label:cells.reduce((s,n)=>s+n,0)+' 个文字像素'}
  }
  if(id==='rec') {
    const n=shape[2]
    if(n!==dict.length) throw Error('字典与输出不匹配')
    let previous=0,label=''
    for(let i=0;i<a.length;i+=n) {
      const k=best(a,i,n)
      if(k && k!==previous) label+=dict[k]
      previous=k
    }
    return {label}
  }
  const heads=id==='style'?[423,5]:[29,11,3]
  let offset=0
  const rows=[]
  for(let i=0;i<shape[0];i++) {
    rows.push(heads.map(n=>{
      const k=best(a,offset,n)
      offset+=n
      return k
    }).join('/'))
  }
  return {label:rows.join(' · ')}
}

function compare(id,sample,tensor,dict) {
  if(!tensor || tensor.type!=='float32' || !tensor.shape ||
      tensor.shape.join(',')!==sample.output.join(',')) {
    throw Error('期望 float32 '+sample.output.join('×')+'，实际 '+(tensor && tensor.type)+' '+JSON.stringify(tensor && tensor.shape))
  }
  const actual=summarize(id,tensor.shape,new Float32Array(tensor.data),dict)
  const expected=sample.web
  let match=actual.label===expected.label
  let difference=''
  if(id==='det') {
    const count=expected.cells.reduce((s,v)=>s+v,0)
    const ratio=actual.cells.reduce((s,v,i)=>s+Math.abs(v-expected.cells[i]),0)/count
    match=ratio<=.02
    difference='，分块差异 '+(ratio*100).toFixed(2)+'%'
  }
  return {match,detail:actual.label+difference+(match?'':'，网页为 '+expected.label)}
}
module.exports={inputFor,summarize,compare}
