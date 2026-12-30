'use strict'
// Chinese emphasis marks sit below a glyph, including below the OCR box.
// Look for a compact isolated component centred on a printed character.
const examEmphasis=(()=>{
  const han=c=>/[一-龥]/.test(c)
  function detect(item,w,h,data) {
    const {text,positions:p}=item
    if(!p?.length || !han(text) || item.h<10) return
    const pitches=[]
    for(let j=1;j<p.length;j++) if(han(text[j]) && han(text[j-1])) pitches.push(p[j]-p[j-1])
    const em=Math.max(item.h*.49,Math.min(item.h*.92,mathMedian(pitches)||item.h*.68))
    const dark=(x,y)=>x>=0 && x<w && y>=0 && y<h && data[4*(y*w+x)]<132
    const seen=new Set(),marks=[]
    for(const [index,cx] of p.entries()) {
      if(!han(text[index])) continue
      const cy=item.y+(cx-item.x)*(item.slope||0)
      const lo=Math.ceil(cy+Math.max(em*.45,item.h*.28)),hi=cy+em*.94
      for(let y=lo;y<=hi;y++) for(let x=Math.round(cx-em*.32);x<=cx+em*.32;x++) {
        if(!dark(x,y) || seen.has(y*w+x)) continue
        const stack=[[x,y]]
        let l=x,r=x,t=y,b=y,n=0,peak=255
        while(stack.length) {
          const [u,v]=stack.pop(),k=v*w+u
          if(!dark(u,v) || seen.has(k)) continue
          seen.add(k)
          n++;peak=Math.min(peak,data[k*4])
          l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v)
          if(r-l>em*.3 || b-t>em*.3) break
          for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) stack.push([u+i,v+j])
        }
        const dx=r-l+1,dy=b-t+1,size=Math.max(dx,dy),mx=(l+r)/2,my=(t+b)/2
        if(peak>77 || size>em*.28 || Math.min(dx,dy)<Math.max(2,em*.075,size*.54) ||
          n<dx*dy*.59 || my<lo-.5 || Math.abs(mx-cx)>em*.31) continue
        // Require an ink-free gap across the glyph, plus print above it.
        let blank=false,ink=0,blocked=false
        for(let v=Math.round(cy-em*.37);v<t;v++) {
          let row=0
          for(let u=Math.round(mx-em*.37);u<=mx+em*.37;u++) if(dark(u,v)) row++
          ink+=row
          if(!row && v>cy+em*.14) blank=true
          else if(row && blank) blank=false
        }
        for(let v=t;v<=b+em*.12;v++) for(let u=Math.round(mx-em*.34);u<=mx+em*.34;u++) {
          if((v>b || u<l || u>r) && dark(u,v)) blocked=true
        }
        if(!blank || blocked || ink<em*.42 || marks.some(m=>m.index===index)) continue
        marks.push({index,x:mx,y:my,size})
      }
    }
    if(marks.length) item.emphasis=marks
    if(item.phonetic?.check) {
      // Rare characters may be absent from the decoded text. Include the
      // dot band under the original prefix even without a character index.
      const extra=Math.max(0,em*.77-item.h/2,...marks.map(m=>m.y+m.size/2+1-item.y-item.h/2))
      item.phonetic.h+=extra
      item.phonetic.y+=extra/2
    }
  }
  function draw(block,width,paint) {
    const {item,text,offset=0,size}=block
    if(!item.emphasis?.length || item.text.slice(offset,offset+text.length)!==text) return
    for(const {index} of item.emphasis) {
      const j=index-offset
      if(j<0 || j>=text.length || !han(text[j])) continue
      const center=(width(text.slice(0,j))+width(text.slice(0,j+1)))/2
      paint(center,block.y+size*.63,size*.082)
    }
  }
  return {detect,draw}
})()
