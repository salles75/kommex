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
  ModePage: TInputOptionWizardPage;
  DatabasePage: TInputQueryWizardPage;
  CompanyPage: TInputQueryWizardPage;
  KeysPage: TInputQueryWizardPage;
  InstallOk: Boolean;
  JoinMode: Boolean;

function ShouldOpenKommex: Boolean;
begin
  Result := InstallOk;
end;

function ExistingData: Boolean;
begin
  Result := FileExists(ExpandConstant('{commonappdata}\Kommex\seal.bin')) or DirExists(ExpandConstant('{commonappdata}\Kommex\database'));
end;

procedure InitializeWizard;
begin
  JoinMode := False;
  ModePage := CreateInputOptionPage(wpSelectDir,
    'Banco da empresa',
    'Todos os computadores usam o mesmo banco online.',
    'O primeiro computador cria a empresa. Os outros instalam o Kommex e entram com a mesma conexão.',
    True, False);
  ModePage.Add('Este é o primeiro computador da empresa');
  ModePage.Add('Esta empresa já está no banco');
  ModePage.SelectedValueIndex := 0;

  DatabasePage := CreateInputQueryPage(ModePage.ID,
    'Banco online',
    'Cole o endereço PostgreSQL, o mesmo em todos os computadores.',
    'Ele começa com postgresql:// e inclui o usuário e a senha do banco.');
  DatabasePage.Add('Endereço do banco:', False);

  CompanyPage := CreateInputQueryPage(DatabasePage.ID,
    'Empresa',
    'Esse nome aparece na entrada.',
    'As contas são criadas depois, dentro do Kommex.');
  CompanyPage.Add('Nome da empresa:', False);

  KeysPage := CreateInputQueryPage(DatabasePage.ID,
    'Chaves do primeiro computador',
    'Copie do arquivo adesao.txt gerado na primeira instalação.',
    'Sem as mesmas chaves, o certificado e os tokens não abrem neste computador.');
  KeysPage.Add('Segredo do acesso:', True);
  KeysPage.Add('Chave dos arquivos:', True);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if ExistingData and ((PageID = ModePage.ID) or (PageID = DatabasePage.ID) or (PageID = CompanyPage.ID) or (PageID = KeysPage.ID)) then
    Result := True
  else if (PageID = CompanyPage.ID) and JoinMode then
    Result := True
  else if (PageID = KeysPage.ID) and (not JoinMode) then
    Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Url: String;
begin
  Result := True;
  if CurPageID = ModePage.ID then
    JoinMode := ModePage.SelectedValueIndex = 1;
  if CurPageID = DatabasePage.ID then
  begin
    Url := LowerCase(Trim(DatabasePage.Values[0]));
    if (Pos('postgresql://', Url) <> 1) and (Pos('postgres://', Url) <> 1) then
    begin
      MsgBox('O endereço do banco precisa começar com postgresql://.', mbError, MB_OK);
      Result := False;
    end;
  end;
  if CurPageID = CompanyPage.ID then
  begin
    if Trim(CompanyPage.Values[0]) = '' then
    begin
      MsgBox('Informe o nome da empresa.', mbError, MB_OK);
      Result := False;
    end;
  end;
  if CurPageID = KeysPage.ID then
  begin
    if (Length(Trim(KeysPage.Values[0])) < 64) or (Length(Trim(KeysPage.Values[1])) < 64) then
    begin
      MsgBox('Copie o segredo do acesso e a chave dos arquivos do primeiro computador.', mbError, MB_OK);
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
  else if JoinMode then
    Json := '{"organizationName":"","databaseUrl":"' + EscapeJson(Trim(DatabasePage.Values[0])) + '","join":true,"jwtSecret":"' + EscapeJson(Trim(KeysPage.Values[0])) + '","secretsKey":"' + EscapeJson(Trim(KeysPage.Values[1])) + '"}'
  else
    Json := '{"organizationName":"' + EscapeJson(Trim(CompanyPage.Values[0])) + '","databaseUrl":"' + EscapeJson(Trim(DatabasePage.Values[0])) + '","join":false,"jwtSecret":"","secretsKey":""}';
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
  FirstComputer: Boolean;
begin
  if CurStep <> ssPostInstall then Exit;
  FirstComputer := (not JoinMode) and (not ExistingData);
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
  if FirstComputer then
    MsgBox('Guarde o arquivo C:\ProgramData\Kommex\adesao.txt. Os outros computadores colam esse endereço e essas chaves na instalação.', mbInformation, MB_OK);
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
