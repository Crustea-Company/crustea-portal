@echo off
cd /d "C:\Users\ASUS\Downloads\Crustea HRIS\crustea-portal"
echo ======================================================
echo   PRATINJAU SINKRONISASI WA -> CRUSTEA PORTAL
echo ======================================================
echo.
node --env-file=.env.local scripts/wa-sync-tasks.mjs preview
echo.
set /p confirm="Terapkan semua perubahan di atas ke Supabase? (Y/N): "
if /i "%confirm%"=="Y" (
  echo.
  node --env-file=.env.local scripts/wa-sync-tasks.mjs apply
) else (
  echo.
  echo Dibatalkan. Database tidak diubah.
)
echo.
pause
