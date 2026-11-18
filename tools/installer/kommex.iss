#ifndef Version
  #define Version "0.1.0"
#endif

[Setup]
AppId={{A7E5B2C1-4D8F-4A61-9C3E-6B1F0E8D2A44}
AppName=Kommex
AppVersion={#Version}
AppPublisher=Kommex
DefaultDirName={autopf}\Kommex
DefaultGroupName=Kommex
DisableProgramGroupPage=yes
OutputDir=output
OutputBaseFilename=Kommex-Setup
SetupIconFile=output\kommex.ico
UninstallDisplayIcon={app}\kommex.ico
Compression=lzma2
SolidCompression=no
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LanguageDetectionMethod=uilanguage
CloseApplications=force
RestartApplications=no

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
Source: "output\Kommex.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\Microsoft.Web.WebView2.Core.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\Microsoft.Web.WebView2.WinForms.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\kommex.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\payload.bin"; DestDir: "{app}"; Flags: ignoreversion nocompression
Source: "output\key.bin"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "output\vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "output\qz-tray.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{group}\Kommex"; Filename: "{app}\Kommex.exe"; Parameters: "open"; IconFilename: "{app}\kommex.ico"
Name: "{autodesktop}\Kommex"; Filename: "{app}\Kommex.exe"; Parameters: "open"; IconFilename: "{app}\kommex.ico"

[Run]
Filename: "{tmp}\vc_redist.x64.exe"; Parameters: "/install /quiet /norestart"; StatusMsg: "Preparando o Windows..."; Flags: waituntilterminated
Filename: "{app}\Kommex.exe"; Parameters: "open"; Description: "Abrir o Kommex"; Flags: nowait postinstall skipifsilent; Check: ShouldOpenKommex

[UninstallRun]
Filename: "{app}\Kommex.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "KommexStop"

[Code]
var
  CompanyPage: TInputQueryWizardPage;
  InstallOk: Boolean;

function ShouldOpenKommex: Boolean;
begin
  Result := InstallOk;
end;

function ExistingData: Boolean;
begin
  Result := DirExists(ExpandConstant('{commonappdata}\Kommex\database'));
end;

procedure InitializeWizard;
begin
  CompanyPage := CreateInputQueryPage(wpSelectDir,
    'Empresa',
    'Os dados da empresa ficam neste computador.',
    'Esse nome aparece na entrada. As contas são criadas depois, dentro do Kommex.');
  CompanyPage.Add('Nome da empresa:', False);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := ExistingData and (PageID = CompanyPage.ID);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = CompanyPage.ID then
  begin
    if Trim(CompanyPage.Values[0]) = '' then
    begin
      MsgBox('Informe o nome da empresa.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function EscapeJson(Value: String): String;
begin
  StringChangeEx(Value, '\', '\\', True);
  StringChangeEx(Value, '"', '\"', True);
  StringChangeEx(Value, #13, '', True);
  StringChangeEx(Value, #10, '', True);
  Result := Value;
end;

procedure WriteSetupFile;
var
  Json: String;
  Path: String;
begin
  Path := ExpandConstant('{tmp}\setup.json');
  if ExistingData then
    Json := '{}'
  else
    Json := '{"organizationName":"' + EscapeJson(Trim(CompanyPage.Values[0])) + '"}';
  if not SaveStringToFile(Path, Json, False) then
    RaiseException('Não foi possível gravar os dados da empresa para a instalação.');
end;

function RunKommex(const Params: String): Integer;
var
  Code: Integer;
begin
  if not Exec(ExpandConstant('{app}\Kommex.exe'), Params, '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Code := -1;
  Result := Code;
end;

procedure InstallPrinting;
var
  Code: Integer;
begin
  WizardForm.StatusLabel.Caption := 'Instalando a impressão...';
  WizardForm.Update;
  Code := RunKommex('qz --installer "' + ExpandConstant('{tmp}\qz-tray.exe') + '"');
  if Code < 0 then
    MsgBox('A impressão não ficou pronta. As impressoras do Kommex dependem dela.', mbError, MB_OK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  WizardForm.StatusLabel.Caption := 'Protegendo os dados...';
  WizardForm.Update;
  WriteSetupFile;
  Code := RunKommex('seal --key "' + ExpandConstant('{tmp}\key.bin') + '" --setup "' + ExpandConstant('{tmp}\setup.json') + '"');
  if Code < 0 then
  begin
    MsgBox('Não foi possível proteger os dados.', mbError, MB_OK);
    Exit;
  end;
  if Code <> 0 then Exit;
  WizardForm.StatusLabel.Caption := 'Iniciando o Kommex...';
  WizardForm.Update;
  Code := RunKommex('install');
  if Code <> 0 then
  begin
    MsgBox('Não foi possível iniciar o Kommex.', mbError, MB_OK);
    Exit;
  end;
  InstallOk := True;
  InstallPrinting;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usUninstall then Exit;
  if DirExists(ExpandConstant('{commonappdata}\Kommex\database')) then
  begin
    if MsgBox('Remover também os dados da empresa deste computador? Essa ação não pode ser desfeita.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      SaveStringToFile(ExpandConstant('{commonappdata}\Kommex\remove-data'), '1', False);
  end
  else if FileExists(ExpandConstant('{commonappdata}\Kommex\server.url')) then
  begin
    if MsgBox('Desligar este computador da empresa?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      SaveStringToFile(ExpandConstant('{commonappdata}\Kommex\remove-data'), '1', False);
  end;
end;
