@echo off
chcp 65001 >nul
setlocal
set "PROJ=G:\Xcx\cocos\EscapeAbss"
set "EXE=D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe"
set "LOG=%PROJ%\temp\cli-admin.log"
if not exist "%PROJ%\temp" mkdir "%PROJ%\temp"
echo ==== BUILD START %date% %time% ==== > "%LOG%"
"%EXE%" --project "%PROJ%" --build "platform=wechatgame;debug=false;startScene=b98bbb2f-66a3-48a3-a696-852140ef7589" >> "%LOG%" 2>&1
echo ==== BUILD EXIT=%ERRORLEVEL% %date% %time% ==== >> "%LOG%"
endlocal
