@echo off
cd /d "C:\Users\ASUS\Downloads\Crustea HRIS\crustea-portal"
if not exist "scripts\wa-sync-history" mkdir "scripts\wa-sync-history"
echo [%date% %time%] Menjalankan WA Sync Pull... >> "scripts\wa-sync-history\pull.log"
node --env-file=.env.local scripts/wa-sync-tasks.mjs pull >> "scripts\wa-sync-history\pull.log" 2>&1
if %errorlevel% equ 0 (
  echo [%date% %time%] Pull selesai tanpa error. >> "scripts\wa-sync-history\pull.log"
) else (
  echo [%date% %time%] Pull GAGAL dengan exit code %errorlevel%. >> "scripts\wa-sync-history\pull.log"
)
