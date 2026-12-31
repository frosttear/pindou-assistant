const {reviewInstruction,reviewPayload,parseReview,equalLengthCorrection}=require('./generated/core')
const providers=[
  ['DeepSeek','https://api.deepseek.com/chat/completions'],
  ['OpenAI','https://api.openai.com/v1/chat/completions'],
  ['Kimi','https://api.moonshot.cn/v1/chat/completions'],
  ['MiniMax','https://api.minimax.cn/v1/chat/completions']
]
async function suggest(doc,index,model,secret) {
  if(!secret.trim() || !model.trim()) throw Error('请填写模型名称和 API Key')
  const entries=[]
  for(const row of doc.rows) {
    if(!row.keep || !['标题','题干'].includes(row.type)) continue
    if(/姓名|班级|学号|身份证|电话|考号|name|student/i.test(row.items.map(i=>i.text).join('').replace(/\s/g,''))) continue
    for(const item of row.items) if(item.text.trim() && !item.manual && !item.aiBefore)
      entries.push({id:entries.length+1,text:item.text,item})
  }
  if(!entries.length) return []
  const res=await new Promise((success,fail)=>wx.request({
    url:providers[index][1],method:'POST',timeout:60000,
    header:{Authorization:'Bearer '+secret.trim(),'content-type':'application/json'},
    data:{model:model.trim(),messages:[{role:'system',content:reviewInstruction},
      {role:'user',content:reviewPayload(entries)}]},success,fail
  }))
  if(res.statusCode!==200) throw Error('校对服务返回 '+res.statusCode+'，请检查模型名称和密钥')
  const edits=parseReview(res.data.choices[0].message.content)
  const valid=new Map()
  for(const edit of edits) {
    const entry=entries[edit?.id-1]
    if(entry && entry.text===edit.before && edit.before!==edit.after &&
       equalLengthCorrection(edit.before,edit.after)) valid.set(entry.item,edit.after)
  }
  return Array.from(valid)
}
module.exports={providers,suggest}
