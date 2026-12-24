; Opened by hand over another version, the installer replaces it without asking
; anything and opens the app, like an update from inside the app.
!define MUI_CUSTOMFUNCTION_GUIINIT ReplaceInPlace

; Not the finish page: it is where the functions of the installer can be defined.
!macro NSIS_HOOK_PREFINISHPAGE
  Var OpenAfter

  Function ReplaceInPlace
    ReadRegStr $0 SHCTX "${UNINSTKEY}" "UninstallString"
    ${If} $0 != ""
    ${AndIf} $PassiveMode <> 1
      StrCpy $PassiveMode 1
      StrCpy $UpdateMode 1
      StrCpy $OpenAfter 1
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OpenAfter = 1
    Call RunMainBinary
  ${EndIf}
!macroend
