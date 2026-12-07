param([Parameter(Mandatory=$true)][string]$ClientId)
$ErrorActionPreference = 'Stop'
if ($ClientId -notmatch '^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$') {
    throw 'Cần OAuth Client ID loại Chrome Extension.'
}
$path = Join-Path $PSScriptRoot 'manifest.json'
$manifest = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
$manifest | Add-Member -Force -NotePropertyName oauth2 -NotePropertyValue @{
    client_id = $ClientId
    scopes = @('https://www.googleapis.com/auth/drive.file')
}
[IO.File]::WriteAllText($path, ($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
Write-Output 'Đã cấu hình. Tải lại extension trong Chrome.'
