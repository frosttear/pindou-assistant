'use strict'
// Look outside the OCR text box, where a tick often detaches the marker.
// The CNN reads a marker or rejects the patch as background / ordinary text.
const examNumbers=(()=>{
  const han='一二三四五六七八九十'
  const formats={
    cn:['一、',99],cnCircle:['㊀',10],cnParen:['（一）',99],number:['1.',9999],comma:['1、',9999],
    paren:['（1）',9999],circle:['①',20],letter:['A.',26],letterParen:['（A）',26],
    letterCircle:['Ⓐ',26],lower:['a.',26],lowerCircle:['ⓐ',26]
  }
  function chinese(n) {
    if(n<=10) return han[n-1]
    return (n<20?'':han[Math.floor(n/10)-1])+'十'+(han[n%10-1]||'')
  }
  function format(style,n) {
    if(!formats[style] || !Number.isInteger(n) || n<1 || n>formats[style][1]) return ''
    if(style==='cn') return chinese(n)+'、'
    if(style==='cnParen') return '（'+chinese(n)+'）'
    if(style==='cnCircle') return String.fromCharCode(0x327f+n)
    if(style==='circle') return String.fromCharCode(0x245f+n)
    if(style==='letterCircle') return String.fromCharCode(0x24b5+n)
    if(style==='lowerCircle') return String.fromCharCode(0x24cf+n)
    if(style==='lower') return String.fromCharCode(96+n)+'.'
    if(style==='letter' || style==='letterParen') return formats[style][0].replace('A',String.fromCharCode(64+n))
    return formats[style][0].replace('1',n)
  }
  function marker(text) {
    const m=text.match(/^\s*(?:([①-⑳Ⓐ-ⓩ㊀-㊉])|[（(]\s*([一二三四五六七八九十]{1,3}|\d{1,4}|[a-zA-ZＡ-Ｚａ-ｚ])\s*[）)]|(\d{1,4}|[一二三四五六七八九十]{1,3}|[a-zA-ZＡ-Ｚａ-ｚ])([.．](?!\d)|[、）)])|第(\d{1,4})题)\s*/u)
    if(!m) return
    const raw=m[0].trim(),value=(m[1]||m[2]||m[3]||m[5]).normalize('NFKC')
    const paren=m[2] || /[）)]/.test(m[4])
    let n,style
    if(/^\d+$/.test(value)) {
      n=Number(value)
      style=m[1]?'circle':paren?'paren':m[4]==='、'?'comma':'number'
    } else if(/^[A-Za-z]$/.test(value)) {
      n=value.toUpperCase().charCodeAt(0)-64
      style=m[1]?(/[a-z]/.test(value)?'lowerCircle':'letterCircle'):paren?'letterParen':/[a-z]/.test(value)?'lower':'letter'
    } else {
      const parts=value.split('十')
      n=parts.length===1?han.indexOf(value)+1:10*(parts[0]?han.indexOf(parts[0])+1:1)+(parts[1]?han.indexOf(parts[1])+1:0)
      if(!n || chinese(n)!==value) return
      style=m[1]?'cnCircle':paren?'cnParen':'cn'
    }
    return {style,n,raw,offset:m[0].length}
  }
  function distribution(scores,start,length) {
    const v=scores.slice(start,start+length),best=Math.max(...v)
    let sum=0
    for(let j=0;j<v.length;j++) sum+=v[j]=Math.exp(v[j]-best)
    return v.map(x=>x/sum)
  }
  function candidates(doc,ctx) {
    const {w,h}=doc,rows=[]
    const ink=ctx.getImageData(0,0,w,h).data
    const at=(x,y)=>x<0||x>=w||y<0||y>=h?0:255-ink[4*(y*w+x)]
    for(const [index,row] of doc.rows.entries()) {
      if(!row.keep || !['大题','题干'].includes(row.type) || row.columns || row.pair || row.grid) continue
      const first=row.items[0],text=first.text.trim(),left=first.x-first.w/2
      if(left>w*.29 || !/[一-龥]{2}|[a-zA-Z]{3}/.test(row.items.map(i=>i.text).join(''))) continue
      const em=Math.max(12,Math.min(w*.05,first.w/text.length))
      const y=first.y-first.w/2*(first.slope||0)
      const anchor=marker(text)
      const entry={index,row,first,left,y,em,anchor,scores:[]}
      rows.push(entry)
      if(anchor || /^[（(①-⑳【]|^\d+[.．]\d/.test(text)) continue
      const bare=text.match(/^(?:\d{1,2}|[一二三四五六七八九十A-H])(?=[一-龥])/)
      const step=Math.max(2,Math.round(em*.14))
      const boxes=[]
      for(let x=Math.round(Math.max(5,left-em*3));x<=left+(bare ? .55*bare[0].length : -.26)*em;x+=step) {
        for(let cy=Math.round(y-em*.55);cy<=y+em*.55;cy+=step) {
          let mass=0
          for(let j=-step;j<=step;j++) for(let i=-step;i<=step;i++) mass+=at(x+i,cy+j)
          if(mass<(2*step+1)**2*20) continue
          for(const scale of [1,1.35,1.75]) boxes.push({x,y:cy,size:em*scale})
        }
      }
      entry.boxes=boxes
    }
    return rows
  }
  async function scan(rows,ctx,infer) {
    const crop=document.createElement('canvas')
    crop.width=42;crop.height=28*96
    const pen=crop.getContext('2d',{willReadFrequently:true})
    const boxes=rows.flatMap(entry=>(entry.boxes||[]).map(box=>({entry,...box})))
    for(let start=0;start<boxes.length;start+=96) {
      const chunk=boxes.slice(start,start+96)
      pen.fillStyle='white';pen.fillRect(0,0,42,28*chunk.length)
      chunk.forEach(({x,y,size},i)=>pen.drawImage(ctx.canvas,x-size*26/28,y-size/2,size*1.5,size,0,i*28,42,28))
      const pixels=pen.getImageData(0,0,42,28*chunk.length).data
      const data=new Float32Array(42*28*chunk.length)
      for(let j=0;j<data.length;j++) data[j]=1-pixels[4*j]/255
      const scores=await infer(data,[chunk.length,1,28,42])
      chunk.forEach(({entry,x,y,size},i)=>{
        const chars=distribution(scores,i*43,29)
        const tens=distribution(scores,i*43+29,11)
        const styles=distribution(scores,i*43+40,3)
        const kind=styles.indexOf(Math.max(...styles))
        for(let digit=0;digit<28;digit++) {
          if(chars[digit]<.15) continue
          const style=digit>=20?['letter','letterCircle','letterParen'][kind]:
            digit>=10?['cn','cnCircle','cnParen'][kind]:['number','circle','paren'][kind]
          const upper=digit<10?tens.indexOf(Math.max(...tens)):10
          const prob=chars[digit]*(digit<10?tens[upper]:1)
          const n=digit>=20?digit-19:digit>=10?digit-9:upper===10?digit:10*upper+digit
          if(prob>.15 && n && n<=formats[style][1]) entry.scores.push({style,n,prob,x,y})
        }
      })
    }
  }
  function hypotheses(entry) {
    const {anchor,scores,left,em,first}=entry
    if(anchor) return [{...anchor,x:left+em*.3,weight:12,known:true}]
    const groups=new Map()
    for(const hit of scores) {
      const {n,style,x,prob}=hit
      const key=style+n
      if(!groups.has(key)) groups.set(key,{n,style,weight:0,peak:0,x:0})
      const g=groups.get(key)
      g.weight+=prob*prob
      if(prob>g.peak) {g.peak=prob;g.x=x}
    }
    const choices=[]
    for(const g of groups.values()) {
      // A check can hide the tens digit. Admit a weaker reading only
      // between two stronger consecutive labels, never at a list edge.
      g.weak=g.weight<1.6 || g.peak<.72
      if(g.weak && (g.weight<.5 || g.peak<.5)) continue
      const {style,n,x}=g
      if(x>left-em*.22) {
        // Do not turn quantities such as "5天" or "一个" into headings.
        const body=first.text.trim()
        const bare=style.startsWith('cn')?chinese(n):style.startsWith('letter')?String.fromCharCode(64+n):String(n)
        if(!body.startsWith(bare) || /^[\d一二三四五六七八九十]+(?:[年月日周天时分秒个只名条本支件米元角辆棵张次人岁层倍千克吨升箱组种台页]|[.．]\d)/.test(body)) continue
        g.bare=bare
        g.offset=first.text.indexOf(bare)+bare.length
      }
      choices.push(g)
    }
    choices.sort((a,b)=>b.weight-a.weight)
    return choices.filter(g=>!g.weak).slice(0,3).concat(choices.filter(g=>g.weak))
  }
  // Score contiguous sequences independently for each marker family.
  // Even a perfect sequence cannot add a number without pixel evidence.
  function family(style) {
    return style==='comma'?'number':style
  }
  function decode(rows,doc) {
    const nodes=[]
    for(const entry of rows) {
      const options=hypotheses(entry)
      for(const option of options) {
        const node={...option,entry}
        const points=Math.min(node.weight,10)
        node.path=[node];node.score=points
        for(const prev of nodes) {
          const dy=entry.y-prev.entry.y
          if(prev.weak && (node.weak || prev.path.length===1)) continue
          if(prev.n+1!==node.n || family(prev.style)!==family(node.style) || dy<=0 ||
            dy>doc.h*.4 || Math.abs(prev.x-node.x)>Math.max(entry.em,prev.entry.em)*1.5+dy*.08) continue
          if(prev.score+points>node.score) {
            node.path=[...prev.path,node]
            node.score=prev.score+points
          }
        }
        nodes.push(node)
      }
    }
    const used=new Set()
    for(const {path} of nodes.sort((a,b)=>b.score-a.score)) {
      if(path.length<2 || path.at(-1).weak || path.some(p=>used.has(p.entry))) continue
      if(path.length===2 && !path.some(p=>p.known) && path.some(p=>p.weight<5)) continue
      const punctuation=path.find(p=>p.known && family(p.style)==='number')?.style
      for(const p of path) {
        used.add(p.entry)
        if(p.known) continue
        let {row,index}=p.entry
        // A multi-part diagram caption is not the question body.
        const next=doc.rows[index+1]
        if(!p.offset && row.items.length>1 && row.items.every(i=>i.text.length<=5) &&
           next?.type==='题干' && next.keep && next.items[0].text.length>8 &&
           !marker(next.items[0].text) && !next.grid && !next.columns) row=next
        row.detectedMarker={style:punctuation||p.style,n:p.n,bare:p.bare,offset:p.offset||0}
      }
    }
  }
  async function refine(doc,ctx,infer) {
    const rows=candidates(doc,ctx)
    if(rows.length<2 || !rows.some(r=>r.boxes?.length)) return
    await scan(rows,ctx,infer)
    decode(rows,doc)
  }
  function resolved(row) {
    const text=row.items.map(i=>i.text).join('')
    const prefix=marker(text)
    const detected=row.detectedMarker
    const offset=prefix?.offset??(detected?.bare && text.trimStart().startsWith(detected.bare)?text.indexOf(detected.bare)+detected.bare.length:0)
    if(row.manualMarker) return {...row.manualMarker,offset}
    if(prefix) return prefix
    return detected && {...detected,offset}
  }
  const levels=['main','sub','third','fourth']
  function level(style,paragraph) {
    if(levels.includes(paragraph)) return levels.indexOf(paragraph)
    return ['paren','cnParen'].includes(style)?1:style==='circle'?2:0
  }
  return {refine,marker,formats,format,resolved,level,levels}
})()
