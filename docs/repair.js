// Keep edits separate from the uploaded image until the user applies them.
let repairSource=demo, savedEdits=[], edits=[], anchor=null, erase=false
const editor=$('editor'), surface=$('repairCanvas'), box=$('selection')
const brush=surface.getContext('2d',{willReadFrequently:true})
function setRepairSource(image){
 if(editor.open)editor.close()
 repairSource=image
 savedEdits=[]
 $('photoTools').removeAttribute('data-edited')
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
let tool=2,square=false
function updateEditor(){
 $('undoRepair').disabled=!edits.length
 $('restoreRepair').disabled=!edits.length
 $('applyRepair').disabled=edits.length===savedEdits.length&&edits.every((op,i)=>op===savedEdits[i])
 $('repairTip').textContent=tool===1?'拖动选择要保留的区域，松手预览。可撤销后重选。':tool===0?'检查处理效果，误删时可撤销或切换到手动修复。':'拖动框选水印，松手预览。可多次框选，尽量避开主体。'
 $('repairArea').style.width='min(100%, '+(52*surface.width/surface.height)+'dvh)'
}
function perform(op){
 if(op.crop){
  const data=brush.getImageData(op.x,op.y,op.w,op.h)
  surface.width=op.w;surface.height=op.h
  brush.putImageData(data,0,0)
 }else if(op.marks)op.marks.forEach(mark=>repairStrokes(brush,mark))
 else fillPatch(op)
}
function commitEdit(op){
 edits.push(op)
 perform(op)
 updateEditor()
}
function replay(){
 const ratio=Math.min(1,4096/Math.max(repairSource.width,repairSource.height))
 surface.width=Math.max(1,Math.round(repairSource.width*ratio))
 surface.height=Math.max(1,Math.round(repairSource.height*ratio))
 brush.drawImage(repairSource,0,0,surface.width,surface.height)
 edits.forEach(perform)
 updateEditor()
}
function chooseTool(i){
 tool=i
 select('editTools',i)
 $('methods').hidden=i!==2
 $('cropOptions').hidden=i!==1
 $('repairTitle').textContent=['自动去水印','裁剪图片','手动修复'][i]
 surface.style.cursor=i===0?'default':'crosshair'
 updateEditor()
 if(i!==0)return
 const marks=detectMarks(surface)
 if(marks.length)commitEdit({marks})
 $('repairTip').textContent=marks.length?'已自动填补 '+marks.length+' 处疑似文字水印，请检查后应用，误删可撤销。':'未发现明显的边缘文字水印。可手动修复或裁剪。'
}
choices('editTools',chooseTool)
choices('cropOptions',i=>{
 square=i!==0
 if(i!==2)return
 select('cropOptions',1)
 const w=Math.min(surface.width,surface.height)
 if(surface.width===surface.height){$('repairTip').textContent='当前图片已是正方形，可拖动裁剪。';return}
 commitEdit({x:Math.floor((surface.width-w)/2),y:Math.floor((surface.height-w)/2),w,h:w,crop:true})
})
function cancelSelection(){anchor=null;box.hidden=true}
editor.onclose=()=>{if(!editor.open){cancelSelection();edits=[];surface.width=surface.height=1}}
for(const [i,id] of ['autoRepair','crop','repair'].entries()){
 $(id).onclick=()=>{
  if(repairSource!==demo)return openEditor(i)
  const picker=$('file').cloneNode()
  picker.removeAttribute('id')
  picker.onchange=async()=>{if(await upload(picker.files[0]))openEditor(i)}
  picker.click()
 }
}
function openEditor(i){
 edits=savedEdits.slice()
 replay()
 editor.showModal()
 chooseTool(i)
}
choices('methods',i=>{erase=i===1})
function point(e){
 const r=surface.getBoundingClientRect()
 return [Math.max(0,Math.min(surface.width,(e.clientX-r.left)*surface.width/r.width)),
         Math.max(0,Math.min(surface.height,(e.clientY-r.top)*surface.height/r.height))]
}
function bounds(e){
 const [u,v]=point(e),x=Math.floor(Math.min(anchor.x,u)),y=Math.floor(Math.min(anchor.y,v))
 if(tool===1&&square){
  const side=Math.min(Math.abs(u-anchor.x),Math.abs(v-anchor.y))
  return {x:Math.floor(u<anchor.x?anchor.x-side:anchor.x),y:Math.floor(v<anchor.y?anchor.y-side:anchor.y),w:Math.floor(side),h:Math.floor(side),crop:true}
 }
 return {x,y,crop:tool===1,w:Math.ceil(Math.max(anchor.x,u))-x,h:Math.ceil(Math.max(anchor.y,v))-y,clear:erase}
}
surface.onpointerdown=e=>{
 if(tool===0||anchor||e.button!==0)return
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
  $('repairTip').textContent=tool===1?'已选中整张图片，请缩小范围。':'请只框选水印，保留周围的图像。'
  return
 }
 commitEdit(rect)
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
 $('photoTools').toggleAttribute('data-edited',!!savedEdits.length)
 editor.close()
 if(smartEnabled())autoSize()
 else if(locked&&!squareBoard)fit(Math.max(W,H))
 changeSize()
}
