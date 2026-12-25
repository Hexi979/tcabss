@echo off
setlocal
set "PROJ=G:\Xcx\cocos\EscapeAbss"
set "COCOS=D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe"
set "OUT=%PROJ%\build\wechatgame"
set "LOG=G:\Xcx\rebuild-remote.log"
set "DONE=G:\Xcx\rebuild-remote.done"
set "PACK=G:\Xcx\pack-wechat-remote.ps1"

echo ==== REMOTE REBUILD START %DATE% %TIME% ==== > "%LOG%"
if exist "%DONE%" del /q "%DONE%"

if exist "%OUT%" (
  echo [step] removing old build dir >> "%LOG%"
  rmdir /s /q "%OUT%" >> "%LOG%" 2>&1
)

echo [step] cocos wechatgame build start >> "%LOG%"
"%COCOS%" --project "%PROJ%" --build "platform=wechatgame;debug=false;md5Cache=true;startScene=b98bbb2f-66a3-48a3-a696-852140ef7589" >> "%LOG%" 2>&1
set "BUILD_RC=%ERRORLEVEL%"
echo BUILD_EXIT=%BUILD_RC% %TIME% >> "%LOG%"

if not "%BUILD_RC%"=="0" (
  echo PACK_SKIPPED because build failed >> "%LOG%"
  echo build=%BUILD_RC% pack=skipped > "%DONE%"
  endlocal & exit /b %BUILD_RC%
)

echo [step] pack-wechat-remote start >> "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%PACK%" >> "%LOG%" 2>&1
set "PACK_RC=%ERRORLEVEL%"
echo PACK_EXIT=%PACK_RC% %TIME% >> "%LOG%"
echo build=%BUILD_RC% pack=%PACK_RC% > "%DONE%"

endlocal & exit /b %PACK_RC%
