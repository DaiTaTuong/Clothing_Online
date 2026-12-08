param([int]$Port = 5001)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$taskPython = Join-Path $taskRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $taskPython)) { throw 'Create a Python 3.12 .venv and install requirements.txt first.' }
$env:PYTHONUTF8 = '1'
$env:AI_PORT = [string]$Port
# The service starts with a readable health endpoint even when model files are missing.
& $taskPython -u ai-service/app.py
exit $LASTEXITCODE
