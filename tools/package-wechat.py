"""Build the importable project and a separately verifiable offline model bundle."""
import hashlib
import json
import os
import re
import sys
import zipfile
from pathlib import Path
from wechat_core import generate

root = Path(__file__).resolve().parents[1]
project = root / 'wechat-probe'
generate(root)
out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
source = project / 'miniprogram'
native = root / 'docs/native'
models = json.loads((source / 'fixtures.js').read_text().split('module.exports=')[1])['models']
models.append(json.loads((source / 'generated/handwriting.js').read_text().split('module.exports=')[1]))
bundle = out / 'jzx-models.zip'
with zipfile.ZipFile(bundle, 'w') as z:
    for m in models:
        data = b''.join((native / name).read_bytes() for name in m.get('parts', [m['file']]))
        assert hashlib.sha1(data).hexdigest() == m['sha1'], 'Refresh the web baseline first'
        z.writestr(zipfile.ZipInfo(m['file']), data)
    for license_file in ['LICENSE-paddle.txt', 'LICENSE-gutenye.txt', 'NOTICE-handwriting.txt', 'LICENSE-handwriting.txt']:
        z.writestr(zipfile.ZipInfo(license_file), (native / license_file).read_bytes())
digest = hashlib.sha1(bundle.read_bytes()).hexdigest()
expected = f"module.exports='{digest}'\n"
if '--update' in sys.argv:
    (source / 'bundle.js').write_text(expected)
elif (source / 'bundle.js').read_text() != expected:
    raise ValueError('Offline bundle changed. Check the model files and run with --update.')
config = json.loads((project / 'project.config.json').read_text())
local = project / '.local'
appid = os.getenv('WX_APPID')
if not appid and local.exists():
    appid = next((line.partition('=')[2].strip() for line in local.read_text().splitlines()
                  if line.startswith('WX_APPID=')), None)
if appid:
    if not re.fullmatch(r'wx[0-9a-f]{16}', appid):
        raise ValueError('Invalid WX_APPID')
    config['appid'] = appid
with zipfile.ZipFile(out / 'jzx-probe.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('project.config.json', json.dumps(config, ensure_ascii=False, indent=2))
    z.write(project / 'README.md', 'README.md')
    for f in sorted(source.rglob('*')):
        if f.is_file() and f.suffix in {'.js', '.json', '.wxml', '.wxss', '.png', '.txt'}:
            z.write(f, f.relative_to(project))
