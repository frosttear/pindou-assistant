// Compare each reduced grid with a bounded reference, emphasizing visible edges.
function recommendSize(image){
 const longest=Math.max(image.width,image.height)
 if(longest<=32)return longest
 const scale=Math.min(1,208/longest)
 const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale))
 const ref=makeCanvas(w,h).getContext('2d')
 ref.imageSmoothingQuality='high'
 ref.drawImage(image,0,0,w,h)
 const pixels=ref.getImageData(0,0,w,h).data
 function difference(a,i,b,j){
  const alpha=a[i+3]/255,beta=b[j+3]/255
  let d=(alpha-beta)**2*65025
  for(let k=0;k<3;k++)d+=(a[i+k]*alpha-b[j+k]*beta)**2/3
  return d
 }
 const weights=new Float32Array(w*h)
 let sum=0
 for(let p=0;p<w*h;p++){
  const i=p*4
  const edge=Math.max(p%w?difference(pixels,i,pixels,i-4):0,p>=w?difference(pixels,i,pixels,i-4*w):0)
  weights[p]=1+Math.min(3,Math.sqrt(edge)/40)
  sum+=weights[p]
 }
 let best=Infinity,choice=32
 for(const n of new Set([24,32,48,64,80,104,Math.min(104,longest)])){
  if(n>longest)continue
  const cols=Math.max(1,Math.round(image.width*n/longest)),rows=Math.max(1,Math.round(image.height*n/longest))
  const small=makeCanvas(cols,rows).getContext('2d')
  small.imageSmoothingQuality='high'
  small.drawImage(ref.canvas,0,0,cols,rows)
  const cells=small.getImageData(0,0,cols,rows).data
  let count=0,error=0
  for(let i=3;i<cells.length;i+=4){
   cells[i]=cells[i]>=128?255:0
   if(cells[i])count++
  }
  for(let y=0;y<h;y++){
   const offset=Math.floor((y+.5)*rows/h)*cols
   for(let x=0;x<w;x++){
    const j=offset+Math.floor((x+.5)*cols/w)
    error+=weights[y*w+x]*difference(pixels,(y*w+x)*4,cells,j*4)
   }
  }
  // A modest material cost favors smaller patterns when extra detail is negligible.
  const score=Math.sqrt(error/sum)+.075*Math.sqrt(count)+.025*n
  if(score<best){best=score;choice=n}
 }
 return choice
}
