'use strict'
// Compare editable fields with the OCR result, not with the next scan.
// A correction can be an empty string, a hidden row or a changed reading.
const examRescan=(()=>{
  const lineState=r=>JSON.stringify([r.keep,r.choiceSlot,r.redraw,r.clip])
  const unitState=i=>JSON.stringify([i.text,i.cellBackup,i.emphasis,i.hideBadges,i.asText,
    i.answer?.restore,i.phonetic?.keepTick,i.phonetic?.options?.map(o=>[o.use,o.value])])
  function track(doc) {
    for(const row of doc.rows) {
      row.scanLine=lineState(row)
      for(const item of row.items) item.scanUnit=unitState(item)
    }
  }
  const edited=item=>item.scanUnit!==unitState(item)
  const maps=['itemMoves','answerMoves','rightAnswerMoves','ruleWidths','hiddenRules']
  function positioned(layout) {
    const indices=new Set()
    if(!layout) return indices
    for(const group of layout.groups) {
      const customized=Object.keys(group).some(k=>k!=='source' && k!=='refs')
      if(customized || group.refs.some(([i])=>i!==group.source)) {
        indices.add(group.source)
        for(const [i] of group.refs) indices.add(i)
      }
    }
    for(const map of maps) {
      for(const key of Object.keys(layout[map]||{})) indices.add(Number(key.split(':')[0]))
    }
    return indices
  }
  function bounds(row) {
    const x=Math.min(...row.items.map(i=>i.x-i.w/2))
    const right=Math.max(...row.items.map(i=>i.x+i.w/2))
    const h=Math.max(6,...row.items.map(i=>i.h))
    const kind=row.grids?'table':row.clip?'picture':row.type==='填空'?'word':'line'
    return {x,right,h,kind,y:row.y}
  }
  // Same photo, same coordinate system. Avoid matching repeated labels in
  // different columns, or a missing line to the one immediately below it.
  function match(rows,fresh) {
    const boxes=fresh.map(bounds),pairs=[]
    rows.forEach((row,i)=>{
      if(row.type==='补充') return
      const a=bounds(row)
      boxes.forEach((b,j)=>{
        const dy=Math.abs(a.y-b.y)/Math.min(a.h,b.h)
        if(a.kind!==b.kind || dy>.55) return
        const overlap=Math.min(a.right,b.right)-Math.max(a.x,b.x)
        const span=Math.max(a.right,b.right)-Math.min(a.x,b.x)
        if(overlap<span*.42 || span<=0) return
        pairs.push({i,j,score:overlap/span-dy})
      })
    })
    const matches=new Map(),used=new Set()
    for(const {i,j} of pairs.sort((a,b)=>b.score-a.score)) {
      if(matches.has(i) || used.has(j)) continue
      matches.set(i,j)
      used.add(j)
    }
    return matches
  }
  function compatible(a,b) {
    if(a.items.length!==b.items.length) return false
    if(a.grids && (a.grids.length!==b.grids.length || a.grids.some((g,i)=>{
      const next=b.grids[i]
      return g.xs.length!==next.xs.length || g.ys.length!==next.ys.length || g.count!==next.count
    }))) return false
    return a.items.every((u,j)=>{
      const v=b.items[j]
      return u.label===v.label && Math.abs(u.y-v.y)<=Math.max(5,u.h*.5) &&
        Math.abs(u.x-v.x)<=Math.max(6,u.w*.35)
    })
  }
  function reindex(layout,rows,links) {
    const indices=new Map(rows.map((row,i)=>[row,i]))
    const index=i=>indices.get(links.get(i))
    layout.groups=layout.groups.filter(g=>links.has(g.source))
    for(const g of layout.groups) {
      g.source=index(g.source)
      g.refs=g.refs.map(([i,j])=>[index(i),j])
    }
    for(const name of maps) {
      if(!layout[name]) continue
      const moved={}
      for(const [key,value] of Object.entries(layout[name])) {
        const [i,j]=key.split(':')
        if(links.has(+i)) moved[index(+i)+':'+j]=value
      }
      layout[name]=moved
    }
    const placed=new Set(layout.groups.flatMap(g=>g.refs.map(([i])=>i)))
    rows.forEach((row,i)=>{
      if(placed.has(i)) return
      const pos=layout.groups.findIndex(g=>rows[g.source].y>row.y)
      layout.groups.splice(pos<0?layout.groups.length:pos,0,pageGroup(row,i))
    })
  }
  function inherit(previous,next) {
    // Keep the rollback copy independent, including model history references.
    const old=structuredClone(previous)
    const legacy=old.rows.some(r=>!r.scanLine && r.type!=='补充' && !r.clip)
    const fixed=positioned(old.layout),links=new Map(),extra=[]
    const matches=match(old.rows,next.rows)
    let review=0
    old.rows.forEach((row,i)=>{
      // v73 set "original" after tracking for any brush contact. Don't carry
      // that automatic opt-out into a new repair with local stroke replay.
      if(old.fromRepair && !old.repairStrokes && next.repairStrokes && row.clip?.geometry &&
         row.clip.original && repairedArea(row.clip,next)) delete row.clip.original
      const j=matches.get(i),fresh=next.rows[j]
      const adjusted=row.scanLine!==lineState(row)
      const keep=adjusted || row.items.some(edited) || fixed.has(i)
      if(!fresh) {
        const repairedPicture=next.repairPhoto && row.keep && row.clip && !row.figure &&
          repairedArea(row.clip,next) && !next.rows.some(r=>r.clip && pictureOverlap(row.clip,r.clip))
        if(!keep && !repairedPicture) return
        extra.push(row)
        links.set(i,row)
        if(row.type!=='补充') review++
      } else if(!compatible(row,fresh)) {
        // A split table, reordered columns or different token boundaries
        // must never shift an edit to a neighbouring cell.
        if(keep) {
          next.rows[j]=row
          links.set(i,row)
          review++
        }
      } else {
        if(keep) fresh.keep=row.keep
        if(adjusted) {
          fresh.choiceSlot=row.choiceSlot
          fresh.redraw=row.redraw
          if(row.clip) fresh.clip=row.clip
        }
        row.items.forEach((item,k)=>{
          if(edited(item)) fresh.items[k]=item
        })
        links.set(i,fresh)
      }
    })
    for(const row of extra) {
      const pos=next.rows.findIndex(r=>r.y>row.y)
      next.rows.splice(pos<0?next.rows.length:pos,0,row)
    }
    if(old.layout) {
      next.layout=old.layout
      reindex(next.layout,next.rows,links)
    }
    if(old.modelEdits) {
      const items=new Set(next.rows.flatMap(r=>r.items))
      next.modelEdits=old.modelEdits.filter(c=>items.has(c.item))
    }
    return (legacy?'旧版记录缺少修改标记，已优先保留原有文字。':'已保留校对和排版。')+
      (review?review+' 行分区有变化，已保留旧行，请核对。':'')
  }
  return {track,inherit,edited}
})()
