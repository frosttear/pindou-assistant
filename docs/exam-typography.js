'use strict'
const examTypography=(()=>{
  const bases='a ai an ang ao ba bai ban bang bao bei ben beng bi bian biang biao bie bin bing bo bong bu ca cai can cang cao ce cei cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo da dai dan dang dao de dei den deng di dia dian diao die din ding diu dong dou du duan dui dun duo e ei en eng er fa fan fang fei fen feng fiao fo fou fu ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo la lai lan lang lao le lei len leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei nen neng ni nia nian niang niao nie nin ning niu nong nou nu nuan nun nuo nv nve o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ta tai tan tang tao te tei teng ti tian tiao tie ting tong tou tu tuan tui tun tuo wa wai wan wang wei wen weng wo wong wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo'.split(' ')
  const positions=new WeakMap()
  function remember(item) {
    examFormat.digitGaps(item)
    if(item.positions?.length===item.text.length) positions.set(item,item.positions)
    delete item.positions
  }
  function tone(base,n) {
    const s=base.replace('v','ü')
    if(!n) return s
    let i=s.search(/[ae]|ou/)
    if(i<0) i=s.search(/[iouü](?!.*[iouü])/)
    return (s.slice(0,i+1)+'\u0304\u0301\u030c\u0300'[n-1]+s.slice(i+1)).normalize('NFC')
  }
  // Keep UTF-16 offsets in the original string for setRangeText. Normalize
  // each syllable separately so spaces and combining marks elsewhere survive.
  function toneChoices(text) {
    const tokens=[]
    for(const m of text.matchAll(/(?:[uU]:|[\p{Script=Latin}\p{Mark}])+[0-5]?/gu)) {
      const raw=m[0],base=raw.toLowerCase().normalize('NFD')
        .replace(/[\u0300\u0301\u0304\u030c0-5]/g,'').replace(/u[:\u0308]/g,'v')
      if(!bases.includes(base)) continue
      const variants=[1,2,3,4,0].map(n=>{
        const value=tone(base,n)
        if(raw===raw.toUpperCase()) return value.toUpperCase()
        return raw[0]===raw[0].toUpperCase()?value[0].toUpperCase()+value.slice(1):value
      })
      tokens.push({start:m.index,end:m.index+raw.length,raw,variants})
    }
    return tokens
  }
  function best(values) {
    const max=Math.max(...values)
    return [values.indexOf(max),1/values.reduce((s,v)=>s+Math.exp(v-max),0)]
  }
  // Convert a line to local ink density. Follow the baseline of sloped boxes.
  function strip(data,w,h,item) {
    const W=Math.ceil(item.w),H=Math.ceil(item.h)
    const a=new Float32Array(W*H),hist=new Uint32Array(256)
    for(let x=0;x<W;x++) {
      const u=Math.round(item.x+x-W/2),top=Math.round(item.y-H/2+(x-W/2)*(item.slope||0))
      for(let y=0;y<H;y++) {
        const v=top+y
        const level=u<0||u>=w||v<0||v>=h?255:data[(v*w+u)*4+1]
        a[y*W+x]=level
        hist[level]++
      }
    }
    let paper=255,n=0
    while(paper>0 && (n+=hist[paper])<a.length*.15) paper--
    for(let k=0;k<a.length;k++) a[k]=Math.max(0,Math.min(1,(paper-a[k]-9)/117))
    return {a,W,H}
  }
  function patch({a,W,H},from,to) {
    let l=W,r=-1,t=H,b=-1
    for(let x=Math.max(0,Math.round(from));x<Math.min(W,to);x++) for(let y=0;y<H;y++) {
      if(a[y*W+x]<.29) continue
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
    }
    if(r-l<3 || b-t<6) return
    const data=new Float32Array(960)
    for(let y=0;y<18;y++) for(let x=0;x<44;x++) {
      const u=Math.min(r,Math.max(l,l+(x+.5)*(r-l+1)/44-.5))
      const v=Math.min(b,Math.max(t,t+(y+.5)*(b-t+1)/18-.5))
      const i=Math.floor(u),j=Math.floor(v),f=u-i,g=v-j
      const at=k=>a[k*W+i]*(1-f)+a[k*W+Math.min(i+1,r)]*f
      data[(y+1)*48+x+2]=at(j)*(1-g)+at(Math.min(j+1,b))*g
    }
    return data
  }
  function syllables(box,text) {
    const {a,W,H}=box
    if(bases.includes(text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""))) return [patch(box,0,W)]
    const gaps=[]
    const words=text.trim().split(/\s+/)
    let gap=0
    for(let x=0;x<W;x++) {
      let peak=0
      for(let y=0;y<H;y++) peak=Math.max(peak,a[y*W+x])
      if(peak<.26) {gap++;continue}
      if(gap>=2 && x-gap>H*.27 && W-x>H*.25) gaps.push({x:x-gap/2,gap})
      gap=0
    }
    const split=words.length>1 && gaps.length>=words.length-1?
      gaps.sort((a,b)=>b.gap-a.gap).slice(0,words.length-1):gaps.filter(g=>g.gap>=H*.14)
    const cuts=[0,...split.map(g=>g.x).sort((a,b)=>a-b)]
    return cuts.map((x,i)=>patch(box,x,cuts[i+1]??W))
  }
  // Find the inner edges of the parentheses, then cut only at wide
  // inter-option spaces. Keep the Chinese prompt as printed, even when
  // OCR omitted a rare character. Never infer a reading from its meaning.
  function choiceParts(item,box) {
    const {a,W,H}=box,clip=item.phonetic
    const gaps=[]
    let gap=0
    for(let x=0;x<W;x++) {
      let peak=0
      for(let y=Math.floor(H*.25);y<H*.68;y++) peak=Math.max(peak,a[y*W+x])
      if(peak<.25) {gap++;continue}
      if(gap>=2) gaps.push({x:x-gap/2,gap})
      gap=0
    }
    let start=0,end=W
    if(clip.open!=null) {
      const open=clip.open-item.x+W/2
      const after=gaps.find(g=>g.x>open && g.x<open+H*.48)
      const before=gaps.findLast(g=>g.x<W-H*.12 && g.x>W-H*.48)
      if(!after || !before || before.x-after.x<H) return
      start=after.x;end=before.x
    } else if(/[一-龥]/.test(item.text)) return
    const cuts=[start,...gaps.filter(g=>g.gap>H*.32 && g.x-start>H*.36 && end-g.x>H*.36).map(g=>g.x),end]
    if(clip.open!=null && cuts.length<3) return
    return cuts.slice(1).map((r,j)=>({from:cuts[j],to:r}))
  }
  function readChoices(item,box,canvas,jobs,finish) {
    const parts=choiceParts(item,box)
    if(!parts) return
    const clip=item.phonetic
    const cleaned=document.createElement('canvas')
    const {W,H}=box
    cleaned.width=W;cleaned.height=H
    const ctx=cleaned.getContext('2d')
    const l=item.x-W/2,t=item.y-H/2
    ctx.drawImage(canvas,l,t,W,H,0,0,W,H)
    clearPronunciationTick(cleaned,canvas,l,t,W,H)
    const clean=strip(ctx.getImageData(0,0,W,H).data,W,H,{x:W/2,y:H/2,w:W,h:H})
    for(const part of parts) {
      const readings=[]
      const clipped={...clean,a:clean.a.slice()}
      let baseline=Math.round(H*.62)
      for(let y=Math.floor(H*.51);y<H*.81;y++) {
        let count=0
        for(let x=Math.ceil(part.from);x<part.to;x++) if(clean.a[y*W+x]>.43) count++
        if(count>Math.max(3,(part.to-part.from)*.17)) baseline=y
      }
      clipped.a.fill(0,(baseline+1)*W)
      const raw={...box,a:box.a.slice()}
      raw.a.fill(0,(baseline+1)*W)
      for(const [k,sample] of [box,clean,raw,clipped].entries()) {
        const data=patch(sample,part.from,part.to)
        if(!data) continue
        jobs.push({data,read:(i,p,n,q)=>{if(bases[i]) readings[k]={s:tone(bases[i],n),p,q}}})
      }
      finish.push(()=>{
        // Cropping below the baseline removes a tick's tail but can also
        // remove a descender. Check against full-height ink or OCR initials.
        const strong=r=>r && r.p>.90 && r.q>.91
        const match=(a,b)=>strong(a) && strong(b) && a.s===b.s
        const [original,cleaned,trimmed,both]=readings
        const words=item.text.match(/[a-zA-Zü]+/g)||[]
        const hint=words.length===parts.length?words[parts.indexOf(part)].toLowerCase():''
        const best=match(trimmed,both)?both:readings.filter(Boolean).sort((a,b)=>b.p*b.q-a.p*a.q)[0]
        if(!best || best.p<.7 || best.q<.75) return
        const latin=best.s.normalize('NFD').replace(/[^a-z]/g,'')
        const supported=hint && hint[0]===latin[0]
        if(readings.filter(Boolean).length<2) return
        part.value=best.s
        part.use=!!(match(trimmed,both) && (supported || match(original,both) ||
          match(cleaned,both) || (!strong(original) && !strong(cleaned) && !hint)))
      })
    }
    finish.push(()=>{
      clip.options=parts.map(p=>({from:p.from,to:p.to,value:p.value||'',use:!!p.use,y:item.y}))
    })
  }
  async function refine(doc,canvas,run) {
    const {w,h}=doc,c=document.createElement('canvas')
    c.width=w;c.height=h
    const ctx=c.getContext('2d')
    ctx.drawImage(canvas,0,0,w,h)
    const pixels=ctx.getImageData(0,0,w,h).data
    const jobs=[],finish=[]
    for(const row of doc.rows) {
      if(!row.keep) continue
      const votes=[]
      for(const item of row.items) {
        if(!item.w || !item.h || item.h<9) continue
        if(!item.phonetic && !row.ink && row.type!=='并列题') continue
        const box=strip(pixels,w,h,item)
        if(item.phonetic?.check) {
          readChoices(item,box,c,jobs,finish)
          continue
        }
        if(item.phonetic) {
          const pieces=syllables(box,item.text)
          if(!pieces.length || pieces.length>7 || pieces.some(p=>!p)) continue
          const result=[]
          pieces.forEach(data=>jobs.push({data,read:(i,p,n,q)=>result.push({s:bases[i]?tone(bases[i],n):'',p,q})}))
          finish.push(()=>{
            if(result.some(r=>!r.s || r.p<.6 || r.q<.58)) return
            const spaces=item.text.match(/\s+/g)||[]
            const text=result.map((r,j)=>(j?spaces[j-1]||' ':'')+r.s).join('')
            const letters=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z]/g,'')
            const marked=/[\u0300\u0301\u0304\u030c]/.test(item.text.normalize('NFD'))
            if(marked && text!==item.text || letters(text)!==letters(item.text) || result.some(r=>r.p<.93 || r.q<.91)) {
              item.phonetic.suggestion=text
              return
            }
            item.text=item.phonetic.text=text
            item.asText=true
          })
          continue
        }
        const pos=positions.get(item)?.map(x=>x-item.x+box.W/2)
        if(pos) decorations(item,box,pos)
        const edge=i=>!pos?box.W*i/item.text.length:i===0?0:i===pos.length?box.W:(pos[i-1]+pos[i])/2
        for(const m of item.text.matchAll(/[一-龥]{2,4}/g)) {
          const j=m.index
          if(item.badges?.some(b=>j<b.end && j+m[0].length>b.start)) continue
          const data=patch(box,edge(j),edge(j+m[0].length))
          if(data) jobs.push({data,read:(i,p)=>{if(i>=bases.length && p>.65) votes.push(i-bases.length)}})
        }
      }
      finish.push(()=>{
        const counts=[0,1,2].map(i=>votes.filter(v=>v===i).length)
        const max=Math.max(...counts)
        if(max>=2 && max>votes.length*.6) {
          const face=['sans','serif','kai'][counts.indexOf(max)]
          if(row.ink) row.ink.face=face
          else row.autoFace=face
        }
      })
    }
    const stride=bases.length+8
    for(let j=0;j<jobs.length;j+=64) {
      const batch=jobs.slice(j,j+64),data=new Float32Array(batch.length*960)
      batch.forEach((job,i)=>data.set(job.data,i*960))
      const out=await run(data,[batch.length,1,20,48])
      batch.forEach((job,i)=>{
        const k=(i+1)*stride
        job.read(...best(out.subarray(k-stride,k-5)),...best(out.subarray(k-5,k)))
      })
    }
    for(const apply of finish) apply()
  }
  // A reversed label has two long, filled edges enclosing lighter strokes.
  // Adjacent outlined labels share those edges but have a pale centre.
  function decorations(item,{a,W,H},pos) {
    const radius=Math.max(4,Math.round(H*.44))
    const spans=[]
    for(let x=radius;x<W-radius;x++) {
      const density=[]
      for(let y=0;y<H;y++) {
        let sum=0
        for(let i=x-radius;i<=x+radius;i++) sum+=a[y*W+i]
        density.push(sum/(2*radius+1))
      }
      const top=density.findIndex(d=>d>.69),bottom=density.findLastIndex(d=>d>.69)
      if(top<0 || bottom-top<H*.44) continue
      const inner=density.slice(top+1,bottom)
      const mean=inner.reduce((s,d)=>s+d,0)/inner.length
      if(mean<.57 || Math.min(...inner)<.29 || mean>.96) continue
      if(spans.length && x-spans.at(-1).x<radius) spans.at(-1).x=x
      else spans.push({left:x,x,top,bottom})
    }
    const badges=[]
    for(const {left,x,top,bottom} of spans) {
      if(x-left<H*.42) continue
      const edge=(u,y)=>{
        let peak=0
        for(let j=Math.max(0,y-3);j<=Math.min(H-1,y+3);j++) peak=Math.max(peak,a[j*W+u])
        return peak
      }
      // Follow both horizontal borders through counters in white letters.
      const pair=u=>Math.min(edge(u,top),edge(u,bottom))
      let l=left,r=x
      for(let u=left;u>=0 && l-u<H*.2;u--) if(pair(u)>.48) l=u
      for(let u=x;u<W && u-r<H*.2;u++) if(pair(u)>.48) r=u
      if(r-l<H*1.12) continue
      let solid=0
      for(let u=l;u<=r;u++) {
        let dark=0
        for(let v=top;v<=bottom;v++) if(a[v*W+u]>.45) dark++
        if(dark>(bottom-top)*.5) solid++
      }
      if(solid<(r-l)*.64) continue
      // Dense Chinese strokes can mimic a dark fill. Require a continuous
      // horizontal band on both sides of the reversed lettering.
      const band=y=>{
        let best=0
        for(let v=Math.max(0,y-2);v<=Math.min(H-1,y+2);v++) {
          let dark=0,run=0,longest=0
          for(let u=l;u<=r;u++) {
            if(a[v*W+u]>.48) {dark++;longest=Math.max(longest,++run)}
            else run=0
          }
          if(longest>=(r-l+1)*.72) best=Math.max(best,dark/(r-l+1))
        }
        return best
      }
      if(Math.min(band(top),band(bottom))<.86) continue
      const index=u=>pos.filter(p=>p<u).length
      const start=index(l-H*.08),end=index(r+H*.08)
      if(end-start<2 || badges.some(b=>b.end>start)) continue
      badges.push({start,end,dark:true})
      let last=r
      for(let u=Math.ceil(r);u<W && u-last<H*.2;u++) {
        if(pair(u)>.105) last=u
      }
      let stop=index(last+H*.10)
      if(/[）)】\]]/.test(item.text[stop-1])) stop--
      if(last-r>H*.9 && stop>end) badges.push({start:end,end:stop,dark:false})
    }
    if(badges.length) {item.badges=badges;item.badgeLength=item.text.length}
  }
  return {remember,refine,toneChoices}
})()
