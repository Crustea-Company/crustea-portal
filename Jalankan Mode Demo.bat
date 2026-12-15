@echo off
rem Klik dua kali file ini untuk membuka Crustea Portal dengan data palsu (placeholder).
rem Bisa dibuka di Laptop maupun HP (Wi-Fi yang sama) — TIDAK terhubung ke database asli.

title Crustea Portal - MODE DEMO (Laptop & HP Wi-Fi)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang di laptop ini.
  pause
  exit /b 1
)

echo ======================================================================
echo   Menyalakan Crustea Portal dalam MODE DEMO (Laptop ^& HP Wi-Fi)...
echo   CATATAN:
echo   - Tutup dulu "Jalankan Crustea Portal.bat" jika sedang terbuka.
echo   - Jika muncul pop-up Windows Firewall, klik "Allow access / Izinkan"
echo     agar HP di Wi-Fi yang sama bisa terhubung.
echo ======================================================================
echo.

node video-tutorial\start-demo.mjs

echo.
echo Server Mode Demo berhenti. Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
