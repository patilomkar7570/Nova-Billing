[Setup]
AppId={{8D6B4F7E-9B1A-4D2E-8C91-5E2A1F7B9D01}
AppName=RealAsset Billing
AppVersion=0.0
AppPublisher=Apex Realty
DefaultDirName={autopf}\RealAsset Billing
DefaultGroupName=RealAsset Billing
AllowNoIcons=yes
OutputDir=..\release
OutputBaseFilename=RealAssetBilling_Setup
SetupIconFile=app.ico
Compression=lzma
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\desktop\dist_bin\RealAssetBilling.exe"; DestDir: "{app}"; DestName: "RealAssetBilling.exe"; Flags: ignoreversion
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\RealAsset Billing"; Filename: "{app}\RealAssetBilling.exe"; IconFilename: "{app}\app.ico"
Name: "{group}\Uninstall RealAsset Billing"; Filename: "{uninstallexe}"
Name: "{autodesktop}\RealAsset Billing"; Filename: "{app}\RealAssetBilling.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Run]
Filename: "netsh.exe"; Parameters: "advfirewall firewall add rule name=""Apex Realty Local HTTP"" dir=in action=allow protocol=TCP localport=48787 profile=private"; Flags: runhidden; StatusMsg: "Configuring private network firewall rule (HTTP 48787)..."
Filename: "netsh.exe"; Parameters: "advfirewall firewall add rule name=""Apex Realty Local HTTPS"" dir=in action=allow protocol=TCP localport=48443 profile=private"; Flags: runhidden; StatusMsg: "Configuring private network firewall rule (HTTPS 48443)..."
Filename: "{app}\RealAssetBilling.exe"; Description: "{cm:LaunchProgram,RealAsset Billing}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Apex Realty Local HTTP"""; Flags: runhidden; RunOnceId: "RemoveFwHttp"
Filename: "netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Apex Realty Local HTTPS"""; Flags: runhidden; RunOnceId: "RemoveFwHttps"
