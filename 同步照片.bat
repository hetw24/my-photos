@echo off
title Sync Photos
rem 切换到本 bat 所在的仓库目录（仓库搬家后不用再改路径）
cd /d "%~dp0"

echo ============================================
echo   Photo Sync: Drive -^> Gallery
echo ============================================
echo.
echo   [1] Incremental sync  (default, fast, only changes)
echo   [2] Full rebuild      (slow, discard old manifest,
echo                         re-verify everything from Drive,
echo                         clears ALL stale/ghost entries)
echo.
set "MODE=1"
set /p "MODE=Type 1 or 2 then Enter (default 1): "
echo.

echo [1/3] Checking proxy (127.0.0.1:7890) ...
curl -s -o nul --connect-timeout 3 -x http://127.0.0.1:7890 https://www.googleapis.com
if errorlevel 1 (
    echo.
    echo [X] Proxy is NOT running. Turn on your proxy software first.
    echo.
    pause
    exit /b 1
)
echo     OK

echo [2/3] Building manifest from Google Drive ...
set "HTTP_PROXY=http://127.0.0.1:7890"
set "HTTPS_PROXY=http://127.0.0.1:7890"
set "NODE_USE_ENV_PROXY=1"
if "%MODE%"=="2" (
    echo     Mode: FULL REBUILD - re-downloads and re-checks every photo
    call corepack pnpm --filter @afilmory/builder cli --no-ui --force-manifest
) else (
    echo     Mode: incremental
    call corepack pnpm --filter @afilmory/builder cli --no-ui
)
if errorlevel 1 (
    echo.
    echo [X] Build failed. Check the error above.
    echo.
    pause
    exit /b 1
)

echo [3/3] Committing and pushing ...
rem 只提交照片清单，避免把本地临时图片等文件误提交进公开仓库
git add apps/web/src/data/photos-manifest.json
git diff --cached --quiet
if errorlevel 1 (
    git commit -m "photos: update manifest"
)
git push
if errorlevel 1 (
    echo.
    echo [X] Push failed. Check network / SSH key.
    echo.
    pause
    exit /b 1
)

echo.
echo ============================================
echo   DONE! Actions is now deploying + warming.
echo   Site: see "url" in config.json
echo ============================================
echo   Open your repo's Actions page to watch the deploy.
pause
