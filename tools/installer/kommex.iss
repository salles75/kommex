#ifndef Version
  #define Version "1.0.1"
#endif

[Setup]
AppId={{A7E5B2C1-4D8F-4A61-9C3E-6B1F0E8D2A44}
AppName=Kommex
AppVersion={#Version}
AppPublisher=Kommex
DefaultDirName={autopf}\Kommex
DefaultGroupName=Kommex
DisableProgramGroupPage=yes
DisableDirPage=auto
OutputDir=output
OutputBaseFilename=Kommex-Setup
SetupIconFile=output\kommex.ico
UninstallDisplayIcon={app}\kommex.ico
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
LZMADictionarySize=65536
LZMANumFastBytes=273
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
Source: "output\payload.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\key.bin"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "output\cloud.json"; DestDir: "{tmp}"; Flags: deleteafterinstall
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
  ModePage: TInputOptionWizardPage;
  InstallOk: Boolean;
  PrincipalMode: Boolean;

function ShouldOpenKommex: Boolean;
begin
  Result := InstallOk;
end;

function ExistingData: Boolean;
begin
  Result := FileExists(ExpandConstant('{commonappdata}\Kommex\seal.bin')) or DirExists(ExpandConstant('{commonappdata}\Kommex\database'));
end;

procedure StopInstalledKommex;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop Kommex', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop KommexPostgres', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Kommex.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure InitializeWizard;
begin
  PrincipalMode := True;
  if ExistingData then
    WizardForm.WelcomeLabel2.Caption :=
      'O Kommex já está neste computador. Este instalador atualiza o programa para a versão nova e mantém os dados da empresa, o banco local e a escolha de computador principal.';
  ModePage := CreateInputOptionPage(wpSelectDir,
    'Computador',
    'O banco fica neste computador e não aparece para quem usa o sistema.',
    'Ninguém precisa informar endereço de banco.' + #13#10 + #13#10 +
    'Computador principal: concentra o sistema. Os outros computadores enviam para ele o que foi criado, com o mesmo identificador. Só este computador publica na nuvem.' + #13#10 + #13#10 +
    'Outro computador: continua no banco local quando a rede cai. Quando o principal volta, envia o que foi feito sem trocar o identificador e sem substituir um cadastro diferente.',
    True, False);
  ModePage.Add('Este é o computador principal');
  ModePage.Add('Este não é o computador principal');
  ModePage.SelectedValueIndex := 0;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if ExistingData and (PageID = ModePage.ID) then
    Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = ModePage.ID then
    PrincipalMode := ModePage.SelectedValueIndex = 0;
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
  else if PrincipalMode then
    Json := '{"principal":true}'
  else
    Json := '{"principal":false}';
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
  if CurStep = ssInstall then
  begin
    if ExistingData then
    begin
      WizardForm.StatusLabel.Caption := 'Atualizando o Kommex...';
      WizardForm.Update;
      StopInstalledKommex;
    end;
    Exit;
  end;
  if CurStep <> ssPostInstall then Exit;
  WizardForm.StatusLabel.Caption := 'Protegendo os dados...';
  WizardForm.Update;
  WriteSetupFile;
  Code := RunKommex('seal --key "' + ExpandConstant('{tmp}\key.bin') + '" --setup "' + ExpandConstant('{tmp}\setup.json') + '" --cloud "' + ExpandConstant('{tmp}\cloud.json') + '"');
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
