'use strict'
// Map the centres of corresponding lines, even when the photo has wide
// margins or the user has changed the amount of answer space.
const compareSheets=(()=>{
  const paper=$('paperPreview'),photo=$('comparePhoto')
  const primary=paper.parentElement,original=photo.parentElement
  let points=[],last,frame
  const expected=new WeakMap()
  function sync(from) {
    if(paperView!=='compare' || !from.clientHeight) return
    const reverse=from===original,to=reverse?primary:original
    const a=reverse?1:0,b=1-a
    const y=(from.scrollTop+from.clientHeight/2)/from.scrollHeight
    const j=points.findIndex(p=>p[a]>=y)
    let fraction=y
    if(j>0) {
      const l=points[j-1],r=points[j]
      fraction=l[b]+(y-l[a])/(r[a]-l[a])*(r[b]-l[b])
    }
    const top=from.scrollTop<1?0:from.scrollTop+from.clientHeight>=from.scrollHeight-1?
      to.scrollHeight:fraction*to.scrollHeight-to.clientHeight/2
    to.scrollTo(from.scrollLeft*to.scrollWidth/from.scrollWidth,top)
    expected.set(to,[to.scrollLeft,to.scrollTop])
  }
  for(const pane of [primary,original]) pane.addEventListener('scroll',()=>{
    const p=expected.get(pane)
    expected.delete(pane)
    if(p && pane.scrollLeft===p[0] && pane.scrollTop===p[1]) return
    sync(pane)
  })
  function zoom() {
    photo.style.width=paper.style.width
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>sync(primary))
  }
  function update() {
    const active=paperView==='compare'
    $('comparePdf').hidden=!active
    $('proofBody').classList.toggle('comparing',active)
    if(!active) {
      if(last) {photo.width=1;photo.height=1;last=null}
      return
    }
    if(last!==draft) {
      const scale=Math.min(1,2500/Math.max(source.width,source.height))
      photo.width=Math.round(source.width*scale)
      photo.height=Math.round(source.height*scale)
      photo.getContext('2d').drawImage(source,0,0,photo.width,photo.height)
      last=draft
    }
    points=[[0,0]]
    for(const region of paper.regions) {
      const y=2*region.y/paper.height,v=region.sourceY/draft.h
      if(y>points.at(-1)[0]+.004 && v>points.at(-1)[1]+.004 && y<1 && v<1) points.push([y,v])
    }
    points.push([1,1])
    zoom()
  }
  window.addEventListener('resize',()=>{if(paperView==='compare') zoom()})
  return {update,zoom}
})()
