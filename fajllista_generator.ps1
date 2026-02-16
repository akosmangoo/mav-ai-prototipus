# Cél: Fájlok listázása és tartalmuk gyűjtése, bizonyos könyvtárak és fájlok kizárásával, valamint sorlimittel.
# Windows PowerShell vagy PowerShell 7 konzolban futtasd.

# 1. ADMIN JOG ELLENŐRZÉS
if (-not ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole] "Administrator")) {
    Write-Host "🔐 Rendszergazdai jog szükséges. Újraindítás admin módban..."
    
    $scriptPath = $MyInvocation.MyCommand.Definition
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`""

    try {
        Start-Process powershell -Verb RunAs -ArgumentList $arguments -ErrorAction Stop
    } catch {
        Write-Host "⚠️ HIBA: Nem sikerült admin módban újraindítani."
    }
    exit
}

Write-Host "✅ A szkript admin módban fut." -ForegroundColor DarkCyan

# 2. KONFIGURÁCIÓ
$root = $PSScriptRoot
# $root = "A:\Szakdolgozat"

$outputFilename = "fajllista_tartalommal.txt"
$output = Join-Path $root $outputFilename

# Kizárt könyvtárak
$excludedDirs = @("Portable", "node_modules", ".git")

# Kizárt fájlok
$excludedFiles = @(".env", "szakdolgozat.db")   # <<< ÚJ: szakdolgozat.db kizárva

# GTFS LIMIT MAPPÁK
$gtfsPath = "A:\Szakdolgozat\gtfs_data"
$gtfsMaxLines = 1000

function Futtatas {
    Write-Host "📂 Gyökérkönyvtár: $root"
    Write-Host "📄 Kimeneti fájl: $output"

    if (-not (Test-Path -Path $root -PathType Container)) {
        Write-Host "❌ HIBA: A gyökérkönyvtár nem létezik!" -ForegroundColor Red
        return
    }

    try {
        if (Test-Path $output) {
            Remove-Item $output -Force -ErrorAction Stop
            Write-Host "🗑️ Régi kimeneti fájl törölve."
        }

        # Regex kizárt könyvtárakhoz
        $exclusionPattern = (($excludedDirs | ForEach-Object { [regex]::Escape($_) }) -join '|')
        $regex = [regex]":\\(?:.*\\)?($exclusionPattern)"

        Write-Host "🔍 Fájlok gyűjtése..."

        Get-ChildItem -Path $root -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
            -not ($_.FullName -match $regex) -and
            -not ($excludedFiles -contains $_.Name)
        } | ForEach-Object {
            
            $currentFile = $_.FullName
            Write-Host "   -> Feldolgozás: $($_.Name)" -ForegroundColor DarkGray

            Add-Content -Path $output -Value "=== $currentFile ===" -Encoding UTF8

            try {

                # GTFS MAPPÁK 1000 SOROS LIMITTEL
                if ($currentFile -like "$gtfsPath*") {

                    $lines = Get-Content -Path $currentFile -Encoding UTF8 -ErrorAction Stop -TotalCount $gtfsMaxLines
                    Add-Content -Path $output -Value $lines -Encoding UTF8

                    # Jelzés, ha több sor lett volna
                    $totalLines = (Get-Content -Path $currentFile -Encoding UTF8).Count
                    if ($totalLines -gt $gtfsMaxLines) {
                        Add-Content -Path $output -Value "`n[... A fájl további sorokat tartalmaz, de csak az első $gtfsMaxLines sor került be.]" -Encoding UTF8
                    }

                } else {
                    # Normál fájl beolvasás
                    $content = Get-Content -Path $currentFile -Encoding UTF8 -ErrorAction Stop
                    Add-Content -Path $output -Value $content -Encoding UTF8
                }

            } catch {
                Add-Content -Path $output -Value "[HIBA: Bináris vagy nem olvasható fájl]" -Encoding UTF8
            }

            Add-Content -Path $output -Value "`n" -Encoding UTF8
        }

        Write-Host "========================================================================"
        Write-Host "✅ SIKER: Mentve ide: $output" -ForegroundColor Green
        Write-Host "========================================================================"

    } catch {
        Write-Host "⚠️ HIBA: $($_.Exception.Message)" -ForegroundColor Red
    }
}

Futtatas

Write-Host "`nNyomj meg egy billentyűt a kilépéshez..." -ForegroundColor Yellow
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
