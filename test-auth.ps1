param(
    [string]$email,
    [string]$password,
    [string]$token,
    [string]$action
)

if ($action -eq 'register' -or $action -eq 'login') {
    $url = "http://localhost:4000/api/v1/$action"
    $body = @{ email = $email; password = $password } | ConvertTo-Json
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    $request = [System.Net.WebRequest]::Create($url)
    $request.Method = "POST"
    $request.ContentType = "application/json"
    $request.ContentLength = $bytes.Length
    $stream = $request.GetRequestStream()
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Close()
    $response = $request.GetResponse()
    $stream2 = $response.GetResponseStream()
    $reader = New-Object System.IO.StreamReader($stream2)
    $result = $reader.ReadToEnd()
    $reader.Close()
    $stream2.Close()
    $response.Close()
    Write-Host "STATUS: $($response.StatusCode)"
    Write-Host "BODY: $result"
}
else {
    $url = "http://localhost:4000/api/v1/$action"
    $request = [System.Net.WebRequest]::Create($url)
    $request.Method = "GET"
    $request.ContentType = "application/json"
    if ($token) {
        $request.Headers["Authorization"] = "Bearer $token"
    }
    try {
        $response = $request.GetResponse()
        $stream2 = $response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream2)
        $result = $reader.ReadToEnd()
        $reader.Close()
        $stream2.Close()
        $response.Close()
        Write-Host "STATUS: $($response.StatusCode)"
        Write-Host "BODY: $result"
    }
    catch {
        Write-Host "STATUS: Error"
        Write-Host "BODY: $($_.Exception.Message)"
    }
}