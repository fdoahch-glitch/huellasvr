# Genera public/img/cielo_*.jpg desde los HDRI "puresky" de Poly Haven (CC0) a 8192x4096 en fuentes/<nombre>.png
from PIL import Image;import numpy as np;Image.MAX_IMAGE_PIXELS=None
M={'atacamatitan':'rustig_koppie','arackar':'kloppenheim_06','patagonia':'table_mountain_1','stegouros':'sunflowers','aysen':'kloppenheim_03'}
S={'atacamatitan':(196,140,104),'arackar':(186,150,112),'patagonia':(120,122,100),'stegouros':(104,110,78),'aysen':(104,106,98)}
O='../../public/img/'
for w,n in M.items():
    a=Image.open(f'fuentes/{n}.png').convert('RGB')
    # solo el hemisferio de arriba (mas 2 grados bajo el horizonte): misma memoria que antes con 1,5x de nitidez
    c=a.crop((0,0,8192,2048+48)).resize((3072,786),Image.LANCZOS).resize((3072,768),Image.LANCZOS)
    c=np.asarray(c).astype(float);F={'atacamatitan':(168,112,84),'arackar':(150,125,98),'patagonia':(70,88,66),'stegouros':(92,96,62),'aysen':(84,92,84)}[w]
    for y in range(746,768):
        k=min(1,(y-746)/12);c[y]=c[y]*(1-k)+np.array(F)*k
    c=Image.fromarray(c.clip(0,255).astype('uint8'))
    c.save(O+f'cielo_{w}.jpg',quality=86,optimize=True,progressive=False)
    e=np.asarray(a.resize((256,128),Image.BOX)).copy();h=e[:64].astype(float)
    g=np.array(S[w])*0.55
    for y in range(64,128): e[y]=g+(h[62]-g)*max(0,1-(y-64)/8)*.6
    Image.fromarray(e).save(O+f'cielo_{w}_env.jpg',quality=88)
