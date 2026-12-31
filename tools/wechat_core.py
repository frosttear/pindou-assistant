"""Build the mini program's local JS modules from the same sources as the site.
Only the browser transport, UI and font loader are replaced at build time.
"""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess


def generate(root, compare_v67=False):
    docs = root / 'docs'
    target = root / 'wechat-probe/miniprogram/generated'
    target.mkdir(exist_ok=True)

    def read(name):
        return (docs / ('exam' + ('-' + name if name else '') + '.js')).read_text()

    def part(name, start='', end=''):
        s = read(name)
        return s[s.index(start):s.index(end) if end else None]

    fonts = {}
    for face in ['print', 'kai', 'serif']:
        name = face + '.ttf'
        fonts[face] = dict(file=name, sha1=hashlib.sha1((docs / 'native' / name).read_bytes()).hexdigest())
    (target / 'fonts.js').write_text('module.exports=' + json.dumps(fonts))
    for name in ['pdf-lib.min.js', 'fontkit.umd.min.js', 'LICENSE-font.txt', 'LICENSE-kai.txt',
                 'LICENSE-pdf-lib.txt', 'LICENSE-fontkit.txt', 'LICENSE-pinyin.txt']:
        shutil.copyfile(docs / 'native' / name, target / name)

    # Only the diagnostic archive needs history. Normal builds work from a
    # shallow clone and always clear the diagnostic module on rebuild.
    baseline = 'module.exports=null'
    if compare_v67:
        rev = 'a9b32e76556eb6d08096e4d48eaeafa10891c6de'
        old = subprocess.check_output(['git', 'show', rev + ':docs/exam-tables.js'], cwd=root).decode()
        baseline = old[:old.index('function cellInk')]
        # Count candidates at each rejection gate, without recording coordinates.
        for marker, counter in [
            ('const frames=[]', 'trace.rules=rules.length'),
            ('const overlap=', 'trace.frames=frames.length'),
            ('const start=Math.max(0,l-8)', 'trace.sides++'),
            ('const ys=[t],cuts=[]', 'trace.columns++'),
            ('ys.push(b)', 'trace.cuts++'),
        ]:
            assert baseline.count(marker) == 1
            baseline = baseline.replace(marker, counter + '\n    ' + marker)
        baseline += '''
let trace
module.exports=(ctx,w,h)=>{
  trace={rules:0,frames:0,sides:0,columns:0,cuts:0}
  return {grids:ruledGrids(ctx,w,h),trace}
}
'''
        # The control bypasses native drawImage resizing and putImageData,
        # keeping the exact contrast normalization from the shared pipeline.
        baseline += 'module.exports.normalize=function(frame,w,h){const d=frame.data\n'
        baseline += part('pdf', '    const bg=new Uint8Array(w*h)', '    ctx.putImageData(frame,0,0)')
        baseline += '}\n'
    (target / 'grid-baseline.js').write_text(baseline)

    common = [read(name) for name in 'tables format structure blanks language typography emphasis layout words numbers'.split()]
    code = [
        """'use strict'
const {document,loadImage,inference,font:loadFont,pngBytes,Blob,TextEncoder,structuredClone}=require('../bridge')
const {dict:chars}=require('../fixtures')
let source,raw,paper,columns,tile
const operators='+-−×÷=≠<>≤≥±%✓√/＋－＊＝*'
const activeModelEdits=()=>[]
""",
        read('fields'), *common, read('rescan'),
        part('', 'function measurePaper','const shapeHint'),
        part('', 'function sideways','let checkDirection'),
        part('columns',end='const pageEditor='),
        part('pictures',end='function pictureControls'),
        """function setSource(c) {
          source=c
          if(!c){raw=paper=null;return}
          raw=c.getContext('2d').getImageData(0,0,c.width,c.height)
          ;({paper,columns,tile}=measurePaper(raw))
        }
        const nativeExam=(()=>{""",
        part('pdf','  function surface','    const worker='),
        """    const engine=inference(progress,signal)
        const load=async file=>file
        const call=msg=>msg.model?engine.open(msg.model):engine.run(msg)
        """,
        part('pdf','    function run(ctx','    const load=(file'),
        """    try {
      await call({model:'ch_PP-OCRv4_det_infer.onnx'})""",
        part('pdf','      const scale=Math.min(960','      const dictionary='),
        part('pdf',"      const rec=await load","      signal.removeEventListener"),
        """      engine.close()
            }
          }
          const faceName=id=>id==='serif'?'serif':id==='kai'?'KaiTi':'sans-serif'
        """,
        part('pdf','  function printText','  function preview'),
        part('pdf','  function paintSheet','  async function printLayout'),
        """async function sharePage(doc) { return typeset(doc) }
        async function pdf(doc) {
          const PDFLib=require('./pdf-lib.min.js')
          const fontkit=require('./fontkit.umd.min.js')
          const pages=doc.practicePages||[typeset(doc)]
          const fontBytes=await loadFont('print')
          const faces={}
          for(const id of new Set(pages.flatMap(p=>p.blocks.map(b=>b.face)))) {
            if(id==='kai'||id==='serif') faces[id]={bytes:await loadFont(id)}
          }
          const photo=null
        """,
        part('pdf','    const file=await PDFLib','  return {recognize,preview').replace(
            '    const page=file.addPage', "    const PDFLib=require('./pdf-lib.min.js')\n    const page=file.addPage"),
        'return {prepare,mergeGrids,ruledGrids,sourceGrids,gridStrokes,recognize,typeset,paintSheet,sharePage,pdf,numberPlan,displayed}})()',
        read('docx'),
        part('practice','  const key=ref','  const source='),
        part('practice-book',end='  async function decode'),
        """  async function decode(sheet,canvasOnly=false) {
            const source=await loadImage(sheet.path,sheet.turn)
            if(canvasOnly) return source
            const raw=source.getContext('2d').getImageData(0,0,source.width,source.height)
            return {source,raw,...measurePaper(raw)}
          }""",
        part('practice-book','  async function crops'),
        part('corrections','const reviewInstruction','function collectEntries'),
        part('corrections','function reviewPayload','function validEdit'),
        """module.exports={nativeExam,examRescan,examDocx,questions,practiceBook,setSource,sideways,detectPictures,pictureBox,pictureRow,pageGroup,
          examFormat,examTypography,reviewInstruction,reviewPayload,parseReview,equalLengthCorrection}"""
    ]
    js = '\n'.join(code)
    for name in ['canvas','crop']:
        js = js.replace("await new Promise(resolve=>" + name + ".toBlob(resolve,'image/png'))", 'await pngBytes(' + name + ')')
    (target / 'core.js').write_text(js)
