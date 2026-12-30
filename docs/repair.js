// Keep edits separate from the uploaded image until the user applies them.
let repairSource=demo, savedEdits=[], edits=[], anchor=null, erase=false
const editor=$('editor'), surface=$('repairCanvas'), box=$('selection')
const brush=surface.getContext('2d',{willReadFrequently:true})
function setRepairSource(image){
 if(editor.open)editor.close()
 repairSource=image
 savedEdits=[]
 $('repair').lastChild.textContent='去水印'
}
function fillPatch({x,y,w,h,clear}){
 if(clear){brush.clearRect(x,y,w,h);return}
 // Read one intact pixel along each available border. Interpolate in
 // premultiplied alpha, favoring the closer pair of opposite borders.
 const left=x?brush.getImageData(x-1,y,1,h).data:null
 const right=x+w<surface.width?brush.getImageData(x+w,y,1,h).data:null
 const top=y?brush.getImageData(x,y-1,w,1).data:null
 const bottom=y+h<surface.height?brush.getImageData(x,y+h,w,1).data:null
 const patch=brush.createImageData(w,h),out=patch.data
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k=(j*w+i)*4
  const l=left?1/(i+1):0,r=right?1/(w-i):0,t=top?1/(j+1):0,b=bottom?1/(h-j):0
  const al=l*(left?.[j*4+3]||0),ar=r*(right?.[j*4+3]||0)
  const at=t*(top?.[i*4+3]||0),ab=b*(bottom?.[i*4+3]||0)
  const alpha=al+ar+at+ab
  if(!alpha)continue
  out[k+3]=alpha/(l+r+t+b)
  for(let c=0;c<3;c++){
   out[k+c]=((left?.[j*4+c]||0)*al+(right?.[j*4+c]||0)*ar+
    (top?.[i*4+c]||0)*at+(bottom?.[i*4+c]||0)*ab)/alpha
  }
 }
 brush.putImageData(patch,x,y)
}
function updateEditor(){
 $('undoRepair').disabled=!edits.length
 $('restoreRepair').disabled=!edits.length
 $('applyRepair').disabled=JSON.stringify(edits)===JSON.stringify(savedEdits)
 $('repairTip').textContent=edits.length?'已处理 '+edits.length+' 处，可继续框选或撤销。':'拖动框选水印，松手预览。可多次框选，尽量避开主体。'
}
function replay(){
 brush.clearRect(0,0,surface.width,surface.height)
 brush.drawImage(repairSource,0,0,surface.width,surface.height)
 edits.forEach(fillPatch)
 updateEditor()
}
function cancelSelection(){anchor=null;box.hidden=true}
editor.onclose=()=>{cancelSelection();surface.width=surface.height=1}
$('repair').onclick=()=>{
 if(repairSource===demo){
  const picker=$('file').cloneNode()
  picker.removeAttribute('id')
  picker.onchange=async()=>{if(await upload(picker.files[0]))openEditor()}
  picker.click()
  return
 }
 openEditor()
}
function openEditor(){
 const ratio=Math.min(1,4096/Math.max(repairSource.width,repairSource.height))
 surface.width=Math.max(1,Math.round(repairSource.width*ratio))
 surface.height=Math.max(1,Math.round(repairSource.height*ratio))
 $('repairArea').style.width='min(100%, '+(52*surface.width/surface.height)+'dvh)'
 edits=savedEdits.slice()
 replay()
 editor.showModal()
}
choices('methods',i=>{erase=i===1})
function point(e){
 const r=surface.getBoundingClientRect()
 return [Math.max(0,Math.min(surface.width,(e.clientX-r.left)*surface.width/r.width)),
         Math.max(0,Math.min(surface.height,(e.clientY-r.top)*surface.height/r.height))]
}
function bounds(e){
 const [u,v]=point(e),x=Math.floor(Math.min(anchor.x,u)),y=Math.floor(Math.min(anchor.y,v))
 return {x,y,w:Math.ceil(Math.max(anchor.x,u))-x,h:Math.ceil(Math.max(anchor.y,v))-y,clear:erase}
}
surface.onpointerdown=e=>{
 if(anchor||e.button!==0)return
 const [x,y]=point(e)
 anchor={x,y,id:e.pointerId}
 surface.setPointerCapture(e.pointerId)
}
surface.onpointermove=e=>{
 if(anchor?.id!==e.pointerId)return
 const {x,y,w,h}=bounds(e)
 box.hidden=false
 Object.assign(box.style,{left:x/surface.width*100+'%',top:y/surface.height*100+'%',width:w/surface.width*100+'%',height:h/surface.height*100+'%'})
}
surface.onlostpointercapture=e=>{if(anchor?.id===e.pointerId)cancelSelection()}
surface.onpointerup=e=>{
 if(anchor?.id!==e.pointerId)return
 const rect=bounds(e)
 cancelSelection()
 if(!rect.w||!rect.h||rect.w*rect.h<2)return
 if(rect.w===surface.width&&rect.h===surface.height){
  $('repairTip').textContent='请只框选水印，保留周围的图像。'
  return
 }
 edits.push(rect)
 fillPatch(rect)
 updateEditor()
}
$('undoRepair').onclick=()=>{edits.pop();replay()}
$('restoreRepair').onclick=()=>{edits=[];replay()}
$('cancelRepair').onclick=()=>editor.close()
$('applyRepair').onclick=()=>{
 savedEdits=edits.slice()
 if(savedEdits.length){
  src=makeCanvas(surface.width,surface.height)
  src.getContext('2d').drawImage(surface,0,0)
 }else src=repairSource
 $('repair').lastChild.textContent=savedEdits.length?'去水印 · 已处理 '+savedEdits.length+' 处':'去水印'
 editor.close()
 if(smartEnabled())autoSize()
 changeSize()
}
