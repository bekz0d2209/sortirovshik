@echo off
chcp 65001 >nul
rem Мост «Сортировщик» на ПК (Windows). Телефон и ПК должны быть в одной Wi-Fi сети.
rem Первый раз:  npm i -g @anthropic-ai/claude-code @openai/codex
rem              claude      (войти подпиской, потом /exit)
rem              codex login (войти ChatGPT)
echo IP этого ПК (вписать в приложение как http://IP:8787):
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo    %%a
node "%~dp0bridge.js" --lan
pause
