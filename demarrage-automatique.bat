@echo off
rem Lance le logiciel automatiquement a l'ouverture de session Windows
set "RACCOURCI=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\GestionScolaire.bat"
> "%RACCOURCI%" echo @echo off
>> "%RACCOURCI%" echo cd /d "%~dp0"
>> "%RACCOURCI%" echo start "Gestion scolaire" /min cmd /c demarrer.bat
echo Installe : le logiciel se lancera a chaque ouverture de session Windows.
pause
