'use strict'
// All parts of this WordprocessingML document are generated locally. Keep
// editable paragraphs and table borders separate from the actual image crops.
const examDocx=(()=>{
  const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const escape=s=>s.replace(/[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,' ')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const tw=pt=>Math.round(pt*20),emu=pt=>Math.round(pt*12700)
  const declaration=(name,body)=>xml+'<'+name+'>'+body+'</'+name.split(' ')[0]+'>'
  const relationships=rows=>declaration('Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"',
    rows.map(([type,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join(''))

  // ZIP STORE: PNGs are already compressed. Use fixed ASCII part names and
  // emit small XML parts without a compression library or a network request.
  function pack(files) {
    const crcTable=Uint32Array.from({length:256},(_,n)=>{
      for(let i=0;i<8;i++) n=n&1?0xedb88320^(n>>>1):n>>>1
      return n
    })
    const encoder=new TextEncoder(),parts=[],directory=[]
    let offset=0,length=0
    for(const [path,content] of files) {
      const name=encoder.encode(path),data=typeof content==='string'?encoder.encode(content):content
      let crc=-1
      for(const byte of data) crc=crcTable[(crc^byte)&255]^(crc>>>8)
      const header=new DataView(new ArrayBuffer(30))
      header.setUint32(0,0x04034b50,true)
      header.setUint16(4,20,true)
      header.setUint16(12,33,true)
      header.setUint32(14,~crc,true)
      header.setUint32(18,data.length,true)
      header.setUint32(22,data.length,true)
      header.setUint16(26,name.length,true)
      const record=new DataView(new ArrayBuffer(46))
      record.setUint32(0,0x02014b50,true)
      record.setUint16(4,20,true)
      new Uint8Array(record.buffer,6,26).set(new Uint8Array(header.buffer,4))
      record.setUint32(42,offset,true)
      parts.push(header.buffer,name,data)
      directory.push(record.buffer,name)
      offset+=30+name.length+data.length
      length+=46+name.length
    }
    const end=new DataView(new ArrayBuffer(22))
    end.setUint32(0,0x06054b50,true)
    end.setUint16(8,files.length,true)
    end.setUint16(10,files.length,true)
    end.setUint32(12,length,true)
    end.setUint32(16,offset,true)
    return new Blob([...parts,...directory,end.buffer],{type:mime})
  }
  const font={serif:'宋体',kai:'楷体',sans:'微软雅黑'}
  function run(b,text,scale=100,dot=false) {
    const family=font[b.face]||font.sans
    const dark=b.badge?.dark
    const size=Math.max(2,Math.round(b.size*2))
    const fitted=Math.max(2,Math.round(size*(b.fontScale||1)))
    scale=Math.round(scale*size/fitted)
    return '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="'+family+'"/>'+
      (b.bold?'<w:b/>':'')+(dark?'<w:color w:val="FFFFFF"/>':'')+
      (scale<100?'<w:w w:val="'+scale+'"/>':'')+
      '<w:sz w:val="'+fitted+'"/>'+
      (b.badge?'<w:shd w:val="clear" w:fill="'+(dark?'555555':'EEEEEE')+'"/>':'')+
      (dot?'<w:em w:val="underDot"/>':'')+
      '</w:rPr><w:t xml:space="preserve">'+escape(text)+'</w:t></w:r>'
  }
  function prepare(b,ctx,room) {
    const text=b.ring?'㊀㊁㊂㊃㊄㊅㊆㊇㊈㊉'['一二三四五六七八九十'.indexOf(b.text)]||b.text:nativeExam.displayed(b)
    ctx.font=b.size+'px Arial, sans-serif'
    // Word may substitute a wider CJK family. Leave room for punctuation
    // and rounding so a wrapped line does not displace the next answer rule.
    const width=ctx.measureText(text).width
    const em=Math.round(b.size*2)/2
    const estimate=Array.from(text).reduce((w,c)=>w+(/[\u3000-\u9fff\uff01-\uff60]/.test(c)?em:ctx.measureText(c).width),0)
    const scale=Math.max(10,Math.min(100,Math.floor((text.length>16?92:97)*room/Math.max(1,width,estimate))))
    const left=b.x+Math.max(0,b.available-width)*(b.center ? .5 : b.right?1:0)
    const {item,offset=0}=b
    let content=''
    if(item.emphasis?.length || item.badges?.length && !item.hideBadges) {
      let start=0
      const dots=new Set((item.emphasis||[]).map(e=>e.index))
      const badges=item.badgeLength===item.text.length && !item.hideBadges?item.badges||[]:[]
      for(const ch of text) {
        const i=start+offset
        content+=run({...b,badge:badges.find(r=>r.start<=i && r.end>i)},ch,scale,dots.has(i))
        start+=ch.length
      }
    } else content=run(b,text,scale)
    return {left,end:left+width*scale/100,content}
  }
  // PDF places numbers in fixed columns. Word tabs can widen short labels
  // or jump to the next stop when a font substitution makes a label wider.
  // Flow each prefix inline instead, with a real hanging indent for wraps.
  function numberSpacing(word,ctx,dy,right) {
    const runs=word.blocks.map(b=>({...b,y:b.y+dy}))
    // Mobile viewers may ignore horizontal scaling. Fit long question
    // lines with the same font adjustment on their continuations, keeping
    // the original baselines. Never shrink a manually sized paragraph.
    let group=[]
    const fit=()=>{
      let factor=1
      for(const b of group) {
        if(b.text.length<16 || b.afterNumber!=null) continue
        ctx.font=b.size+'px Arial, sans-serif'
        const width=ctx.measureText(nativeExam.displayed(b)).width
        if(width) factor=Math.min(factor,(right-b.x)*.97/width)
      }
      if(factor<1) for(const b of group) b.fontScale=Math.max(.88,factor)
      group=[]
    }
    let previous
    for(const {start,end,count,depth,compact,manualSize} of word.numbers) {
      const body=runs[start+count]
      if(count || !compact || manualSize || previous?.depth!==depth) fit()
      if(!compact) {previous=null;continue}
      if(!manualSize) group.push(...runs.slice(start,end))
      if(!count) {
        if(previous?.depth===depth && Math.abs(body.x-previous.x)<1)
          body.continuation=previous.left
        continue
      }
      const first=runs[start]
      let left=first.x
      for(let i=start;i<start+count;i++) {
        const b=runs[i]
        b.text=b.text.trim()
        const r=prepare(b,ctx,b.available)
        // Closing full-width punctuation already includes trailing space.
        const gap=/[、．。）]$/.test(b.text)?'':' '
        b.afterNumber=gap
        left+=r.end-r.left+ctx.measureText(gap).width
      }
      first.hanging=left-first.x
      previous={depth,x:body.x,left}
    }
    fit()
    return runs
  }
  const spacing=(before,height)=>'<w:spacing w:before="'+tw(Math.max(0,before))+'" w:after="0" w:line="'+
    Math.max(1,tw(height))+'" w:lineRule="exact"/>'
  function paragraph(blocks,ctx,margin,right,before,height) {
    let end=margin,indent=0,body='',tabs=''
    blocks.sort((a,b)=>a.x-b.x)
    for(const [i,b] of blocks.entries()) {
      const room=Math.max(1,Math.min(b.available,(blocks[i+1]?.x??right)-b.x))
      const r=prepare(b,ctx,room),prev=blocks[i-1]
      // Adjacent OCR fragments can measure slightly narrower in Word.
      // A font difference is not a column break or an answer blank.
      const joined=prev && !prev.center && !prev.right && !b.center && !b.right &&
        prev.id===b.id && Math.abs(b.x-prev.x-prev.available)<.1
      if(!i) indent=(b.continuation??r.left)-margin
      else if(prev.afterNumber!=null) {
        if(prev.afterNumber) body+=run(prev,prev.afterNumber)
      } else if(!joined && r.left>end+3) {
        tabs+='<w:tab w:val="left" w:pos="'+tw(r.left-margin)+'"/>'
        body+='<w:r><w:tab/></w:r>'
      }
      body+=r.content
      end=r.end
    }
    const centered=blocks.length===1 && blocks[0].center && Math.abs(blocks[0].x+blocks[0].available/2-(right+margin)/2)<1
    const hanging=blocks[0].hanging||0
    const alignment=centered?'<w:jc w:val="center"/>':'<w:ind w:left="'+tw(indent+hanging)+'"'+
      (hanging?' w:hanging="'+tw(hanging)+'"':'')+'/>'
    return '<w:p><w:pPr><w:widowControl w:val="0"/>'+(tabs?'<w:tabs>'+tabs+'</w:tabs>':'')+
      '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>'+spacing(before,height)+
      alignment+'</w:pPr>'+body+'</w:p>'
  }
  // Give readers both the width relative to the text area and the PDF
  // column boundaries in twips. Some mobile viewers ignore table indents.
  function grid(columns,margin,right,padding=0) {
    const widths=columns.slice(1).map((x,i)=>tw(x)-tw(columns[i]))
    const width=columns.at(-1)-columns[0]
    const centered=Math.abs(columns.at(-1)+columns[0]-margin-right)<1
    const position=centered?'<w:jc w:val="center"/>':'<w:tblInd w:type="dxa" w:w="'+tw(columns[0]-margin)+'"/>'
    const percent=Math.round(5000*width/(right-margin))
    const start='<w:tbl><w:tblPr><w:tblW w:type="pct" w:w="'+percent+'"/>'+position+
      '<w:tblLayout w:type="fixed"/><w:tblCellMar>'+
      ['top','left','bottom','right'].map(side=>'<w:'+side+' w:type="dxa" w:w="'+
        (side==='left'||side==='right'?padding:0)+'"/>').join('')+'</w:tblCellMar></w:tblPr><w:tblGrid>'+
      widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'
    return {start,widths}
  }
  function table({columns,heights,cells},margin,right,ctx) {
    const {start,widths}=grid(columns,margin,right,15)
    let out=start
    for(let r=0;r<heights.length-1;r++) {
      const h=heights[r+1]-heights[r]
      out+='<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="'+tw(h)+'" w:hRule="exact"/></w:trPr>'
      for(const [c,w] of widths.entries()) {
        const b=cells[r*widths.length+c]
        const borders=['top','right','bottom','left'].map((name,i)=>{
          const show=b && (!b.cell || b.cell.sides?.[i].visible)
          return '<w:'+name+' w:val="'+(show?'single':'nil')+'" w:sz="5"/>'
        }).join('')
        out+='<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+w+'"/><w:tcBorders>'+borders+
          '</w:tcBorders><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr>'+
          spacing(0,Math.min(h,(b?.size||10)*1.3))+'<w:jc w:val="center"/></w:pPr>'+
          (b?prepare(b,ctx,w/20-3).content:'')+'</w:p></w:tc>'
      }
      out+='</w:tr>'
    }
    return out+'</w:tbl>'
  }
  // Adjacent grids with common baselines form a single native table with
  // an unruled spacer column. Keep their independent cell border edits.
  function joinTables(tables) {
    const result=[]
    for(const t of tables.sort((a,b)=>a.columns[0]-b.columns[0])) {
      const last=result.find(other=>t.columns[0]>other.columns.at(-1) &&
        t.heights.length===other.heights.length && t.heights.every((h,i)=>Math.abs(h-other.heights[i])<3))
      if(last) {
        const a=last.columns.length-1,b=t.columns.length-1
        const cells=[]
        for(let i=0;i<t.heights.length-1;i++)
          cells.push(...last.cells.slice(i*a,(i+1)*a),null,...t.cells.slice(i*b,(i+1)*b))
        last.cells=cells
        last.columns=last.columns.concat(t.columns)
      } else result.push({...t})
    }
    return result
  }
  // Each independent run occupies its own borderless cell. The first
  // cell also absorbs the left inset, so the grid spans the text area.
  function columnRow(blocks,margin,right,height,ctx) {
    const cells=blocks.slice().sort((a,b)=>a.x-b.x)
    const columns=[margin,...cells.slice(1).map(b=>b.x),right]
    if(columns.some((x,i)=>i && x-columns[i-1]<1)) return null
    const {start,widths}=grid(columns,margin,right)
    let out=start+'<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="'+tw(height)+'" w:hRule="atLeast"/></w:trPr>'
    for(const [i,b] of cells.entries()) {
      const room=Math.max(1,columns[i+1]-b.x)
      const r=b.drawing?{left:b.x,content:b.drawing}:prepare(b,ctx,Math.min(room,b.available))
      const indent=tw(Math.max(0,r.left-columns[i]))
      // Exact paragraph heights can clip the top of an inline drawing.
      const line=b.drawing?'<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>':
        spacing(0,Math.min(height,b.size*1.25))
      const style=b.drawing?'<w:rPr><w:sz w:val="2"/></w:rPr>':''
      out+='<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+widths[i]+'"/><w:vAlign w:val="'+
        (b.imageMarker?'top':'center')+'"/></w:tcPr><w:p><w:pPr><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>'+
        line+'<w:ind w:left="'+indent+'"/>'+style+'</w:pPr>'+r.content+'</w:p></w:tc>'
    }
    return out+'</w:tr></w:tbl>'
  }
  function image({x,y,w,h,inline},id) {
    const extent='cx="'+emu(w)+'" cy="'+emu(h)+'"'
    const tag=inline?'wp:inline':'wp:anchor'
    const anchor=inline?'>':` simplePos="0" relativeHeight="${id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH>
<wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV>`
    return `<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing><${tag} distT="0" distB="0" distL="0" distR="0"${anchor}
<wp:extent ${extent}/>${inline?'':'<wp:wrapNone/>'}<wp:docPr id="${id}" name="配图 ${id}"/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>
<pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></${tag}></w:drawing></w:r>`
  }
  function pageBody(page,index,margin,ctx,images) {
    const right=page.pw-margin,markers=new Set(),rows=[]
    let drawings=''
    for(const [pic,id] of images) {
      const drawing=image(pic,id)
      if(!pic.inline) {drawings+=drawing;continue}
      const cells=[{x:pic.x,drawing}]
      if(pic.marker) cells.unshift(pic.marker)
      const height=Math.max(pic.h+2,(pic.marker?.size||0)*1.25)
      const content=columnRow(cells,margin,right,height,ctx)
      if(!content) {drawings+=image({...pic,inline:false},id);continue}
      if(pic.marker) markers.add(pic.marker)
      rows.push({y:pic.y,height,content})
    }
    const blocks=page.blocks.filter(b=>b.bookLabel && b.y<page.ph-margin)
    const tables=[]
    for(const {word,dy} of page.wordParts||[{word:page.word,dy:0}]) {
      const cells=new Set(word.tables.flatMap(t=>t.cells))
      const runs=numberSpacing(word,ctx,dy,right)
      for(const [i,b] of runs.entries()) if(!cells.has(word.blocks[i]) && !markers.has(word.blocks[i]) && b.text) blocks.push(b)
      for(const {x,y,size} of word.boxes) {
        const em=size*1.25
        blocks.push({x:x-em/2,y:y+dy,size:em,available:em,text:'□',item:{},wordColumn:true})
      }
      for(const t of word.tables) tables.push({...t,heights:t.heights.map(y=>y+dy)})
      for(let [x,y,u,v,weight=.7] of word.lines) {
        // Some readers discard a horizontal or vertical line with negative extent.
        if(y===v && x>u) [x,u]=[u,x]
        if(x===u && y>v) [y,v]=[v,y]
        drawings+=`<w:r><w:pict><v:line style="position:absolute;mso-position-horizontal-relative:page;mso-position-vertical-relative:page" from="${x}pt,${y+dy}pt" to="${u}pt,${v+dy}pt" strokeweight="${weight}pt"/></w:pict></w:r>`
      }
    }
    const textRows=[]
    for(const b of blocks.sort((a,b)=>a.y-b.y)) {
      if(!textRows.length || Math.abs(textRows.at(-1).y-b.y)>1) textRows.push({y:b.y,blocks:[]})
      textRows.at(-1).blocks.push(b)
    }
    for(const row of textRows) {
      const height=Math.max(...row.blocks.map(b=>b.size))*1.25
      const content=row.blocks.length>1 && row.blocks.every(b=>b.wordColumn) &&
        columnRow(row.blocks,margin,right,height,ctx)
      rows.push({...row,y:row.y-height/2,height,content})
    }
    for(const t of joinTables(tables)) rows.push({y:t.heights[0],height:t.heights.at(-1)-t.heights[0],
      content:table(t,margin,right,ctx)})
    let body='<w:p><w:pPr>'+(index?'<w:pageBreakBefore/>':'')+spacing(0,1)+'</w:pPr>'+drawings+'</w:p>'
    let bottom=margin+1
    for(const row of rows.sort((a,b)=>a.y-b.y)) {
      const gap=Math.max(0,row.y-bottom)
      if(row.content) {
        if(gap>1) body+='<w:p><w:pPr>'+spacing(0,gap)+'</w:pPr></w:p>'
        body+=row.content
      } else body+=paragraph(row.blocks,ctx,margin,right,gap,row.height)
      bottom+=gap+row.height
    }
    return body
  }
  return async doc=>{
    const pages=doc.practicePages||[await nativeExam.sharePage(doc)]
    const margin=doc.layout?.margin||42
    const {pw,ph}=pages[0]
    const ctx=document.createElement('canvas').getContext('2d')
    const files=[],rels=[]
    let body=''
    for(const [index,page] of pages.entries()) {
      const images=[]
      for(const pic of page.pictures) {
        const canvas=pic.bitmap||pictureCanvas(doc,pic.clip,2200,pic.tone)
        const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
        const id=rels.length+1,path='media/image'+id+'.png'
        files.push(['word/'+path,new Uint8Array(await png.arrayBuffer())])
        rels.push(['image',path])
        images.push([pic,id])
      }
      body+=pageBody(page,index,margin,ctx,images)
    }
    let footer=''
    if(pages.length>1) {
      rels.push(['footer','footer.xml'])
      footer='<w:footerReference w:type="default" r:id="rId'+rels.length+'"/>'
      files.push(['word/footer.xml',declaration('w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
        '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"/><w:r><w:t> / </w:t></w:r><w:fldSimple w:instr="NUMPAGES"/></w:p>')])
    }
    // Allow 5 pt of bottom clearance for border and line-height rounding.
    const m=tw(margin)
    body+=`<w:sectPr>${footer}<w:pgSz w:w="${tw(pw)}" w:h="${tw(ph)}" w:orient="${pw>ph?'landscape':'portrait'}"/>
<w:pgMar w:top="${m}" w:right="${m}" w:bottom="${m-100}" w:left="${m}" w:header="0" w:footer="120" w:gutter="0"/></w:sectPr>`
    const ns='http://schemas.openxmlformats.org/drawingml/2006/'
    files.push(['word/document.xml',declaration(`w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
xmlns:r="${rel}" xmlns:wp="${ns}wordprocessingDrawing" xmlns:a="${ns}main" xmlns:pic="${ns}picture" xmlns:v="urn:schemas-microsoft-com:vml"`,
      '<w:body>'+body+'</w:body>')])
    files.push(['_rels/.rels',relationships([['officeDocument','word/document.xml']])])
    files.push(['word/_rels/document.xml.rels',relationships(rels)])
    files.push(['[Content_Types].xml',declaration('Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+
      '<Override PartName="/word/document.xml" ContentType="'+mime+'.main+xml"/>'+
      (footer?'<Override PartName="/word/footer.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>':''))])
    return pack(files)
  }
})()
