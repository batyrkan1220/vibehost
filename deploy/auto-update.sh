#!/usr/bin/env bash
# GitHub-тағы main бұтағын 10 секунд сайын тексеріп, жаңа нұсқаны қояды. Іске қосылмаса, бұрынғысына қайтарады.
# Орнату: bash deploy/auto-update.sh install (install.sh өзі шақырады). Журнал: journalctl -u tapcloud-update -n 50
set -Eeuo pipefail
main() {
  local dir="${TAPCLOUD_DIR:-/opt/tapcloud}" state="${TAPCLOUD_STATE:-/var/lib/tapcloud}" old new changed
  if [ "${1:-}" = install ]; then
    cat > /etc/systemd/system/tapcloud-update.service <<UNIT
[Unit]
Description=TapCloud auto update
After=docker.service network-online.target
[Service]
Type=oneshot
# 10 секунд сайын іске қосылған сайын журналға «Starting/Finished» жазылмасын.
LogLevelMax=notice
SyslogLevel=notice
ExecStart=/bin/bash $dir/deploy/auto-update.sh
TimeoutStartSec=30min
Nice=10
UNIT
    cat > /etc/systemd/system/tapcloud-update.timer <<UNIT
[Unit]
Description=TapCloud auto update timer
[Timer]
OnActiveSec=10s
OnBootSec=1min
OnUnitInactiveSec=10s
AccuracySec=1s
[Install]
WantedBy=timers.target
UNIT
    systemctl daemon-reload; systemctl enable tapcloud-update.timer; systemctl restart tapcloud-update.timer; return
  fi
  mkdir -p "$state"
  # Қолмен орнату жүріп жатса, кедергі жасамаймыз.
  exec 9>"$state/lock"; flock -n 9 || return 0
  cd "$dir"
  timeout 60 git fetch -q origin main || { echo "GitHub-қа қосыла алмадық, кейін қайталаймыз"; return 0; }
  old=$(git rev-parse HEAD); new=$(git rev-parse origin/main)
  [ "$old" != "$new" ] || return 0
  [ "$(cat "$state/bad" 2>/dev/null)" != "$new" ] || return 0
  changed=$(git diff --name-only "$old" "$new")
  echo "Жаңа нұсқа: ${old:0:7} -> ${new:0:7}"
  git reset -q --hard "$new"
  # Алдымен жинаймыз: жиналмаса, жұмыс істеп тұрған нұсқаға тимейміз.
  if docker compose build -q && start "$changed"; then
    echo "Дайын: ${new:0:7}"; rm -f "$state/bad"
    # Осы скрипттің өзі өзгерсе, таймерін де жаңартамыз.
    if grep -qx deploy/auto-update.sh <<< "$changed" && [ -d /run/systemd/system ]; then bash deploy/auto-update.sh install || true; fi
  else
    echo "ҚАТЕ: ${new:0:7} іске қосылмады, ${old:0:7} қайтарылады"; echo "$new" > "$state/bad"
    git reset -q --hard "$old"; docker compose build -q && start "$changed"
  fi
  docker image prune -f >/dev/null; docker builder prune -f --filter until=72h >/dev/null 2>&1 || true
}
start() {
  docker compose up -d --remove-orphans --wait --wait-timeout 180 || return 1
  # Бұл файлдар контейнерге тікелей қосылған, өзгерсе қайта іске қосу керек.
  if grep -qE '^deploy/(Caddyfile|backup\.sh)$' <<< "$1"; then docker compose restart caddy backup; fi
}
main "$@"
