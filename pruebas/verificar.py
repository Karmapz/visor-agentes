"""Corre la matriz completa o un grupo de pruebas de interfaz."""
from pathlib import Path
import subprocess
import sys
GRUPOS={
    'demo':('portatil','demostracion','privado','crt'),
    'decisiones':('acuse','conexion','control','solicitudes','pantalla'),
    'ventanas':('equipos','transiciones','ventanas'),
    'mapa':('mapa',)
}

def ejecutar(grupos):
    fallos=[]
    for grupo in grupos:
        for nombre in GRUPOS[grupo]:
            print('Probando',nombre,flush=True)
            cmd=[sys.executable,'-B',str(Path(__file__).with_name(nombre+'.py'))]
            if nombre=='ventanas':
                cmd+=['--salida','resultados']
            if subprocess.run(cmd).returncode:
                fallos.append(nombre)
    if fallos:
        raise SystemExit('Revisar '+', '.join(fallos))

if __name__=='__main__':
    ejecutar(sys.argv[1:] or GRUPOS)
