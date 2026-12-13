#!/usr/bin/env bash
# Установка Moat на чистый сервер Ubuntu 22.04/24.04 одной командой.
#
#   Вариант 1 — закрытый доступ только с ваших устройств через Tailscale (рекомендуется):
#       sudo bash deploy/install.sh
#   Вариант 2 — публичный сайт со своим доменом и HTTPS через Caddy:
#       sudo DOMAIN=moat.example.kg bash deploy/install.sh
#
# Запускать из папки проекта (там, где лежит docker-compose.yml).
set -euo pipefail

say()  { printf '\n\033[1;35m==>\033[0m %s\n' "$*"; }
fail() { printf '\n\033[1;31mОшибка:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fail "запустите через sudo"
[[ -f docker-compose.yml ]] || fail "запустите скрипт из папки проекта: cd moat && sudo bash deploy/install.sh"
. /etc/os-release
[[ "${ID:-}" == "ubuntu" || "${ID_LIKE:-}" == *debian* ]] || fail "скрипт рассчитан на Ubuntu/Debian"

DOMAIN="${DOMAIN:-}"

say "Обновляем пакеты"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl ufw openssl >/dev/null

# Сборка интерфейса внутри Docker требует памяти: на маленьких серверах добавляем swap
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if (( mem_mb < 3000 )) && ! swapon --show | grep -q .; then
  say "Памяти ${mem_mb} МБ — добавляем swap 2 ГБ"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null; then
  say "Ставим Docker"
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
systemctl enable --now docker >/dev/null

if [[ ! -f .env ]]; then
  say "Создаём .env"
  read -r -p "Ваш email для SEC (обязателен для их API): " email
  [[ "$email" == *@* ]] || fail "нужен email"
  password=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)
  cp .env.example .env
  sed -i "s|^APP_PASSWORD=.*|APP_PASSWORD=${password}|" .env
  sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -hex 32)|" .env
  sed -i "s|^SEC_USER_AGENT=.*|SEC_USER_AGENT=Moat personal screener ${email}|" .env
  sed -i "s|^DEMO_MODE=.*|DEMO_MODE=false|" .env
  chmod 600 .env
  NEW_PASSWORD="$password"
fi

say "Настраиваем файрвол"
ufw allow OpenSSH >/dev/null
if [[ -n "$DOMAIN" ]]; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi
ufw --force enable >/dev/null

say "Собираем и запускаем приложение (5–10 минут при первой сборке)"
docker compose up -d --build

for _ in {1..60}; do
  curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break
  sleep 3
done
curl -fsS http://127.0.0.1:8000/api/health >/dev/null || fail "приложение не ответило. Логи: docker compose logs --tail 100"

if [[ -n "$DOMAIN" ]]; then
  say "Ставим Caddy — HTTPS-сертификат он получит сам"
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    encode gzip
    reverse_proxy 127.0.0.1:8000
}
EOF
  systemctl reload caddy || systemctl restart caddy
  URL="https://${DOMAIN}"
else
  say "Ставим Tailscale — приложение будет видно только на ваших устройствах"
  command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh >/dev/null
  echo "Откройте ссылку ниже и войдите в Tailscale (тем же аккаунтом, что на телефоне):"
  tailscale up
  tailscale serve --bg 8000 >/dev/null
  URL="https://$(tailscale status --json | python3 -c 'import json,sys;print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
fi

say "Готово"
echo "Адрес:  ${URL}"
if [[ -n "${NEW_PASSWORD:-}" ]]; then
  echo "Пароль: ${NEW_PASSWORD}   (сохраните его — он есть только в файле .env на сервере)"
fi
echo "Первая загрузка данных идёт 15–40 минут; ход виден на странице «Данные»."
echo "Логи: docker compose logs -f    Обновление: git pull или новые файлы, затем docker compose up -d --build"
