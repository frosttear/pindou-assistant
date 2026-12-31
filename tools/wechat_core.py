"""Build the mini program's local JS modules from the same sources as the site.
Only the browser transport, UI and font loader are replaced at build time.
"""
import hashlib
import json
from pathlib import Path
import shutil


def generate(root):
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
    ink = docs / 'native/handwriting-v1.onnx'
    parts = [ink.name + '.part1', ink.name + '.part2']
    data = b''.join((ink.parent / name).read_bytes() for name in parts)
    model = dict(id='ink', parts=parts, title='手写擦除', file=ink.name, input='input', output='logits',
                 sha1=hashlib.sha1(data).hexdigest())
    (target / 'handwriting.js').write_text('module.exports=' + json.dumps(model))
    for name in ['LICENSE-handwriting.txt', 'NOTICE-handwriting.txt', 'pdf-lib.min.js', 'fontkit.umd.min.js', 'LICENSE-font.txt', 'LICENSE-kai.txt',
                 'LICENSE-pdf-lib.txt', 'LICENSE-fontkit.txt', 'LICENSE-pinyin.txt']:
        shutil.copyfile(docs / 'native' / name, target / name)

    # Match the shared contrast normalization when testing JS resampling.
    normalize = 'module.exports=function(frame,w,h){const d=frame.data\n'
    normalize += part('pdf', '    const bg=new Uint8Array(w*h)', '    ctx.putImageData(frame,0,0)')
    (target / 'normalize.js').write_text(normalize + '}\n')
    (target / 'grid-baseline.js').unlink(missing_ok=True)

    common = [read(name) for name in 'tables format structure blanks language typography emphasis layout words numbers'.split()]
    code = [
        """'use strict'
const {document,loadImage,inference,font:loadFont,pngBytes,Blob,TextEncoder,structuredClone}=require('../bridge')
const {dict:chars}=require('../fixtures')
let source,raw,paper,columns,tile
const operators='+-−×÷=≠<>≤≥±%✓√/＋－＊＝*'
const activeModelEdits=()=>[]
""",
        read('fields'), read('handwriting'), *common, read('rescan'),
        part('', 'function measurePaper','const shapeHint'),
        part('', 'function renderClean','function paint('),
        """function cleanPreview(doc) {
          const c=document.createElement('canvas')
          c.width=source.width;c.height=source.height
          renderClean(c,cleanRegions(doc),fieldShapes(fieldDark(source)))
          return c
        }""",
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
        return {load,call,start:engine.open,close:engine.close}
        }
        """,
        part('pdf','  async function recognize(','      const dictionary='),
        part('pdf',"      const rec=await load","  const faces={"),
        """    const faceName=id=>id==='serif'?'serif':id==='kai'?'KaiTi':'sans-serif'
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
        """module.exports={nativeExam,cleanPreview,examRescan,examDocx,questions,practiceBook,setSource,sideways,detectPictures,pictureBox,pictureRow,pageGroup,
          examFormat,examTypography,reviewInstruction,reviewPayload,parseReview,equalLengthCorrection}"""
    ]
    js = '\n'.join(code)
    # A mini-program build can lower the loop-local slope to a single var.
    # Query the stored coefficients on each stroke, never the sweep variable.
    projection = 'at:i=>mid+slope*(i-length/2)'
    if js.count(projection) != 1:
        raise ValueError('Review WeChat grid projection against the shared detector')
    js = js.replace(projection, 'center:length/2,at(i){return this.mid+this.slope*(i-this.center)}')
    for name in ['canvas','crop']:
        js = js.replace("await new Promise(resolve=>" + name + ".toBlob(resolve,'image/png'))", 'await pngBytes(' + name + ')')
    (target / 'core.js').write_text(js)
