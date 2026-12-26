@echo off
rem Klik dua kali file ini untuk membuka Crustea Portal dengan data palsu (placeholder).
rem Memakai server produksi cepat (standalone) agar perpindahan halaman mulus saat recording.
rem Bisa dibuka di Laptop maupun HP (Wi-Fi yang sama) — TIDAK terhubung ke database asli.

title Crustea Portal - MODE DEMO CEPAT (Laptop & HP Wi-Fi)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang di laptop ini.
  pause
  exit /b 1
)

echo ======================================================================
echo   Menyalakan Crustea Portal dalam MODE DEMO CEPAT (Laptop ^& HP Wi-Fi)
echo   CATATAN:
echo   - Pertama kali / setelah update kode akan build otomatis (~30 detik),
echo     setelah itu pembukaan berikutnya langsung instan (~1-2 detik).
echo   - Jika muncul pop-up Windows Firewall, klik "Allow access / Izinkan"
echo     agar HP di Wi-Fi yang sama bisa terhubung.
echo ======================================================================
echo.

node video-tutorial\start-demo.mjs %*

echo.
echo Server Mode Demo berhenti. Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
