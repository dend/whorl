#
# Package Whorl extension as XPI
# Usage: .\scripts\package.ps1
#
# The packaging itself is scripts/package.py, which scripts/package.sh runs
# too, so the XPI is byte-identical on every platform.
#

$ErrorActionPreference = "Stop"

$Script = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "package.py"

# Find Python 3 by running the candidates: the Microsoft Store "python.exe"
# alias is on PATH even when Python is not installed, and only fails when run.
foreach ($Candidate in @(@("py", "-3"), @("python"), @("python3"))) {
    if (-not (Get-Command $Candidate[0] -ErrorAction SilentlyContinue)) {
        continue
    }
    $Arguments = @($Candidate | Select-Object -Skip 1)
    & $Candidate[0] @Arguments -c "import sys; sys.exit(sys.version_info[0] != 3)" 2>$null
    if ($LASTEXITCODE -eq 0) {
        & $Candidate[0] @Arguments $Script
        exit $LASTEXITCODE
    }
}

Write-Error "package.ps1: no Python 3 interpreter found; install one, e.g. winget install Python.Python.3.13"
exit 1
