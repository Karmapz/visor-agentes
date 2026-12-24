@echo off
rem Arranca el Visor y abre su pagina. Doble clic para usarlo; cierra esta ventana para pararlo.
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul || (echo Necesitas Node 20 o superior: https://nodejs.org & pause & exit /b 1)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=20?0:1)" || (echo Actualiza a Node 20 o superior: https://nodejs.org & pause & exit /b 1)
node visor\servidor.mjs --abrir %*
if errorlevel 1 pause
