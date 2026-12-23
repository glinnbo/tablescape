; Part of the Windows installer (electron-builder takes build/installer.nsh by itself).
; (Glinn, 23 Dec 2026: "no clicks") An update runs without a window: no "for me or all users", no Finish. The app starts
; again by itself (--force-run). It stands here and not in the app, so an update started by an older version has it too.
; First it waits until Tablescape is closed (30 s at most): otherwise the installer ends it after about 2 s, also in
; the middle of saving. A first install asks as before.
!macro customInit
  ${if} ${isUpdated}
    SetSilent silent
    StrCpy $R8 0
    ${DoWhile} $R8 < 60
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R9
      ${if} $R9 != 0
        ${ExitDo}
      ${endIf}
      Sleep 500
      IntOp $R8 $R8 + 1
    ${Loop}
    ${nsProcess::Unload}
  ${endIf}
!macroend
