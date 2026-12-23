"""Deja margen en las grabaciones: baja las que superan -2.5 dBFS de pico (varias pasaban de 0 dBFS y recortaban).
Solo cambia el volumen; no toca duración ni posiciones de los golpes. Uso: python3 scripts/audio/headroom.py [pico_dB]"""
import glob, os, subprocess, sys, tempfile
import numpy as np
TARGET = float(sys.argv[1]) if len(sys.argv) > 1 else -2.5
D = os.path.join(os.path.dirname(__file__), '../../public/audio')
def info(f):
    p = subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=sample_rate,bit_rate','-show_entries','format=bit_rate','-of','csv=p=0',f]).decode().split()
    return int(p[0].split(',')[0])
for f in sorted(glob.glob(D + '/*.mp3')):
    sr = info(f)
    x = np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',f,'-f','f32le','-ac','1','-']), dtype=np.float32)
    pk = 20*np.log10(np.abs(x).max()+1e-9)
    if pk <= TARGET: print(os.path.basename(f), f'pico {pk:.1f} dB: ok'); continue
    g = TARGET - pk
    tmp = tempfile.mktemp(suffix='.mp3')
    subprocess.check_call(['ffmpeg','-v','error','-y','-i',f,'-af',f'volume={g:.2f}dB','-ar',str(sr),'-ac','1','-b:a','64k' if sr>=32000 else '40k',tmp])
    os.replace(tmp, f); print(os.path.basename(f), f'pico {pk:.1f} dB -> {g:+.1f} dB')
