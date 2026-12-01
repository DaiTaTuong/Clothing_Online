param([int]$Port = 5174, [int]$AiPort = 5002)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$env:VTON_ENGINE = 'catvton'
$taskAdapter = Join-Path $taskRoot 'ai-service/weights/catvton-lora-demo/adapter_model.safetensors'
if (-not (Test-Path -LiteralPath $taskAdapter)) { throw 'Missing trained adapter; see docs/VTON_LOCAL.md.' }
$env:VTON_MODEL_VERSION = (Get-FileHash -LiteralPath $taskAdapter -Algorithm SHA256).Hash
$env:AI_REQUIRE_MODEL = '1'
$env:AI_SERVICE_URL = "http://127.0.0.1:$AiPort"
$env:AI_TRYON_TIMEOUT_MS = '180000'
$env:DATABASE_PATH = Join-Path $taskRoot '.runtime/vton-demo.sqlite'
& node --env-file-if-exists=.env backend/src/server.mjs --port $Port
exit $LASTEXITCODE
