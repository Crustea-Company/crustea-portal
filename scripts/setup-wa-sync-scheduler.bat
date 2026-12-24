@echo off
echo Mendaftarkan jadwal otomatis "Crustea WA Sync Pull" (Senin-Jumat, 15.40 WIB)...
schtasks /Create /SC WEEKLY /D MON,TUE,WED,THU,FRI /ST 15:40 /TN "Crustea WA Sync Pull" /TR "\"C:\Users\ASUS\Downloads\Crustea HRIS\crustea-portal\scripts\wa-sync-pull.bat\"" /F
echo.
echo Selesai! Untuk mengecek atau menghapus jadwal:
echo   Cek   : schtasks /Query /TN "Crustea WA Sync Pull"
echo   Hapus : schtasks /Delete /TN "Crustea WA Sync Pull" /F
echo.
pause
