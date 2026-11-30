@echo off
setlocal

set "VSDEVCMD=%ProgramFiles%\Microsoft Visual Studio\2022\Community\Common7\Tools\VsDevCmd.bat"
if not exist "%VSDEVCMD%" set "VSDEVCMD=%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat"
if not exist "%VSDEVCMD%" set "VSDEVCMD=%ProgramFiles%\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat"

if not exist "%VSDEVCMD%" (
  echo Visual Studio C++ Build Tools were not found.
  echo Install "Desktop development with C++" from the Visual Studio Installer.
  exit /b 1
)

call "%VSDEVCMD%" -arch=x64
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
rem A dev run has an identity of its own (saved data, install id, sign-ins,
rem autostart entry), so it never touches the installed PlayCounter.
rem "pc2": a second PlayCounter next to the first, to try what needs two PCs
rem (an account on two PCs). Its own identifier (saved data, install id and
rem sign-in of its own), dev server port and build folder, so both run at once.
rem The account lists it under this PC's name with -PC2.
if /i "%~1"=="pc2" (
  set "CARGO_TARGET_DIR=%~dp0..\apps\desktop\src-tauri\target\pc2"
  set "COMPUTERNAME=%COMPUTERNAME%-PC2"
  corepack pnpm --filter @playcounter/desktop tauri dev --config src-tauri/tauri.dev.conf.json --config src-tauri/tauri.pc2.conf.json
) else (
  corepack pnpm --filter @playcounter/desktop tauri dev --config src-tauri/tauri.dev.conf.json
)
