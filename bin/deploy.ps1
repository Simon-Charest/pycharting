# bin/deploy.ps1
# Commits and pushes every change, then updates the server and restarts PyCharting there.
# Settings come from .env: DEPLOY_USER, DEPLOY_HOST, DEPLOY_DIR, DEPLOY_SERVICE, DEPLOY_REPOSITORY,
# and optionally DEPLOY_SSH_PORT (22 by default), DEPLOY_PORT (8000 by default), and DEPLOY_PASSWORD
# (the server's sudo password; asked for when absent).
# The database and .env are never in Git: copy them to the server by hand, once.
# At the end, a copy of the production database is kept in data/backups and replaces the local one.
$ErrorActionPreference = "Stop"
Push-Location (Split-Path $PSScriptRoot -Parent)

try {
    $settings = @{}

    foreach ($line in Get-Content .env) {
        if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$') {
            $settings[$Matches[1]] = $Matches[2].Trim()
        }
    }

    foreach ($name in "DEPLOY_USER", "DEPLOY_HOST", "DEPLOY_DIR", "DEPLOY_SERVICE", "DEPLOY_REPOSITORY") {
        if (-not $settings[$name]) {
            throw "$name must be set in .env."
        }
    }

    $target = "$($settings.DEPLOY_USER)@$($settings.DEPLOY_HOST)"
    $dir = $settings.DEPLOY_DIR
    $sshPort = if ($settings.DEPLOY_SSH_PORT) { $settings.DEPLOY_SSH_PORT } else { "22" }
    $port = if ($settings.DEPLOY_PORT) { $settings.DEPLOY_PORT } else { "8000" }

    $sshPortNumber = 0

    if ($sshPort -notmatch '^\d+$' -or -not [int]::TryParse($sshPort, [ref]$sshPortNumber) -or $sshPortNumber -lt 1 -or $sshPortNumber -gt 65535) {
        throw "DEPLOY_SSH_PORT must be a port number from 1 to 65535."
    }

    # 1. Commit and push everything that changed; .gitignore keeps .env and the database out
    git add -A
    git diff --cached --quiet

    if ($LASTEXITCODE -ne 0) {
        git commit -m "Automated deploy"

        if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
    }
    else {
        Write-Host "Nothing new to commit."
    }

    git push

    if ($LASTEXITCODE -ne 0) { throw "git push failed." }

    # 2. Clone the repository on the server, or bring it up to date
    ssh -p $sshPort $target "if [ -d $dir/.git ]; then git -C $dir pull --ff-only; else git clone $($settings.DEPLOY_REPOSITORY) $dir; fi"

    if ($LASTEXITCODE -ne 0) { throw "Updating $dir on $($settings.DEPLOY_HOST) failed." }

    # 3. Install and restart the service. The sudo password goes through SSH's input, never on a command line;
    #    without it, -t lets sudo ask for it
    $command = "bash $dir/bin/server-deploy.sh $($settings.DEPLOY_SERVICE) $port"

    if ($settings.DEPLOY_PASSWORD) {
        $settings.DEPLOY_PASSWORD | ssh -p $sshPort $target $command
    }
    else {
        ssh -t -p $sshPort $target $command
    }

    if ($LASTEXITCODE -ne 0) { throw "Starting $($settings.DEPLOY_SERVICE) on $($settings.DEPLOY_HOST) failed." }

    Write-Host "Deployed. Public address: https://pycharting.slcti.ca"

    # 4. Bring back a copy of the production database: it is kept as a backup, and becomes the local one,
    #    so that development works on the same data. The server exports it while the site runs, still encrypted.
    $stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
    $remoteCopy = "data/backup-transfer.sqlite"
    $backup = "data/backups/database.$stamp.sqlite"
    $database = if ($settings.DATABASE_FILE) { $settings.DATABASE_FILE } else { "data/database.sqlite" }

    # The export is bounded: a copy left over from an earlier run is removed first, the server's process is stopped after
    # 5 minutes (KILL 10 seconds later if it ignores the stop), and a silent connection is dropped after about 45 seconds.
    # Otherwise a hung export would keep this script waiting forever, and nothing would be downloaded.
    ssh -p $sshPort -o ServerAliveInterval=15 -o ServerAliveCountMax=3 $target "rm -f $dir/$remoteCopy && cd $dir && timeout -k 10 300 .venv/bin/python . backup $remoteCopy"

    if ($LASTEXITCODE -eq 124 -or $LASTEXITCODE -eq 137) { throw "Copying the production database on $($settings.DEPLOY_HOST) timed out; nothing was downloaded or replaced." }
    if ($LASTEXITCODE -ne 0) { throw "Copying the production database on $($settings.DEPLOY_HOST) failed." }

    New-Item -ItemType Directory -Force (Split-Path $backup) | Out-Null
    scp -q -P $sshPort "${target}:$dir/$remoteCopy" $backup

    if ($LASTEXITCODE -ne 0) { throw "Downloading the production database failed." }

    ssh -p $sshPort -o ServerAliveInterval=15 -o ServerAliveCountMax=3 $target "rm -f $dir/$remoteCopy"

    try {
        Copy-Item $backup $database -Force -ErrorAction Stop
        Write-Host "Production database saved to $backup and copied to $database."
    }
    catch {
        # A local server holding the database open can prevent the copy; the backup is safe either way
        Write-Warning "Production database saved to $backup, but $database could not be replaced: $($_.Exception.Message) Stop the local server, then copy it by hand."
    }
}
finally {
    Pop-Location
}
