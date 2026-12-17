$checkout = $PSScriptRoot
& {
    $ErrorActionPreference = 'Stop'
    $raw = 'https://raw.githubusercontent.com/SkorpioX22/opencode-usage-indicator/main/plugin'
    $files = @('index.ts', 'rpc.ts', 'tui.tsx')
    $config = if ($env:OPENCODE_CONFIG_DIR) {
        $env:OPENCODE_CONFIG_DIR
    } elseif ($env:XDG_CONFIG_HOME) {
        Join-Path $env:XDG_CONFIG_HOME 'opencode'
    } else {
        $profileHome = if ($env:OS -eq 'Windows_NT' -and $env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
        Join-Path (Join-Path $profileHome '.config') 'opencode'
    }
    $config = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($config)
    $plugins = Join-Path $config 'plugins'
    $target = Join-Path $plugins 'openrouter-spend'
    $lock = Join-Path $config '.openrouter-spend-install.lock'
    $nonce = [guid]::NewGuid().ToString('N')
    $stage = Join-Path $lock $nonce
    $backup = $null

    [IO.Directory]::CreateDirectory($config) | Out-Null
    New-Item -ItemType Directory -Path $lock | Out-Null
    try {
        [IO.Directory]::CreateDirectory($stage) | Out-Null
        $source = if ($checkout) { Join-Path $checkout 'plugin' }
        foreach ($file in $files) {
            $output = Join-Path $stage $file
            if ($source -and (Test-Path -LiteralPath $source -PathType Container)) {
                Copy-Item -LiteralPath (Join-Path $source $file) -Destination $output
            } else {
                Invoke-WebRequest -UseBasicParsing -Uri "$raw/$file" -OutFile $output -TimeoutSec 60
            }
            if ((Get-Item -LiteralPath $output).Length -eq 0) {
                throw "The plugin file $file is empty."
            }
        }

        $existing = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
        if ($existing) {
            if (!$existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "The destination is not a regular directory: $target"
            }
            $entries = @(Get-ChildItem -LiteralPath $target -Force)
            $identical = $entries.Count -eq $files.Count
            foreach ($file in $files) {
                $entry = Get-Item -LiteralPath (Join-Path $target $file) -Force -ErrorAction SilentlyContinue
                if (!$entry -or $entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                    (Get-FileHash -LiteralPath $entry.FullName).Hash -ne (Get-FileHash -LiteralPath (Join-Path $stage $file)).Hash) {
                    $identical = $false
                    break
                }
            }
            if ($identical) {
                Write-Host "The plugin is already up to date at $target."
            } else {
                $backupRoot = Join-Path $config 'plugin-backups'
                [IO.Directory]::CreateDirectory($backupRoot) | Out-Null
                $stamp = [DateTime]::UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'")
                $backup = Join-Path $backupRoot "openrouter-spend.$stamp.$nonce.bak"
                [IO.Directory]::Move($target, $backup)
            }
        }
        if (!$existing -or $backup) {
            try {
                [IO.Directory]::CreateDirectory($plugins) | Out-Null
                [IO.Directory]::Move($stage, $target)
            } catch {
                if ($backup -and !(Test-Path -LiteralPath $target)) {
                    [IO.Directory]::Move($backup, $target)
                }
                throw
            }
            Write-Host "Installed the plugin at $target."
            if ($backup) { Write-Host "Backed up the previous plugin to $backup." }
        }
        Write-Host 'Open OpenCode or run /reload, then select an OpenAI or OpenRouter model.'
    } finally {
        Remove-Item -LiteralPath $lock -Recurse -Force
    }
}
