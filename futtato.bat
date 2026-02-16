@echo off
REM Ez a .BAT fájl elindítja a fajllista_generator.ps1 PowerShell szkriptet.
REM Mivel a szkript maga kezeli a Rendszergazdai (Admin) jogosultságok igénylését,
REM ezt a BAT fájlt elegendő normál módon elindítani (dupla kattintással).

echo PowerShell szkript indítása...
REM Az "%~dp0" biztosítja, hogy a szkriptet a .BAT fájl mappájából indítsa el.
PowerShell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0fajllista_generator.ps1"

REM A pause parancs azért van itt, hogy ha valamilyen váratlan hiba miatt a PowerShell ablak
REM azonnal bezáródna, a BAT ablak megmaradjon, és lásd az esetleges hibaüzeneteket.
pause