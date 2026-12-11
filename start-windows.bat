@echo off
setlocal EnableExtensions
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
title Баскетбольное табло
if not defined BASKET_PORT set BASKET_PORT=8775
rem Адрес zip-архива проекта для докачки недостающих файлов (необязательно).
rem Впишите ссылку сюда или задайте переменную BASKET_ZIP_URL.
if not defined BASKET_ZIP_URL set "BASKET_ZIP_URL=https://github.com/yaroslaviyanin-creator/BasketScoreboard-dist/archive/refs/heads/main.zip"
set "PYVER=3.12.10"
set STAGE=0

:findpy
set "PY="
call :tryexe ".venv\Scripts\python.exe"
call :try "py -3"
call :try "python"
call :try "python3"
call :tryexe "%LocalAppData%\Programs\Python\Python312\python.exe"
call :tryexe "%ProgramFiles%\Python312\python.exe"
if defined PY goto havepy
set /a STAGE+=1
if %STAGE%==1 call :wingetpy
if %STAGE%==2 call :directpy
if %STAGE% GEQ 3 goto nopython
goto findpy

:havepy
echo Python: %PY%
set "MISSING="
for %%F in (server.py fsutil.py gtzip.py protocols.py tournament_schedule.py tournament_groups.py kurchatov_schedule.py web\index.html web\tablo.html web\timer.html web\fonts\Fonema-Bold.ttf themes\default\theme.json) do call :need "%%~F"
if not defined MISSING goto run
echo Не хватает файлов проекта, пробую докачать.
call :fetchfiles
set "MISSING="
for %%F in (server.py fsutil.py gtzip.py protocols.py tournament_schedule.py tournament_groups.py kurchatov_schedule.py web\index.html web\tablo.html web\timer.html web\fonts\Fonema-Bold.ttf themes\default\theme.json) do call :need "%%~F"
if defined MISSING goto nofiles

:run
netstat -ano | findstr /R /C:":%BASKET_PORT% .*LISTENING" >nul 2>nul
if not errorlevel 1 goto busy

echo Запуск табло, Python: %PY%
%PY% server.py
set RC=%ERRORLEVEL%
echo.
if "%RC%"=="0" goto stopped
echo ================================================================
echo  Сервер остановился с ошибкой, код %RC%. Текст ошибки выше.
echo  Сделайте снимок этого окна и отправьте разработчику.
echo ================================================================
goto end

:stopped
echo Сервер остановлен.
goto end

:busy
echo ================================================================
echo  Порт %BASKET_PORT% уже занят. Скорее всего, табло уже запущено.
echo  Откройте http://localhost:%BASKET_PORT%/ в браузере.
echo  Если оно не открывается, закройте другое окно с табло или
echo  программу, занявшую порт, и запустите этот файл снова.
echo ================================================================
goto end
:nofiles
echo ================================================================
echo  Не хватает файлов проекта, перечисленных выше.
if "%BASKET_ZIP_URL%"=="" goto nofiles_nourl
echo  Докачать их из архива не удалось. Проверьте интернет и ссылку:
echo  %BASKET_ZIP_URL%
goto nofiles_end
:nofiles_nourl
echo  Распакуйте архив проекта целиком, вместе с папками web и themes,
echo  и запустите этот файл из распакованной папки.
echo  Либо впишите ссылку на zip-архив проекта в строку BASKET_ZIP_URL
echo  в начале этого файла, тогда недостающее скачается само.
:nofiles_end
echo ================================================================
goto end

:nopython
echo ================================================================
echo  Не удалось установить Python автоматически.
echo  1. Скачайте Python: https://www.python.org/downloads/windows/
echo  2. При установке отметьте галочку Add python.exe to PATH.
echo  3. Заглушку Microsoft Store не используйте, нужен установщик с python.org.
echo  4. Запустите этот файл снова.
echo ================================================================

:end
echo.
pause
endlocal
exit /b

:try
if defined PY exit /b
%~1 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY=%~1"
exit /b

:tryexe
if defined PY exit /b
if not exist "%~1" exit /b
"%~1" -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set PY="%~1"
exit /b

:need
if exist "%~1" exit /b
echo   нет файла: %~1
set MISSING=1
exit /b

:wingetpy
echo Python 3.8 или новее не найден. Устанавливаю через winget, это займёт пару минут.
where winget >nul 2>nul
if errorlevel 1 exit /b
winget install --id Python.Python.3.12 -e --silent --scope user --accept-package-agreements --accept-source-agreements
exit /b

:directpy
echo Устанавливаю Python %PYVER% с python.org, около 25 МБ, это займёт пару минут.
set "PYURL=https://www.python.org/ftp/python/%PYVER%/python-%PYVER%-amd64.exe"
if /i "%PROCESSOR_ARCHITECTURE%"=="x86" if not defined PROCESSOR_ARCHITEW6432 set "PYURL=https://www.python.org/ftp/python/%PYVER%/python-%PYVER%.exe"
set "PYEXE=%TEMP%\python-%PYVER%-setup.exe"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri $env:PYURL -OutFile $env:PYEXE"
if errorlevel 1 exit /b
start /wait "" "%PYEXE%" /quiet InstallAllUsers=0 PrependPath=1 Include_test=0 Include_launcher=1
del "%PYEXE%" >nul 2>nul
exit /b

:fetchfiles
if "%BASKET_ZIP_URL%"=="" exit /b
set "TMPD=%TEMP%\basket_dl_%RANDOM%"
mkdir "%TMPD%" >nul 2>nul
echo Скачиваю архив проекта...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri $env:BASKET_ZIP_URL -OutFile ($env:TMPD+'\p.zip'); Expand-Archive -Force -LiteralPath ($env:TMPD+'\p.zip') -DestinationPath ($env:TMPD+'\x')"
if errorlevel 1 goto fetchdone
set "SRC=%TMPD%\x"
for /d %%D in ("%TMPD%\x\*") do if exist "%%~fD\server.py" set "SRC=%%~fD"
echo Копирую только недостающие файлы, существующие не трогаю.
robocopy "%SRC%" "%CD%" /E /XC /XN /XO /XD .git __pycache__ /XF state.json state.json.tmp .DS_Store /NFL /NDL /NJH /NJS /NP >nul
:fetchdone
rmdir /s /q "%TMPD%" >nul 2>nul
exit /b
