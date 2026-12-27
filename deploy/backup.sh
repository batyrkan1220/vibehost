#!/bin/sh
# Дайын болмаған көшірме .tmp атымен қалады, сондықтан .dump файлдары әрқашан толық.
umask 077
while true; do
  f="/backups/vibehost-$(date +%Y-%m-%d-%H%M).dump"
  if pg_dump -Fc -f "$f.tmp" && mv "$f.tmp" "$f"; then
    echo "көшірме дайын: $f"
    find /backups -name 'vibehost-*.dump' -mtime +13 -delete
  else
    echo "ҚАТЕ: көшірме жасалмады" >&2
    rm -f "$f.tmp"
  fi
  sleep 86400
done
