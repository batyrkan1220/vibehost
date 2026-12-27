#!/usr/bin/env bash
# TapCloud-ты таза Ubuntu серверіне орнату. Қайта іске қосу қауіпсіз: деректер мен кілттер сақталады.
#   bash install.sh                               уақытша адреспен (домен алғанша)
#   bash install.sh tapcloud.dev                  бір домен: сайттар аты.tapcloud.dev болады
#   bash install.sh tapcloud.dev tapcloud.site    екі домен: сайттар бөлек доменде (сенімдірек)
#   bash install.sh update                        жаңа нұсқаны қою, домен өзгермейді
# Бәрі функция ішінде: жүктеу жартысында үзілсе, скрипттің жартысы орындалып кетпейді.
set -Eeuo pipefail
main() {
  local dir=/opt/tapcloud repo=https://github.com/batyrkan1220/vibehost.git platform="${1:-}" sites="${2:-}" ip env
  say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
  die() { printf '\n\033[31mҚАТЕ: %s\033[0m\n' "$*" >&2; exit 1; }
  trap 'printf "\n\033[31mОрнату осы жерде тоқтады (жол %s). Соңғы 20 жолды Claude-қа жіберіңіз.\033[0m\n" "$LINENO" >&2' ERR
  [ "$(id -u)" = 0 ] || die "root болып кіріңіз"
  . /etc/os-release; [ "$ID" = ubuntu ] || die "Ubuntu керек, мұнда: $PRETTY_NAME"
  env=$dir/.env
  if [ "$platform" = update ]; then [ -f "$env" ] || die "әлі орнатылмаған"; platform=; sites=; fi
  if [ -n "$platform" ]; then
    sites="${sites:-$platform}"
    for d in "$platform" "$sites"; do [[ $d =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || die "домен дұрыс емес: $d"; done
    [[ $sites != *".$platform" ]] || die "сайттар домені платформаның субдомені бола алмайды"
  fi
  if [ ! -d "$dir" ] && ss -Hltn '( sport = :80 or sport = :443 )' | grep -q .; then die "80 не 443 порты бос емес. Бұл серверде басқа жоба тұр ма?"; fi

  say "1/5 Жүйе"
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  # Жаңа серверде автоматты жаңарту apt-ты ұстап тұрады, сондықтан күтеміз.
  apt-get -o DPkg::Lock::Timeout=300 update -q
  apt-get -o DPkg::Lock::Timeout=300 install -yq ca-certificates curl git openssl ufw unattended-upgrades
  if ! swapon --show | grep -q . && [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 6000000 ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    echo 'vm.swappiness=10' > /etc/sysctl.d/60-tapcloud.conf; sysctl -q -p /etc/sysctl.d/60-tapcloud.conf
  fi

  say "2/5 Docker"
  if [ ! -f /etc/docker/daemon.json ]; then
    mkdir -p /etc/docker
    # Логтар дискіні толтырмайды; Docker желілері сервердің 172.16 ішкі желісімен қақтығыспайды.
    echo '{"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3"},"default-address-pools":[{"base":"10.90.0.0/16","size":24}],"bip":"10.89.0.1/24"}' > /etc/docker/daemon.json
  fi
  if ! docker compose version >/dev/null 2>&1; then
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
    apt-get -o DPkg::Lock::Timeout=300 update -q
    apt-get -o DPkg::Lock::Timeout=300 install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  systemctl enable --now docker

  say "3/5 Брандмауэр"
  # SSH порты өзгертілген болса, соны ашамыз, әйтпесе өзімізді сыртта қалдырамыз.
  for p in $( (sshd -T 2>/dev/null || true) | awk '$1=="port"{print $2}') 22; do ufw allow "$p/tcp" >/dev/null; done
  ufw allow 80/tcp >/dev/null; ufw allow 443 >/dev/null; ufw --force enable

  say "4/5 TapCloud коды мен баптауы"
  # Автоматты жаңарту дәл қазір жүріп жатса, біткенін күтеміз.
  mkdir -p /var/lib/tapcloud; exec 9>/var/lib/tapcloud/lock; flock -w 900 9 || die "жаңарту ұзақ жүріп жатыр, кейінірек қайталаңыз"
  if [ -d "$dir/.git" ]; then git -C "$dir" pull --ff-only -q; else git clone -q "$repo" "$dir"; fi
  cd "$dir"
  ip=$(curl -4fsS --max-time 10 https://api.ipify.org || true)
  [[ $ip =~ ^[0-9]+(\.[0-9]+){3}$ ]] || ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
  put() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
  if [ ! -f .env ]; then
    (umask 077; cp .env.example .env); chmod 600 .env
    put POSTGRES_PASSWORD "$(openssl rand -hex 24)"; put SECRETS_KEY "$(openssl rand -hex 32)"
    put SERVER_REGION "Алматы, Казахстан"; put ACME_EMAIL "${ACME_EMAIL:-admin@${ip//./-}.sslip.io}"
    # Домен алғанша: IP-ге сілтейтін дайын адрестер. Екеуі екі бөлек домен, қауіпсіздік шарты сақталады.
    [ -n "$platform" ] || { platform="${ip//./-}.sslip.io"; sites="${ip//./-}.nip.io"; }
  fi
  put SERVER_IP "$ip"
  if [ -n "$platform" ]; then put PLATFORM_DOMAIN "$platform"; put SITES_DOMAIN "$sites"; fi
  platform=$(sed -n 's/^PLATFORM_DOMAIN=//p' .env); sites=$(sed -n 's/^SITES_DOMAIN=//p' .env)
  mkdir -p backups/clients
  for d in "$platform" "www.$platform" "tekseru.$sites"; do
    getent ahostsv4 "$d" | grep -q "^$ip " || echo "НАЗАР: $d әлі $ip адресіне қарамайды. DNS түзелгенше ол ашылмайды."
  done

  say "5/5 Іске қосу (бірінші рет 3–6 минут)"
  docker compose up -d --build --remove-orphans
  docker image prune -f >/dev/null
  bash deploy/auto-update.sh install
  local code=000 i
  for i in $(seq 1 30); do code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$platform/" || true); [ "$code" = 200 ] && break; sleep 4; done
  docker compose ps
  if [ "$code" = 200 ]; then printf '\n\033[32mДАЙЫН: https://%s\033[0m\nКлиент сайттары: https://<аты>.%s\n' "$platform" "$sites"
  else printf '\nСервистер қосылды, бірақ https://%s әлі ашылмады (%s). Соңғы жазбалар:\n' "$platform" "$code"; docker compose logs --tail 25 caddy app; fi
}
main "$@"
