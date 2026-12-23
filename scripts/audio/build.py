import numpy as np, subprocess, glob
from scipy.io import wavfile
from scipy.signal import butter, sosfilt
SR=32000
def load(p,ss=0,t=None):
    cmd=['ffmpeg','-v','error','-y']+(['-ss',str(ss)] if ss else [])+(['-t',str(t)] if t else [])+['-i',p,'-ac','1','-ar',str(SR),'-f','f32le','-']
    return np.frombuffer(subprocess.run(cmd,capture_output=True).stdout,dtype=np.float32).astype(float)
def hp(x,f,o=4): return sosfilt(butter(o,f,'hp',fs=SR,output='sos'),x)
def lp(x,f,o=4): return sosfilt(butter(o,f,'lp',fs=SR,output='sos'),x)
def loopify(x,fade):
    n=len(x)-fade; k=np.linspace(0,1,fade)
    y=x[:n].copy(); y[:fade]=x[:fade]*k+x[n:n+fade]*(1-k); return y
def norm(x,rms_db=-20):
    r=np.sqrt((x**2).mean()); x=x*10**(rms_db/20)/r
    return np.clip(x,-0.98,0.98)
def save(name,x,kbps=64,sr=SR):
    wavfile.write(f'/tmp/work/{name}.wav',SR,(x*32767).astype(np.int16))
    subprocess.run(['ffmpeg','-v','error','-y','-i',f'/tmp/work/{name}.wav','-ac','1','-ar',str(sr),'-c:a','libmp3lame','-b:a',f'{kbps}k',f'/tmp/work/out/{name}.mp3'])
# viento: bosque con viento entre las hojas (banda ancha), dos tramos limpios sin aves
D0=glob.glob('/tmp/dl/x_aw/*/')[0]
wa=hp(load(D0+'08_Autumn_Forest_Morasko.mp3',44,31),110); save('viento_a',norm(loopify(wa,int(SR*1.5)),-20),44,24000)
wb=hp(load(D0+'08_Autumn_Forest_Morasko.mp3',78,31),110); save('viento_b',norm(loopify(wb,int(SR*1.5)),-20),44,24000)
# lluvia y río: tramos estables con la costura fundida
D=glob.glob('/tmp/dl/x_aw/*/')[0]
r=hp(load(D+'01_Rainy_Morning_Wyoming.mp3',200,20),250); save('lluvia',norm(loopify(r,int(SR*2)),-19),64)
v=hp(load(D+'02_River_High_Flow.mp3',100,20),120); save('rio',norm(loopify(v,int(SR*2)),-20),64)
# pisadas: se detectan golpes en las grabaciones y se recortan sueltos
D=glob.glob('/tmp/dl/x_aw/*/')[0]
def onsets(x,n,minsep=0.5):
    env=np.abs(x); k=int(SR*0.01); env=np.convolve(env,np.ones(k)/k,'same')
    idx=[];e=env.copy()
    while len(idx)<n:
        i=int(e.argmax())
        if e[i]<=0: break
        idx.append(i); e[max(0,i-int(SR*minsep)):i+int(SR*minsep)]=0
    return sorted(idx)
steps=[]
for f,nn in [('11_Footsteps_In_Forest.mp3',4),('10_Footsteps_On_Sand.mp3',3)]:
    x=hp(load(D+f),60)
    for i in onsets(x,nn):
        a=max(0,i-int(SR*0.04)); seg=x[a:a+int(SR*0.5)].copy()
        seg*=np.concatenate([np.ones(len(seg)-int(SR*0.15)),np.linspace(1,0,int(SR*0.15))])
        steps.append(seg/np.abs(seg).max())
print('pisadas',len(steps))
gap=np.zeros(int(SR*0.1))
cat=np.concatenate([np.concatenate([s,gap]) for s in steps])
save('pisadas',cat,64,24000)
open('/tmp/work/steps_offsets.txt','w').write(','.join(str(round(sum(len(s)+len(gap) for s in steps[:i])/SR,3)) for i in range(len(steps)))+'|'+','.join(str(round(len(s)/SR,3)) for s in steps))
# rugidos: grupos por tamaño
R='/tmp/dl/'
groups={'chico':[R+'x_80-CC0-creature-sfx-2/roar_04.ogg',R+'x_80-CC0-creature-sfx-2/roar_05.ogg',R+'x_80-CC0-creature-SFX_0/monster_06.ogg'],
        'medio':[R+'x_80-CC0-creature-sfx-2/roar_06.ogg',R+'x_80-CC0-creature-SFX_0/monster_07.ogg',R+'x_80-CC0-creature-sfx-2/monster_12.ogg',R+'x_80-CC0-creature-sfx-2/monster_20.ogg'],
        'grande':[R+'monster_roar.wav',R+'x_80-CC0-creature-SFX_0/monster_04.ogg']}
lens=[]
parts=[]
for g,fs in groups.items():
    for f in fs:
        x=hp(load(f),50); x=x/np.abs(x).max()*0.9
        x[-int(SR*0.05):]*=np.linspace(1,0,int(SR*0.05)); parts.append((g,x))
cat=np.concatenate([np.concatenate([p,np.zeros(int(SR*0.1))]) for g,p in parts])
save('rugidos',cat,64,32000)
t=0;info=[]
for g,p in parts: info.append(f'{g}:{t:.3f}:{len(p)/SR:.3f}'); t+=len(p)/SR+0.1
open('/tmp/work/roar_offsets.txt','w').write('\n'.join(info))
print('\n'.join(info))
