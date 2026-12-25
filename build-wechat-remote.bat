@echo off
setlocal
set PROJ=G:\Xcx\cocos\EscapeAbss
set COCOS=D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe
set OUT=%PROJ%\build\wechatgame
set LOG=%PROJ%\temp\cli-remote.log
if exist "%OUT%" rmdir /s /q "%OUT%"
echo REMOTE BUILD START %DATE% %TIME% > "%LOG%"
"%COCOS%" --project "%PROJ%" --build "platform=wechatgame;debug=false;md5Cache=true;startScene=b98bbb2f-66a3-48a3-a696-852140ef7589" >> "%LOG%" 2>&1
echo EXITCODE=%ERRORLEVEL% %TIME% >> "%LOG%"
endlocal
