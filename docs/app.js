const $=id=>document.getElementById(id)
document.querySelectorAll('[data-i]').forEach(el=>el.insertAdjacentHTML('afterbegin',icons[el.dataset.i]))
const canvas=$('canvas'), ctx=canvas.getContext('2d')
function makeCanvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c
}
function example(){
 const colors={x:'#402537',r:'#ff405a',d:'#ce234c',p:'#ff8c9f',w:'#fff9ec',s:'#ffdbc9',g:'#8dd54a',l:'#428c50',y:'#ffe070'}
 const rows=[
 '................',
 '..............xx',
 '.........xxx.xgg',
 '........xgggxggg',
 '........xggggggg',
 '.......xxllggggg',
 '.....xxrrxxglglg',
 '....xrpprrrxxlxx',
 '...xrppprrrrrxrr',
 '...xrprrrryrrrrr',
 '..xrrrrrrryrrrry',
 '..xrrryrrrrrrrrr',
 '.xdrrryrxxrrrrrr',
 '.xdrrrrxwwxxxxxx',
 '.xdrrrxwwwwwwwww',
 '.xdrxxwppwwwwwww',
 '.xdxwwwppwwwwwww',
 '.xdxwwwwwwwwwwww',
 '.xdxwwwwxxwwwwww',
 '.xdxwwwwxwwwwwwx',
 '.xdxwwwwxxwwwwww',
 '..xxwpppwwwwwxwx',
 '..xswpppwwwwwwxw',
 '...xswwwwwwwwwww',
 '....xsswwwwwwwww',
 '.....xxsssssssss',
 '......rxxxxwwxxx',
 '.....xwwwwwxxrry',
 '.....xwwwwwxrdrr',
 '......xsssxxdddd',
 '.......xxxxxxxxx',
 '................']
 const c=makeCanvas(32,32),a=c.getContext('2d')
 rows.forEach((row,y)=>[...row].forEach((k,x)=>{
 if(colors[k]){a.fillStyle=colors[k];a.fillRect(x,y,1,1);a.fillRect(31-x,y,1,1)}
 }))
 return c
}
const demo=example()
let src=demo,W=32,H=32,locked=true,mm=5,mode=3,zoom=1,dx=0,dy=0,grid=[],palette=[],total=0
const clamp=(n,max=160)=>Math.max(1,Math.min(max,Math.round(n)||1))
function select(id,index){[...$(id).children].forEach((b,i)=>{b.classList.toggle('active',i===index);b.setAttribute('aria-pressed',i===index)})}
let squareBoard=false
function smartEnabled(){return $('smart').getAttribute('aria-pressed')==='true'}
function manualSize(){$('smart').setAttribute('aria-pressed','false')}
function applySize(n){
 setLock(true)
 if(n===104){
  squareBoard=true
  W=H=104
 }else fit(n)
}
function autoSize(){
 $('smart').setAttribute('aria-pressed','true')
 applySize(recommendSize(src))
}
$('smart').onclick=()=>{
 if(smartEnabled())manualSize()
 else{autoSize();changeSize()}
}
function fit(n){
 squareBoard=false
 const scale=n/Math.max(src.width,src.height)
 W=clamp(src.width*scale);H=clamp(src.height*scale)
}
function home(){dx=dy=0;zoom=1;draw()}
const presetSizes=[...$("presets").children].slice(0,-1).map(button=>Number(button.textContent))
function syncColors(){
 const automatic=$('autoColors').getAttribute('aria-pressed')==='true'
 if(automatic){
  const size=Math.sqrt(W*H)
  $('range').value=Math.max(2,Math.round(size<=48?size/2-4:20+(size-48)*1.25))
 }
}
function changeSize(){
 view=W===104&&H===104?-1:-2
 syncColors()
 $('w').value=W;$('h').value=H
 const i=presetSizes.indexOf(Math.max(W,H))
 select('presets',locked&&i>=0&&(presetSizes[i]!==104||squareBoard)?i:presetSizes.length)
 dx=dy=0;zoom=1;convert()
}
function setLock(value){
 locked=value;$('lock').innerHTML=icons[locked?'lock-keyhole':'lock-keyhole-open']
 $('lock').title=locked?'解除宽高比锁定':'锁定原图比例'
}
$('lock').onclick=()=>{manualSize();squareBoard=false;setLock(!locked);if(locked&&!squareBoard)fit(Math.max(W,H));changeSize()}
for(const id of ['w','h']){
 $(id).onchange=()=>{
 manualSize()
 squareBoard=false
 const n=clamp(+$(id).value),ratio=src.width/src.height
 if(id==='w'){W=n;if(locked){H=clamp(n/ratio);if(n/ratio>160)fit(160)}}
 else{H=n;if(locked){W=clamp(n*ratio);if(n*ratio>160)fit(160)}}
 changeSize()
 }
 $(id).onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
}
function choices(id,fn){[...$(id).children].forEach((b,i)=>b.onclick=()=>{select(id,i);fn(i)})}
choices('presets',i=>{
 manualSize()
 if(i===presetSizes.length){$('w').focus();$('w').select();return}
 applySize(presetSizes[i])
 changeSize()
})
const heatPresets=[0,45,100]
function updateHeat(value){
 $('heat').value=value
 $('heatValue').textContent=value+'%'
 select('tabs',value===0?1:value<70?2:3)
}
choices('tabs',i=>{
 const previous=mode
 mode=i===0?3:i<=3?0:i-3
 $('ironing').hidden=mode!==0
 if(!mode)updateHeat(heatPresets[i-1])
 if(mode===previous)draw()
 else home()
})
$('heat').oninput=()=>{
 updateHeat(+$('heat').value)
 draw()
}
choices('spec',i=>{mm=i?5:2.6;physical()})
function physical(){$('cm').textContent=+(W*mm/10).toFixed(2)+' × ' + +(H*mm/10).toFixed(2)+' cm'}
$('range').oninput=()=>{
 $('autoColors').setAttribute('aria-pressed','false')
 convert()
}
$('autoColors').onclick=()=>{
 const button=$('autoColors')
 button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'))
 syncColors()
 convert()
}
$('brand').onchange=convert
$('help').onclick=()=>document.querySelector('dialog').showModal()
$('close').onclick=()=>document.querySelector('dialog').close()
$('drop').onclick=()=>$('file').click()
$('file').onchange=e=>{upload(e.target.files[0]);e.target.value=''}
document.ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
document.ondragleave=()=>$('drop').classList.remove('over')
document.ondrop=e=>{e.preventDefault();document.ondragleave();upload(e.dataTransfer.files[0])}
let ticket=0
async function upload(file){
 if(!file)return
 if(!/^image\/(png|jpeg|webp)$/.test(file.type))return alert('请选择 JPG、PNG 或 WebP 图片')
 const id=++ticket,url=URL.createObjectURL(file),img=new Image()
 try{
 img.src=url;await img.decode()
 if(id!==ticket)return
 setRepairSource(img)
 src=img;$('badge').hidden=true;$('filename').textContent=file.name
 if(smartEnabled())autoSize()
 else if(locked&&!squareBoard)fit(Math.max(W,H))
 mode=3;$('ironing').hidden=true;select('tabs',0);changeSize()
 return true
 }catch{alert('图片读取失败，请尝试其他图片')}finally{URL.revokeObjectURL(url)}
}
$('reset').onclick=()=>{
 $('format').value='frame'
 $('clean').checked=true;$('strong').checked=false;autoSize();$('brand').value='mard';$('autoColors').setAttribute('aria-pressed','true');mm=5;select('spec',1);mode=3;$('ironing').hidden=true;select('tabs',0);changeSize()
}
// Weighted farthest-point seeds followed by RGB centroid refinement.
function quantize(points,max){
 const distance=(a,b)=>2*(a[0]-b[0])**2+3*(a[1]-b[1])**2+2*(a[2]-b[2])**2
 const centers=[]
 let next=points[0]
 while(next&&centers.length<max){
 const c=next.rgb;centers.push(c)
 let best=0;next=null
 for(const p of points){
 p.d=Math.min(p.d,distance(p.rgb,c))
 const score=p.d*Math.sqrt(p.n)
 if(score>best){next=p;best=score}
 }
 }
 for(let t=0;t<7;t++){
 const sums=centers.map(()=>[0,0,0,0])
 let changed=false
 for(const p of points){
 let min=Infinity,index=0
 for(let j=0;j<centers.length;j++){
 const d=distance(p.rgb,centers[j]);if(d<min){min=d;index=j}
 }
 if(p.index!==index)changed=true
 p.index=index
 const s=sums[index];s[3]+=p.n
 for(let k=0;k<3;k++)s[k]+=p.rgb[k]*p.n
 }
 if(!changed)break
 sums.forEach((s,i)=>{if(s[3])centers[i]=s.slice(0,3).map(x=>x/s[3])})
 }
 const result=centers.map(rgb=>{
 const [r,g,b]=rgb
 return {hex:'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase(),ink:r*.3+g*.59+b*.11>155?'#282338':'white',n:0}
 })
 points.forEach(p=>{p.color=result[p.index];p.color.n+=p.n})
 return result.filter(c=>c.n).sort((a,b)=>b.n-a.n)
}
function convert(){
 const max=+$('range').value
 $('range').style.setProperty('--pos',(max-2)/(Number($('range').max)-2)*100+'%');$('limit').textContent=max+' 色'
 const a=makeCanvas(W,H).getContext('2d')
 a.imageSmoothingEnabled=src!==demo;a.imageSmoothingQuality='high'
 if(squareBoard){
  const scale=Math.min(W/src.width,H/src.height)
  const w=clamp(src.width*scale),h=clamp(src.height*scale)
  a.drawImage(src,Math.floor((W-w)/2),Math.floor((H-h)/2),w,h)
 }else a.drawImage(src,0,0,W,H)
 const pixels=a.getImageData(0,0,W,H).data,map=new Map()
 grid=[];total=0
 for(let i=0;i<pixels.length;i+=4){
 if(pixels[i+3]<128){grid.push(null);continue}
 const key=pixels[i]*65536+pixels[i+1]*256+pixels[i+2]
 if(!map.has(key))map.set(key,{rgb:Array.from(pixels.slice(i,i+3)),n:0,d:Infinity})
 const p=map.get(key);p.n++;total++;grid.push(p)
 }
 const branded=$('brand').value==='mard'
 palette=(branded?matchMard:quantize)([...map.values()].sort((a,b)=>b.n-a.n),max)
 const matched=branded?new Set([...map.values()].map(p=>p.initial)).size:0
 grid=grid.map(p=>p?.color)
 preparePreview()
 $('matched').textContent=branded?'初配 '+matched+' 色 · 限色及去噪后 '+palette.length+' 色':'实际使用 '+palette.length+' 色'
 $('list').replaceChildren()
 palette.forEach((c,i)=>{
 c.id??=i+1
 const el=document.createElement('div')
 el.title=c.hex;el.innerHTML='<i style="background:'+c.hex+';color:'+c.ink+'">'+c.id+'</i>'+c.n+' 颗'
 $('list').append(el)
 })
 $('size').lastChild.nodeType===3&&$('size').lastChild.remove()
 $('size').append(W+' × '+H)
 $('total').lastChild.nodeType===3&&$('total').lastChild.remove()
 $('total').append(total+' 颗')
 $('count').textContent=(branded?'MARD · ':'原图 · ')+palette.length+' 种颜色'
 $('save').disabled=!total
 physical();draw()
}
function chart(a,s,axis=false){
 a.fillStyle='#fff';a.fillRect(0,0,W*s,H*s)
 a.textAlign='center';a.textBaseline='middle';a.font='600 '+s*.44+'px system-ui'
 grid.forEach((c,i)=>{
 if(!c)return
 const x=i%W*s,y=Math.floor(i/W)*s
 a.fillStyle=c.hex;a.fillRect(x,y,s+.25,s+.25)
 a.fillStyle=c.ink;a.fillText(c.id,x+s/2,y+s/2,s*.91)
 })
 for(let n=0;n<2;n++){
 for(let i=0;i<=(n?H:W);i++){
 a.strokeStyle=i%5?'#28203830':'#28203890';a.lineWidth=i%5?.65:1.4
 a.beginPath();a.moveTo(n?0:i*s,n?i*s:0);a.lineTo(n?W*s:i*s,n?i*s:H*s);a.stroke()
 if(axis&&i<(n?H:W)){
 a.fillStyle='#333045';a.fillText(i+1,n?-s*.8:(i+.5)*s,n?(i+.5)*s:-s*.8)
 }
 }
 }
}
function beads(a,s){
 const heat=+$('heat').value/100
 const hole=16*Math.max(0,1-heat**1.4*1.15)
 const corner=49-46*heat
 const inset=Math.max(0,1-heat*5)
 const tiles=new Map()
 palette.forEach(c=>{
  const tile=makeCanvas(100,100),b=tile.getContext('2d')
  b.beginPath()
  b.roundRect(inset,inset,100-inset*2,100-inset*2,corner)
  if(hole>0){
   b.moveTo(50+hole,50)
   b.arc(50,50,hole,0,Math.PI*2)
  }
  b.fillStyle=c.hex;b.fill('evenodd');b.clip('evenodd')
  b.globalAlpha=1-heat*.92
  const g=b.createRadialGradient(50,50,hole,50,50,50)
  g.addColorStop(0,hole?'#10002040':'#00000000')
  g.addColorStop(.16,'#00000000')
  g.addColorStop(.8,'#ffffff00')
  g.addColorStop(.91,'#ffffff22')
  g.addColorStop(1,'#18082938')
  b.fillStyle=g;b.fillRect(0,0,100,100)
  tiles.set(c,tile)
 })
 // Meeting edges share a device pixel boundary to avoid visible seams at high heat.
 const {a:ratio,e,f}=a.getTransform()
 const edge=(v,offset)=>(Math.round(v*ratio+offset)-offset)/ratio
 const xs=Array.from({length:W+1},(_,i)=>edge(i*s,e))
 const ys=Array.from({length:H+1},(_,i)=>edge(i*s,f))
 grid.forEach((c,i)=>{
  if(!c)return
  const x=i%W,y=Math.floor(i/W)
  a.drawImage(tiles.get(c),xs[x],ys[y],xs[x+1]-xs[x],ys[y+1]-ys[y])
 })
}
// -2 shows the whole pattern, -1 the overview, 0..3 an individual board.
let view=-2,flat
const regions=['左上','右上','左下','右下'],completed=new Set()
// Two snapshot passes: suppress bright clusters, then consolidate scattered pale shades.
function reduceSpeckles(info){
 const original=grid.slice()
 for(const radius of [2,1]){
  const source=grid.slice()
  for(let i=0;i<source.length;i++){
   const c=source[i],v=info.get(c)
   if(!v||v.light<150||v.chroma>88)continue
   const x=i%W,y=Math.floor(i/W)
   const at=(a,b)=>x+a>=0&&x+a<W&&y+b>=0&&y+b<H?source[i+b*W+a]:null
   const nearby=[],counts=new Map()
   let same=0,similar=0
   for(let b=-radius;b<=radius;b++)for(let a=-radius;a<=radius;a++){
    if(!a&&!b)continue
    const n=at(a,b)
    if(!n)continue
    nearby.push(n)
    counts.set(n,(counts.get(n)||0)+1)
    if(Math.max(Math.abs(a),Math.abs(b))===1){
     if(n===c)same++
     if(distance2(info.get(n).rgb,v.rgb)<900)similar++
    }
   }
   if(nearby.length<3||same>=5)continue
   // Keep uniform one-bead lines, including their endpoints.
   if(same<=2&&[[1,0],[0,1],[1,1],[1,-1]].some(([a,b])=>
    (at(a,b)===c&&(at(-a,-b)===c||at(2*a,2*b)===c))||
    (at(-a,-b)===c&&at(-2*a,-2*b)===c)))continue
   const mid=Math.floor(nearby.length/2)
   const median=nearby.map(n=>info.get(n).light).sort((a,b)=>a-b)[mid]
   const peak=v.light-median
   const darkest=Math.min(...nearby.map(n=>info.get(n).light))
   if(darkest<105&&v.light-darkest>65&&peak<85)continue
   if(radius===2&&(peak<15||similar>=5))continue
   if(radius===1&&(same>=3||peak<5))continue
   const target=[0,1,2].map(k=>nearby.map(n=>info.get(n).rgb[k]).sort((a,b)=>a-b)[mid])
   let best=Infinity,replacement=c
   for(const [n,count] of counts){
    const u=info.get(n)
    if(u.light>v.light-4)continue
    if(counts.size>2&&(similar>=2||same>=1)&&peak<85&&(v.light-u.light>48||distance2(u.rgb,v.rgb)>9600))continue
    if(radius===1&&peak<18&&(count<2||distance2(u.rgb,v.rgb)>5200))continue
    const cost=(distance2(u.rgb,target)+.20*distance2(u.rgb,v.rgb)+400)/Math.sqrt(count)
    if(cost<best){best=cost;replacement=n}
   }
   grid[i]=replacement
  }
 }
 for(const c of palette)c.n=0
 let changed=0
 grid.forEach((c,i)=>{if(c)c.n++;if(c!==original[i])changed++})
 palette=palette.filter(c=>c.n).sort((a,b)=>b.n-a.n)
 return changed
}

function cleanWhites(strong){
 const source=grid.slice(),info=new Map()
 for(const c of palette){
  const rgb=c.hex.slice(1).match(/../g).map(x=>parseInt(x,16))
  const [r,g,b]=rgb
  info.set(c,{rgb,light:.213*r+.715*g+.072*b,chroma:Math.max(...rgb)-Math.min(...rgb)})
 }
 if(strong)return reduceSpeckles(info)
 let changed=0
 const radius=1
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=y*W+x,c=source[i],v=info.get(c)
  if(!v||v.light<198||v.chroma>50)continue
  const near=[]
  let close=0,support=0,available=0
  for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   if((!dx&&!dy)||x+dx<0||x+dx>=W||y+dy<0||y+dy>=H)continue
   const other=source[i+dy*W+dx],u=info.get(other)
   if(!u)continue
   const adjacent=Math.max(Math.abs(dx),Math.abs(dy))===1
   if(adjacent)available++
   if(u.light>=v.light-13){
    support++
    if(adjacent)close++
   }
   near.push(other)
  }
  if(available<3||close>1||support>near.length*.2)continue
  const sorted=near.map(n=>info.get(n).light).sort((a,b)=>a-b)
  if(v.light-sorted[Math.floor(sorted.length/2)]<25)continue
  // Protect narrow highlights that continue across a cell or along a line ending.
  const follows=(dx,dy)=>{
   if(x+dx<0||x+dx>=W||y+dy<0||y+dy>=H)return false
   const neighbor=info.get(source[i+dy*W+dx])
   return neighbor&&neighbor.light>=v.light-20&&distance2(v.rgb,neighbor.rgb)<3600
  }
  if([[1,0],[0,1],[1,1],[1,-1]].some(([a,b])=>
   (follows(a,b)&&(follows(-a,-b)||follows(2*a,2*b)))||
   (follows(-a,-b)&&follows(-2*a,-2*b))))continue
  // Pick the existing neighbor closest to the local median, preserving palette IDs.
  const median=[0,1,2].map(k=>near.map(n=>info.get(n).rgb[k]).sort((a,b)=>a-b)[Math.floor(near.length/2)])
  let replacement,best=Infinity
  for(const n of near){
   const u=info.get(n)
   if(u.light>=v.light-16)continue
   const d=distance2(u.rgb,median)
   if(d<best){best=d;replacement=n}
  }
  if(!replacement)continue
  grid[i]=replacement
  c.n--;replacement.n++;changed++
 }
 palette=palette.filter(c=>c.n).sort((a,b)=>b.n-a.n)
 return changed
}
function preparePreview(){
 $('strong').disabled=!$('clean').checked
 $('removed').textContent=$('clean').checked?'已替换 '+cleanWhites($('strong').checked)+' 颗':''
 flat=makeCanvas(W,H)
 const a=flat.getContext('2d')
 grid.forEach((c,i)=>{
  if(c){a.fillStyle=c.hex;a.fillRect(i%W,Math.floor(i/W),1,1)}
 })
 completed.clear()
 $('pieces').replaceChildren()
 if(W!==104||H!==104)return
 regions.forEach((name,i)=>{
  const button=document.createElement('button'),tile=makeCanvas(52,52)
  tile.getContext('2d').drawImage(flat,i%2*52,Math.floor(i/2)*52,52,52,0,0,52,52)
  button.append(tile,document.createElement('span'))
  button.onclick=()=>{view=i;home()}
  $('pieces').append(button)
 })
}
function updateBoard(width,height){
 const enabled=mode===3&&W===104&&H===104
 $('pieces').hidden=!enabled||view!==-1
 $('boardControls').hidden=!enabled
 const split=enabled&&view===-1
 $('badge').hidden=src!==demo||split
 const target=split?document.querySelector('.bar'):$('stage')
 if($('expand').parentNode!==target)target.append($('expand'))
 if(!enabled)return
 $('pieces').style.width=Math.max(1,Math.min(width-32,height-36))+'px'
 regions.forEach((name,i)=>{
  $('pieces').children[i].lastChild.textContent=name+(completed.has(i)?' 100%':' 0%')
 })
 $('whole').classList.toggle('active',view===-2)
 $('split').classList.toggle('active',view===-1)
 $('split').textContent=view>=0?'返回分区':'分区'
 $('done').hidden=view<0
 $('done').textContent=completed.has(view)?'取消完成':'标记完成'
 $('progress').textContent=view>=0?regions[view]+' 52 × 52':'52 × 52 · 总进度 '+completed.size*25+'%'
}
$('clean').onchange=$('strong').onchange=convert
$('whole').onclick=()=>{view=-2;home()}
$('split').onclick=()=>{view=-1;home()}
$('done').onclick=()=>{
 if(completed.has(view))completed.delete(view)
 else completed.add(view)
 draw()
}
function draw(){
 const width=canvas.clientWidth,height=canvas.clientHeight,d=Math.max(2,devicePixelRatio)
 canvas.width=width*d;canvas.height=height*d
 ctx.scale(d,d)
 const original=mode===2,detail=mode===3&&view>=0
 const w=original?src.width:detail?52:W,h=original?src.height:detail?52:H
 updateBoard(width,height)
 const s=Math.min((width-32)/w,(height-36)/h)*zoom
 const bound=(v,l)=>Math.min(l,Math.max(-l,v))
 dx=bound(dx,Math.max(0,(w*s-width)/2+18));dy=bound(dy,Math.max(0,(h*s-height)/2+18))
 ctx.translate((width-w*s)/2+dx,(height-h*s)/2+dy)
 if(original){ctx.imageSmoothingEnabled=src!==demo;ctx.drawImage(src,0,0,w*s,h*s)}
 else if(mode===3){
  ctx.imageSmoothingEnabled=false
  if(view!==-1)ctx.drawImage(flat,detail?view%2*52:0,detail?Math.floor(view/2)*52:0,w,h,0,0,w*s,h*s)
 }
 else if(mode===1)chart(ctx,s)
 else beads(ctx,s)
 document.querySelector('.zoom').hidden=mode===3&&view===-1
 $('percent').textContent=Math.round(zoom*100)+'%'
 $('minus').disabled=zoom<=.5;$('plus').disabled=zoom>=16
 canvas.style.touchAction=zoom>1?'none':'auto';canvas.style.cursor=zoom>1?'grab':'default'
}
function scale(f){const z=Math.min(16,Math.max(.5,zoom*f));dx*=z/zoom;dy*=z/zoom;zoom=z;draw()}
$('plus').onclick=()=>scale(1.25);$('minus').onclick=()=>scale(.8);$('percent').onclick=home
let start
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=[e.clientX-dx,e.clientY-dy]}
canvas.onpointermove=e=>{if(start){dx=e.clientX-start[0];dy=e.clientY-start[1];draw()}}
canvas.onlostpointercapture=()=>start=null
$('expand').onclick=()=>{
 const full=document.querySelector('.panel').classList.toggle('full')
 $('expand').innerHTML=icons[full?'minimize':'maximize'];$('expand').title=full?'退出全屏':'全屏预览'
 document.body.style.overflow=full?'hidden':''
}
document.onkeydown=e=>{if(e.key==='Escape'&&document.querySelector('.full')&&!document.querySelector('dialog[open]'))$('expand').click()}
// Match the verified 104-board import sheet: 38 px pitch, 3 px outer rule,
// 12 px from image edge to rule center. Keep all annotations outside this export.
function framedChart(){
 const pitch=38,pad=12,right=pad+W*pitch,bottom=pad+H*pitch
 const sheet=makeCanvas(right+pad+1,bottom+pad+1)
 const a=sheet.getContext('2d')
 a.fillStyle='#fff'
 a.fillRect(0,0,sheet.width,sheet.height)
 a.textAlign='center'
 a.textBaseline='middle'
 a.font='bold 17px Arial, sans-serif'
 const ink=new Map(palette.map(c=>{
  const [r,g,b]=c.hex.slice(1).match(/../g).map(z=>(parseInt(z,16)/255)**2.2)
  return [c,.213*r+.715*g+.072*b>.18?'black':'white']
 }))
 grid.forEach((c,i)=>{
  if(!c)return
  const x=pad+i%W*pitch,y=pad+Math.floor(i/W)*pitch
  a.fillStyle=c.hex
  a.fillRect(x,y,pitch,pitch)
  a.fillStyle=ink.get(c)
  a.fillText(c.id,x+pitch/2,y+pitch/2+1,pitch-4)
 })
 a.fillStyle='#343434'
 for(let x=pad+pitch;x<right;x+=pitch)a.fillRect(x,pad,1,H*pitch)
 for(let y=pad+pitch;y<bottom;y+=pitch)a.fillRect(pad,y,W*pitch,1)
 a.fillStyle='#111111'
 for(const x of [pad,right])a.fillRect(x-1,pad-1,3,H*pitch+3)
 for(const y of [pad,bottom])a.fillRect(pad-1,y-1,W*pitch+3,3)
 return sheet
}
function printableChart(){

 const s=30,width=Math.max(750,W*s+140),cols=Math.floor((width-80)/220)
 const sheet=makeCanvas(width,H*s+242+Math.ceil(palette.length/cols)*52),a=sheet.getContext('2d')
 a.fillStyle='white';a.fillRect(0,0,width,sheet.height)
 a.fillStyle='#282338';a.font='bold 28px sans-serif';a.fillText('豆格   /   拼豆图纸   ·   '+($('brand').value==='mard'?'MARD 221':'原图提色'),40,48)
 a.font='20px sans-serif';a.fillText(W+' × '+H+' 颗     '+mm+' mm     '+$('cm').textContent+'     共 '+total+' 颗     '+palette.length+' 色',40,89)
 a.save();a.translate((width-W*s)/2,155);chart(a,s,true);a.restore()
 palette.forEach((c,i)=>{
 const x=42+i%cols*220,y=H*s+208+Math.floor(i/cols)*52
 a.fillStyle=c.hex;a.fillRect(x,y,36,36);a.strokeStyle='#bbb';a.strokeRect(x,y,36,36)
 a.fillStyle=c.ink;a.textAlign='center';a.font='bold 15px sans-serif';a.fillText(c.id,x+18,y+24,34)
 a.textAlign='left';a.fillStyle='#282338';a.font='18px sans-serif';a.fillText(c.hex+'   '+c.n+' 颗',x+46,y+25)
 })
 return sheet
}
$('save').onclick=()=>{
 const sheet=$('format').value==='frame'?framedChart():printableChart()
 const filename='豆格-'+W+'x'+H+'.png'
 sheet.toBlob(blob=>{
 if(!blob)return alert('导出失败，请减小图纸尺寸重试')
 const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=filename;link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 })
}
const options=new URLSearchParams(location.search)
if(options.get("mm")==="2.6")$("spec").firstElementChild.click()
if(options.get("clean")==="strong")$("strong").checked=true
setLock(true);convert()
new ResizeObserver(draw).observe($('stage'))
