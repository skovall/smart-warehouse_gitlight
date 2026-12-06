# SmartWarehouse V5.8.5 — запуск

## Готовая сборка
Получите SmartWarehouse.exe из релиза команды. Запустите EXE и выберите режим: только компьютер, USB, Wi-Fi или установка Android. Для USB включите отладку и подтвердите разрешение на телефоне. Для Wi-Fi используйте IPv4 компьютера и порт 8000 в доверенной локальной сети.

## Сборка из исходников (Windows)
Установите Python 3.13, Node.js/npm, JDK 17, Android SDK Platform 35, Build-Tools и Platform-Tools. Задайте JAVA_HOME и ANDROID_HOME в текущем окружении. Запустите setup.bat, затем build.bat из корня проекта. Скрипт создаёт начальную базу из CSV, собирает APK, сервер и EXE. При повторной сборке перенесите server/warehouse_v2.db в резервную папку: скрипт намеренно не перезаписывает существующую базу. Запуск: release/SmartWarehouse.exe или start.bat.

Рабочая база готового приложения хранится в %LOCALAPPDATA%/SmartWarehouse. Не удаляйте её без резервной копии. Для Wi-Fi используйте меню приложения, а при необходимости allow_wifi.ps1 (частная сеть).

## Тесты
После установки Python-зависимостей установите pytest и httpx в виртуальное окружение и выполните python -m pytest tests. JS: node tests/test_address_order.js и node tests/test_cell_report.js.

## Git
Не коммитьте зависимости, базы, токены и сборки. Готовый EXE и APK публикуются отдельно в GitHub Releases.
