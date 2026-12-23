"""Respiración, tierra y chapoteos grabados (CC0) para el audio espacial. Uso: python build_espacial.py <carpeta con las descargas>
Descargas esperadas (OpenGameArt, CC0): bt.wav (breathing tired), hb/horrorbreathing/horrorbreathing.wav, st/*.ogg (DifferentSteps), ws.mp3 (6 short water splashes)."""
import numpy as np, subprocess, sys, os
from scipy.io import wavfile
from scipy.signal import butter, sosfilt
D = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else 'out'; os.makedirs(OUT, exist_ok=True)
SR = 32000
def load(p):
    r = subprocess.run(['ffmpeg','-v','error','-y','-i',p,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True)
    return np.frombuffer(r.stdout,dtype=np.float32).astype(float)
def filt(x,f,t,o=4): return sosfilt(butter(o,f,t,fs=SR,output='sos'),x)
def norm(x,peak=0.9): return x/np.abs(x).max()*peak
def loopify(x,fade):
    n=len(x)-fade; k=np.linspace(0,1,fade); y=x[:n].copy(); y[:fade]=x[:fade]*k+x[n:n+fade]*(1-k); return y
def save(name,x,kbps=48):
    wav=f'{OUT}/{name}.wav'; wavfile.write(wav,SR,(np.clip(x,-1,1)*32767).astype(np.int16))
    subprocess.run(['ffmpeg','-v','error','-y','-i',wav,'-ac','1','-c:a','libmp3lame','-b:a',f'{kbps}k',f'{OUT}/{name}.mp3']); os.remove(wav)
# Respiración: una persona jadeando y una respiración grave; se filtran los agudos y se funden en bucle.
a=filt(load(f'{D}/bt.wav'),2500,'lp'); a=filt(a,60,'hp'); save('respira_a',norm(loopify(a,int(SR*0.25))),40)
b=filt(load(f'{D}/hb/horrorbreathing/horrorbreathing.wav'),2200,'lp'); b=filt(b,50,'hp'); save('respira_b',norm(loopify(b,int(SR*0.3))),40)
def pack(name,clips,kbps=56,gap=0.1):
    cat=[];offs=[];t=0
    for x in clips:
        x=x.copy(); k=int(SR*0.03); x[-k:]*=np.linspace(1,0,k); cat+= [x,np.zeros(int(SR*gap))]; offs.append((round(t,3),round(len(x)/SR,3))); t+=len(x)/SR+gap
    save(name,np.concatenate(cat),kbps); print(name,offs)
# Tierra: barro, hojas, grava, piedra (pasos y golpes de suelo)
pack('tierra',[norm(filt(load(f'{D}/st/{n}.ogg'),50,'hp')) for n in ['mud02','leaves01','leaves02','gravel','stone01']])
# Chapoteos: se detectan los 6 golpes de agua
w=load(f'{D}/ws.mp3'); env=np.convolve(np.abs(w),np.ones(int(SR*0.02))/int(SR*0.02),'same'); e=env.copy(); idx=[]
while len(idx)<6:
    i=int(e.argmax()); idx.append(i); e[max(0,i-int(SR*0.4)):i+int(SR*0.4)]=0
idx=sorted(idx); segs=[]
for i in idx:
    a0=max(0,i-int(SR*0.05)); segs.append(norm(w[a0:a0+int(SR*0.6)]))
pack('chapoteo',segs)
