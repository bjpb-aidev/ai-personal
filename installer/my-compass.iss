; Inno Setup script for My Compass. Built by scripts/package.mjs, which passes AppVersion and SourceDir.
; Installs per user (no administrator rights needed). Uninstalling keeps the user's data in %LOCALAPPDATA%\My Compass.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\build\package"
#endif

[Setup]
AppId={{8F3C2A51-6B7E-4D2A-9C1F-4E5B6A7D8C90}
AppName=My Compass
AppVersion={#AppVersion}
AppVerName=My Compass {#AppVersion}
AppPublisher=Bernard
DefaultDirName={localappdata}\Programs\My Compass
DefaultGroupName=My Compass
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputBaseFilename=My-Compass-Setup-{#AppVersion}
SetupIconFile=my-compass.ico
UninstallDisplayIcon={app}\my-compass.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "{#SourceDir}\My Compass.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\my-compass.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\README.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme
Source: "{#SourceDir}\web\*"; DestDir: "{app}\web"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; Old screen files from an earlier version
Type: filesandordirs; Name: "{app}\web"

[Icons]
Name: "{group}\My Compass"; Filename: "{app}\My Compass.exe"; WorkingDir: "{app}"; IconFilename: "{app}\my-compass.ico"
Name: "{group}\My Compass data folder"; Filename: "{localappdata}\My Compass"
Name: "{group}\Uninstall My Compass"; Filename: "{uninstallexe}"
Name: "{userdesktop}\My Compass"; Filename: "{app}\My Compass.exe"; WorkingDir: "{app}"; IconFilename: "{app}\my-compass.ico"; Tasks: desktopicon

[Dirs]
Name: "{localappdata}\My Compass"

[Run]
Filename: "{app}\My Compass.exe"; Description: "Start My Compass now"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Stop a running copy before files are removed
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM ""My Compass.exe"""; Flags: runhidden; RunOnceId: "StopMyCompass"
