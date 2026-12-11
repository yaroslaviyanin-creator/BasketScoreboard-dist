#!/bin/bash
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "Не найден python3. Установите: xcode-select --install"
  read -n 1 -s -r -p "Нажмите любую клавишу..."; exit 1
fi
exec python3 server.py
