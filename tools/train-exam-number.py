"""Train the local marginal question-number classifier on synthetic ink only.
Run from the repository root with PyTorch 2.7, onnx, numpy, opencv-python,
Pillow, DejaVu and Noto CJK fonts installed:
python3 tools/train-exam-number.py docs/native/question-number-v1.onnx

Output heads are character (0-9, Chinese 1-10, A-H, reject), tens (10 means
absent), then style (plain, circled, parenthesized). Metrics are exact
matches on synthetic crops, not page detection or end-to-end OCR accuracy.
"""
import argparse, random, time
from pathlib import Path
import cv2
import numpy as np
import torch
from torch import nn
from PIL import ImageFont

parser = argparse.ArgumentParser()
parser.add_argument('output', type=Path)
parser.add_argument('--steps', type=int, default=4800)
args = parser.parse_args()
torch.set_num_threads(2)
cv2.setNumThreads(1)
torch.manual_seed(743)
random.seed(743)
np.random.seed(743)
U, I, pick = random.uniform, random.randint, random.choice
root = '/usr/share/fonts/truetype/dejavu/DejaVu'
paths = ['docs/native/'+f+'.ttf' for f in ('print','kai','serif')]
paths += [root+f+'.ttf' for f in ('Sans','Serif','Sans-Bold','SansMono')]
# No glyphs from the test typeface in training.
paths += ['/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc']
chars='第题答从个每的有四年月日分时一二三五六小是学校计算在和如以把十图长度正方形大小共原来还用行东南西北能工人两数这求一条多少'
def glyph(path,c):
    font=ImageFont.truetype(path,40,layout_engine=ImageFont.Layout.BASIC)
    m=font.getmask(c,mode='L')
    a=np.array(m,dtype=np.uint8).reshape(m.size[1],m.size[0])
    x,y,w,h=cv2.boundingRect(a)
    return a[y:y+h,x:x+w]
def digits(names):
    cjk=[f for f in names if 'DejaVu' not in f]
    return [[glyph(f if c.isascii() else cjk[i%len(cjk)],c)
             for c in '0123456789一二三四五六七八九十ABCDEFGH'] for i,f in enumerate(names)]
train=digits(paths)
test=digits(['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'])
other=[glyph(f,c) for f in paths[:3] for c in chars]
other += [glyph(f,c) for f in paths[:4] for c in '()+-=X/']
def put(a,g,x,y,h):
    ratio=g.shape[1]/g.shape[0]
    w=max(2,round(min(ratio,1.4)*h*U(.84,1.14)))
    if ratio>1.4: h=max(1,round(w/ratio))
    left,top=x-w//2,y-h//2
    l,t,r,b=max(0,left),max(0,top),min(42,left+w),min(28,top+h)
    if r>l and b>t:
        ink=cv2.resize(g,(w,h),interpolation=cv2.INTER_AREA)
        np.maximum(a[t:b,l:r],ink[t-top:b-top,l-left:r-left],out=a[t:b,l:r])
    return w
def example(fonts,checked=None):
    a=np.zeros((28,42),np.uint8)
    positive=random.random()<.72
    digit=pick([I(0,9),I(0,9),I(10,19),I(20,27)])
    f=pick(fonts)
    x,y,h=I(24,28),I(12,16),I(10,17)
    tick=random.random()<.72 if checked is None else checked
    tens,style=10,0
    if positive:
        style=pick([0,0,0,0,1,1,2])
        if style==1: h=I(9,14)
        w=put(a,f[digit],x,y,h)
        if digit<10 and style==0 and random.random()<.42:
            tens=I(1,9)
            put(a,f[tens],x-round(h*U(.65,.88)),y,h)
        if style==1:
            radius=min(13,max(w//2,h//2)+I(2,5))
            cv2.circle(a,(x,y),radius,245,pick([1,1,2]),cv2.LINE_AA)
        elif style==2:
            for side in (-1,1):
                cv2.ellipse(a,(x+side*(w//2+1),y),(3,h//2+2),0,90*side-180,90*side,255,1,cv2.LINE_AA)
        elif not tick or random.random()<.8:
            xx,yy=x+w//2+I(2,5),y+h//2-1
            cv2.line(a,(xx,yy),(xx+pick([0,0,1,2]),yy+I(0,2)),255,pick([1,1,2]),cv2.LINE_AA)
        if random.random()<.65: put(a,pick(other),x+w//2+I(12,25),y,h+I(1,7))
    else:
        kind=I(0,8)
        if kind<4:
            put(a,pick(other),x,y,h+I(0,7))
        elif kind<7:
            w=put(a,f[digit],x,y,h)
            tick=False
            if kind!=4: put(a,pick(other) if kind==5 else pick(f),x+w//2+I(5,10),y,h)
        elif kind==7:
            for k in range(I(1,4)):
                cv2.line(a,(I(0,40),I(0,27)),(I(2,41),I(0,27)),I(100,255),I(1,2),cv2.LINE_AA)
        elif random.random()<.6: put(a,pick(other),I(37,46),y,h)
    if tick:
        bottom=(x+I(-2,9),y+I(6,14))
        start=(bottom[0]-I(3,12),bottom[1]-I(2,10))
        end=(bottom[0]+I(-1,12),bottom[1]-I(15,33))
        cv2.polylines(a,[np.int32([start,bottom,end])],False,I(65,245),pick([1,1,1,2]),cv2.LINE_AA)
    if random.random()<.15:
        yy=pick([I(0,4),I(24,27)])
        cv2.line(a,(0,yy),(41,yy+I(-2,2)),I(70,200),I(1,2),cv2.LINE_AA)
    a=cv2.warpAffine(a,cv2.getRotationMatrix2D((26,14),U(-9,9),1),(42,28))
    if random.random()<.3:
        s=I(16,26)
        a=cv2.resize(cv2.resize(a,(s*3//2,s),interpolation=cv2.INTER_AREA),(42,28))
    a=cv2.GaussianBlur(a,(5,5),U(.3,1.1))
    return np.clip(a.astype('float32')*U(.66,1.65)/255+np.random.normal(0,U(0,.065),a.shape),0,1),[digit if positive else 28,tens,style]
def batch(n,fonts,checked=None):
    a,b=zip(*(example(fonts,checked) for _ in range(n)))
    return torch.from_numpy(np.array(a,dtype='float32')[:,None]),torch.tensor(b)
net=nn.Sequential(nn.Conv2d(1,8,3,padding=1),nn.BatchNorm2d(8),nn.ReLU(),nn.MaxPool2d(2),
    nn.Conv2d(8,16,3,padding=1),nn.BatchNorm2d(16),nn.ReLU(),nn.MaxPool2d(2),
    nn.Conv2d(16,24,3,padding=1),nn.BatchNorm2d(24),nn.ReLU(),nn.Flatten(),
    nn.Linear(24*7*10,96),nn.BatchNorm1d(96),nn.ReLU(),nn.Linear(96,43))
opt=torch.optim.AdamW(net.parameters(),lr=.003)
schedule=torch.optim.lr_scheduler.OneCycleLR(opt,.004,args.steps,pct_start=.1)
start=time.time()
for i in range(args.steps):
    x,y=batch(64,train)
    logits=net(x).split([29,11,3],1)
    loss=sum(nn.functional.cross_entropy(z,y[:,j]) for j,z in enumerate(logits))
    opt.zero_grad()
    loss.backward()
    opt.step()
    schedule.step()
    if (i+1)%600==0 or i+1==args.steps:
        net.eval()
        with torch.no_grad():
            for tick in [True,False]:
                a,b=batch(3000,test,tick)
                pred=torch.stack([z.argmax(1) for z in net(a).split([29,11,3],1)],1)
                good=(b==pred).all(1)
                print(i+1,round(time.time()-start),'tick',tick,flush=True)
                for name,mask in [('single',(b[:,0]<10)&(b[:,1]==10)),('double',b[:,1]<10),
                                  ('chinese',(b[:,0]>=10)&(b[:,0]<20)),('letter',(b[:,0]>=20)&(b[:,0]<28)),
                                  ('circle',b[:,2]==1),('negative',b[:,0]==28)]:
                    print(name,int((good&mask).sum()),int(mask.sum()),flush=True)
            torch.onnx.export(net,x[:1],args.output,input_names=['input'],output_names=['output'],dynamic_axes={'input':{0:'n'},'output':{0:'n'}},opset_version=14)
        net.train()
