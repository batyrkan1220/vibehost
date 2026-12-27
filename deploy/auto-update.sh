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
  switch_domain "$state" || true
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
# Уақытша sslip.io адресінен deploy/domain файлындағы нағыз доменге бір рет көшіреді.
# Тек уақытша адрес тұрса ғана істейді: қолмен қойылған доменге ешқашан тимейді. Ашылмаса, бұрынғысын қайтарады.
switch_domain() {
  local state="$1" want cur ip d code=000 i
  want=$(tr -d '[:space:]' < deploy/domain 2>/dev/null) || return 0
  [[ $want =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] && [ -f .env ] || return 0
  cur=$(sed -n 's/^PLATFORM_DOMAIN=//p' .env); ip=$(sed -n 's/^SERVER_IP=//p' .env)
  [[ $cur == *.sslip.io ]] && [ -n "$ip" ] || return 0
  # Сәтсіз болса, бір сағаттан кейін ғана қайталаймыз: сертификат берушінің шегіне тірелмеу үшін.
  [ -z "$(find "$state/domain-failed" -mmin -60 2>/dev/null)" ] || return 0
  for d in "$want" "www.$want" "tekseru.$want"; do
    getent ahostsv4 "$d" | grep -q "^$ip " || return 0
  done
  echo "Домен ауысады: $cur -> $want"
  cp -p .env "$state/env.before-domain"
  sed -i "s|^PLATFORM_DOMAIN=.*|PLATFORM_DOMAIN=$want|; s|^SITES_DOMAIN=.*|SITES_DOMAIN=$want|" .env
  if start ""; then
    for i in $(seq 1 45); do code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$want/" || true); [ "$code" = 200 ] && break; sleep 4; done
  fi
  if [ "$code" = 200 ]; then echo "Домен дайын: https://$want"; return 0; fi
  echo "ҚАТЕ: https://$want ашылмады ($code), $cur қайтарылады"; docker compose logs --tail 20 caddy app || true
  cp -p "$state/env.before-domain" .env; touch "$state/domain-failed"; start "" || true
}
main "$@"
