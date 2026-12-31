'use strict'
// Local IS-Net segmentation, shared with the mini program. Keep only runs of
// erased pixels in history. All coordinates are relative to the oriented page.
const examHandwriting=(()=>{
  const file='handwriting-v1.onnx'
  function surface(w,h) {
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    return c.getContext('2d',{willReadFrequently:true})
  }
  function stops(length,side) {
    const count=Math.max(1,Math.ceil((length-40)/(side-40)))
    return Array.from({length:count},(_,i)=>count===1?0:Math.round((length-side)*i/(count-1)))
  }
  async function segment(input,run,progress,signal) {
    const side=384,n=side*side
    const scale=Math.min(1064/Math.max(input.width,input.height),728/Math.min(input.width,input.height))
    const w=Math.max(1,Math.round(input.width*scale)),h=Math.max(1,Math.round(input.height*scale))
    const ctx=surface(w,h)
    ctx.drawImage(input,0,0,w,h)
    const frame=ctx.getImageData(0,0,w,h),d=frame.data
    const {tile,columns,paper}=measurePaper(frame)
    const xs=stops(w,side),ys=stops(h,side)
    const mask=new Uint8Array(w*h),printed=new Uint8Array(w*h),dark=new Uint8Array(w*h)
    let count=0
    for(const [j,top] of ys.entries()) for(const [i,left] of xs.entries()) {
      if(signal.aborted) throw signal.reason||Error('已取消')
      progress('擦除手写 '+(++count)+' / '+xs.length*ys.length)
      const data=new Float32Array(3*n).fill(.5)
      for(let y=top;y<Math.min(top+side,h);y++) for(let x=left;x<Math.min(left+side,w);x++) {
        const k=4*(y*w+x),p=3*(Math.floor(y/tile)*columns+Math.floor(x/tile))
        if(paper[p+1]-d[k+1]>26 && Math.abs(d[k]-d[k+1])<36)dark[y*w+x]=1
        for(let ch=0;ch<3;ch++) data[ch*n+(y-top)*side+x-left]=Math.min(1,d[k+ch]/Math.max(100,paper[p+ch]))-.5
      }
      const {data:a,dims}=await run({data,dims:[1,3,side,side]})
      if(dims.join()!==[1,4,side,side].join() || a.length!==4*n)throw Error('擦除模型输出异常')
      // Discard tile margins at the midpoint of each overlap.
      const x0=i?Math.floor((xs[i-1]+side+left)/2):0,x1=i+1<xs.length?Math.floor((left+side+xs[i+1])/2):w
      const y0=j?Math.floor((ys[j-1]+side+top)/2):0,y1=j+1<ys.length?Math.floor((top+side+ys[j+1])/2):h
      for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
        const k=(y-top)*side+x-left,ink=a[k+2*n]
        if(Math.max(a[k+n],a[k+3*n])>ink)printed[y*w+x]=1
        // Preserve overlap with print. Compare odds without exp(large logits).
        if(ink>Math.max(a[k],a[k+n],a[k+3*n]) &&
          Math.exp(a[k]-ink)+Math.exp(a[k+n]-ink)+Math.exp(a[k+3*n]-ink)<2/3)mask[y*w+x]=1
      }
    }
    // Expand by one pixel for the antialiased edge. Avoid printed strokes
    // and preserve long straight rules even when they intersect a mark.
    const expanded=mask.slice()
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++) {
      const i=y*w+x
      if(!mask[i])continue
      for(let j=i-w;j<=i+w;j+=w)for(let k=j-1;k<=j+1;k++)if(!printed[k])expanded[k]=1
    }
    function rule(start,stride,length) {
      let run=0
      for(let j=0;j<length;j++) {
        const k=start+j*stride
        run=dark[k]?run+1:0
        if(run===22)for(let v=0;v<22;v++)expanded[k-v*stride]=0
        if(run>22)expanded[k]=0
      }
    }
    for(let i=0;i<h;i++)rule(i*w,1,w)
    for(let i=0;i<w;i++)rule(i,w,h)
    let runs=''
    for(let y=0;y<h;y++)for(let x=0;x<w;) {
      if(!expanded[y*w+x]){x++;continue}
      const l=x
      while(x<w && expanded[y*w+x])x++
      runs+=String.fromCharCode(y+64,l+64,x+64)
    }
    return {w,h,runs}
  }
  function flip(mask) {
    const {w,h,runs}=mask
    let out=''
    for(let i=runs.length-3;i>=0;i-=3)
      out+=String.fromCharCode(h+127-runs.charCodeAt(i),w+128-runs.charCodeAt(i+2),w+128-runs.charCodeAt(i+1))
    mask.runs=out
  }
  function paint(input,{w,h,runs}) {
    const ctx=surface(w,h)
    ctx.drawImage(input,0,0,w,h)
    const frame=ctx.getImageData(0,0,w,h),{tile,columns,paper}=measurePaper(frame)
    const d=frame.data
    d.fill(0)
    for(let i=0;i<runs.length;i+=3) {
      const y=runs.charCodeAt(i)-64,end=runs.charCodeAt(i+2)-64
      for(let x=runs.charCodeAt(i+1)-64;x<end;x++) {
        const k=4*(y*w+x),p=3*(Math.floor(y/tile)*columns+Math.floor(x/tile))
        d[k]=paper[p];d[k+1]=paper[p+1];d[k+2]=paper[p+2];d[k+3]=255
      }
    }
    ctx.putImageData(frame,0,0)
    const target=surface(input.width,input.height)
    target.drawImage(input,0,0)
    target.imageSmoothingEnabled=false
    target.drawImage(ctx.canvas,0,0,input.width,input.height)
    return target.canvas
  }
  function unpack({w,h,runs}) {
    const mask=new Uint8Array(w*h)
    for(let i=0;i<runs.length;i+=3) {
      const offset=(runs.charCodeAt(i)-64)*w-64
      mask.fill(1,offset+runs.charCodeAt(i+1),offset+runs.charCodeAt(i+2))
    }
    return mask
  }
  // Pencil notes may survive segmentation on the same baseline as a
  // completed prompt. Separate only a detached, much fainter suffix, never
  // a bare printed number, a blank, or the start of a neighbouring problem.
  function faintNote(prompt,item,canvas,w,h) {
    if(!/[一-龥]{3}.*[。？！]$/.test(prompt.text) ||
       item.x-item.w/2-prompt.x-prompt.w/2<1.25*prompt.h ||
       item.w>item.h*5 || !/^\d{1,4}(?:[a-zA-Z]{1,3}|[)）])$/.test(item.text))return false
    const pen=surface(1,1)
    function contrast(box) {
      const width=Math.max(1,Math.round(box.w)),height=Math.max(1,Math.round(box.h))
      pen.canvas.width=width;pen.canvas.height=height
      pen.drawImage(canvas,width/2-box.x,height/2-box.y,w,h)
      const d=pen.getImageData(0,0,width,height).data
      const gray=new Uint8Array(width*height)
      for(let i=0;i<gray.length;i++)gray[i]=d[i*4+1]
      gray.sort()
      return gray[Math.floor(gray.length*.7)]-gray[Math.floor(gray.length*.05)]
    }
    return contrast(item)<contrast(prompt)*.76
  }
  return {file,segment,flip,paint,unpack,faintNote}
})()
