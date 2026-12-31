// Re-run the geometry stages on one historical canvas, without invoking OCR,
// changing the document or collecting the photo, its name or recognized text.
const baseline=require('./grid-v67')
const normalize=require('./generated/normalize')
const {nativeExam}=require('./generated/core')
const {prepare,ruledGrids,sourceGrids,mergeGrids,gridStrokes}=nativeExam

function sizes(grids) {
  return grids.map(g=>(g.ys.length-1)+'×'+(g.xs.length-1)+(g.cuts?.some(row=>row.includes(false))?'合':'')).join('、')||'无'
}
function control() {
  const w=400,h=240,data=new Uint8ClampedArray(w*h*4).fill(255)
  for(let x=40;x<=360;x++) {
    const y=40+Math.round((x-40)*.025)
    for(let j=0;j<=120;j++) {
      if(j===0||j===120||j===60&&x>=140||[40,140,260,360].includes(x))data[4*((y+j)*w+x)]=0
    }
  }
  function projection(detect) {
    const line=detect(w,h,(_,y)=>y===100,80,.08)[0]
    if(!line)return '未检出'
    const drift=line.at(w)-line.at(0)
    if(Math.abs(drift)<.01 && Math.abs(line.slope)<.0001)return '正常'
    return '异常（预期 0，实测 '+drift.toFixed(1)+' px）'
  }
  return sizes(ruledGrids({getImageData:()=>({data})},w,h))+' · 斜率'+projection(gridStrokes)+
    '\n旧版斜率'+projection(baseline.gridStrokes)
}

// Bilinear resampling in JS gives the device a second path from exactly
// the same decoded image. Only the green channel is used by prepare().
function software(canvas,w,h) {
  const sw=canvas.width,sh=canvas.height
  const ctx=canvas.getContext('2d')
  const frame={data:new Uint8ClampedArray(w*h*4)}
  let end=0,top,src
  for(let y=0;y<h;y++) {
    const v=Math.max(0,(y+.5)*sh/h-.5),j=Math.floor(v),fy=v-j
    if(j+1>=end) {
      top=j
      end=Math.min(sh,j+128)
      src=ctx.getImageData(0,j,sw,end-j).data
    }
    for(let x=0;x<w;x++) {
      const u=Math.max(0,(x+.5)*sw/w-.5),i=Math.floor(u),fx=u-i
      const a=4*((j-top)*sw+i)+1,b=i+1<sw?a+4:a
      const step=j+1<sh?sw*4:0
      frame.data[4*(y*w+x)+1]=(src[a]*(1-fx)+src[b]*fx)*(1-fy)+
        (src[a+step]*(1-fx)+src[b+step]*fx)*fy
    }
  }
  normalize(frame,w,h)
  return sizes(baseline({getImageData:()=>frame},w,h).grids)
}

function report(canvas,doc,stages) {
  const sw=canvas.width,sh=canvas.height
  const scale=Math.min(960/Math.min(sw,sh),1664/Math.max(sw,sh))
  const round=n=>Math.max(32,Math.round(n/32)*32)
  const w=round(sw*scale),h=round(sh*scale)
  const ratio=Math.min(960/Math.max(w,h),Math.sqrt(512000/(w*h)))
  const a=round(w*ratio),b=round(h*ratio)
  const detail=prepare(canvas,w,h)
  const {grids,trace}=baseline(detail,w,h)
  const fine=ruledGrids(detail,w,h)
  const small=prepare(canvas,a,b)
  const coarse=ruledGrids(small,a,b)
  const raw=sourceGrids(canvas,a,b)
  const plan=mergeGrids(coarse.slice(),raw,false).map(g=>({...g,
    xs:g.xs.map(x=>Math.round(x*(w/a))),ys:g.ys.map(y=>Math.round(y*(h/b))),slope:(g.slope||0)*(h/b)/(w/a)
  }))
  const merged=mergeGrids(fine.slice(),plan)
  const saved=doc.rows.flatMap(row=>row.grids||[])
  const print=nativeExam.typeset(doc).word.tables
  return [
    '2.4.2 · '+sw+'×'+sh+' → '+w+'×'+h+'（行×列）',
    '自检 '+control(),
    'v67 同画布 '+sizes(grids)+' · 软件缩放 '+software(canvas,w,h),
    '横线/框/侧边/列/分隔 '+[trace.rules,trace.frames,trace.sides,trace.columns,trace.cuts].join('/'),
    '精细 '+sizes(fine)+' · 整页 '+sizes(coarse)+' · 原图 '+sizes(raw),
    '合并 '+sizes(merged)+' · 存档 '+sizes(saved)+' · 排版 '+print.length+' 张',
    stages?'本次读表/分区/继承后 '+stages.join('/'):''
  ].filter(Boolean).join('\n')
}
module.exports={report}
