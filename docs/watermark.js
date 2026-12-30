// Detect lines of contrasting, similarly sized glyphs near the image margins.
// Analyze a bounded copy, then repair only stroke pixels on the editing canvas.
function detectMarks(canvas){
 const scale=Math.min(1,1100/Math.max(canvas.width,canvas.height))
 const w=Math.round(canvas.width*scale),h=Math.round(canvas.height*scale)
 if(Math.min(w,h)<32)return []
 const a=makeCanvas(w,h).getContext('2d')
 a.drawImage(canvas,0,0,w,h)
 const rgb=a.getImageData(0,0,w,h).data
 const light=new Uint8Array(w*h),mask=new Int8Array(w*h)
 for(let i=0;i<light.length;i++)light[i]=(rgb[i*4]*3+rgb[i*4+1]*6+rgb[i*4+2])/10
 const step=Math.max(3,Math.round(Math.max(w,h)/135))
 for(let y=1;y<h-1;y++){
  for(let x=1;x<w-1;x++){
   if(y>h*.28&&y<h*.72&&x>w*.16&&x<w*.84)continue
   const i=y*w+x
   if(rgb[4*i+3]<150)continue
   let best=0
   for(const d of [Math.ceil(step/2),step,step*2]){
    for(const offset of [x>=d&&x+d<w?d:0,y>=d&&y+d<h?d*w:0]){
     if(!offset)continue
     const l=light[i-offset],r=light[i+offset]
     if(Math.abs(l-r)>32)continue
     const delta=light[i]-(l+r)/2
     if(Math.abs(delta)>Math.abs(best))best=delta
    }
   }
   if(Math.abs(best)>21)mask[i]=Math.sign(best)
  }
 }
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h),parts=[]
 for(let start=0;start<mask.length;start++){
  if(seen[start]||!mask[start])continue
  let l=w,r=0,t=h,b=0,n=1
  seen[start]=1;queue[0]=start
  for(let j=0;j<n;j++){
   const i=queue[j],x=i%w,y=Math.floor(i/w)
   l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
   for(const k of [i-1,i+1,i-w,i+w,i-w-1,i-w+1,i+w-1,i+w+1]){
    if(!seen[k]&&mask[k]===mask[start]){seen[k]=1;queue[n++]=k}
   }
  }
  const height=b-t+1,width=r-l+1
  if(n<7||height<Math.max(5,h*.009)||height>h*.17||width>height*6||n>width*height*.96)continue
  parts.push({l,r,t,b,height,sign:mask[start],n})
 }
 const lines=[]
 for(const part of parts.sort((a,b)=>a.l-b.l)){
  const line=lines.find(g=>g.sign===part.sign&&part.l-g.r<Math.max(part.height,g.height)*1.4&&
   Math.abs(g.b-part.b)<=Math.max(2,g.height*.26)&&Math.abs(g.height-part.height)<g.height*.52)
  if(!line){lines.push({...part,count:1});continue}
  line.count++
  line.r=Math.max(line.r,part.r);line.t=Math.min(line.t,part.t)
  line.n+=part.n
 }
 const results=[]
 for(const g of lines.sort((a,b)=>b.count-a.count)){
  const width=g.r-g.l+1,height=g.b-g.t+1,density=g.n/(width*height)
  if(g.count<3||width<height*1.9||density<.085||density>.73)continue
  if(g.t>h*.2&&g.b<h*.8&&g.l>w*.08&&g.r<w*.92)continue
  const pad=Math.max(2,Math.ceil(height*.14))
  const x=Math.max(0,g.l-pad),y=Math.max(0,g.t-pad)
  const endX=Math.min(w,g.r+pad+1),endY=Math.min(h,g.b+pad+1)
  // Reject busy patches with no consistent local background.
  let texture=0,samples=0
  const foreground=[],background=[]
  for(let j=y;j<endY;j++)for(let i=x+1;i<endX;i++){
   const k=j*w+i
   if(mask[k]===g.sign){foreground.push(light[k]);continue}
   if(mask[k-1]===g.sign)continue
   background.push(light[k])
   samples++;texture+=Math.abs(light[k]-light[k-1])
  }
  if(!samples||!foreground.length||texture/samples>11)continue
  foreground.sort((a,b)=>a-b)
  background.sort((a,b)=>a-b)
  const quantile=(values,f)=>values[Math.floor(values.length*f)]
  const separation=(quantile(foreground,.5)-quantile(background,.5))*g.sign
  const spread=quantile(background,.8)-quantile(background,.2)
  if(separation<25||spread>Math.min(52,separation*.6))continue
  const rect={x:Math.floor(x/scale),y:Math.floor(y/scale),w:Math.min(canvas.width,Math.round(endX/scale))-Math.floor(x/scale),h:Math.min(canvas.height,Math.round(endY/scale))-Math.floor(y/scale)}
  if(results.some(r=>r.x<rect.x+rect.w&&rect.x<r.x+r.w&&r.y<rect.y+rect.h&&rect.y<r.y+r.h))continue
  const region=new Uint8Array(rect.w*rect.h)
  for(let j=0;j<rect.h;j++)for(let i=0;i<rect.w;i++){
   const sx=Math.floor((rect.x+i)*scale),sy=Math.floor((rect.y+j)*scale)
   if(mask[sy*w+sx]===g.sign)region[j*rect.w+i]=1
  }
  results.push({...rect,region,grow:Math.ceil(1.2/scale)})
  if(results.length===6)break
 }
 return results
}

function repairStrokes(ctx,{x,y,w,h,region,grow}){
 const patch=ctx.getImageData(x,y,w,h),pixels=patch.data
 let mask=region.slice()
 for(let n=0;n<grow;n++){
  const expanded=mask.slice()
  for(let i=0;i<mask.length;i++){
   if(!mask[i])continue
   if(i%w)expanded[i-1]=1
   if(i%w<w-1)expanded[i+1]=1
   if(i>=w)expanded[i-w]=1
   if(i+w<mask.length)expanded[i+w]=1
  }
  mask=expanded
 }
 // Advance one contour at a time, averaging the known neighboring colors.
 let remaining=[]
 for(let i=0;i<mask.length;i++)if(mask[i])remaining.push(i)
 while(remaining.length){
  const next=[],filled=[]
  for(const i of remaining){
   const neighbors=[i-w,i+w]
   if(i%w)neighbors.push(i-1)
   if(i%w<w-1)neighbors.push(i+1)
   const known=neighbors.filter(k=>mask[k]===0)
   if(!known.length){next.push(i);continue}
   for(let c=0;c<4;c++)pixels[4*i+c]=known.reduce((s,k)=>s+pixels[k*4+c],0)/known.length
   filled.push(i)
  }
  if(!filled.length)break
  for(const i of filled)mask[i]=0
  remaining=next
 }
 ctx.putImageData(patch,x,y)
}
