param([int]$Port = 5002, [string]$Adapter = 'ai-service/weights/catvton-lora-demo')
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$taskPython = Join-Path $taskRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $taskPython)) { throw 'Create the Python 3.12 .venv first; see docs/VTON_LOCAL.md.' }
$env:PYTHONUTF8 = '1'
$env:VTON_ENGINE = 'catvton'
$env:VTON_LORA_DIR = if ($Adapter) { Join-Path $taskRoot $Adapter } else { '' }
$env:AI_PORT = [string]$Port
$env:AI_HOST = '127.0.0.1'
$env:ENABLE_DIFFUSERS_TRYON = '0'
& $taskPython -u ai-service/app.py
exit $LASTEXITCODE
