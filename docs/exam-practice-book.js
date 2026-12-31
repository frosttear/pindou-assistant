'use strict'
// Lay out each question in its own OCR coordinate system, then stack the
// resulting text and drawing commands in PDF points. No page is rasterized.
const practiceBook=(()=>{
  function questionDoc(entry,settings,heading,reserveTop) {
    const {sheet,q,keys,style}=entry,doc=sheet.doc
    const groups=[],selected=new Map()
    for(const part of q.items) {
      const refs=part.refs.filter(ref=>keys.has(ref.join(':')))
      if(!refs.length) continue
      if(!selected.has(part.row)) selected.set(part.row,[])
      selected.get(part.row).push(...refs)
    }
    function add(row,refs) {
      const g={...doc.layout?.groups[row.id],source:row.source,refs}
      if(refs.length<row.items.length && row.columns) g.grid=Math.min(refs.length,row.grid||row.columns)
      if(row.questionLevel===0 && !g.paragraph && /^\s*\d+[.．]\d/.test(row.items[0].text)) g.paragraph='main'
      // Discard the distance across omitted questions, retaining intentional
      // work areas inside a question and all source-relative adjustments.
      g.space??=row.workSpace?96:0
      if(!row.clip || row.redraw) {
        if(style.face || settings.face) g.face=style.face||settings.face
        if(style.size || settings.size) g.size=Number(style.size||settings.size)
        if(style.weight) g.weight=style.weight
      }
      if(style.indent!=null) g.indent=style.indent
      groups.push(g)
    }
    if(heading) add(q.heading,q.heading.refs)
    for(const [row,refs] of selected) add(row,refs)
    const last=groups.at(-1)
    last.space=style.space??Math.max(settings.space,last.space)
    return {...doc,layout:{...doc.layout,groups,reserveTop,margin:settings.margin,direction:settings.direction}}
  }

  // Decode one historical sheet at a time, only if an actual crop is
  // needed. The editor's image, rotation and paper sampler stay untouched.
  async function decode(sheet) {
    const url=URL.createObjectURL(await recentExams.practicePhoto(sheet.id))
    const img=new Image()
    try {
      img.src=url
      await img.decode()
      const {w,h}=sheetSize(img),turn=sheet.turn||0
      const source=document.createElement('canvas')
      source.width=turn%2?h:w
      source.height=turn%2?w:h
      const c=source.getContext('2d')
      c.fillStyle='white'
      c.fillRect(0,0,source.width,source.height)
      drawTurn(c,img,w,h,turn===3?-1:turn)
      const raw=c.getImageData(0,0,source.width,source.height)
      return {source,raw,...measurePaper(raw)}
    } finally {URL.revokeObjectURL(url)}
  }
  async function crops(sheet,pictures,active) {
    const cache=sheet.crops
    let image
    try {
      for(const pic of pictures) {
        const {clip,tone}=pic
        const key=JSON.stringify([clip,tone])
        if(!cache.has(key)) {
          if(!sheet.current && !image) image=await decode(sheet)
          if(!active()) return
          cache.set(key,pictureCanvas(sheet.doc,clip,2200,tone,image))
        }
        pic.bitmap=cache.get(key)
      }
    } finally {
      if(image) image.source.width=image.source.height=1
    }
  }
  function label(page,text,x,y,size,center=false) {
    page.blocks.push({item:{text},text,x,y,size,available:page.pw-2*x,center,bold:size>10})
  }
  function append(page,part,dy,pictures) {
    page.groups.push(...part.groups)
    for(const b of part.blocks) page.blocks.push({...b,y:b.y+dy})
    for(const [x,y,u,v,t] of part.lines) page.lines.push([x,y+dy,u,v+dy,t])
    for(const pic of part.pictures) {
      const copy={...pic,y:pic.y+dy}
      page.pictures.push(copy)
      pictures.push(copy)
    }
    page.bottom=part.bottom+dy
  }
  async function build(entries,settings,active) {
    const pages=[],sheets=[...new Set(entries.map(e=>e.sheet))]
    const pictures=new Map(sheets.map(sheet=>[sheet,[]]))
    const {margin,direction}=settings
    const tag=sheets.length>1 && settings.showSource
    const top=38,tagHeight=tag?19:0
    let page,previous
    for(const entry of entries) {
      const {sheet,q,style}=entry
      const start=()=>{page=null;previous=null}
      if(style.pageBreak) start()
      const render=()=>nativeExam.sharePage(questionDoc(entry,settings,
        q.heading && previous?.q.heading!==q.heading,top+tagHeight))
      let part=await render()
      if(!active()) return
      const tagSpace=tag && previous?.sheet!==sheet?tagHeight:0
      if(page && page.bottom+tagSpace+part.bottom-margin>page.ph-margin+.01) {
        // Repeat the shared prompt if the section continues on a new page.
        const repeat=q.heading && previous.q.heading===q.heading
        start()
        if(repeat) part=await render()
        if(!active()) return
      }
      if(!page) {
        page={pw:part.pw,ph:part.ph,blocks:[],lines:[],pictures:[],groups:[],bottom:margin+top}
        pages.push(page)
        label(page,settings.title.trim()||'错题集',margin,margin+13,18,true)
      }
      if(tag && previous?.sheet!==sheet) {
        const name=sheet.title && !identityLabel({text:sheet.title})?' · '+sheet.title:''
        label(page,'试卷 '+(sheets.indexOf(sheet)+1)+name,margin,page.bottom+6,10)
        page.bottom+=tagHeight
      }
      entry.page=pages.length-1
      entry.top=page.bottom
      append(page,part,page.bottom-margin,pictures.get(sheet))
      previous=entry
    }
    if(pages.length>1) pages.forEach((p,i)=>label(p,(i+1)+' / '+pages.length,margin,p.ph-12,9,true))
    for(const sheet of sheets) {
      await crops(sheet,pictures.get(sheet),active)
      if(!active()) return
    }
    return {practicePages:pages,layout:{direction,margin},vocabulary:sheets.some(s=>s.doc.vocabulary)}
  }
  return {build}
})()
