#!/bin/sh
# Клиент кодының сервердің өзіне, ішкі желіге және спам портына шығуын жабады.
# Орнату (бір рет, root): sh deploy/firewall.sh install
set -eu
NET=10.200.0.0/14

apply() {
  iptables -w -N VH-FWD 2>/dev/null || iptables -w -F VH-FWD
  iptables -w -A VH-FWD -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  iptables -w -A VH-FWD -d "$NET" -j RETURN          # бір жобаның ішкі байланысы; жобалар арасын Docker өзі бөледі
  for d in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 100.64.0.0/10; do iptables -w -A VH-FWD -d "$d" -j DROP; done
  iptables -w -A VH-FWD -p tcp --dport 25 -j DROP
  iptables -w -A VH-FWD -j RETURN
  iptables -w -N DOCKER-USER 2>/dev/null || true
  iptables -w -C DOCKER-USER -s "$NET" -j VH-FWD 2>/dev/null || iptables -w -I DOCKER-USER -s "$NET" -j VH-FWD

  iptables -w -N VH-IN 2>/dev/null || iptables -w -F VH-IN
  iptables -w -A VH-IN -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  iptables -w -A VH-IN -j DROP                        # SSH және сервердің басқа порттары
  iptables -w -C INPUT -s "$NET" -j VH-IN 2>/dev/null || iptables -w -I INPUT -s "$NET" -j VH-IN
  echo "ереже қосылды"
}

if [ "${1:-}" = install ]; then
  install -m 755 "$0" /usr/local/sbin/vibehost-firewall
  cat > /etc/systemd/system/vibehost-firewall.service <<UNIT
[Unit]
Description=TapCloud firewall
After=docker.service
PartOf=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/vibehost-firewall
[Install]
WantedBy=multi-user.target docker.service
UNIT
  systemctl daemon-reload
  systemctl enable --now vibehost-firewall
else
  apply
fi
