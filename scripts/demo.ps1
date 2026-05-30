$ErrorActionPreference = "Stop"

$projectId = "demo-eventhub"
$functionsBase = "http://127.0.0.1:5100/$projectId/europe-west1"
$authBase = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts"
$email = "demo.eventhub@example.com"
$password = "Demo123!"

function Invoke-Json {
  param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Uri,
    [object]$Body,
    [string]$Token
  )

  $headers = @{}
  if ($Token) {
    $headers["Authorization"] = "Bearer $Token"
  }

  $parameters = @{
    Method = $Method
    Uri = $Uri
    Headers = $headers
    ContentType = "application/json"
  }
  if ($null -ne $Body) {
    $parameters["Body"] = ($Body | ConvertTo-Json -Depth 5)
  }

  Invoke-RestMethod @parameters
}

Write-Host "1. Registracija uporabnika (obstoječi uporabnik je v redu)"
try {
  Invoke-Json -Method "POST" -Uri "$authBase`:signUp?key=fake-api-key" -Body @{
    email = $email
    password = $password
    returnSecureToken = $true
  } | Out-Null
} catch {
  Write-Host "   Uporabnik je verjetno že registriran, nadaljujem s prijavo."
}

Write-Host "2. Prijava"
$login = Invoke-Json -Method "POST" -Uri "$authBase`:signInWithPassword?key=fake-api-key" -Body @{
  email = $email
  password = $password
  returnSecureToken = $true
}
$token = $login.idToken

Write-Host "3. Posodobitev profila"
$profile = Invoke-Json -Method "POST" -Uri "$functionsBase/updateMyProfile" -Token $token -Body @{
  displayName = "Demo uporabnik"
}
$profile | ConvertTo-Json

Write-Host "4. Ustvarjanje dogodka"
$startsAt = (Get-Date).ToUniversalTime().AddHours(12).ToString("o")
$event = Invoke-Json -Method "POST" -Uri "$functionsBase/createEvent" -Token $token -Body @{
  title = "Serverless delavnica"
  description = "Demo dogodek za zagovor projekta."
  location = "Maribor"
  startsAt = $startsAt
  capacity = 30
}
$event | ConvertTo-Json

Write-Host "5. Prijava na dogodek"
$booking = Invoke-Json -Method "POST" -Uri "$functionsBase/createBooking" -Token $token -Body @{
  eventId = $event.id
}
$booking | ConvertTo-Json

Write-Host "6. Nalaganje PDF priponke"
$attachment = Invoke-Json -Method "POST" -Uri "$functionsBase/uploadAttachment" -Token $token -Body @{
  eventId = $event.id
  filename = "program.pdf"
  contentType = "application/pdf"
  contentBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("EventHub demo program"))
}
$attachment | ConvertTo-Json

Write-Host "7. Čakam na asinhrone sprožilce"
Start-Sleep -Seconds 4

Write-Host "8. Obvestila"
$notifications = Invoke-Json -Method "GET" -Uri "$functionsBase/listMyNotifications" -Token $token
$notifications | ConvertTo-Json -Depth 5

Write-Host ""
Write-Host "Demo je končan. Odpri http://127.0.0.1:4000 za pregled podatkov."
