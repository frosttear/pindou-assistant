// The web editor stores formatting on layout groups. The mini program
// edits the source rows, so map the same properties through the web matcher.
const {examRescan,pageGroup}=require('./generated/core')
const {structuredClone:clone}=require('./bridge')
const styles=['face','size','align','indent','space','pictureTone','borders']

function inherit(previous,next) {
  if(previous.w!==next.w || previous.h!==next.h)
    throw Error('分区尺寸已变化，无法安全合并。可取消保留校对后全新识别。')
  const old=clone(previous)
  // Old mobile scans have no baselines. Explicit text, visibility and crop
  // changes must survive, but stale OCR fragments must not cover a new grid.
  for(const row of old.rows) {
    if(row.scanLine || row.clip)continue
    const visible=row.keep
    row.keep=row.type!=='答题区'
    examRescan.track({rows:[row]})
    row.keep=visible
    for(const item of row.items)if(item.manual || item.aiBefore!=null)delete item.scanUnit
  }
  const local=!old.layout
  if(local)old.layout={groups:old.rows.map(pageGroup)}
  for(const group of old.layout.groups) {
    const row=old.rows[group.source]
    for(const key of styles)if(row[key]!=null)group[key]=row[key]
  }
  const summary=examRescan.inherit(old,next)
  for(const group of next.layout.groups) {
    for(const key of styles)if(group[key]!=null)next.rows[group.source][key]=group[key]
  }
  if(local)delete next.layout
  return summary
}
module.exports={inherit}
