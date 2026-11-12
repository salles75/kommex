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
Source: "output\kommex.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "output\payload.bin"; DestDir: "{app}"; Flags: ignoreversion nocompression
Source: "output\key.bin"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "output\vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{group}\Kommex"; Filename: "{app}\Kommex.exe"; Parameters: "open"; IconFilename: "{app}\kommex.ico"
Name: "{autodesktop}\Kommex"; Filename: "{app}\Kommex.exe"; Parameters: "open"; IconFilename: "{app}\kommex.ico"

[Run]
Filename: "{tmp}\vc_redist.x64.exe"; Parameters: "/install /quiet /norestart"; StatusMsg: "Preparando o Windows..."; Flags: waituntilterminated
Filename: "{app}\Kommex.exe"; Parameters: "seal --key ""{tmp}\key.bin"" --setup ""{tmp}\setup.json"""; StatusMsg: "Protegendo os dados..."; Flags: runhidden waituntilterminated
Filename: "{app}\Kommex.exe"; Parameters: "install"; StatusMsg: "Iniciando o Kommex..."; Flags: runhidden waituntilterminated
Filename: "{app}\Kommex.exe"; Parameters: "open"; Description: "Abrir o Kommex"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\Kommex.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "KommexStop"

[Code]
var
  CompanyPage: TInputQueryWizardPage;
  AdminPage: TInputQueryWizardPage;

function ExistingData: Boolean;
begin
  Result := DirExists(ExpandConstant('{commonappdata}\Kommex\database'));
end;

procedure InitializeWizard;
begin
  CompanyPage := CreateInputQueryPage(wpSelectDir,
    'Empresa',
    'O Kommex funciona neste computador, com ou sem internet.',
    'Os dados ficam nesta instalação, separados por empresa. Informe a primeira empresa.');
  CompanyPage.Add('Nome da empresa:', False);

  AdminPage := CreateInputQueryPage(CompanyPage.ID,
    'Administrador',
    'Esta pessoa entra pela primeira vez.',
    'A senha fica só no banco, protegida. Ela não é gravada em arquivo aberto.');
  AdminPage.Add('Nome:', False);
  AdminPage.Add('E-mail:', False);
  AdminPage.Add('Senha:', True);
  AdminPage.Add('Confirmar senha:', True);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (PageID = CompanyPage.ID) or (PageID = AdminPage.ID) then
    Result := ExistingData;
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
  if CurPageID = AdminPage.ID then
  begin
    if Trim(AdminPage.Values[0]) = '' then
    begin
      MsgBox('Informe o nome de quem administra.', mbError, MB_OK);
      Result := False;
    end
    else if Pos('@', Trim(AdminPage.Values[1])) < 2 then
    begin
      MsgBox('Informe um e-mail válido.', mbError, MB_OK);
      Result := False;
    end
    else if Length(AdminPage.Values[2]) < 8 then
    begin
      MsgBox('A senha precisa ter pelo menos 8 caracteres.', mbError, MB_OK);
      Result := False;
    end
    else if AdminPage.Values[2] <> AdminPage.Values[3] then
    begin
      MsgBox('A confirmação da senha não confere.', mbError, MB_OK);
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

procedure CurStepChanged(CurStep: TSetupStep);
var
  Json: String;
begin
  if CurStep <> ssPostInstall then Exit;
  if ExistingData then
  begin
    SaveStringToFile(ExpandConstant('{tmp}\setup.json'), '{}', False);
    Exit;
  end;
  Json :=
    '{"organizationName":"' + EscapeJson(Trim(CompanyPage.Values[0])) +
    '","adminName":"' + EscapeJson(Trim(AdminPage.Values[0])) +
    '","adminEmail":"' + EscapeJson(Trim(AdminPage.Values[1])) +
    '","adminPassword":"' + EscapeJson(AdminPage.Values[2]) + '"}';
  SaveStringToFile(ExpandConstant('{tmp}\setup.json'), Json, False);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usUninstall then Exit;
  if MsgBox('Remover também os dados da empresa deste computador? Essa ação não pode ser desfeita.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    SaveStringToFile(ExpandConstant('{commonappdata}\Kommex\remove-data'), '1', False);
end;
