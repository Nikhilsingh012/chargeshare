$apiPath = "C:\ev station\apps\api\src\server.ts"
$tsxPath = "C:\ev station\node_modules\.bin\tsx"
Write-Host "Starting API server..."
& $tsxPath $apiPath