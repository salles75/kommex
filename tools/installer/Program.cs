using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class KommexInstaller
{
    private const string ServiceName = "Kommex";
    internal const string DatabaseAccount = "KommexDb";
    private const string Magic = "KOMMEX1";
    private static readonly string InstallDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    private static readonly string DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex");
    private static readonly string SealPath = Path.Combine(DataDir, "seal.bin");
    private static readonly string PortPath = Path.Combine(DataDir, "port.txt");
    private static readonly string ServerPath = Path.Combine(DataDir, "server.url");
    private static readonly string LogPath = Path.Combine(DataDir, "logs", "service.log");
    private static readonly object LogGate = new object();

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            var command = args.Length == 0 ? "open" : args[0];
            if (command == "open") return Open();
            Directory.CreateDirectory(DataDir);
            if (command == "service")
            {
                ServiceBase.Run(new KommexService());
                return 0;
            }
            if (command == "pack") return Pack(args);
            if (command == "seal") return Seal(args);
            if (command == "install") return InstallService();
            if (command == "link") return Link(args);
            if (command == "qz") return EnsurePrinting(Optional(args, "--installer"), true);
            if (command == "uninstall") return UninstallService();
            if (command == "open") return Open();
            Fail("Comando do Kommex não reconhecido.");
            return 1;
        }
        catch (Exception error)
        {
            Log(error.Message);
            var command = args.Length == 0 ? "open" : args[0];
            if (command == "pack" || command == "service") Console.Error.WriteLine(error.Message);
            else if (command != "uninstall") Fail(error.Message);
            return command == "uninstall" ? 0 : 1;
        }
    }

    private static int Pack(string[] args)
    {
        var input = Required(args, "--input");
        var output = Required(args, "--output");
        var keyPath = Required(args, "--key");
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        var key = File.Exists(keyPath) ? File.ReadAllBytes(keyPath) : Random(64);
        if (key.Length != 64) throw new InvalidOperationException("A chave do instalador está incompleta.");
        var archive = input;
        var temporaryArchive = false;
        if (Directory.Exists(input))
        {
            archive = output + ".tar";
            if (File.Exists(archive)) File.Delete(archive);
            var tar = Process.Start(new ProcessStartInfo
            {
                FileName = Path.Combine(Environment.SystemDirectory, "tar.exe"),
                Arguments = "-czf \"" + archive + "\" -C \"" + input + "\" .",
                UseShellExecute = false,
                CreateNoWindow = true
            });
            tar.WaitForExit();
            if (tar.ExitCode != 0) throw new InvalidOperationException("Não foi possível reunir o programa.");
            temporaryArchive = true;
        }
        EncryptArchive(archive, output, key);
        if (temporaryArchive) File.Delete(archive);
        if (!File.Exists(keyPath)) File.WriteAllBytes(keyPath, key);
        return 0;
    }

    private static void EncryptArchive(string archive, string output, byte[] key)
    {
        using (var source = File.OpenRead(archive))
        using (var destination = File.Create(output))
        {
            var iv = Random(16);
            var header = Encoding.ASCII.GetBytes(Magic);
            destination.Write(header, 0, header.Length);
            destination.Write(iv, 0, iv.Length);
            using (var aes = Aes.Create())
            {
                aes.KeySize = 256;
                aes.Mode = CipherMode.CBC;
                aes.Padding = PaddingMode.PKCS7;
                aes.Key = Slice(key, 0, 32);
                aes.IV = iv;
                using (var encrypt = new CryptoStream(destination, aes.CreateEncryptor(), CryptoStreamMode.Write, true))
                {
                    source.CopyTo(encrypt);
                }
            }
            destination.Flush();
            using (var hmac = new HMACSHA256(Slice(key, 32, 32)))
            {
                destination.Position = header.Length;
                var mac = hmac.ComputeHash(destination);
                destination.Position = destination.Length;
                destination.Write(mac, 0, mac.Length);
            }
        }
    }

    private static bool IsPostgresUrl(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return false;
        var url = value.Trim();
        return url.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)
            || url.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase);
    }

    private static void WriteAdesao(Seal seal)
    {
        var path = Path.Combine(DataDir, "adesao.txt");
        var text = "Endereço do banco:\r\n" + (string.IsNullOrWhiteSpace(seal.SyncDatabaseUrl) ? seal.DatabaseUrl : seal.SyncDatabaseUrl).Trim()
            + "\r\n\r\nSegredo do acesso:\r\n" + seal.JwtSecret
            + "\r\n\r\nChave dos arquivos:\r\n" + seal.SecretsKey + "\r\n";
        File.WriteAllText(path, text, Encoding.UTF8);
    }

    private static int Seal(string[] args)
    {
        Directory.CreateDirectory(DataDir);
        ProtectDirectory(DataDir, false);
        if (File.Exists(SealPath))
        {
            var existing = ReadSeal();
            var nextKey = Convert.ToBase64String(File.ReadAllBytes(Required(args, "--key")));
            if (existing.PayloadKey != nextKey)
            {
                existing.PayloadKey = nextKey;
                WriteSeal(existing);
                Log("Programa atualizado.");
            }
            else Log("Instalação existente preservada.");
            return 0;
        }
        var key = File.ReadAllBytes(Required(args, "--key"));
        var setup = ReadJson<SetupRequest>(File.ReadAllBytes(Required(args, "--setup")));
        if (key.Length != 64) throw new InvalidOperationException("A chave do instalador está incompleta.");
        CloudFile cloud = null;
        var cloudPath = Optional(args, "--cloud");
        if (!string.IsNullOrWhiteSpace(cloudPath) && File.Exists(cloudPath))
            cloud = ReadJson<CloudFile>(File.ReadAllBytes(cloudPath));
        var jwt = cloud != null && !string.IsNullOrWhiteSpace(cloud.JwtSecret) && cloud.JwtSecret.Trim().Length >= 64
            ? cloud.JwtSecret.Trim()
            : Hex(64);
        var secrets = cloud != null && !string.IsNullOrWhiteSpace(cloud.SecretsKey) && cloud.SecretsKey.Trim().Length >= 64
            ? cloud.SecretsKey.Trim()
            : Hex(64);
        var sync = cloud != null && IsPostgresUrl(cloud.SyncDatabaseUrl) ? cloud.SyncDatabaseUrl.Trim() : null;
        var seal = new Seal
        {
            DbPassword = Token(32),
            JwtSecret = jwt,
            SecretsKey = secrets,
            UpdaterToken = Hex(32),
            PayloadKey = Convert.ToBase64String(key),
            OrganizationName = "",
            OrganizationSlug = "empresa",
            BranchName = "Matriz",
            AdminName = "",
            AdminEmail = "",
            AdminPassword = null,
            Bootstrapped = true,
            Principal = setup.Principal,
            ApiPort = 58080,
            WebPort = 53000,
            DbPort = 55432,
            DatabaseUrl = null,
            SyncDatabaseUrl = sync
        };
        WriteSeal(seal);
        File.WriteAllText(PortPath, seal.WebPort.ToString(CultureInfo.InvariantCulture));
        return 0;
    }

    private static int InstallService()
    {
        StopService();
        var sc = Path.Combine(Environment.SystemDirectory, "sc.exe");
        var exe = Path.Combine(InstallDir, "Kommex.exe");
        var arguments = "create " + ServiceName + " binPath= \"\\\"" + exe + "\\\" service\" start= auto DisplayName= \"Kommex\"";
        string output;
        var created = RunCaptured(sc, arguments, out output);
        if (created != 0)
        {
            var configured = RunCaptured(sc, "config " + ServiceName + " binPath= \"\\\"" + exe + "\\\" service\" start= auto", out output);
            if (configured != 0)
            {
                var reason = string.IsNullOrWhiteSpace(output) ? "código " + created.ToString(CultureInfo.InvariantCulture) : output.Trim();
                throw new InvalidOperationException("Não foi possível registrar o serviço do Kommex. " + reason);
            }
        }
        Run(sc, "description " + ServiceName + " \"Servidor local do Kommex\"", true);
        Run(sc, "failure " + ServiceName + " reset= 86400 actions= restart/5000/restart/5000/restart/5000", true);
        var seal = ReadSeal();
        if (string.IsNullOrWhiteSpace(seal.DatabaseUrl))
        {
            EnsureDatabaseAccount(seal);
            GrantServiceLogon(DatabaseAccount);
        }
        AllowLan(seal.WebPort);
        StartService();
        return 0;
    }

    private static int Link(string[] args)
    {
        if (File.Exists(SealPath))
        {
            throw new InvalidOperationException("Este computador já é o principal da empresa. Os funcionários entram pelos outros computadores.");
        }
        var setup = ReadJson<LinkRequest>(File.ReadAllBytes(Required(args, "--setup")));
        var server = NormalizeServer(setup.Server);
        File.WriteAllText(ServerPath, server, Encoding.ASCII);
        Log("Computador ligado a " + server);
        return 0;
    }

    private static int UninstallService()
    {
        try
        {
            StopService();
            var sc = Path.Combine(Environment.SystemDirectory, "sc.exe");
            Run(sc, "stop KommexPostgres", true);
            Run(sc, "delete " + ServiceName, true);
            Run(sc, "delete KommexPostgres", true);
            var netsh = Path.Combine(Environment.SystemDirectory, "netsh.exe");
            Run(netsh, "advfirewall firewall delete rule name=\"Kommex\"", true);
            Run(netsh, "advfirewall firewall delete rule name=\"Kommex descoberta\"", true);
            Run(Path.Combine(Environment.SystemDirectory, "net.exe"), "user " + DatabaseAccount + " /delete", true);
            var remove = File.Exists(Path.Combine(DataDir, "remove-data"));
            if (remove) RemoveProtected(DataDir);
            else RemoveProtected(Path.Combine(DataDir, "runtime"));
        }
        catch (Exception)
        {
        }
        return 0;
    }

    private static int Open()
    {
        bool created;
        using (var single = new Mutex(true, "Local\\Kommex.Open", out created))
        {
            if (!created)
            {
                ActivateKommexWindow();
                return 0;
            }
            try { EnsurePrinting(null, false); } catch (Exception error) { Log(error.Message); }
            bool local;
            var url = OpenUrl(out local);
            Application.EnableVisualStyles();
            Application.Run(new KommexWindow(url, local));
            return 0;
        }
    }

    private static string OpenUrl(out bool local)
    {
        local = true;
        try
        {
            if (File.Exists(ServerPath) && !File.Exists(SealPath))
            {
                local = false;
                return File.ReadAllText(ServerPath).Trim() + "/login";
            }
        }
        catch (UnauthorizedAccessException)
        {
        }
        return LocalLoginUrl();
    }

    private static bool IsAppUrl(string value)
    {
        if (string.Equals(value, "about:blank", StringComparison.OrdinalIgnoreCase)) return true;
        Uri uri;
        if (!Uri.TryCreate(value, UriKind.Absolute, out uri)) return false;
        if (uri.Scheme != "http" && uri.Scheme != "https") return false;
        if (uri.Host == "127.0.0.1" || uri.Host == "localhost") return true;
        try
        {
            if (!File.Exists(ServerPath)) return false;
            Uri remote;
            return Uri.TryCreate(File.ReadAllText(ServerPath).Trim(), UriKind.Absolute, out remote) && remote.Host == uri.Host;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static void ActivateKommexWindow()
    {
        var window = FindWindow(null, "Kommex");
        if (window == IntPtr.Zero) return;
        ShowWindow(window, 9);
        SetForegroundWindow(window);
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);

    private sealed class KommexWindow : Form
    {
        private readonly string url;
        private readonly bool local;
        private readonly WebView2 view;
        private readonly Label waiting;
        private readonly System.Windows.Forms.Timer clock;
        private readonly DateTime opened = DateTime.UtcNow;
        private string failure;
        private bool serviceSawRunning;

        internal KommexWindow(string url, bool local)
        {
            this.url = url;
            this.local = local;
            Text = "Kommex";
            StartPosition = FormStartPosition.CenterScreen;
            Width = 1280;
            Height = 800;
            MinimumSize = new System.Drawing.Size(1024, 680);
            var iconPath = Path.Combine(InstallDir, "kommex.ico");
            if (File.Exists(iconPath)) Icon = new System.Drawing.Icon(iconPath);
            BackColor = System.Drawing.Color.FromArgb(244, 246, 248);
            view = new WebView2();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = BackColor;
            Controls.Add(view);
            waiting = new Label();
            waiting.Dock = DockStyle.Fill;
            waiting.TextAlign = System.Drawing.ContentAlignment.MiddleCenter;
            waiting.Font = new System.Drawing.Font("Segoe UI", 16f);
            waiting.BackColor = BackColor;
            waiting.ForeColor = System.Drawing.Color.FromArgb(27, 42, 48);
            waiting.Text = "Abrindo o Kommex…";
            Controls.Add(waiting);
            waiting.BringToFront();
            clock = new System.Windows.Forms.Timer();
            clock.Interval = 300;
            clock.Tick += WaitForPage;
            Shown += StartWindow;
        }

        private void StartWindow(object sender, EventArgs args)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    if (local) EnsureLocalService();
                }
                catch (Exception error)
                {
                    failure = error.Message;
                    Log(error.Message);
                }
            });
            try
            {
                var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Kommex");
                Directory.CreateDirectory(folder);
                CoreWebView2Environment.SetLoaderDllFolderPath(InstallDir);
                CoreWebView2Environment.CreateAsync(null, folder).ContinueWith(delegate(Task<CoreWebView2Environment> task)
                {
                    if (IsDisposed) return;
                    BeginInvoke((Action)delegate
                    {
                        if (task.IsFaulted)
                        {
                            failure = "Não foi possível abrir a janela do Kommex.";
                            return;
                        }
                        view.CoreWebView2InitializationCompleted += WindowReady;
                        view.EnsureCoreWebView2Async(task.Result);
                    });
                });
            }
            catch (Exception error)
            {
                failure = error.Message;
                Log(error.Message);
            }
            clock.Start();
        }

        private void WindowReady(object sender, CoreWebView2InitializationCompletedEventArgs args)
        {
            if (!args.IsSuccess || view.CoreWebView2 == null)
            {
                failure = "Não foi possível abrir a janela do Kommex.";
                return;
            }
            var core = view.CoreWebView2;
            view.DefaultBackgroundColor = BackColor;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.NavigationStarting += KeepInsideKommex;
            core.NewWindowRequested += KeepInsideKommex;
        }

        private void KeepInsideKommex(object sender, CoreWebView2NavigationStartingEventArgs args)
        {
            if (IsAppUrl(args.Uri)) return;
            args.Cancel = true;
            OpenOutside(args.Uri);
        }

        private void KeepInsideKommex(object sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            if (IsAppUrl(args.Uri) && view.CoreWebView2 != null) view.CoreWebView2.Navigate(args.Uri);
            else OpenOutside(args.Uri);
        }

        private static void OpenOutside(string target)
        {
            if (string.IsNullOrWhiteSpace(target)) return;
            try { Process.Start(new ProcessStartInfo { FileName = target, UseShellExecute = true }); }
            catch (Exception) { }
        }

        private bool ServiceStoppedAfterStart()
        {
            try
            {
                using (var controller = new ServiceController(ServiceName))
                {
                    controller.Refresh();
                    if (controller.Status == ServiceControllerStatus.Running)
                    {
                        serviceSawRunning = true;
                        return false;
                    }
                    return serviceSawRunning && controller.Status == ServiceControllerStatus.Stopped;
                }
            }
            catch (InvalidOperationException)
            {
                return false;
            }
        }

        private void WaitForPage(object sender, EventArgs args)
        {
            if (failure != null)
            {
                clock.Stop();
                Fail(failure);
                Close();
                return;
            }
            if (local && ServiceStoppedAfterStart())
            {
                failure = LastServiceError();
            }
            if (failure == null && view.CoreWebView2 != null && PageReady(url))
            {
                clock.Stop();
                waiting.Visible = false;
                view.CoreWebView2.Navigate(url);
                return;
            }
            if (failure == null && DateTime.UtcNow - opened < TimeSpan.FromMinutes(3)) return;
            if (failure == null) failure = LastServiceError();
            clock.Stop();
            waiting.Text = failure;
            Fail(failure);
        }
    }

    private static string LocalLoginUrl()
    {
        var port = 53000;
        try
        {
            if (File.Exists(PortPath) && !int.TryParse(File.ReadAllText(PortPath).Trim(), out port)) port = 53000;
        }
        catch (UnauthorizedAccessException)
        {
            port = 53000;
        }
        return "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/login";
    }

    private static void EnsureLocalService()
    {
        if (!File.Exists(Path.Combine(InstallDir, "payload.bin")))
            throw new InvalidOperationException("A instalação do Kommex não foi concluída. Execute o instalador de novo.");
        try
        {
            StartService();
        }
        catch (InvalidOperationException error)
        {
            if (!ServiceExists()) throw new InvalidOperationException("O Kommex não está instalado neste computador. Execute o instalador de novo.");
            throw error;
        }
    }

    private static bool ServiceExists()
    {
        try
        {
            using (var controller = new ServiceController(ServiceName))
            {
                controller.Refresh();
                return true;
            }
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }

    private static bool ServiceIsUp()
    {
        try
        {
            using (var controller = new ServiceController(ServiceName))
            {
                controller.Refresh();
                var status = controller.Status;
                return status == ServiceControllerStatus.Running
                    || status == ServiceControllerStatus.StartPending
                    || status == ServiceControllerStatus.ContinuePending;
            }
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }

    private static string LastServiceError()
    {
        try
        {
            if (!File.Exists(LogPath)) return "O Kommex parou ao iniciar.";
            var lines = File.ReadAllLines(LogPath);
            for (var index = lines.Length - 1; index >= 0; index--)
            {
                var line = lines[index];
                if (line.IndexOf("password", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                var split = line.IndexOf(' ');
                if (split > 0 && split + 1 < line.Length) return line.Substring(split + 1);
            }
        }
        catch (Exception)
        {
        }
        return "O Kommex parou ao iniciar.";
    }

    private static bool PageReady(string url)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Timeout = 1500;
            request.Method = "GET";
            using (var response = (HttpWebResponse)request.GetResponse())
            {
                return (int)response.StatusCode < 500;
            }
        }
        catch (WebException)
        {
            return false;
        }
    }

    private static void StartService()
    {
        try
        {
            using (var controller = new ServiceController(ServiceName))
            {
                if (controller.Status == ServiceControllerStatus.Running) return;
                if (controller.Status == ServiceControllerStatus.StopPending)
                {
                    controller.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromMinutes(2));
                }
                if (controller.Status == ServiceControllerStatus.Stopped)
                {
                    controller.Start();
                }
                controller.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(20));
            }
        }
        catch (System.ServiceProcess.TimeoutException)
        {
            throw new InvalidOperationException("O Kommex demorou para iniciar. Veja o registro em " + LogPath);
        }
    }

    private static void StopService()
    {
        try
        {
            using (var controller = new ServiceController(ServiceName))
            {
                if (controller.Status == ServiceControllerStatus.Stopped) return;
                controller.Stop();
                controller.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromMinutes(2));
            }
        }
        catch (InvalidOperationException)
        {
            // The service is not installed yet.
        }
        catch (System.ServiceProcess.TimeoutException)
        {
            // A previous start was still finishing. The reinstall replaces it.
        }
    }

    internal static void Log(string message)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(LogPath));
            lock (LogGate)
            {
                File.AppendAllText(LogPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + " " + message + Environment.NewLine);
            }
        }
        catch (Exception)
        {
            // The log directory belongs to the service. Opening the program must not depend on it.
        }
    }

    internal static Seal ReadSeal()
    {
        var bytes = ProtectedData.Unprotect(File.ReadAllBytes(SealPath), null, DataProtectionScope.LocalMachine);
        return ReadJson<Seal>(bytes);
    }

    internal static void WriteSeal(Seal seal)
    {
        var json = WriteJson(seal);
        var protectedBytes = ProtectedData.Protect(json, null, DataProtectionScope.LocalMachine);
        var temporary = SealPath + ".tmp";
        File.WriteAllBytes(temporary, protectedBytes);
        if (File.Exists(SealPath)) File.Delete(SealPath);
        File.Move(temporary, SealPath);
        ProtectDirectory(DataDir, false);
    }

    internal static void ProtectDirectory(string path, bool encrypt)
    {
        Directory.CreateDirectory(path);
        var info = new DirectoryInfo(path);
        var security = info.GetAccessControl();
        security.SetAccessRuleProtection(true, false);
        var system = new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
        var admins = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        security.AddAccessRule(new FileSystemAccessRule(system, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(admins, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        info.SetAccessControl(security);
        if (encrypt) SealCode(path);
    }

    internal static void SealCode(string path)
    {
        if (!Directory.Exists(path)) return;
        var icacls = Path.Combine(Environment.SystemDirectory, "icacls.exe");
        Run(icacls, "\"" + path + "\" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F /T /C", true);
        Run(icacls, "\"" + path + "\" /grant *S-1-5-18:(F) /T /C", true);
    }

    private static void RemoveProtected(string path)
    {
        try { DeleteAsSystem(path); }
        catch (Exception) { }
        try { DeleteTree(path); }
        catch (Exception) { }
    }

    private static void DeleteAsSystem(string path)
    {
        if (!Directory.Exists(path)) return;
        var full = Path.GetFullPath(path).TrimEnd('\\');
        var extended = full.StartsWith(@"\\") ? full : @"\\?\" + full;
        var script = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Temp", "kommex-cleanup.cmd");
        File.WriteAllText(script, "rmdir /s /q \"" + extended + "\"\r\n");
        var schtasks = Path.Combine(Environment.SystemDirectory, "schtasks.exe");
        const string task = "KommexCleanup";
        Run(schtasks, "/Delete /TN " + task + " /F", true);
        Run(schtasks, "/Create /TN " + task + " /TR \"" + script + "\" /SC ONCE /ST 00:00 /RU SYSTEM /RL HIGHEST /F", true);
        Run(schtasks, "/Run /TN " + task, true);
        for (var attempt = 0; attempt < 90 && Directory.Exists(path); attempt++) Thread.Sleep(1000);
        Run(schtasks, "/Delete /TN " + task + " /F", true);
        try { File.Delete(script); }
        catch (Exception) { }
    }

    private static void GrantAdministrators(string path)
    {
        var info = new DirectoryInfo(path);
        var security = info.GetAccessControl();
        var admins = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        security.AddAccessRule(new FileSystemAccessRule(admins, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        info.SetAccessControl(security);
    }

    private static void GrantServiceLogon(string account)
    {
        var identifier = (SecurityIdentifier)new NTAccount(account).Translate(typeof(SecurityIdentifier));
        var sid = new byte[identifier.BinaryLength];
        identifier.GetBinaryForm(sid, 0);
        var sidPointer = Marshal.AllocHGlobal(sid.Length);
        Marshal.Copy(sid, 0, sidPointer, sid.Length);
        var attributes = new LsaObjectAttributes();
        attributes.Length = Marshal.SizeOf(typeof(LsaObjectAttributes));
        IntPtr policy;
        var opened = LsaOpenPolicy(IntPtr.Zero, ref attributes, 0x00000010 | 0x00000800, out policy);
        var added = 0u;
        foreach (var right in new[] { "SeServiceLogonRight", "SeBatchLogonRight" })
        {
            var rightPointer = Marshal.StringToHGlobalUni(right);
            var name = new LsaUnicodeString();
            name.Buffer = rightPointer;
            name.Length = (ushort)(right.Length * 2);
            name.MaximumLength = (ushort)((right.Length + 1) * 2);
            added = LsaAddAccountRights(policy, sidPointer, new[] { name }, 1);
            Marshal.FreeHGlobal(rightPointer);
            if (added != 0) break;
        }
        if (policy != IntPtr.Zero) LsaClose(policy);
        Marshal.FreeHGlobal(sidPointer);
        if (opened != 0 || added != 0) throw new InvalidOperationException("Não foi possível preparar a conta do banco local.");
    }

    private struct LsaUnicodeString
    {
        public ushort Length;
        public ushort MaximumLength;
        public IntPtr Buffer;
    }

    private struct LsaObjectAttributes
    {
        public int Length;
        public IntPtr RootDirectory;
        public IntPtr ObjectName;
        public uint Attributes;
        public IntPtr SecurityDescriptor;
        public IntPtr SecurityQualityOfService;
    }

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern uint LsaOpenPolicy(IntPtr system, ref LsaObjectAttributes attributes, uint access, out IntPtr policy);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern uint LsaAddAccountRights(IntPtr policy, IntPtr sid, LsaUnicodeString[] rights, uint count);

    [DllImport("advapi32.dll")]
    private static extern uint LsaClose(IntPtr policy);

    internal static void EnsureDatabaseAccount(Seal seal)
    {
        if (string.IsNullOrEmpty(seal.DbAccountPassword))
        {
            seal.DbAccountPassword = AccountPassword();
            WriteSeal(seal);
        }
        var net = Path.Combine(Environment.SystemDirectory, "net.exe");
        string output;
        var added = RunCaptured(net, "user " + DatabaseAccount + " " + seal.DbAccountPassword + " /add /y", out output);
        if (added != 0)
        {
            var updated = RunCaptured(net, "user " + DatabaseAccount + " " + seal.DbAccountPassword, out output);
            if (updated != 0) throw new InvalidOperationException("Não foi possível preparar a conta do banco local.");
        }
        GrantServiceLogon(DatabaseAccount);
    }

    internal static void GrantDatabaseAccount(string runtime, string data)
    {
        GrantAccount(runtime, "(RX)", false);
        GrantAccount(Path.Combine(runtime, "postgres"), "(OI)(CI)RX", true);
        if (Directory.Exists(data)) GrantAccount(data, "(OI)(CI)M", true);
    }

    internal static void GrantAccount(string path, string rights, bool recurse)
    {
        var icacls = Path.Combine(Environment.SystemDirectory, "icacls.exe");
        Run(icacls, "\"" + path + "\" /grant \"" + DatabaseAccount + ":" + rights + "\"" + (recurse ? " /T" : ""), true);
    }

    private static string AccountPassword()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        var bytes = Random(32);
        var chars = new char[32];
        for (var index = 0; index < chars.Length; index++) chars[index] = alphabet[bytes[index] % alphabet.Length];
        chars[0] = 'A';
        chars[1] = 'a';
        chars[2] = '7';
        return new string(chars);
    }

    internal static void DeleteTree(string path)
    {
        if (!Directory.Exists(path)) return;
        var full = Path.GetFullPath(path).TrimEnd('\\');
        var extended = full.StartsWith(@"\\") ? full : @"\\?\" + full;
        var process = Process.Start(new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe"),
            Arguments = "/c rmdir /s /q \"" + extended + "\"",
            UseShellExecute = false,
            CreateNoWindow = true
        });
        if (process != null) process.WaitForExit(120000);
        if (Directory.Exists(path))
        {
            try { Directory.Delete(path, true); }
            catch (Exception) { }
        }
    }

    private static bool WaitFor(string url, int seconds)
    {
        var deadline = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < deadline)
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Timeout = 2000;
                request.Method = "GET";
                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    if ((int)response.StatusCode < 500) return true;
                }
            }
            catch (WebException)
            {
                Thread.Sleep(1000);
            }
        }
        return false;
    }

    internal static int Run(string file, string arguments, bool ignoreFailure)
    {
        string ignored;
        var code = RunCaptured(file, arguments, out ignored);
        if (ignoreFailure) return code;
        return code;
    }

    internal static int RunCaptured(string file, string arguments, out string output)
    {
        var process = Process.Start(new ProcessStartInfo
        {
            FileName = file,
            Arguments = arguments,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        });
        output = (process.StandardOutput.ReadToEnd() + Environment.NewLine + process.StandardError.ReadToEnd()).Trim();
        process.WaitForExit();
        return process.ExitCode;
    }

    private static void AllowLan(int port)
    {
        var netsh = Path.Combine(Environment.SystemDirectory, "netsh.exe");
        Run(netsh, "advfirewall firewall delete rule name=\"Kommex\"", true);
        Run(netsh, "advfirewall firewall delete rule name=\"Kommex descoberta\"", true);
        Run(netsh, "advfirewall firewall add rule name=\"Kommex\" dir=in action=allow protocol=TCP localport=" + port.ToString(CultureInfo.InvariantCulture) + " profile=any", true);
        Run(netsh, "advfirewall firewall add rule name=\"Kommex descoberta\" dir=in action=allow protocol=UDP localport=53530 profile=any", true);
    }

    private static string NormalizeServer(string value)
    {
        var text = (value ?? "").Trim();
        if (text.Length == 0) throw new InvalidOperationException("Informe o endereço do computador principal.");
        if (text.IndexOf("://", StringComparison.Ordinal) < 0) text = "http://" + text;
        Uri uri;
        if (!Uri.TryCreate(text, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttp)
        {
            throw new InvalidOperationException("Informe o endereço do computador principal, por exemplo 192.168.0.10.");
        }
        var port = uri.IsDefaultPort ? 53000 : uri.Port;
        return "http://" + uri.Host + ":" + port.ToString(CultureInfo.InvariantCulture);
    }

    private static string Json(string value)
    {
        if (value == null) return "";
        return value.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "");
    }

    private static int PostJson(string url, string body, out string response)
    {
        response = "";
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Method = "POST";
            request.ContentType = "application/json";
            request.Accept = "application/json";
            request.Timeout = 15000;
            var bytes = Encoding.UTF8.GetBytes(body);
            request.ContentLength = bytes.Length;
            using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
            using (var result = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(result.GetResponseStream()))
            {
                response = reader.ReadToEnd();
                return (int)result.StatusCode;
            }
        }
        catch (WebException error)
        {
            var result = error.Response as HttpWebResponse;
            if (result == null) return 0;
            using (result)
            using (var reader = new StreamReader(result.GetResponseStream()))
            {
                response = reader.ReadToEnd();
                return (int)result.StatusCode;
            }
        }
    }

    private static int EnsurePrinting(string installer, bool required)
    {
        var tray = QzTrayPath();
        if (tray == null && !string.IsNullOrWhiteSpace(installer) && File.Exists(installer))
        {
            var process = Process.Start(new ProcessStartInfo
            {
                FileName = installer,
                Arguments = "/S",
                UseShellExecute = false,
                CreateNoWindow = true
            });
            process.WaitForExit();
            if (process.ExitCode != 0)
            {
                if (required) throw new InvalidOperationException("Não foi possível instalar a impressão do Kommex.");
                return 0;
            }
            tray = QzTrayPath();
        }
        if (tray == null)
        {
            if (required) throw new InvalidOperationException("A impressão do Kommex não ficou instalada.");
            return 0;
        }
        if (!QzListening())
        {
            Process.Start(new ProcessStartInfo { FileName = tray, UseShellExecute = true });
        }
        var deadline = DateTime.UtcNow.AddSeconds(required ? 20 : 5);
        while (DateTime.UtcNow < deadline)
        {
            if (QzListening()) return 0;
            Thread.Sleep(500);
        }
        if (required) throw new InvalidOperationException("A impressão do Kommex foi instalada, mas ainda não abriu.");
        return 0;
    }

    private static string QzTrayPath()
    {
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var programW6432 = Environment.GetEnvironmentVariable("ProgramW6432");
        var candidates = new[]
        {
            Path.Combine(programFiles, "QZ Tray", "qz-tray.exe"),
            string.IsNullOrWhiteSpace(programW6432) ? null : Path.Combine(programW6432, "QZ Tray", "qz-tray.exe")
        };
        foreach (var candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate) && File.Exists(candidate)) return candidate;
        }
        return null;
    }

    private static bool QzListening()
    {
        return PortOpen(8182) || PortOpen(8181);
    }

    private static bool PortOpen(int port)
    {
        try
        {
            using (var client = new TcpClient())
            {
                var result = client.BeginConnect("127.0.0.1", port, null, null);
                var opened = result.AsyncWaitHandle.WaitOne(400) && client.Connected;
                return opened;
            }
        }
        catch (SocketException)
        {
            return false;
        }
    }

    private static string Optional(string[] args, string name)
    {
        for (var index = 0; index < args.Length - 1; index++)
        {
            if (args[index] == name) return args[index + 1];
        }
        return null;
    }

    private static string Required(string[] args, string name)
    {
        for (var index = 0; index < args.Length - 1; index++)
        {
            if (args[index] == name) return args[index + 1];
        }
        throw new InvalidOperationException("Faltou " + name + ".");
    }

    private static string Slug(string value)
    {
        var normalized = value.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder();
        foreach (var character in normalized)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(character) == UnicodeCategory.NonSpacingMark) continue;
            var lower = char.ToLowerInvariant(character);
            if ((lower >= 'a' && lower <= 'z') || (lower >= '0' && lower <= '9')) builder.Append(lower);
            else if (builder.Length > 0 && builder[builder.Length - 1] != '-') builder.Append('-');
        }
        var slug = builder.ToString().Trim('-');
        if (slug.Length == 0) slug = "empresa";
        if (slug.Length > 80) slug = slug.Substring(0, 80).Trim('-');
        return slug;
    }

    private static string Token(int bytes)
    {
        return Convert.ToBase64String(Random(bytes)).TrimEnd('=').Replace('+', 'a').Replace('/', 'b');
    }

    private static string Hex(int bytes)
    {
        var data = Random(bytes);
        var builder = new StringBuilder(data.Length * 2);
        foreach (var part in data) builder.Append(part.ToString("x2", CultureInfo.InvariantCulture));
        return builder.ToString();
    }

    private static byte[] Random(int count)
    {
        var data = new byte[count];
        using (var generator = RandomNumberGenerator.Create()) generator.GetBytes(data);
        return data;
    }

    private static byte[] Slice(byte[] value, int start, int count)
    {
        var copy = new byte[count];
        Buffer.BlockCopy(value, start, copy, 0, count);
        return copy;
    }

    private static T ReadJson<T>(byte[] bytes)
    {
        using (var stream = new MemoryStream(bytes))
        {
            var serializer = new DataContractJsonSerializer(typeof(T));
            return (T)serializer.ReadObject(stream);
        }
    }

    private static byte[] WriteJson<T>(T value)
    {
        using (var stream = new MemoryStream())
        {
            var serializer = new DataContractJsonSerializer(typeof(T));
            serializer.WriteObject(stream, value);
            return stream.ToArray();
        }
    }

    private static void Fail(string message)
    {
        if (Environment.UserInteractive) MessageBox.Show(message, "Kommex", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}

[DataContract]
internal sealed class SetupRequest
{
    [DataMember(Name = "organizationName")] public string OrganizationName { get; set; }
    [DataMember(Name = "adminName")] public string AdminName { get; set; }
    [DataMember(Name = "adminEmail")] public string AdminEmail { get; set; }
    [DataMember(Name = "adminPassword")] public string AdminPassword { get; set; }
    [DataMember(Name = "databaseUrl")] public string DatabaseUrl { get; set; }
    [DataMember(Name = "join")] public bool Join { get; set; }
    [DataMember(Name = "jwtSecret")] public string JwtSecret { get; set; }
    [DataMember(Name = "secretsKey")] public string SecretsKey { get; set; }
    [DataMember(Name = "principal")] public bool Principal { get; set; }
}

[DataContract]
internal sealed class CloudFile
{
    [DataMember(Name = "syncDatabaseUrl")] public string SyncDatabaseUrl { get; set; }
    [DataMember(Name = "jwtSecret")] public string JwtSecret { get; set; }
    [DataMember(Name = "secretsKey")] public string SecretsKey { get; set; }
}

[DataContract]
internal sealed class LinkRequest
{
    [DataMember(Name = "server")] public string Server { get; set; }
    [DataMember(Name = "organization")] public string Organization { get; set; }
    [DataMember(Name = "adminEmail")] public string AdminEmail { get; set; }
    [DataMember(Name = "adminPassword")] public string AdminPassword { get; set; }
}

[DataContract]
internal sealed class Seal
{
    [DataMember] public string DbPassword { get; set; }
    [DataMember] public string JwtSecret { get; set; }
    [DataMember] public string SecretsKey { get; set; }
    [DataMember] public string UpdaterToken { get; set; }
    [DataMember] public string PayloadKey { get; set; }
    [DataMember] public string OrganizationName { get; set; }
    [DataMember] public string OrganizationSlug { get; set; }
    [DataMember] public string BranchName { get; set; }
    [DataMember] public string AdminName { get; set; }
    [DataMember] public string AdminEmail { get; set; }
    [DataMember] public string AdminPassword { get; set; }
    [DataMember] public bool Bootstrapped { get; set; }
    [DataMember] public int ApiPort { get; set; }
    [DataMember] public int WebPort { get; set; }
    [DataMember] public int DbPort { get; set; }
    [DataMember] public string DbAccountPassword { get; set; }
    [DataMember] public string DatabaseUrl { get; set; }
    [DataMember] public string SyncDatabaseUrl { get; set; }
    [DataMember] public bool Principal { get; set; }
}

internal sealed class LimitedStream : Stream
{
    private readonly Stream inner;
    private long remaining;

    public LimitedStream(Stream inner, long length)
    {
        this.inner = inner;
        remaining = length;
    }

    public override bool CanRead { get { return true; } }
    public override bool CanSeek { get { return false; } }
    public override bool CanWrite { get { return false; } }
    public override long Length { get { return remaining; } }
    public override long Position { get { return 0; } set { throw new NotSupportedException(); } }
    public override void Flush() { }
    public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
    public override void SetLength(long value) { throw new NotSupportedException(); }
    public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }

    public override int Read(byte[] buffer, int offset, int count)
    {
        if (remaining <= 0) return 0;
        var read = inner.Read(buffer, offset, (int)Math.Min(count, remaining));
        remaining -= read;
        return read;
    }
}

internal sealed class KommexService : ServiceBase
{
    private readonly List<Process> children = new List<Process>();
    private readonly object gate = new object();
    private static readonly object captureGate = new object();
    private HttpListener updater;
    private string updaterState = "idle";
    private string updaterMessage;
    private string updaterVersion;
    private int updaterBusy;

    public KommexService()
    {
        ServiceName = "Kommex";
        CanStop = true;
        AutoLog = true;
    }

    protected override void OnStart(string[] args)
    {
        var worker = new Thread(BringUp);
        worker.IsBackground = true;
        worker.Start();
    }

    private void BringUp()
    {
        try
        {
            var seal = KommexInstaller.ReadSeal();
            var runtime = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "runtime");
            Extract(seal, runtime);
            if (string.IsNullOrWhiteSpace(seal.DatabaseUrl)) StartDatabase(seal, runtime);
            var restart = !seal.Bootstrapped && !string.IsNullOrEmpty(seal.AdminPassword);
            StartApi(seal, runtime, !seal.Bootstrapped);
            if (!seal.Bootstrapped)
            {
                seal.AdminPassword = null;
                seal.Bootstrapped = true;
                KommexInstaller.WriteSeal(seal);
            }
            if (restart)
            {
                StopNamed("node");
                StartApi(seal, runtime, false);
            }
            StartWeb(seal, runtime);
            StartUpdater(seal, runtime);
            KommexInstaller.Log("Kommex em execução.");
        }
        catch (Exception error)
        {
            var detail = error.Message;
            var native = error as System.ComponentModel.Win32Exception;
            if (native != null) detail += " (" + native.NativeErrorCode.ToString(CultureInfo.InvariantCulture) + ")";
            KommexInstaller.Log(detail);
            if (!string.IsNullOrEmpty(error.StackTrace))
            {
                var lines = error.StackTrace.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                var shown = 0;
                foreach (var line in lines)
                {
                    if (line.IndexOf("password", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                    KommexInstaller.Log(line.Trim());
                    shown++;
                    if (shown == 6) break;
                }
            }
            StopChildren();
            try { Stop(); } catch (InvalidOperationException) { }
        }
    }

    protected override void OnStop()
    {
        try { RequestAdditionalTime(120000); } catch (InvalidOperationException) { }
        if (updater != null) updater.Stop();
        var runtime = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "runtime");
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "database");
        KommexInstaller.Run(Path.Combine(Environment.SystemDirectory, "sc.exe"), "stop KommexPostgres", true);
        var control = Path.Combine(runtime, "postgres", "bin", "pg_ctl.exe");
        if (Directory.Exists(data) && File.Exists(control))
        {
            var stop = StartProcess(control, "stop -D \"" + data + "\" -m fast", Path.GetDirectoryName(control), null);
            if (!stop.WaitForExit(15000)) TryKill(stop);
        }
        StopChildren();
        KommexInstaller.Log("Kommex parado.");
    }

    private void Extract(Seal seal, string runtime)
    {
        var payload = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "payload.bin");
        var stampPath = Path.Combine(runtime, ".stamp");
        var key = Convert.FromBase64String(seal.PayloadKey);
        var stamp = Sha256(payload);
        if (File.Exists(stampPath) && File.ReadAllText(stampPath) == stamp && File.Exists(Path.Combine(runtime, "node", "node.exe"))) return;
        if (Directory.Exists(runtime)) KommexInstaller.DeleteTree(runtime);
        Directory.CreateDirectory(runtime);
        var archivePath = Path.Combine(Path.GetDirectoryName(runtime), "payload-" + Guid.NewGuid().ToString("N") + ".tar");
        var staleArchive = Path.Combine(Path.GetDirectoryName(runtime), "payload.tar");
        try { if (File.Exists(staleArchive)) File.Delete(staleArchive); } catch (Exception) { }
        using (var source = File.OpenRead(payload))
        {
            var magic = new byte[MagicLength];
            ReadExact(source, magic);
            if (Encoding.ASCII.GetString(magic) != "KOMMEX1") throw new InvalidOperationException("O pacote do Kommex não confere.");
            var iv = new byte[16];
            ReadExact(source, iv);
            var cipherLength = source.Length - source.Position - 32;
            var cipherStart = source.Position;
            using (var hmac = new HMACSHA256(Slice(key, 32, 32)))
            {
                hmac.TransformBlock(iv, 0, iv.Length, null, 0);
                HashRange(hmac, source, cipherLength);
                hmac.TransformFinalBlock(new byte[0], 0, 0);
                var mac = new byte[32];
                ReadExact(source, mac);
                if (!FixedEquals(hmac.Hash, mac)) throw new InvalidOperationException("O pacote do Kommex não confere.");
            }
            source.Position = cipherStart;
            using (var limited = new LimitedStream(source, cipherLength))
            using (var destination = File.Create(archivePath))
            using (var aes = Aes.Create())
            {
                aes.KeySize = 256;
                aes.Mode = CipherMode.CBC;
                aes.Padding = PaddingMode.PKCS7;
                aes.Key = Slice(key, 0, 32);
                aes.IV = iv;
                using (var decrypt = new CryptoStream(limited, aes.CreateDecryptor(), CryptoStreamMode.Read))
                {
                    decrypt.CopyTo(destination);
                }
            }
        }
        var tar = Process.Start(new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, "tar.exe"),
            Arguments = "-xf \"" + archivePath + "\" -C \"" + runtime + "\"",
            UseShellExecute = false,
            CreateNoWindow = true
        });
        tar.WaitForExit();
        File.Delete(archivePath);
        if (tar.ExitCode != 0) throw new InvalidOperationException("Não foi possível abrir o programa protegido.");
        KommexInstaller.ProtectDirectory(runtime, false);
        KommexInstaller.SealCode(Path.Combine(runtime, "node"));
        KommexInstaller.SealCode(Path.Combine(runtime, "api"));
        KommexInstaller.SealCode(Path.Combine(runtime, "web"));
        File.WriteAllText(stampPath, stamp);
    }

    private const int MagicLength = 7;

    private void InitializeDatabase(string initdb, string data, string passwordFile, string account, string accountPassword)
    {
        var root = Path.GetDirectoryName(data);
        var logs = Path.Combine(root, "logs");
        Directory.CreateDirectory(logs);
        KommexInstaller.GrantAccount(logs, "(OI)(CI)M", false);
        var script = Path.Combine(root, "init-db.cmd");
        var record = Path.Combine(logs, "initdb.log");
        File.WriteAllText(script, "\"" + initdb + "\" -D \"" + data + "\" -U kommex --pwfile=\"" + passwordFile + "\" --auth=scram-sha-256 --encoding=UTF8 --no-locale > \"" + record + "\" 2>&1\r\n");
        KommexInstaller.GrantAccount(script, "(R)", false);
        var schtasks = Path.Combine(Environment.SystemDirectory, "schtasks.exe");
        const string task = "KommexInitDb";
        KommexInstaller.Run(schtasks, "/Delete /TN " + task + " /F", true);
        var created = KommexInstaller.Run(schtasks, "/Create /TN " + task + " /TR \"" + script + "\" /SC ONCE /ST 00:00 /RU " + account + " /RP " + accountPassword + " /RL LIMITED /F", true);
        if (created != 0) throw new InvalidOperationException("Não foi possível preparar o banco local.");
        KommexInstaller.Run(schtasks, "/Run /TN " + task, true);
        for (var attempt = 0; attempt < 90 && !File.Exists(Path.Combine(data, "PG_VERSION")); attempt++) Thread.Sleep(1000);
        KommexInstaller.Run(schtasks, "/Delete /TN " + task + " /F", true);
        try { File.Delete(script); } catch (Exception) { }
        for (var attempt = 0; attempt < 30 && Process.GetProcessesByName("initdb").Length > 0; attempt++) Thread.Sleep(1000);
        if (!File.Exists(Path.Combine(data, "PG_VERSION"))) throw new InvalidOperationException("Não foi possível preparar o banco local.");
    }

    private static string TrimLog(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "";
        var line = value.Replace("\r", " ").Replace("\n", " ").Trim();
        if (line.IndexOf("password", StringComparison.OrdinalIgnoreCase) >= 0) return "";
        return line.Length > 220 ? line.Substring(0, 220) : line;
    }

    private static void EnsureDatabaseSettings(string data, int port)
    {
        var conf = Path.Combine(data, "postgresql.conf");
        var kept = new List<string>();
        if (File.Exists(conf))
        {
            foreach (var line in File.ReadAllLines(conf))
            {
                var trimmed = line.TrimStart();
                if (trimmed.StartsWith("listen_addresses", StringComparison.Ordinal)) continue;
                if (trimmed.StartsWith("port", StringComparison.Ordinal)) continue;
                if (trimmed.StartsWith("logging_collector", StringComparison.Ordinal)) continue;
                if (trimmed.StartsWith("log_directory", StringComparison.Ordinal)) continue;
                if (trimmed.StartsWith("log_filename", StringComparison.Ordinal)) continue;
                kept.Add(line);
            }
        }
        kept.Add("listen_addresses = '127.0.0.1'");
        kept.Add("port = " + port.ToString(CultureInfo.InvariantCulture));
        kept.Add("logging_collector = on");
        kept.Add("log_directory = 'log'");
        kept.Add("log_filename = 'kommex.log'");
        File.WriteAllLines(conf, kept.ToArray());
    }

    private void StartDatabase(Seal seal, string runtime)
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "database");
        var bin = Path.Combine(runtime, "postgres", "bin");
        var initdb = Path.Combine(bin, "initdb.exe");
        var postgres = Path.Combine(bin, "postgres.exe");
        if (!File.Exists(postgres)) throw new InvalidOperationException("O banco local não veio no instalador.");
        var databaseUser = !RunningAsDatabaseAccount();
        if (databaseUser)
        {
            KommexInstaller.EnsureDatabaseAccount(seal);
            KommexInstaller.GrantDatabaseAccount(runtime, data);
        }
        ClearStalePid(data);
        if (!File.Exists(Path.Combine(data, "PG_VERSION")))
        {
            if (Directory.Exists(data)) Directory.Delete(data, true);
            Directory.CreateDirectory(data);
            KommexInstaller.ProtectDirectory(data, false);
            KommexInstaller.GrantDatabaseAccount(runtime, data);
            var passwordFile = Path.Combine(Path.GetDirectoryName(data), "db.pass");
            File.WriteAllText(passwordFile, seal.DbPassword + Environment.NewLine);
            KommexInstaller.GrantAccount(passwordFile, "(R)", false);
            try
            {
                if (databaseUser) InitializeDatabase(initdb, data, passwordFile, KommexInstaller.DatabaseAccount, seal.DbAccountPassword);
                else
                {
                    var init = StartProcess(initdb, "-D \"" + data + "\" -U kommex --pwfile=\"" + passwordFile + "\" --auth=scram-sha-256 --encoding=UTF8 --no-locale", bin, null);
                    init.WaitForExit();
                    if (init.ExitCode != 0) throw new InvalidOperationException("Não foi possível preparar o banco local.");
                }
            }
            finally
            {
                if (File.Exists(passwordFile)) File.Delete(passwordFile);
            }
            File.AppendAllText(Path.Combine(data, "postgresql.conf"), Environment.NewLine + "listen_addresses = '127.0.0.1'" + Environment.NewLine + "port = " + seal.DbPort.ToString(CultureInfo.InvariantCulture) + Environment.NewLine);
        }
        EnsureDatabaseSettings(data, seal.DbPort);
        if (!WaitForPort(seal.DbPort, 2))
        {
            var control = Path.Combine(bin, "pg_ctl.exe");
            var sc = Path.Combine(Environment.SystemDirectory, "sc.exe");
            string registered;
            if (KommexInstaller.RunCaptured(sc, "query KommexPostgres", out registered) != 0)
            {
                var code = KommexInstaller.RunCaptured(control, "register -N KommexPostgres -D \"" + data + "\" -S auto -U " + KommexInstaller.DatabaseAccount + " -P \"" + seal.DbAccountPassword + "\"", out registered);
                if (code != 0) throw new InvalidOperationException("Não foi possível preparar o banco local. " + TrimLog(registered));
            }
            KommexInstaller.Run(sc, "start KommexPostgres", true);
            if (!WaitForPort(seal.DbPort, 120)) throw new InvalidOperationException("O banco local não ficou pronto. " + DatabaseLog());
        }
        var password = new Dictionary<string, string> { { "PGPASSWORD", seal.DbPassword } };
        var create = StartProcess(Path.Combine(bin, "createdb.exe"), "-h 127.0.0.1 -p " + seal.DbPort.ToString(CultureInfo.InvariantCulture) + " -U kommex --maintenance-db=template1 kommex", bin, password);
        create.WaitForExit(20000);
    }

    private void StartApi(Seal seal, string runtime, bool bootstrap)
    {
        var api = Path.Combine(runtime, "api");
        var env = new Dictionary<string, string>
        {
            { "NODE_ENV", "production" },
            { "HOST", "127.0.0.1" },
            { "PORT", seal.ApiPort.ToString(CultureInfo.InvariantCulture) },
            { "DATABASE_URL", string.IsNullOrWhiteSpace(seal.DatabaseUrl)
                ? "postgresql://kommex:" + Uri.EscapeDataString(seal.DbPassword) + "@127.0.0.1:" + seal.DbPort.ToString(CultureInfo.InvariantCulture) + "/kommex"
                : seal.DatabaseUrl.Trim() },
            { "APP_JWT_SECRET", seal.JwtSecret },
            { "APP_JWT_EXPIRATION_SECONDS", "43200" },
            { "APP_SECRETS_KEY", seal.SecretsKey },
            { "APP_CORS_ALLOWED_ORIGINS", "http://127.0.0.1:" + seal.WebPort.ToString(CultureInfo.InvariantCulture) + ",http://localhost:" + seal.WebPort.ToString(CultureInfo.InvariantCulture) },
            { "KOMMEX_VERSION", VersionOf(runtime) },
            { "KOMMEX_LAN_NAME", Environment.MachineName },
            { "KOMMEX_LAN_PORT", seal.WebPort.ToString(CultureInfo.InvariantCulture) },
            { "KOMMEX_SYNC_FILE", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "sync-link.json") },
            { "KOMMEX_UPDATER_URL", "http://127.0.0.1:3011" },
            { "KOMMEX_UPDATER_TOKEN", seal.UpdaterToken },
            { "NODE_PATH", Path.Combine(api, "node_modules", ".pnpm", "node_modules") }
        };
        if (!string.IsNullOrWhiteSpace(seal.SyncDatabaseUrl))
            env["SYNC_DATABASE_URL"] = seal.SyncDatabaseUrl.Trim();
        env["SYNC_INTERVAL_SECONDS"] = "3";
        env["KOMMEX_PRINCIPAL"] = seal.Principal ? "1" : "0";
        if (bootstrap && !seal.Bootstrapped && !string.IsNullOrWhiteSpace(seal.OrganizationName))
        {
            env["APP_BOOTSTRAP_ORGANIZATION_NAME"] = seal.OrganizationName;
            env["APP_BOOTSTRAP_ORGANIZATION_SLUG"] = seal.OrganizationSlug;
            env["APP_BOOTSTRAP_BRANCH_NAME"] = seal.BranchName;
            if (!string.IsNullOrWhiteSpace(seal.AdminPassword))
            {
                env["APP_BOOTSTRAP_ADMIN_NAME"] = seal.AdminName;
                env["APP_BOOTSTRAP_ADMIN_EMAIL"] = seal.AdminEmail;
                env["APP_BOOTSTRAP_ADMIN_PASSWORD"] = seal.AdminPassword;
            }
        }
        var preload = Path.Combine(api, "kommex-paths.js");
        File.WriteAllText(preload,
            "var fs=require('fs'),path=require('path'),Module=require('module'),root=path.join(process.cwd(),'node_modules','.pnpm'),extra=[];" +
            "try{fs.readdirSync(root).forEach(function(name){var dir=path.join(root,name,'node_modules');if(fs.existsSync(dir))extra.push(dir);});}catch(e){}" +
            "var orig=Module._nodeModulePaths;Module._nodeModulePaths=function(from){return orig.call(this,from).concat(extra);};");
        var process = StartProcess(Path.Combine(runtime, "node", "node.exe"), "-r \"" + preload + "\" dist\\main.js", api, env);
        lock (gate) children.Add(process);
        if (!WaitFor("http://127.0.0.1:" + seal.ApiPort.ToString(CultureInfo.InvariantCulture) + "/actuator/health", 120))
        {
            throw new InvalidOperationException("A API local não ficou pronta. " + LastLog("node"));
        }
    }

    private void StartWeb(Seal seal, string runtime)
    {
        var env = new Dictionary<string, string>
        {
            { "NODE_ENV", "production" },
            { "PORT", seal.WebPort.ToString(CultureInfo.InvariantCulture) },
            { "HOSTNAME", "0.0.0.0" },
            { "BACKEND_URL", "http://127.0.0.1:" + seal.ApiPort.ToString(CultureInfo.InvariantCulture) },
            { "COOKIE_SECURE", "false" },
            { "NODE_PATH", Path.Combine(runtime, "web", "node_modules", ".pnpm", "node_modules") }
        };
        var process = StartProcess(Path.Combine(runtime, "node", "node.exe"), "apps\\web\\server.js", runtime + "\\web", env);
        lock (gate) children.Add(process);
    }

    private static string VersionOf(string runtime)
    {
        try
        {
            var path = Path.Combine(runtime, "version.txt");
            return File.Exists(path) ? File.ReadAllText(path).Trim() : "0.1.0";
        }
        catch (Exception)
        {
            return "0.1.0";
        }
    }

    private void StartUpdater(Seal seal, string runtime)
    {
        updater = new HttpListener();
        updater.Prefixes.Add("http://127.0.0.1:3011/");
        updater.Start();
        ThreadPool.QueueUserWorkItem(delegate { Listen(seal, runtime); });
    }

    private void Listen(Seal seal, string runtime)
    {
        while (updater != null && updater.IsListening)
        {
            HttpListenerContext context;
            try { context = updater.GetContext(); }
            catch (HttpListenerException) { return; }
            ThreadPool.QueueUserWorkItem(delegate { HandleUpdater(context, seal, runtime); });
        }
    }

    private void HandleUpdater(HttpListenerContext context, Seal seal, string runtime)
    {
        try
        {
            var authorized = false;
            var header = context.Request.Headers["Authorization"] ?? "";
            if (header.StartsWith("Bearer ", StringComparison.Ordinal))
            {
                var presented = Encoding.UTF8.GetBytes(header.Substring(7));
                var expected = Encoding.UTF8.GetBytes(seal.UpdaterToken ?? "");
                authorized = FixedEquals(presented, expected);
            }
            if (!authorized)
            {
                WriteJson(context, 404, "{\"message\":\"Não encontrado.\"}");
                return;
            }
            var path = context.Request.Url.AbsolutePath;
            if (context.Request.HttpMethod == "GET" && path == "/status")
            {
                WriteJson(context, 200, "{\"state\":\"" + updaterState + "\",\"message\":" + JsonString(updaterMessage) + ",\"targetVersion\":" + JsonString(updaterVersion) + "}");
                return;
            }
            if (context.Request.HttpMethod == "POST" && path == "/apply")
            {
                if (Interlocked.CompareExchange(ref updaterBusy, 1, 0) != 0)
                {
                    WriteJson(context, 409, "{\"message\":\"A atualização já está em andamento.\"}");
                    return;
                }
                updaterState = "running";
                updaterMessage = "Atualizando este Kommex.";
                WriteJson(context, 202, "{\"state\":\"running\",\"message\":\"Atualizando este Kommex.\",\"targetVersion\":null}");
                ThreadPool.QueueUserWorkItem(delegate { ApplyDownloaded(seal, runtime); });
                return;
            }
            WriteJson(context, 404, "{\"message\":\"Não encontrado.\"}");
        }
        catch (Exception error)
        {
            KommexInstaller.Log(error.GetType().Name);
        }
    }

    private void ApplyDownloaded(Seal seal, string runtime)
    {
        try
        {
            updaterState = "failed";
            updaterMessage = "A atualização deste instalador ainda precisa ser um pacote Kommex publicado.";
            KommexInstaller.Log(updaterMessage);
        }
        finally
        {
            Interlocked.Exchange(ref updaterBusy, 0);
        }
    }

    private static void WriteJson(HttpListenerContext context, int status, string body)
    {
        var bytes = Encoding.UTF8.GetBytes(body);
        context.Response.StatusCode = status;
        context.Response.ContentType = "application/json";
        context.Response.OutputStream.Write(bytes, 0, bytes.Length);
        context.Response.Close();
    }

    private static string JsonString(string value)
    {
        if (value == null) return "null";
        return "\"" + value.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }

    private Process StartProcess(string file, string arguments, string workingDirectory, Dictionary<string, string> env, string account = null, string accountPassword = null)
    {
        var start = new ProcessStartInfo
        {
            FileName = file,
            Arguments = arguments,
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        if (!string.IsNullOrEmpty(account)) return StartAsAccount(file, arguments, workingDirectory, account, accountPassword);
        var capture = env != null;
        if (env != null)
        {
            foreach (var pair in env) start.EnvironmentVariables[pair.Key] = pair.Value;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
        }
        var process = Process.Start(start);
        process.EnableRaisingEvents = true;
        if (capture) CaptureProcess(process, Path.GetFileNameWithoutExtension(file));
        return process;
    }

    private static void CaptureProcess(Process process, string name)
    {
        var logPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "logs", name + ".log");
        Directory.CreateDirectory(Path.GetDirectoryName(logPath));
        DataReceivedEventHandler write = delegate(object sender, DataReceivedEventArgs args)
        {
            if (string.IsNullOrEmpty(args.Data)) return;
            var line = args.Data;
            if (line.IndexOf("postgresql://", StringComparison.OrdinalIgnoreCase) >= 0) return;
            if (line.IndexOf("password", StringComparison.OrdinalIgnoreCase) >= 0) return;
            lock (captureGate) File.AppendAllText(logPath, line + Environment.NewLine);
        };
        process.OutputDataReceived += write;
        process.ErrorDataReceived += write;
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
    }

    private Process StartAsAccount(string file, string arguments, string workingDirectory, string account, string accountPassword)
    {
        var startup = new StartupInfo();
        startup.cb = Marshal.SizeOf(startup);
        startup.lpDesktop = string.Empty;
        var logPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "logs", "postgres.log");
        Directory.CreateDirectory(Path.GetDirectoryName(logPath));
        var output = CreateFile(logPath, 0x40000000, 1, IntPtr.Zero, 2, 0x80, IntPtr.Zero);
        var input = CreateFile("NUL", 0x80000000, 1, IntPtr.Zero, 3, 0x80, IntPtr.Zero);
        if (output == new IntPtr(-1) || input == new IntPtr(-1)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        SetHandleInformation(output, 1, 1);
        SetHandleInformation(input, 1, 1);
        startup.dwFlags = 0x100;
        startup.hStdInput = input;
        startup.hStdOutput = output;
        startup.hStdError = output;
        var command = "\"" + file + "\" " + arguments;
        ProcessInformation created;
        var started = CreateProcessWithLogonW(account, Environment.MachineName, accountPassword, 0, file, command, 0x08000000, IntPtr.Zero, workingDirectory, ref startup, out created);
        CloseHandle(output);
        CloseHandle(input);
        if (!started) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        if (created.hThread != IntPtr.Zero) CloseHandle(created.hThread);
        if (created.hProcess != IntPtr.Zero) CloseHandle(created.hProcess);
        var process = Process.GetProcessById(created.dwProcessId);
        process.EnableRaisingEvents = true;
        return process;
    }

    private static string LastLog(string name)
    {
        var logPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "logs", name + ".log");
        if (!File.Exists(logPath)) return "";
        var lines = File.ReadAllLines(logPath);
        for (var index = lines.Length - 1; index >= 0; index--)
        {
            var line = lines[index].Trim();
            if (line.Length == 0) continue;
            if (line.IndexOf("postgresql://", StringComparison.OrdinalIgnoreCase) >= 0) continue;
            if (line.IndexOf("password", StringComparison.OrdinalIgnoreCase) >= 0) continue;
            return line.Length > 220 ? line.Substring(0, 220) : line;
        }
        return "";
    }

    private static string DatabaseLog()
    {
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "database");
        var logPath = File.Exists(Path.Combine(root, "log", "kommex.log")) ? Path.Combine(root, "log", "kommex.log") : Path.Combine(root, "startup.log");
        if (!File.Exists(logPath)) return "";
        var lines = File.ReadAllLines(logPath);
        for (var index = lines.Length - 1; index >= 0; index--)
        {
            var line = lines[index].Trim();
            if (line.Length == 0) continue;
            return line.Length > 220 ? line.Substring(0, 220) : line;
        }
        return "";
    }

    private struct StartupInfo
    {
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX;
        public int dwY;
        public int dwXSize;
        public int dwYSize;
        public int dwXCountChars;
        public int dwYCountChars;
        public int dwFillAttribute;
        public int dwFlags;
        public short wShowWindow;
        public short cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput;
        public IntPtr hStdOutput;
        public IntPtr hStdError;
    }

    private struct ProcessInformation
    {
        public IntPtr hProcess;
        public IntPtr hThread;
        public int dwProcessId;
        public int dwThreadId;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcessWithLogonW(string user, string domain, string password, int logonFlags, string application, string command, int flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation information);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);

    private void StopNamed(string name)
    {
        lock (gate)
        {
            for (var index = children.Count - 1; index >= 0; index--)
            {
                var process = children[index];
                if (!process.ProcessName.Equals(name, StringComparison.OrdinalIgnoreCase)) continue;
                TryKill(process);
                children.RemoveAt(index);
            }
        }
    }

    private void StopChildren()
    {
        lock (gate)
        {
            for (var index = children.Count - 1; index >= 0; index--) TryKill(children[index]);
            children.Clear();
        }
    }

    private static bool RunningAsDatabaseAccount()
    {
        var name = WindowsIdentity.GetCurrent().Name ?? "";
        return name.EndsWith("\\" + KommexInstaller.DatabaseAccount, StringComparison.OrdinalIgnoreCase);
    }

    private static void ClearStalePid(string data)
    {
        var pidPath = Path.Combine(data, "postmaster.pid");
        if (!File.Exists(pidPath)) return;
        var lines = File.ReadAllLines(pidPath);
        int pid;
        if (lines.Length == 0 || !int.TryParse(lines[0].Trim(), out pid))
        {
            File.Delete(pidPath);
            return;
        }
        try
        {
            var process = Process.GetProcessById(pid);
            if (process.ProcessName.Equals("postgres", StringComparison.OrdinalIgnoreCase)) return;
        }
        catch (ArgumentException)
        {
        }
        File.Delete(pidPath);
    }

    private static void TryKill(Process process)
    {
        try
        {
            if (!process.HasExited) process.Kill();
        }
        catch (InvalidOperationException)
        {
            // The process already exited.
        }
    }

    private static bool WaitFor(string url, int seconds)
    {
        var deadline = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < deadline)
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Timeout = 2000;
                using ((HttpWebResponse)request.GetResponse()) return true;
            }
            catch (WebException)
            {
                Thread.Sleep(1000);
            }
        }
        return false;
    }

    private static bool WaitForPort(int port, int seconds)
    {
        var deadline = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < deadline)
        {
            try
            {
                using (var client = new System.Net.Sockets.TcpClient())
                {
                    var result = client.BeginConnect("127.0.0.1", port, null, null);
                    if (result.AsyncWaitHandle.WaitOne(500) && client.Connected) return true;
                }
            }
            catch (System.Net.Sockets.SocketException)
            {
                Thread.Sleep(500);
            }
        }
        return false;
    }

    private static void HashRange(HMAC hmac, Stream stream, long length)
    {
        var buffer = new byte[1024 * 1024];
        var remaining = length;
        while (remaining > 0)
        {
            var read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, remaining));
            if (read == 0) throw new InvalidOperationException("O pacote do Kommex está incompleto.");
            hmac.TransformBlock(buffer, 0, read, null, 0);
            remaining -= read;
        }
    }

    private static void ReadExact(Stream stream, byte[] buffer)
    {
        var offset = 0;
        while (offset < buffer.Length)
        {
            var read = stream.Read(buffer, offset, buffer.Length - offset);
            if (read == 0) throw new InvalidOperationException("O pacote do Kommex está incompleto.");
            offset += read;
        }
    }

    private static string Sha256(string path)
    {
        using (var stream = File.OpenRead(path))
        using (var hash = SHA256.Create())
        {
            return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
    }

    private static byte[] Slice(byte[] value, int start, int count)
    {
        var copy = new byte[count];
        Buffer.BlockCopy(value, start, copy, 0, count);
        return copy;
    }

    private static bool FixedEquals(byte[] left, byte[] right)
    {
        if (left == null || right == null || left.Length != right.Length) return false;
        var difference = 0;
        for (var index = 0; index < left.Length; index++) difference |= left[index] ^ right[index];
        return difference == 0;
    }
}
