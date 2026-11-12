using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class KommexInstaller
{
    private const string ServiceName = "Kommex";
    private const string Magic = "KOMMEX1";
    private static readonly string InstallDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    private static readonly string DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex");
    private static readonly string SealPath = Path.Combine(DataDir, "seal.bin");
    private static readonly string PortPath = Path.Combine(DataDir, "port.txt");
    private static readonly string LogPath = Path.Combine(DataDir, "logs", "service.log");
    private static readonly object LogGate = new object();

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            Directory.CreateDirectory(DataDir);
            var command = args.Length == 0 ? "open" : args[0];
            if (command == "service")
            {
                ServiceBase.Run(new KommexService());
                return 0;
            }
            if (command == "pack") return Pack(args);
            if (command == "seal") return Seal(args);
            if (command == "install") return InstallService();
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
            else Fail(error.Message);
            return 1;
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

    private static int Seal(string[] args)
    {
        Directory.CreateDirectory(DataDir);
        ProtectDirectory(DataDir, false);
        if (File.Exists(SealPath))
        {
            Log("Instalação existente preservada.");
            return 0;
        }
        var key = File.ReadAllBytes(Required(args, "--key"));
        var setup = ReadJson<SetupRequest>(File.ReadAllBytes(Required(args, "--setup")));
        if (key.Length != 64) throw new InvalidOperationException("A chave do instalador está incompleta.");
        if (string.IsNullOrWhiteSpace(setup.OrganizationName)) throw new InvalidOperationException("Informe o nome da empresa.");
        if (string.IsNullOrWhiteSpace(setup.AdminName)) throw new InvalidOperationException("Informe o nome de quem administra.");
        if (setup.AdminEmail == null || setup.AdminEmail.IndexOf('@') < 1) throw new InvalidOperationException("Informe um e-mail válido.");
        if (setup.AdminPassword == null || setup.AdminPassword.Length < 8) throw new InvalidOperationException("A senha precisa ter pelo menos 8 caracteres.");
        var seal = new Seal
        {
            DbPassword = Token(32),
            JwtSecret = Hex(64),
            SecretsKey = Hex(64),
            UpdaterToken = Hex(32),
            PayloadKey = Convert.ToBase64String(key),
            OrganizationName = setup.OrganizationName.Trim(),
            OrganizationSlug = Slug(setup.OrganizationName),
            BranchName = "Matriz",
            AdminName = setup.AdminName.Trim(),
            AdminEmail = setup.AdminEmail.Trim().ToLowerInvariant(),
            AdminPassword = setup.AdminPassword,
            Bootstrapped = false,
            ApiPort = 58080,
            WebPort = 53000,
            DbPort = 55432
        };
        WriteSeal(seal);
        File.WriteAllText(PortPath, seal.WebPort.ToString(CultureInfo.InvariantCulture));
        return 0;
    }

    private static int InstallService()
    {
        StopService();
        Run("sc", "delete " + ServiceName, true);
        var bin = "\"" + Path.Combine(InstallDir, "Kommex.exe") + "\" service";
        var created = Run("sc", "create " + ServiceName + " binPath= \"" + bin + "\" start= auto DisplayName= \"Kommex\"", false);
        if (created != 0) throw new InvalidOperationException("Não foi possível registrar o serviço do Kommex.");
        Run("sc", "description " + ServiceName + " \"Servidor local do Kommex\"", true);
        Run("sc", "failure " + ServiceName + " reset= 86400 actions= restart/5000/restart/5000/restart/5000", true);
        StartService();
        var seal = ReadSeal();
        if (!WaitFor("http://127.0.0.1:" + seal.WebPort + "/login", 180))
        {
            throw new InvalidOperationException("O Kommex não ficou pronto. Veja o registro em " + LogPath);
        }
        return 0;
    }

    private static int UninstallService()
    {
        StopService();
        Run("sc", "delete " + ServiceName, true);
        var remove = File.Exists(Path.Combine(DataDir, "remove-data"));
        if (remove && Directory.Exists(DataDir))
        {
            GrantAdministrators(DataDir);
            Directory.Delete(DataDir, true);
        }
        return 0;
    }

    private static int Open()
    {
        StartService();
        var port = 53000;
        if (File.Exists(PortPath) && !int.TryParse(File.ReadAllText(PortPath).Trim(), out port)) port = 53000;
        var url = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/login";
        if (!WaitFor(url, 120)) throw new InvalidOperationException("O Kommex ainda não respondeu. Tente abrir de novo em instantes.");
        Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
        return 0;
    }

    private static void StartService()
    {
        using (var controller = new ServiceController(ServiceName))
        {
            if (controller.Status == ServiceControllerStatus.Running) return;
            controller.Start();
            controller.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30));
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
                controller.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(40));
            }
        }
        catch (InvalidOperationException)
        {
            // The service is not installed yet.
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
        catch (IOException)
        {
            // The log directory can be locked while the service is stopping.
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
        if (encrypt) TryEncrypt(path);
    }

    private static void GrantAdministrators(string path)
    {
        var info = new DirectoryInfo(path);
        var security = info.GetAccessControl();
        var admins = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        security.AddAccessRule(new FileSystemAccessRule(admins, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        info.SetAccessControl(security);
    }

    private static void TryEncrypt(string path)
    {
        try
        {
            EncryptFile(path);
            foreach (var entry in Directory.EnumerateFileSystemEntries(path, "*", SearchOption.AllDirectories))
            {
                EncryptFile(entry);
            }
        }
        catch (Exception error)
        {
            Log("Proteção de arquivo ignorada: " + error.GetType().Name);
        }
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EncryptFile(string path);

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

    private static int Run(string file, string arguments, bool ignoreFailure)
    {
        var process = Process.Start(new ProcessStartInfo
        {
            FileName = file,
            Arguments = arguments,
            UseShellExecute = false,
            CreateNoWindow = true
        });
        process.WaitForExit();
        if (!ignoreFailure && process.ExitCode != 0) return process.ExitCode;
        return process.ExitCode;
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
        try
        {
            var seal = KommexInstaller.ReadSeal();
            var runtime = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "runtime");
            Extract(seal, runtime);
            StartDatabase(seal, runtime);
            StartApi(seal, runtime, true);
            if (!seal.Bootstrapped)
            {
                seal.AdminPassword = null;
                seal.Bootstrapped = true;
                KommexInstaller.WriteSeal(seal);
                StopNamed("node");
                StartApi(seal, runtime, false);
            }
            StartWeb(seal, runtime);
            StartUpdater(seal, runtime);
            KommexInstaller.Log("Kommex em execução.");
        }
        catch (Exception error)
        {
            KommexInstaller.Log(error.Message);
            StopChildren();
            throw;
        }
    }

    protected override void OnStop()
    {
        if (updater != null) updater.Stop();
        var runtime = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "runtime");
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "database");
        var control = Path.Combine(runtime, "postgres", "bin", "pg_ctl.exe");
        if (File.Exists(control))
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
        if (Directory.Exists(runtime)) Directory.Delete(runtime, true);
        Directory.CreateDirectory(runtime);
        var archivePath = Path.Combine(Path.GetDirectoryName(runtime), "payload.tar");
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
        KommexInstaller.ProtectDirectory(runtime, true);
        File.WriteAllText(stampPath, stamp);
    }

    private const int MagicLength = 7;

    private void StartDatabase(Seal seal, string runtime)
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kommex", "database");
        var bin = Path.Combine(runtime, "postgres", "bin");
        var initdb = Path.Combine(bin, "initdb.exe");
        var postgres = Path.Combine(bin, "postgres.exe");
        if (!File.Exists(postgres)) throw new InvalidOperationException("O banco local não veio no instalador.");
        if (!File.Exists(Path.Combine(data, "PG_VERSION")))
        {
            if (Directory.Exists(data)) Directory.Delete(data, true);
            Directory.CreateDirectory(data);
            KommexInstaller.ProtectDirectory(data, false);
            var passwordFile = Path.Combine(Path.GetDirectoryName(data), "db.pass");
            File.WriteAllText(passwordFile, seal.DbPassword + Environment.NewLine);
            try
            {
                var init = StartProcess(initdb, "-D \"" + data + "\" -U kommex --pwfile=\"" + passwordFile + "\" --auth=scram-sha-256 --encoding=UTF8 --no-locale", bin, null);
                init.WaitForExit();
                if (init.ExitCode != 0) throw new InvalidOperationException("Não foi possível preparar o banco local.");
            }
            finally
            {
                if (File.Exists(passwordFile)) File.Delete(passwordFile);
            }
            File.AppendAllText(Path.Combine(data, "postgresql.conf"), Environment.NewLine + "listen_addresses = 'localhost'" + Environment.NewLine + "port = " + seal.DbPort.ToString(CultureInfo.InvariantCulture) + Environment.NewLine);
        }
        var server = StartProcess(postgres, "-D \"" + data + "\"", bin, null);
        lock (gate) children.Add(server);
        if (!WaitForPort(seal.DbPort, 40)) throw new InvalidOperationException("O banco local não ficou pronto.");
    }

    private void StartApi(Seal seal, string runtime, bool bootstrap)
    {
        var api = Path.Combine(runtime, "api");
        var env = new Dictionary<string, string>
        {
            { "NODE_ENV", "production" },
            { "HOST", "127.0.0.1" },
            { "PORT", seal.ApiPort.ToString(CultureInfo.InvariantCulture) },
            { "DATABASE_URL", "postgresql://kommex:" + Uri.EscapeDataString(seal.DbPassword) + "@127.0.0.1:" + seal.DbPort.ToString(CultureInfo.InvariantCulture) + "/kommex" },
            { "APP_JWT_SECRET", seal.JwtSecret },
            { "APP_SECRETS_KEY", seal.SecretsKey },
            { "APP_CORS_ALLOWED_ORIGINS", "http://127.0.0.1:" + seal.WebPort.ToString(CultureInfo.InvariantCulture) + ",http://localhost:" + seal.WebPort.ToString(CultureInfo.InvariantCulture) },
            { "KOMMEX_VERSION", VersionOf(runtime) },
            { "KOMMEX_UPDATER_URL", "http://127.0.0.1:3011" },
            { "KOMMEX_UPDATER_TOKEN", seal.UpdaterToken }
        };
        if (bootstrap && !seal.Bootstrapped)
        {
            env["APP_BOOTSTRAP_ORGANIZATION_NAME"] = seal.OrganizationName;
            env["APP_BOOTSTRAP_ORGANIZATION_SLUG"] = seal.OrganizationSlug;
            env["APP_BOOTSTRAP_BRANCH_NAME"] = seal.BranchName;
            env["APP_BOOTSTRAP_ADMIN_NAME"] = seal.AdminName;
            env["APP_BOOTSTRAP_ADMIN_EMAIL"] = seal.AdminEmail;
            env["APP_BOOTSTRAP_ADMIN_PASSWORD"] = seal.AdminPassword ?? "";
        }
        var process = StartProcess(Path.Combine(runtime, "node", "node.exe"), "dist\\main.js", api, env);
        lock (gate) children.Add(process);
        if (!WaitFor("http://127.0.0.1:" + seal.ApiPort.ToString(CultureInfo.InvariantCulture) + "/actuator/health", 120))
        {
            throw new InvalidOperationException("A API local não ficou pronta.");
        }
    }

    private void StartWeb(Seal seal, string runtime)
    {
        var env = new Dictionary<string, string>
        {
            { "NODE_ENV", "production" },
            { "PORT", seal.WebPort.ToString(CultureInfo.InvariantCulture) },
            { "HOSTNAME", "127.0.0.1" },
            { "BACKEND_URL", "http://127.0.0.1:" + seal.ApiPort.ToString(CultureInfo.InvariantCulture) },
            { "COOKIE_SECURE", "false" }
        };
        var process = StartProcess(Path.Combine(runtime, "node", "node.exe"), "apps\\web\\server.js", runtime + "\\web", env);
        lock (gate) children.Add(process);
    }

    private static string VersionOf(string runtime)
    {
        var path = Path.Combine(runtime, "version.txt");
        return File.Exists(path) ? File.ReadAllText(path).Trim() : "0.1.0";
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

    private Process StartProcess(string file, string arguments, string workingDirectory, Dictionary<string, string> env)
    {
        var start = new ProcessStartInfo
        {
            FileName = file,
            Arguments = arguments,
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        if (env != null)
        {
            foreach (var pair in env) start.EnvironmentVariables[pair.Key] = pair.Value;
        }
        var process = Process.Start(start);
        process.EnableRaisingEvents = true;
        return process;
    }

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
