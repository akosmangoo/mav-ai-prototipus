$src = "C:\Users\User\Desktop\Szakdolgozat\Szakdolgozat\Szakdolgozat"
$batPath = "$src\run.bat"
$psPath = "$src\run_gui.ps1"
$zip = "$src\Szakdolgozat_beadas.zip"
$tmp = "$env:TEMP\szakdoga_zip_tmp"

# 1. Tiszta run_gui.ps1 letrehozasa (kulon fajl, nincs polyglot/BinaryReader hiba)
$psContent = @'
param([string]$ProjDir)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not $ProjDir) { $ProjDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
$ProjDir = $ProjDir.TrimEnd('\')
$Port = 3000
$NodeDir = "$env:LOCALAPPDATA\node_portable"
if (Test-Path "$NodeDir\node.exe") { $env:Path = "$NodeDir;$env:Path" }

$script:proc = $null
$script:outTask = $null
$script:errTask = $null

$form = New-Object System.Windows.Forms.Form
$form.Text = "MAV AI Prototipus - Szerver Vezerlopult"
$form.Size = New-Object System.Drawing.Size(640, 480)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(245, 247, 250)
$form.Font = New-Object System.Drawing.Font("Segoe UI", 10)

$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = "ALLAPOT: LEALLITVA"
$lblStatus.Location = New-Object System.Drawing.Point(20, 12)
$lblStatus.Size = New-Object System.Drawing.Size(580, 28)
$lblStatus.Font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
$lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(220, 53, 69)
$form.Controls.Add($lblStatus)

$lblPath = New-Object System.Windows.Forms.Label
$lblPath.Text = "Elvart mappa: $ProjDir"
$lblPath.Location = New-Object System.Drawing.Point(20, 40)
$lblPath.Size = New-Object System.Drawing.Size(580, 20)
$lblPath.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
$lblPath.ForeColor = [System.Drawing.Color]::FromArgb(100, 100, 100)
$form.Controls.Add($lblPath)

$btnStart = New-Object System.Windows.Forms.Button
$btnStart.Text = "Inditas"
$btnStart.Location = New-Object System.Drawing.Point(20, 70)
$btnStart.Size = New-Object System.Drawing.Size(135, 42)
$btnStart.BackColor = [System.Drawing.Color]::FromArgb(40, 167, 69)
$btnStart.ForeColor = [System.Drawing.Color]::White
$btnStart.FlatStyle = "Flat"
$btnStart.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnStart)

$btnStop = New-Object System.Windows.Forms.Button
$btnStop.Text = "Szunet / Stop"
$btnStop.Location = New-Object System.Drawing.Point(165, 70)
$btnStop.Size = New-Object System.Drawing.Size(135, 42)
$btnStop.BackColor = [System.Drawing.Color]::FromArgb(220, 53, 69)
$btnStop.ForeColor = [System.Drawing.Color]::White
$btnStop.FlatStyle = "Flat"
$btnStop.Enabled = $false
$btnStop.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnStop)

$btnRestart = New-Object System.Windows.Forms.Button
$btnRestart.Text = "Ujrainditas"
$btnRestart.Location = New-Object System.Drawing.Point(310, 70)
$btnRestart.Size = New-Object System.Drawing.Size(135, 42)
$btnRestart.BackColor = [System.Drawing.Color]::FromArgb(255, 193, 7)
$btnRestart.ForeColor = [System.Drawing.Color]::Black
$btnRestart.FlatStyle = "Flat"
$btnRestart.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnRestart)

$btnBrowser = New-Object System.Windows.Forms.Button
$btnBrowser.Text = "Bongeszo"
$btnBrowser.Location = New-Object System.Drawing.Point(455, 70)
$btnBrowser.Size = New-Object System.Drawing.Size(145, 42)
$btnBrowser.BackColor = [System.Drawing.Color]::FromArgb(0, 123, 255)
$btnBrowser.ForeColor = [System.Drawing.Color]::White
$btnBrowser.FlatStyle = "Flat"
$btnBrowser.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnBrowser)

$txtLog = New-Object System.Windows.Forms.TextBox
$txtLog.Location = New-Object System.Drawing.Point(20, 128)
$txtLog.Size = New-Object System.Drawing.Size(580, 295)
$txtLog.Multiline = $true
$txtLog.ReadOnly = $true
$txtLog.ScrollBars = "Vertical"
$txtLog.BackColor = [System.Drawing.Color]::FromArgb(30, 30, 30)
$txtLog.ForeColor = [System.Drawing.Color]::FromArgb(220, 220, 220)
$txtLog.Font = New-Object System.Drawing.Font("Consolas", 9.5)
$form.Controls.Add($txtLog)

function Append-Log($msg) {
    if ($txtLog.IsDisposed) { return }
    $txtLog.AppendText("$msg`r`n")
}

function Get-ListeningPids($targetPort) {
    $found = @{}
    $lines = netstat -ano 2>$null
    foreach ($line in $lines) {
        if ($line -match "^\s*TCP\s+\S+:${targetPort}\s+\S+\s+LISTENING\s+(\d+)\s*$") {
            $procId = [int]$matches[1]
            if ($procId -gt 4 -and $procId -ne $PID) {
                $found[$procId] = $true
            }
        }
    }
    return @($found.Keys)
}

function Clear-Port($targetPort) {
    $found = @(Get-ListeningPids $targetPort)
    if ($found.Count -eq 0) { return $true }
    foreach ($procId in $found) {
        $pName = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName
        if (-not $pName) { $pName = "ismeretlen" }
        Append-Log "Foglalt port ($targetPort) felszabaditasa: $pName (PID: $procId) leallitasa..."
        & taskkill.exe /F /T /PID $procId 2>$null | Out-Null
    }
    for ($i = 0; $i -lt 10; $i++) {
        Start-Sleep -Milliseconds 150
        if (@(Get-ListeningPids $targetPort).Count -eq 0) {
            Append-Log "Port $targetPort felszabaditva."
            return $true
        }
    }
    Append-Log "Hiba: nem sikerult felszabaditani a $targetPort-es portot."
    return $false
}

function Start-Server($openBrowser = $false) {
    if ($script:proc -and -not $script:proc.HasExited) { return }
    if (-not (Test-Path "$ProjDir\app.js")) {
        Append-Log "Hiba: nem talalhato az app.js a mappaban: $ProjDir"
        return
    }
    if (-not (Clear-Port $Port)) { return }

    Append-Log "Szerver inditasa..."
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "node.exe"
    $psi.Arguments = "app.js"
    $psi.WorkingDirectory = $ProjDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

    try {
        $script:proc = New-Object System.Diagnostics.Process
        $script:proc.StartInfo = $psi
        $script:proc.Start() | Out-Null
    } catch {
        Append-Log "Hiba a node.exe inditasakor: $($_.Exception.Message)"
        $script:proc = $null
        return
    }

    $script:outTask = $script:proc.StandardOutput.ReadLineAsync()
    $script:errTask = $script:proc.StandardError.ReadLineAsync()
    $lblStatus.Text = "ALLAPOT: FUT (http://localhost:$Port)"
    $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(40, 167, 69)
    $btnStart.Enabled = $false
    $btnStop.Enabled = $true

    if ($openBrowser) {
        Start-Sleep -Milliseconds 800
        if ($script:proc -and -not $script:proc.HasExited) {
            Start-Process "http://localhost:$Port"
        }
    }
}

function Stop-Server {
    $script:outTask = $null
    $script:errTask = $null
    if ($script:proc -and -not $script:proc.HasExited) {
        Append-Log "Szerver leallitasa..."
        & taskkill.exe /F /T /PID $script:proc.Id 2>$null | Out-Null
        $script:proc.WaitForExit(2000) | Out-Null
        Append-Log "Szerver leallitva."
    }
    $script:proc = $null
    Clear-Port $Port | Out-Null
    $lblStatus.Text = "ALLAPOT: SZUNETELTETVE / LEALLITVA"
    $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(220, 53, 69)
    $btnStart.Enabled = $true
    $btnStop.Enabled = $false
}

$logTimer = New-Object System.Windows.Forms.Timer
$logTimer.Interval = 50
$logTimer.Add_Tick({
    try {
        while ($script:outTask -and $script:outTask.IsCompleted) {
            if ($script:outTask.IsFaulted -or $script:outTask.IsCanceled) { $script:outTask = $null; break }
            $line = $script:outTask.Result
            if ($null -ne $line) {
                Append-Log $line
                $script:outTask = if ($script:proc) { $script:proc.StandardOutput.ReadLineAsync() } else { $null }
            } else { $script:outTask = $null }
        }
        while ($script:errTask -and $script:errTask.IsCompleted) {
            if ($script:errTask.IsFaulted -or $script:errTask.IsCanceled) { $script:errTask = $null; break }
            $line = $script:errTask.Result
            if ($null -ne $line) {
                Append-Log $line
                $script:errTask = if ($script:proc) { $script:proc.StandardError.ReadLineAsync() } else { $null }
            } else { $script:errTask = $null }
        }
        if ($script:proc -and $script:proc.HasExited -and $null -eq $script:outTask -and $null -eq $script:errTask) {
            $exitCode = $script:proc.ExitCode
            Append-Log "A szerver folyamat leallt (exit kod: $exitCode)."
            $script:proc = $null
            $lblStatus.Text = "ALLAPOT: LEALLITVA (EXIT: $exitCode)"
            $lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(220, 53, 69)
            $btnStart.Enabled = $true
            $btnStop.Enabled = $false
        }
    } catch {
        $script:outTask = $null
        $script:errTask = $null
    }
})
$logTimer.Start()

$btnStart.Add_Click({ Start-Server $false })
$btnStop.Add_Click({ Stop-Server })
$btnRestart.Add_Click({ Stop-Server; Start-Sleep -Milliseconds 300; Start-Server $false })
$btnBrowser.Add_Click({ Start-Process "http://localhost:$Port" })
$form.Add_FormClosing({ Stop-Server })
$form.Add_Shown({ Start-Server $true })

[void]$form.ShowDialog()
'@

# 2. Egysoros run.bat letrehozasa
$batContent = @'
@echo off
title Szakdolgozat - Szerver Vezerlopult
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0run_gui.ps1" -ProjDir "%~dp0."
exit /b
'@

Set-Content -LiteralPath $psPath -Value $psContent -Encoding UTF8
Set-Content -LiteralPath $batPath -Value $batContent -Encoding ASCII

# 3. Ujracsomagolas (node_modules es sajat zip nelkul)
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
if (Test-Path $zip) { Remove-Item $zip -Force }

robocopy $src $tmp /E /XD node_modules /XF Szakdolgozat_beadas.zip /NFL /NDL /NJH /NJS /NC /NS | Out-Null
Compress-Archive -Path "$tmp\*" -DestinationPath $zip -Force
Remove-Item $tmp -Recurse -Force

# 4. Ellenorzes
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
$count = $archive.Entries.Count
$check = $archive.Entries | Where-Object { $_.FullName -like "*.env*" -or $_.FullName -in @("run.bat","run_gui.ps1") } | Select-Object -ExpandProperty FullName
$archive.Dispose()

$size = [math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "Kesz: $zip ($size MB, $count fajl)" -ForegroundColor Cyan
Write-Host "Ellenorizve: $($check -join ', ')" -ForegroundColor Green