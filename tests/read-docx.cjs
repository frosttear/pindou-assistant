// Check the OPC package independently of the client-side ZIP writer.
const {execFileSync}=require('node:child_process')
module.exports=(path,crops)=>execFileSync('python3',['-c',`
from sys import argv
from zipfile import ZipFile
from xml.etree import ElementTree as ET
with ZipFile(argv[1]) as z:
    assert z.testzip() is None
    for part in z.namelist():
        if part.endswith(('.xml','.rels')):
            ET.fromstring(z.read(part))
    rels=ET.fromstring(z.read('word/_rels/document.xml.rels'))
    images=[r.attrib['Target'] for r in rels if r.attrib['Type'].endswith('/image')]
    assert len(images)==int(argv[2])
    for image in images:
        assert z.read('word/'+image).startswith(b'\\x89PNG')
    print(z.read('word/document.xml').decode())
`,path,String(crops)],{encoding:'utf8'})
