@echo off
title Facturacion
cd /d "%~dp0"
curl -s -o nul http://localhost:5180
if not errorlevel 1 (
  start "" http://localhost:5180
  exit /b 0
)
where node >nul 2>nul
if errorlevel 1 (
  echo Falta Node.js. Instalalo desde https://nodejs.org y vuelve a abrir este archivo.
  pause
  exit /b 1
)
if not exist node_modules call npm install
if errorlevel 1 goto :fallo
if not exist dist\index.html call npm run build
if errorlevel 1 goto :fallo
echo.
echo  Deja esta ventana abierta mientras uses la aplicacion.
echo.
call npm run preview -- --open
goto :eof
:fallo
echo.
echo No se ha podido preparar la aplicacion. Revisa el mensaje de arriba.
pause
