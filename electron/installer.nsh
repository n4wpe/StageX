; StageX HUD — Smart Existing-Installation Detection & In-Place Update Flow (NSIS)
; Included by electron-builder via nsis.include in electron-builder.yml.
; Fresh installs keep the normal setup wizard; existing installations are
; automatically detected and switched into an in-place update flow that skips
; install-mode selection, pre-targets the existing directory, preserves all
; user data (%APPDATA%\stagex-hud), and refreshes shortcuts cleanly.

!ifndef BUILD_UNINSTALLER
  !include "LogicLib.nsh"
  !include "nsDialogs.nsh"
  !include "WinMessages.nsh"

  ; Declare globals at top level (before installer.nsi includes assistedInstaller.nsh,
  ; which expands customWelcomePage and customInstallMode before customHeader runs).
  Var StageX_ExistingInstall
  Var StageX_ExistingDir
  Var StageX_ExistingVersion
  Var StageX_ExistingScope
  Var StageX_IsZh
  Var StageX_UpdateDialog
  Var StageX_UpdateHeader
  Var StageX_UpdateInfo
  Var StageX_UpdateNote
  Var StageX_VersionLine

  !macro STAGEX_CHECK_EXISTING_DIR _DIR _REG_ROOT
    ${If} $StageX_ExistingInstall != "1"
      StrCpy $R0 "${_DIR}"
      ${If} $R0 != ""
        ; Strip a single trailing backslash if present
        StrCpy $R1 $R0 1 -1
        ${If} $R1 == "\"
          StrCpy $R0 $R0 -1
        ${EndIf}
        ${If} $R0 != ""
        ${AndIf} ${FileExists} "$R0\${APP_EXECUTABLE_FILENAME}"
          StrCpy $StageX_ExistingInstall "1"
          StrCpy $StageX_ExistingDir "$R0"
          StrCpy $StageX_ExistingScope "${_REG_ROOT}"
          ReadRegStr $StageX_ExistingVersion ${_REG_ROOT} "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customInit
    StrCpy $StageX_ExistingInstall "0"
    StrCpy $StageX_ExistingDir ""
    StrCpy $StageX_ExistingVersion ""
    StrCpy $StageX_ExistingScope ""
    StrCpy $StageX_IsZh "0"
    ${If} $LANGUAGE == 2052
      StrCpy $StageX_IsZh "1"
    ${EndIf}

    ; 1. Check standard electron-builder registry entries (per-user first, then per-machine)
    ReadRegStr $R2 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$R2" HKCU

    ReadRegStr $R2 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$R2" HKLM

    ; 2. Check uninstall registry entries as fallback
    ReadRegStr $R2 HKCU "${UNINSTALL_REGISTRY_KEY}" "InstallLocation"
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$R2" HKCU

    ReadRegStr $R2 HKLM "${UNINSTALL_REGISTRY_KEY}" "InstallLocation"
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$R2" HKLM

    ; 3. Check common default install folders in case an older copy lacks registry metadata
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$LOCALAPPDATA\Programs\StageX HUD" HKCU
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$LOCALAPPDATA\Programs\stagex-hud" HKCU
    !insertmacro STAGEX_CHECK_EXISTING_DIR "$PROGRAMFILES64\StageX HUD" HKLM

    ${If} $StageX_ExistingInstall == "1"
      StrCpy $INSTDIR "$StageX_ExistingDir"
    ${EndIf}
  !macroend

  !macro customInstallMode
    ${If} $StageX_ExistingInstall == "1"
      ; Preserve existing install scope and skip the "All Users / Only for me" prompt
      ${If} $StageX_ExistingScope == "HKLM"
        StrCpy $isForceMachineInstall "1"
      ${Else}
        StrCpy $isForceCurrentInstall "1"
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customWelcomePage
    PageEx custom
      PageCallbacks StageX_UpdatePagePre StageX_UpdatePageLeave
      Caption " "
    PageExEnd

    Function StageX_UpdatePagePre
      ; Skip this update screen on fresh installs or on the elevated inner UAC instance
      ${If} ${UAC_IsInnerInstance}
      ${OrIf} $StageX_ExistingInstall != "1"
        Abort
      ${EndIf}

      ${If} $StageX_IsZh == "1"
        !insertmacro MUI_HEADER_TEXT "更新 ${PRODUCT_NAME}" "检测到已安装版本，将直接进行覆盖更新"
      ${Else}
        !insertmacro MUI_HEADER_TEXT "Update ${PRODUCT_NAME}" "Existing installation detected — updating in place"
      ${EndIf}

      ${If} $StageX_ExistingVersion == ""
        ${If} $StageX_IsZh == "1"
          StrCpy $StageX_VersionLine "版本：已安装版本  →  v${VERSION}"
        ${Else}
          StrCpy $StageX_VersionLine "Version: Installed version  →  v${VERSION}"
        ${EndIf}
      ${ElseIf} $StageX_ExistingVersion == "${VERSION}"
        ${If} $StageX_IsZh == "1"
          StrCpy $StageX_VersionLine "版本：v$StageX_ExistingVersion（已是当前版本，将直接覆盖更新 / 修复）"
        ${Else}
          StrCpy $StageX_VersionLine "Version: v$StageX_ExistingVersion (already installed — updating / repairing in place)"
        ${EndIf}
      ${Else}
        ${If} $StageX_IsZh == "1"
          StrCpy $StageX_VersionLine "版本：v$StageX_ExistingVersion  →  v${VERSION}"
        ${Else}
          StrCpy $StageX_VersionLine "Version: v$StageX_ExistingVersion  →  v${VERSION}"
        ${EndIf}
      ${EndIf}

      nsDialogs::Create 1018
      Pop $StageX_UpdateDialog
      ${If} $StageX_UpdateDialog == error
        Abort
      ${EndIf}

      ${If} $StageX_IsZh == "1"
        ${NSD_CreateLabel} 0u 4u 296u 22u "已在您的电脑上检测到 ${PRODUCT_NAME}。安装程序将直接更新现有安装，不会重复创建新的安装副本。"
        Pop $StageX_UpdateHeader

        ${NSD_CreateLabel} 0u 34u 296u 44u "$StageX_VersionLine$\r$\n$\r$\n安装目录：$StageX_ExistingDir"
        Pop $StageX_UpdateInfo

        ${NSD_CreateLabel} 0u 88u 296u 48u "您已保存的战队、选手、HUD 布局、素材、全局热键及 CS2 GSI 配置将被完整保留。$\r$\n$\r$\n如果 ${PRODUCT_NAME} 正在后台或系统托盘中运行，更新时会自动提示关闭。点击「更新」继续。"
        Pop $StageX_UpdateNote

        GetDlgItem $R0 $HWNDPARENT 1
        SendMessage $R0 ${WM_SETTEXT} 0 "STR:更新(&U)"
      ${Else}
        ${NSD_CreateLabel} 0u 4u 296u 22u "${PRODUCT_NAME} is already installed on this PC. Setup will apply this update directly instead of performing a fresh install."
        Pop $StageX_UpdateHeader

        ${NSD_CreateLabel} 0u 34u 296u 44u "$StageX_VersionLine$\r$\n$\r$\nLocation: $StageX_ExistingDir"
        Pop $StageX_UpdateInfo

        ${NSD_CreateLabel} 0u 88u 296u 48u "All saved teams, players, HUD layouts, uploaded media, global hotkeys, and CS2 GSI settings will be preserved automatically.$\r$\n$\r$\nIf ${PRODUCT_NAME} is running in the system tray, Setup will close it before updating. Click Update to continue."
        Pop $StageX_UpdateNote

        GetDlgItem $R0 $HWNDPARENT 1
        SendMessage $R0 ${WM_SETTEXT} 0 "STR:&Update"
      ${EndIf}

      nsDialogs::Show
    FunctionEnd

    Function StageX_UpdatePageLeave
      ${If} $StageX_ExistingInstall == "1"
        StrCpy $INSTDIR "$StageX_ExistingDir"
      ${EndIf}
    FunctionEnd
  !macroend
!endif
