#!/bin/bash
# Раздаёт папку проекта статическим сервером на порту 8080 (доступен из локальной сети).
cd "$(dirname "$0")" || exit 1
PORT=8080
IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
echo "Мак:   http://localhost:$PORT/lab/000-hello/"
[ -n "$IP" ] && echo "iPad:  http://$IP:$PORT/lab/000-hello/"
echo "Остановить: Ctrl+C"
exec python3 -m http.server $PORT --bind 0.0.0.0
