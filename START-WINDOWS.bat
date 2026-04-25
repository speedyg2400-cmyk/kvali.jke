@echo off
title Kvali..Jke
echo Starter Kvali..Jke...
echo.
if not exist node_modules (
  echo Installerer pakker foerste gang...
  npm install
)
set OPEN_BROWSER=1
npm start
pause
