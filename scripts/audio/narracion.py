"""Genera la narración (public/audio/voz). Uso: python3 scripts/audio/narracion.py es_MX-ald-medium.onnx  (pip install piper-tts; voz: huggingface.co/rhasspy/piper-voices)"""
import subprocess, sys
T={
'atacamatitan':'Este es el Atacamatitán. Medía entre ocho y diez metros de largo. Comía plantas, y vivió cerca de lo que hoy es Calama, al final del Cretácico. Mira cómo apoya cada pata: así se movía un gigante.',
'arackar':'Este es el Arackar. Medía entre seis y ocho metros, y era herbívoro. Sus restos se encontraron al norte de Copiapó, en Atacama. Vivió al final del Cretácico.',
'gonkoken':'Este es el Gonkoken. Tenía un pico parecido al de un pato, para cortar plantas. Medía cerca de cuatro metros, y vivió en la Patagonia, junto al Río de las Chinas.',
'stegouros':'Este es el Stegouros. Es pequeño, de unos dos metros, pero su cola terminaba en una macana ósea. Comía plantas, y vivió junto al Río de las Chinas, en la Patagonia.',
'chilesaurus':'Este es el Chilesaurus. Caminaba en dos patas, medía unos tres metros, y comía plantas. Vivió en Aysén en el Jurásico, mucho antes que los otros dinosaurios de este viaje.'}
for k,t in T.items():
    subprocess.run(['python3','-m','piper','-m',sys.argv[1],'--length-scale','1.12','-f',k+'.wav'],input=t.encode(),check=True)
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',k+'.wav','-af','highpass=f=80,loudnorm=I=-17:TP=-2,apad=pad_dur=0.2','-ac','1','-ar','24000','-b:a','48k',f'public/audio/voz/{k}.mp3'],check=True)
