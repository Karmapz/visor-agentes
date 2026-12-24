"""Corre todas las pruebas del navegador, incluso si falla una de ellas."""
from pathlib import Path
import subprocess
import sys
def ejecutar():
    fallos=[]
    for nombre in ('portatil','demostracion','privado','acuse','conexion','control',
                   'solicitudes','pantalla','crt','mapa','equipos','transiciones','ventanas'):
        print('Probando',nombre,flush=True)
        cmd=[sys.executable,'-B',str(Path(__file__).with_name(nombre+'.py'))]
        if nombre=='ventanas':
            cmd+=['--salida','resultados']
        if subprocess.run(cmd).returncode:
            fallos.append(nombre)
    if fallos:
        raise SystemExit('Revisar '+', '.join(fallos))
if __name__=='__main__':
    ejecutar()
