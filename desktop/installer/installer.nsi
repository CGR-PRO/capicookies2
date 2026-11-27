; ---------------------------------------------------------------------------
; Instalador Windows — Agenda & Finanças
; Compilado com makensis (Linux ou Windows). Instala por usuário (sem pedir
; administrador), cria atalhos e um desinstalador. Os dados do usuário ficam em
; %APPDATA%\Agenda & Finanças\dados e NUNCA são apagados ao atualizar/desinstalar.
; ---------------------------------------------------------------------------
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!ifndef VERSION
  !error "Defina -DVERSION=x.y.z"
!endif
!ifndef SRCDIR
  !error "Defina -DSRCDIR=caminho/para/win-unpacked"
!endif
!ifndef OUTFILE
  !define OUTFILE "Agenda-Financas-Setup-${VERSION}-win-x64.exe"
!endif

!define APPNAME "Agenda & Finanças"
!define EXENAME "AgendaFinancas.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgendaFinancas"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\Agenda Financas"
InstallDirRegKey HKCU "Software\AgendaFinancas" "InstallDir"
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1046 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1046 "FileDescription" "Instalador do ${APPNAME}"
VIAddVersionKey /LANG=1046 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1046 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1046 "LegalCopyright" "Uso pessoal e familiar"
VIAddVersionKey /LANG=1046 "CompanyName" "${APPNAME}"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

!define MUI_ICON "..\..\build\icon.ico"
!define MUI_UNICON "..\..\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o ${APPNAME} agora"
!define MUI_WELCOMEPAGE_TEXT "Este assistente vai instalar o ${APPNAME} ${VERSION}.$\r$\n$\r$\nSe você já usa o app, seus dados são mantidos: eles ficam guardados separadamente e não são apagados na atualização.$\r$\n$\r$\nFeche o ${APPNAME} antes de continuar."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Este instalador é para Windows 64 bits."
    Abort
  ${EndIf}
FunctionEnd

; Pede para fechar o app se estiver aberto (os arquivos estariam em uso).
!macro CloseApp
  retry:
  ClearErrors
  FileOpen $0 "$INSTDIR\${EXENAME}" a
  ${If} ${Errors}
    ${If} ${FileExists} "$INSTDIR\${EXENAME}"
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Feche o ${APPNAME} e clique em Repetir." IDRETRY retry
      Abort
    ${EndIf}
  ${Else}
    FileClose $0
  ${EndIf}
!macroend

Section "Instalar"
  SetShellVarContext current
  !insertmacro CloseApp
  ; Atualização: remove só os arquivos do programa (nunca os dados do usuário).
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"

  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}\Desinstalar ${APPNAME}.lnk" "$INSTDIR\Desinstalar.exe"

  WriteRegStr HKCU "Software\AgendaFinancas" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\AgendaFinancas"
  MessageBox MB_ICONINFORMATION "O ${APPNAME} foi removido.$\r$\n$\r$\nSeus dados continuam guardados em:$\r$\n$APPDATA\${APPNAME}\dados$\r$\n$\r$\nApague essa pasta manualmente se quiser removê-los."
SectionEnd
