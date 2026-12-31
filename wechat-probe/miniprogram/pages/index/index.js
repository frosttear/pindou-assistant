const {models}=require('../../fixtures')
const {probe}=require('../../probe')
const files=require('../../files')
const digest=require('../../bundle')
const key='jzx-native-report-v1'
const labels={passed:'通过',failed:'失败',different:'输出有差异',fixed:'需重载',running:'测试中',idle:'待测'}
function rows() {
  return models.map(m=>({id:m.id,title:m.title,size:(m.size/1048576).toFixed(2),
    status:'idle',label:'待测',info:'',lines:[]}))
}
function device() {
  const d=wx.getDeviceInfo?wx.getDeviceInfo():wx.getSystemInfoSync()
  const b=wx.getAppBaseInfo?wx.getAppBaseInfo():wx.getSystemInfoSync()
  return {model:d.model,platform:d.platform,system:d.system,wechat:b.version,sdk:b.SDKVersion}
}
Page({
  data:{rows:rows(),busy:false,available:false,canCopy:false,done:0,passed:0,tip:''},
  onLoad() {
    const env=device()
    const available=typeof wx.createInferenceSession==='function'
    const old=wx.getStorageSync(key)
    this.report=old || null
    this.setData({env,available,canCopy:!!old,
      tip:!available?'当前环境没有微信推理接口，请更新微信并用手机扫码预览。':
        env.platform==='devtools'?'开发者工具仅供调试，请用手机扫码预览。':
        old && old.current?'上次中断于'+old.current+'，可单测或复制上次记录。':'使用内置样张，无需上传试卷。'})
    this.refresh()
  },
  onUnload() {this.closed=true},
  async refresh() {
    const hits=await Promise.all(models.map(files.cached))
    if(!this.closed) this.setData({cached:hits.filter(Boolean).length})
  },
  save() {
    try {wx.setStorageSync(key,this.report)} catch (_) {}
  },
  async start(e) {
    if(this.data.busy || !this.data.available) return
    const id=e.currentTarget.dataset.id
    const selected=models.filter(m=>!id || m.id===id)
    const lines=rows()
    const report=this.report={version:'1.1',bundle:digest,env:this.data.env,
      date:new Date().toISOString(),precisionLevel:4,allowNPU:false,allowQuantize:false,results:[]}
    this.setData({rows:lines,busy:true,canCopy:false,passed:0,done:0,tip:'请保持小程序在前台'})
    let passed=0
    for(const m of selected) {
      if(this.closed) return
      const i=models.indexOf(m), row=lines[i]
      const progress=info=>{
        if(this.closed) return
        row.info=info
        row.status='running'
        row.label=labels.running
        this.setData({rows:lines,tip:m.title+' · '+info})
        if(!info.startsWith('下载')) {
          report.current=m.title+' · '+info
          this.save()
        }
      }
      progress('检查文件')
      const result=await probe(m,progress)
      if(this.closed) return
      report.results.push(result)
      report.current=''
      this.save()
      row.status=result.status
      row.label=result.fileError?'文件不可用':labels[result.status]
      row.info=result.error || result.source+' · 加载 '+result.loads.join(' / ')+' ms'
      row.lines=result.runs.map(r=>{
        const reading=m.id==='rec' || m.id==='det' || !r.match ? r.detail : '「'+r.sample+'」分类与网页一致'
        return r.mode+' '+r.shape.join('×')+' · '+(r.error || r.ms+' ms · '+reading)
      })
      if(result.status==='passed') passed++
      this.setData({rows:lines,passed,done:report.results.length})
    }
    const tip=report.results.some(r=>r.fileError)?'模型获取失败，请从微信聊天导入配套的离线包再测。':
      '已测 '+selected.length+' 项，其中 '+passed+' 项两组输入均通过。'
    this.setData({busy:false,canCopy:true,tip})
    this.refresh()
  },
  async importModels() {
    if(this.data.busy) return
    this.setData({busy:true,tip:'请选择聊天中的 jzx-models.zip'})
    try {
      const full=await files.importZip()
      this.setData({tip:full?'已校验基础模型和手写擦除模型。':'已校验 4 个基础模型，旧包不含手写擦除模型。'})
    } catch(e) {
      this.setData({tip:'导入未完成 · '+files.message(e)})
    } finally {
      this.setData({busy:false})
      this.refresh()
    }
  },
  clearModels() {
    if(this.data.busy) return
    files.clear()
    this.refresh()
    this.setData({tip:'已清理本验证版的模型文件。'})
  },
  copy() {
    if(!this.report) return
    const data='卷知新 · 微信原生推理验证\n'+JSON.stringify(this.report,null,2)
    wx.setClipboardData({data,fail:()=>wx.showModal({title:'无法复制，请截图记录',content:this.data.tip,showCancel:false})})
  }
})
