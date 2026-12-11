@echo off
chcp 65001 >nul
title Diagnostic MongoDB
cd /d "%~dp0"
set "OUT=%~dp0diagnostic-mongodb.txt"
echo ===== Diagnostic MongoDB ===== > "%OUT%"
date /t >> "%OUT%"
ver >> "%OUT%"
echo. >> "%OUT%"
echo --- Processeur --- >> "%OUT%"
wmic cpu get name >> "%OUT%" 2>&1
echo --- Service MongoDB --- >> "%OUT%"
sc query MongoDB >> "%OUT%" 2>&1
echo --- Port 27017 --- >> "%OUT%"
netstat -ano | findstr ":27017" >> "%OUT%" 2>&1
echo --- Versions installees --- >> "%OUT%"
dir "C:\Program Files\MongoDB\Server" >> "%OUT%" 2>&1
set "MONGOD="
for /d %%D in ("C:\Program Files\MongoDB\Server\*") do if exist "%%D\bin\mongod.exe" set "MONGOD=%%D\bin\mongod.exe"
echo mongod : %MONGOD% >> "%OUT%"
if not "%MONGOD%"=="" (
  echo --- mongod --version --- >> "%OUT%"
  "%MONGOD%" --version >> "%OUT%" 2>&1
  echo code de sortie : %errorlevel% >> "%OUT%"
)
echo --- Dernieres lignes du journal du service --- >> "%OUT%"
for /d %%D in ("C:\Program Files\MongoDB\Server\*") do if exist "%%D\log\mongod.log" powershell -NoProfile -Command "Get-Content -Tail 25 '%%D\log\mongod.log'" >> "%OUT%" 2>&1
echo.
echo ---- Tentative de reparation ----
net session >nul 2>nul
if errorlevel 1 (
  echo ATTENTION : clic droit sur ce fichier puis "Executer en tant qu'administrateur" pour la reparation complete.
) else (
  echo Arret des processus MongoDB bloques...
  net stop MongoDB >nul 2>nul
  taskkill /f /im mongod.exe >nul 2>nul
  del /q "C:\Program Files\MongoDB\Server\*\data\mongod.lock" >nul 2>nul
  echo Creation des dossiers de donnees...
  if not exist "C:\EcoleData\db" mkdir "C:\EcoleData\db"
  if not exist "C:\EcoleData\logs" mkdir "C:\EcoleData\logs"
  echo Demarrage du service...
  net start MongoDB >> "%OUT%" 2>&1
)
timeout /t 5 /nobreak >nul
echo --- Etat final --- >> "%OUT%"
netstat -ano | findstr ":27017" >> "%OUT%" 2>&1
netstat -ano | findstr ":27017" | findstr LISTENING >nul && (echo RESULTAT : MongoDB fonctionne. Lancez demarrer.bat) || (echo RESULTAT : MongoDB ne fonctionne toujours pas. Envoyez le fichier diagnostic-mongodb.txt.)
echo.
echo Le rapport est dans : %OUT%
pause
