$proc = Start-Process -FilePath "C:\ev station\node_modules\.bin\tsx" -ArgumentList "C:\ev station\apps\api\src\server.ts" -PassThru
Write-Host "Server PID: $($proc.Id)"
Start-Sleep -Seconds 3
Write-Host "Server should be running now"