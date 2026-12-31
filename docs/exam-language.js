'use strict'
// OCR's alphabet lacks several tone marks. Keep a small source reference
// for pronunciation clues, alongside an editable transcription.
const examLanguage=(()=>{
  const left=i=>i.x-i.w/2
  const right=i=>i.x+i.w/2
  const letter=/[a-zA-Züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/
  const latin=/[a-zA-Züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+(?:[ \u3000]+[a-zA-Züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+)*/g
  const han=/[一-龥]/
  const chapter=/^\s*[一二三四五六七八九十]+[、.．]/
  function clue(item,text,l,r,y=item.y,h=item.h) {
    const x=(l+r)/2,w=r-l
    return {text,x,y,w,h,conf:item.conf,phonetic:{text,x,y,w,h,printInk:true}}
  }
  function splitWord(item) {
    // Use the recognizer's character locations to put back missing spaces.
    // Compare with the local letter pitch, not a fixed number of pixels.
    const {text,positions:p}=item
    if(!p || p.length!==text.length || /\s/.test(text) || text.length<4) return text
    const pitch=mathMedian(p.slice(1).map((x,j)=>x-p[j]))
    const gaps=p.slice(1).map((x,j)=>x-p[j])
    const widest=Math.max(...gaps.slice(1,-1))
    const split=gaps.indexOf(widest)+1
    if(widest<Math.max(pitch*1.34,item.h*.36) || split<2) return text
    return text.slice(0,split)+' '+text.slice(split)
  }
  const choiceHead=i=>han.test(i.text) && /[（(]/.test(i.text)
  // A small low box (often a pen stroke) can start another OCR row.
  // Compare the actual box centres, since the row y is its topmost centre.
  function joinChoiceBands(rows,j) {
    while(j+1<rows.length) {
      const row=rows[j],next=rows[j+1]
      if(row.type || next.type || chapter.test(row.text) || chapter.test(next.text)) break
      const all=[...row.items,...next.items]
      const heads=all.filter(choiceHead)
      if(heads.length<2 || !all.some(i=>letter.test(i.text))) break
      const height=mathMedian(heads.map(i=>i.h))
      const centers=all.map(i=>i.y)
      if(Math.max(...centers)-Math.min(...centers)>height*.72) break
      if(Math.max(...heads.map(left))-Math.min(...heads.map(left))<height*2) break
      row.items=all.sort((a,b)=>left(a)-left(b))
      row.bounds=[...row.bounds,...next.bounds]
      row.left=Math.min(...all.map(left))
      row.width=Math.max(...all.map(right))-row.left
      row.y=mathMedian(heads.map(i=>i.y))
      row.text=all.map(i=>i.text).join('')
      row.conf=Math.max(row.conf,next.conf)
      rows.splice(j+1,1)
    }
  }
  function choiceCells(items) {
    // Prefer the more precise word box over a second, overlapping reading.
    // A long detection can span several words. Each crop stops at the next
    // prompt and its OCR text must end there too.
    const heads=[]
    for(const i of items.filter(choiceHead).sort((a,b)=>left(a)-left(b))) {
      const prev=heads.at(-1)
      if(prev && left(i)-left(prev)<Math.min(i.h,prev.h)*.75) {
        if(i.conf>prev.conf) heads[heads.length-1]=i
      } else heads.push(i)
    }
    return heads
  }
  function detect(rows,w,h,dark) {
    let mode='',start=0
    const hint=/拼音|读音|多音字|注音|音节|字音/
    const marked=/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/
    const language=rows.some(r=>hint.test(r.text) || r.items.filter(i=>marked.test(i.text)).length>=2)
    if(!language) return
    function valley(x,y,height,radius) {
      let best=x,score=Infinity
      for(let k=Math.round(x-radius);k<=x+radius;k++) {
        let n=Math.abs(k-x)/height
        for(let v=Math.round(y-height*.38);v<y+height*.38;v++) if(dark(k,v)) n++
        if(n<score) {best=k;score=n}
      }
      return best
    }
    for(const [index,row] of rows.entries()) {
      if(mode==='choose' && row.y-start<=h*.44) joinChoiceBands(rows,index)
      const {items,text}=row
      if(row.type && row.type!=='大题') continue
      if(chapter.test(text)) {mode='';row.type='大题'}
      if(hint.test(text) && (chapter.test(text) || /看拼音|读拼音|选择正确的读音/.test(text))) {
        mode=/拼音|注音/.test(text)?'write':'choose'
        row.type='大题'
        start=row.y
        continue
      }
      if(!index && row.width>w*.48 && items[0].h>h*.022 && han.test(text)) row.type='标题'
      if(!mode && items.filter(i=>marked.test(i.text)).length>=2) {
        mode=han.test(text)?'choose':'write'
        start=row.y
      }
      if(row.type || !mode || row.y-start>h*.44) continue
      if(mode==='write' && items.length>=2 && items.every(i=>letter.test(i.text) && !han.test(i.text))) {
        const next=rows[index+1],height=mathMedian(items.map(i=>i.h))
        const answers=next && !next.type && next.y>row.y+height*.65 && next.y<row.y+height*2.2 &&
          next.items.every(i=>i.w<w/items.length*1.15 && !letter.test(i.text) &&
            items.some(p=>Math.abs(i.x-p.x)<w/items.length*.38))
        if(!answers && !/写词|写汉字|写字/.test(rows[index-1]?.text||'')) continue
        row.type='拼音填空'
        row.answerLine='parentheses'
        row.columns=items.length
        row.items=items.map((i,col)=>({...clue(i,splitWord(i),left(i),right(i),i.y,Math.min(height,i.h)),col}))
        if(answers) {
          next.type='答题区'
          // A partially erased answer can split one baseline into multiple
          // OCR rows. Accept only fragments in unoccupied clue columns.
          const column=i=>items.findIndex(p=>Math.abs(i.x-p.x)<w/items.length*.38)
          const used=new Set(next.items.map(column))
          for(let j=index+2;j<rows.length;j++) {
            const part=rows[j]
            if(part.type || Math.abs(part.y-next.y)>height*.55 ||
               !part.items.every(i=>i.w<w/items.length*1.15 && (!letter.test(i.text) || (i.h<height*.5 && i.w<height*.6)) &&
                 column(i)>=0 && !used.has(column(i)))) break
            part.type='答题区'
            for(const i of part.items) used.add(column(i))
          }
          const pitch=mathMedian(items.slice(1).map((i,j)=>i.x-items[j].x))
          const delta=mathMedian(next.items.map(i=>i.y))-mathMedian(items.map(i=>i.y))
          next.answerCells=items.map(i=>({x:i.x,y:i.y+delta,w:pitch*.79,h:Math.min(height*1.46,delta*1.12)}))
        }
        continue
      }
      // Multiple pronunciation choices on one baseline. Detection often
      // stops at a check mark, so recover the remainder up to the gutter.
      const heads=choiceCells(items)
      if(mode==='choose' && heads.length>=2 && left(heads[0])-row.left<heads[0].h*.75) {
        const pitch=mathMedian(heads.slice(1).map((i,j)=>left(i)-left(heads[j])))
        row.items=heads.map((i,col)=>{
          const l=left(i),limit=Math.min(w-1,heads[col+1]?left(heads[col+1])-i.h*.38:l+pitch)
          const parts=items.filter(p=>!choiceHead(p) && p.x>=l && p.x<limit &&
            right(p)>right(i)+i.h*.12 && left(p)>right(i)-i.h*.55)
          let prompt=i.text
          if(right(i)>limit && i.positions?.length===i.text.length) {
            const cut=i.positions.findIndex(x=>x>=limit)
            if(cut>0) prompt=prompt.slice(0,cut)
          }
          let r=right(i),empty=0
          for(let x=Math.floor(r);x<limit;x++) {
            let ink=false
            for(let v=Math.round(i.y-i.h*.34);v<=i.y+i.h*.32;v++) if(dark(x,v)) {ink=true;break}
            if(ink) {r=x+3;empty=0}
            else if(++empty>i.h*1.08) break
          }
          const word=clue(i,[prompt,...parts.map(p=>p.text)].join(' '),l,Math.min(limit,Math.max(r,...parts.map(right))))
          word.phonetic.check=true
          word.positions=i.positions
          word.phonetic.open=i.positions?.[i.text.search(/[（(]/)]
          return {...word,col}
        })
        row.columns=heads.length
        row.type='拼音选择'
        continue
      }
      // Split mixed Chinese / pinyin lines at nearby white columns. Keep
      // punctuation in the editable text and clear only the answer after a
      // pronunciation prompt in a writing exercise.
      const result=[]
      for(const i of items) {
        const {positions:p,text:s}=i
        if(!p || p.length!==s.length || !han.test(s)) {result.push(i);continue}
        let cursor=0
        const at=j=>j<=0?left(i):j>=p.length?right(i):(p[j-1]+p[j])/2
        function part(end) {
          if(end<=cursor) return
          const x=(at(cursor)+at(end))/2
          result.push({text:s.slice(cursor,end),positions:p.slice(cursor,end),x,w:at(end)-at(cursor),h:i.h,
            y:i.y+(x-i.x)*(i.slope||0),slope:i.slope,conf:i.conf})
        }
        for(const match of s.matchAll(latin)) {
          const j=match.index,k=j+match[0].length
          if(j<cursor || (!/[（(]/.test(s[j-1]||'') && !/[）)]/.test(s[k]||'') && mode!=='write')) continue
          if(mode==='write' && (match[0].length<2 || !/[（(）)]/.test(s[k]||''))) continue
          const y=i.y+(at(j)-i.x)*(i.slope||0)
          const l=valley(at(j),y,i.h,i.h*.14)
          const r=valley(Math.min(at(k),p[k-1]+i.h*.31),y,i.h,i.h*.14)
          if(r-l<i.h*.28) continue
          part(j)
          const word=clue(i,splitWord({text:match[0],positions:p.slice(j,k),h:i.h}),l,r,y,i.h*.87)
          word.phonetic.check=mode==='choose'
          result.push(word)
          cursor=k
          if(mode==='write') {
            const close=s.slice(k).search(/[）)]/)
            const tail=s.slice(k+1)
            if(close>=0 && close<=6 || close<0 && tail.length<=4) {
              cursor=close<0?s.length:k+close+1
              result.push({text:'（　　）',x:(at(k)+at(cursor))/2,w:at(cursor)-at(k),y:i.y,h:i.h,conf:1})
            }
          }
        }
        if(cursor) part(s.length)
        else result.push(i)
      }
      if(result.some(i=>i.phonetic)) {
        row.type='题干'
        for(const [j,i] of result.entries()) if(result[j-1]?.text==='（　　）') i.text=i.text.replace(/^[）)]/,'')
        row.items=result.filter(i=>i.text)
      }
    }
  }
  function useClip(item) {
    return item.phonetic && !item.asText && item.text===item.phonetic.text
  }
  return {detect,useClip}
})()

// Check marks have two straight arms meeting below the printed baseline.
// Search outside the crop too, then lift only narrow, isolated pen strokes.
function clearPronunciationTick(canvas,source,x,y,w,h) {
  const ctx=canvas.getContext('2d')
  const large=document.createElement('canvas')
  const W=large.width=canvas.width,H=canvas.height
  large.height=H*2
  const c=large.getContext('2d')
  c.drawImage(source,x,y-h*.4,w,h*2,0,0,W,H*2)
  const data=c.getImageData(0,0,W,H*2).data
  const tone=(u,v)=>data[(v*W+u)*4+1]
  function arm(x,y,d,n) {
    let best=0,dx=0
    for(let i=3;i<23;i++) {
      const slope=d*i/20
      let score=0,miss=0
      for(let j=0;j<n;j++) {
        const u=Math.round(x+slope*j),v=y-j
        if(u<1 || u>=W-1 || v<0) break
        const value=Math.min(tone(u,v),tone(u-1,v)+36,tone(u+1,v)+36)
        if(value>162 && ++miss>2) break
        score+=Math.max(0,170-value)
      }
      if(score>best) {best=score;dx=slope}
    }
    return {score:best/n,dx,n}
  }
  let best=0,mark
  for(let v=Math.floor(H*1.26);v<H*1.94;v++) for(let u=2;u<W-2;u++) {
    if(tone(u,v)>145) continue
    const a=arm(u,v,-1,Math.round(H*.54)),b=arm(u,v,1,Math.round(H*1.03))
    const score=a.score+b.score
    if(a.score>52 && b.score>56 && score>best && b.dx-a.dx>.57) {best=score;mark={u,v,a,b}}
  }
  if(!mark) return
  const {u,v,a,b}=mark
  const frame=ctx.getImageData(0,0,W,H),pixels=frame.data
  for(const ray of [a,b]) for(let j=0;j<ray.n+H*.18;j++) {
    const X=Math.round(u+ray.dx*j),Y=v-j-Math.round(H*.4)
    if(X<1 || X>=W-1 || Y<0 || Y>=H) continue
    if(X<2 || X>=W-2 || tone(X-2,v-j)<145 || tone(X+2,v-j)<145) continue
    if(tone(X,v-j)>165) continue
    for(let i=X-1;i<=X+1;i++) {
      if(i!==X && tone(i,v-j)<tone(X,v-j)-15) continue
      const k=(Y*W+i)*4
      pixels[k]=pixels[k+1]=pixels[k+2]=255
    }
  }
  ctx.putImageData(frame,0,0)
}
