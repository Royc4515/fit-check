import json,os,colorsys
from PIL import Image,ImageDraw
os.makedirs('/tmp/pics',exist_ok=True)
W=json.load(open('packages/engine/__fixtures__/wardrobe.json'))
for n,i in enumerate(W):
    im=Image.effect_noise((660,800),60).convert('RGB'); c=tuple(int(x*255) for x in colorsys.hsv_to_rgb(n*0.618%1,.7,.8))
    im=Image.blend(im,Image.new('RGB',im.size,c),.8).convert('RGBA'); a=Image.new('L',im.size,0); ImageDraw.Draw(a).rounded_rectangle((40,40,620,760),90,fill=255); im.putalpha(a)
    im.save(f"/tmp/pics/{i['id']}.webp",quality=80)
print(len(W),'pictures')
