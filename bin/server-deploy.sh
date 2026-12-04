#!/usr/bin/env bash
# bin/server-deploy.sh SERVICE [PORT]
# Runs on the server, inside the cloned repository (bin/deploy.ps1 calls it):
# installs what PyCharting needs, then installs and restarts its systemd service.
set -euo pipefail
service="${1:-pycharting.service}"
port="${2:-8000}"
cd "$(dirname "$0")/.."
dir="$(pwd)"

# bin/deploy.ps1 sends the sudo password on the first input line; without it, sudo asks as usual
password=""

if [ ! -t 0 ]; then
    IFS= read -r password || true
fi

run_sudo() {
    if [ -n "$password" ]; then
        printf '%s\n' "$password" | sudo -S -p "" "$@"
    else
        sudo "$@"
    fi
}

# Python's venv module is a separate package on Ubuntu
if ! python3 -c "import ensurepip" 2>/dev/null; then
    echo "Installing python3-venv..."
    run_sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y python3-venv
fi

if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv
fi

.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet -r requirements.txt

# The settings and the database are never in Git: they are copied by hand, once
database="$(grep -E '^DATABASE_FILE=' .env 2>/dev/null | cut -d= -f2- | tr -d '\r' || true)"
missing=0
[ -f .env ] || { echo "Missing: $dir/.env (copy the one from your PC)"; missing=1; }
[ -f "${database:-data/database.sqlite}" ] || { echo "Missing: $dir/${database:-data/database.sqlite} (copy the database from your PC)"; missing=1; }
[ "$missing" = 0 ] || exit 1

# NGINX's configuration, from bin/nginx, where each file's first line names where it goes. Installed only when it differs;
# if nginx -t refuses the result, every file goes back as it was, and NGINX is left untouched
if command -v nginx >/dev/null; then
    backup="$(mktemp -d)"
    changed=()

    for source in bin/nginx/*.conf; do
        target="$(head -n 1 "$source" | sed -nE 's|^# (/etc/nginx/[^:]+):.*|\1|p')"

        if [ -z "$target" ] || [ ! -d "$(dirname "$target")" ] || cmp -s "$source" "$target"; then
            continue
        fi

        [ -f "$target" ] && cp "$target" "$backup/$(basename "$target")"
        run_sudo install -m 644 "$source" "$target"
        changed+=("$target")
    done

    if [ "${#changed[@]}" -gt 0 ]; then
        if run_sudo nginx -t -q; then
            run_sudo systemctl reload nginx
            echo "NGINX reloaded with: ${changed[*]}"
        else
            for target in "${changed[@]}"; do
                if [ -f "$backup/$(basename "$target")" ]; then
                    run_sudo install -m 644 "$backup/$(basename "$target")" "$target"
                else
                    run_sudo rm -f "$target"
                fi
            done

            echo "NGINX refused the new configuration; the previous one is back in place."
        fi
    fi

    rm -rf "$backup"
fi

unit="$(mktemp)"
sed -e "s|@USER@|$(id -un)|g" -e "s|@DIR@|$dir|g" -e "s|@PORT@|$port|g" bin/pycharting.service > "$unit"
run_sudo install -m 644 "$unit" "/etc/systemd/system/$service"
rm -f "$unit"
run_sudo systemctl daemon-reload
run_sudo systemctl enable --quiet "$service"
run_sudo systemctl restart "$service"

for _ in $(seq 1 15); do
    if .venv/bin/python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:$port/health', timeout=2)" 2>/dev/null; then
        echo "$service is running on 127.0.0.1:$port"
        exit 0
    fi

    sleep 1
done

echo "$service did not answer on 127.0.0.1:$port. Recent logs:"
run_sudo journalctl -u "$service" -n 30 --no-pager
exit 1
