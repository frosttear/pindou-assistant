# Run from repository root with Pillow, pypinyin, numpy, opencv-python, torch and onnx.
# Requires system Noto CJK and DejaVu, and Google Fonts Quicksand variable as quick.ttf in the output folder.
import sys
from PIL import ImageFont
from pypinyin.constants import PINYIN_DICT
from pypinyin.contrib.tone_convert import to_normal,to_tone
import numpy as np,cv2,random as R,re,os,time,torch,json
from torch import nn
torch.set_num_threads(2)
cv2.setNumThreads(1)
R.seed(192);np.random.seed(192);torch.manual_seed(192)
base=sorted({to_normal(s) for v in PINYIN_DICT.values() for s in v.split(',') if re.fullmatch('[a-zv]+',to_normal(s)) and re.search('[aeiouv]',to_normal(s))})
N=len(base)
print(N)
root=sys.argv[1]+'/'
open(root+'vocab.json','w').write(json.dumps(base))
def font(path,k=0):
 return ImageFont.truetype(path,34,index=k,layout_engine=ImageFont.Layout.BASIC)
def render(f,txt):
 m=f.getmask(txt,mode='L')
 a=np.array(m,dtype=np.uint8).reshape(m.size[1],m.size[0]);return a
fonts=[font('docs/native/'+n+'.ttf') for n in ['print','serif','kai']]
fonts+=[font('/usr/share/fonts/opentype/noto/Noto'+n+'CJK-Bold.ttc',2) for n in ['Sans','Serif']]
abc=[fonts[0],fonts[2],font(root+'quick.ttf'),font('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),font('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf')]
abc[2].set_variation_by_axes([530])
syllables=[]
for f in abc:
 for i,b in enumerate(base):
  for t in range(5):
   txt=to_tone(b+str(t)) if t else b.replace('v','ü')
   if not t or txt!=b:syllables.append((render(f,txt),i,t))
print('pinyin ready',len(syllables))
words=[]
chars=''.join(c for c in open('docs/native/ppocr_keys_v1.txt').read() if '\u4e00'<=c<='\u9fa5')
for k,f in enumerate(fonts):
 for i in range(400):
  words.append((render(f,''.join(R.choices(chars,k=R.randint(2,5)))),N+[0,1,2,0,1][k],-100))
def example():
 a,i,t=R.choice(words if R.random()<.2 else syllables)
 height=R.randint(11,27) if t<0 else R.randint(11,23)
 if R.random()<.22:a=cv2.dilate(a,np.ones((2,2),np.uint8))
 w=max(4,round(a.shape[1]*height/a.shape[0]*R.uniform(.88,1.13)))
 a=cv2.resize(a,(w,height),interpolation=cv2.INTER_AREA)
 if R.random()<.7:a=cv2.GaussianBlur(a,(3,3),R.uniform(.34,.79))
 if R.random()<.4:a=cv2.warpAffine(a,np.float32([[1,0,0],[R.uniform(-.04,.04),1,1]]),(w,height+2))
 a=np.minimum(255,a.astype(np.float32)*R.uniform(.87,1.6))
 mask=a>R.randint(40,108)
 x,y,u,v=cv2.boundingRect(mask.astype(np.uint8))
 if not u or not v:return example()
 a=a[y:y+v,x:x+u]
 if t>=0 and R.random()<.13:
  z=R.randrange(u)
  cv2.line(a,(z,v),(z+R.randint(4,12),0),R.randint(110,240),1)
 out=cv2.resize(a,(44,18),interpolation=cv2.INTER_LINEAR)
 r=np.zeros((20,48),np.float32)
 j=R.choice([1,2,2,2,3]);r[1:19,j:j+44]=out
 return r,i,t
model=nn.Sequential(nn.Conv2d(1,12,3,1,1),nn.BatchNorm2d(12),nn.ReLU(),nn.MaxPool2d(2),nn.Conv2d(12,24,3,1,1),nn.BatchNorm2d(24),nn.ReLU(),nn.MaxPool2d(2),nn.Conv2d(24,40,3,1,1),nn.BatchNorm2d(40),nn.ReLU(),nn.Flatten(),nn.Linear(2400,128),nn.BatchNorm1d(128),nn.ReLU(),nn.Linear(128,N+3+5))
opt=torch.optim.AdamW(model.parameters(),lr=.003)
loss=nn.CrossEntropyLoss()
start=time.time()
for step in range(2401):
 x,y,t=zip(*[example() for _ in range(80)])
 x=torch.tensor(np.array(x)[:,None])/255
 y=torch.tensor(y);t=torch.tensor(t)
 logits=model(x);a=logits[:,:N+3];b=logits[:,N+3:]
 l=loss(a,y)+loss(b,t)
 opt.zero_grad();l.backward();opt.step()
 if step%200==0:
  print(step,round(time.time()-start,2),float(l.detach()),(a.argmax(1)==y).float().mean().item(),(b.argmax(1)==t).sum().item()/max(1,(t>=0).sum().item()),(a.argmax(1)[y>=N]==y[y>=N]).float().mean().item())
 if step==2400:
  model.eval()
  torch.onnx.export(model,x[:1],root+'working.onnx',input_names=['input'],output_names=['output'],dynamic_axes={'input':{0:'n'},'output':{0:'n'}},opset_version=14)
  os.replace(root+'working.onnx',root+'model.onnx')
  model.train()
