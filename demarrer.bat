@echo off
chcp 65001 >nul
title Gestion scolaire - NE PAS FERMER cette fenetre
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Installez la version LTS depuis https://nodejs.org puis relancez.
  pause & exit /b 1
)

rem --- 1. MongoDB deja en marche ?
call :mongo_actif
if not errorlevel 1 goto :mongo_ok

rem --- 2. Essayer de demarrer le service MongoDB
echo MongoDB ne repond pas. Tentative de demarrage du service...
net start MongoDB >nul 2>nul
timeout /t 6 /nobreak >nul
call :mongo_actif
if not errorlevel 1 goto :mongo_ok

rem --- 3. Lancer mongod directement (sans service)
set "MONGOD="
for /d %%D in ("C:\Program Files\MongoDB\Server\*") do if exist "%%D\bin\mongod.exe" set "MONGOD=%%D\bin\mongod.exe"
if "%MONGOD%"=="" (
  echo.
  echo MongoDB n'est pas installe correctement. Lancez reparer-mongodb.bat ou lisez le guide MongoDB.
  pause & exit /b 1
)
echo Demarrage direct de MongoDB...
if not exist "C:\EcoleData\db" mkdir "C:\EcoleData\db"
if not exist "C:\EcoleData\logs" mkdir "C:\EcoleData\logs"
start "MongoDB (ne pas fermer)" /min "%MONGOD%" --dbpath "C:\EcoleData\db" --logpath "C:\EcoleData\logs\mongod.log" --bind_ip 127.0.0.1 --port 27017
timeout /t 8 /nobreak >nul
call :mongo_actif
if not errorlevel 1 goto :mongo_ok
echo.
echo MongoDB ne demarre pas. Lancez reparer-mongodb.bat et envoyez le fichier diagnostic-mongodb.txt.
pause & exit /b 1

:mongo_ok
if not exist node_modules (
  echo Premiere utilisation : installation des composants...
  call npm install
)
start "" "http://localhost:5001"
node server.js
echo.
echo Le logiciel s'est arrete.
pause
exit /b 0

:mongo_actif
netstat -ano | findstr ":27017" | findstr "LISTENING" >nul
exit /b %errorlevel%
