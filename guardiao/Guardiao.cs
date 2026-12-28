// Guardião do Fernando Cell: fica ao lado do relógio, mantém o programa ligado, segura o desligamento
// do Windows até os dados serem conferidos e mostra o alarme quando a janela do app não está visível.
// Compilado na instalação com o compilador que já vem no Windows (C# 5).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Win {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool ShutdownBlockReasonCreate(IntPtr h, string motivo);
  [DllImport("user32.dll")] public static extern bool ShutdownBlockReasonDestroy(IntPtr h);
  [DllImport("kernel32.dll")] public static extern bool SetProcessShutdownParameters(uint nivel, uint opcoes);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int modo);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string classe, string titulo);
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] public static extern int mciSendString(string comando, StringBuilder r, int n, IntPtr h);
  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int atributo, ref int valor, int tamanho);
}

static class Programa {
  public static string Pasta = AppDomain.CurrentDomain.BaseDirectory;
  static string Sufixo = Environment.GetEnvironmentVariable("FERNANDO_PORTA") ?? "";
  public static EventWaitHandle PedidoAbrir, PedidoEncerrar;

  static EventWaitHandle Sinal(string nome) { return new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\FernandoCell." + nome + Sufixo); }

  [STAThread]
  static void Main(string[] args) {
    bool encerrar = Array.IndexOf(args, "--encerrar") >= 0;
    PedidoAbrir = Sinal("Abrir"); PedidoEncerrar = Sinal("Encerrar");
    bool primeiro;
    using (Mutex m = new Mutex(true, "Local\\FernandoCell.Guardiao" + Sufixo, out primeiro)) {
      if (!primeiro) {
        Win.AllowSetForegroundWindow(-1);
        (encerrar ? PedidoEncerrar : PedidoAbrir).Set();
        // Quem instala espera o programa antigo sair antes de trocar os arquivos.
        if (encerrar) try { if (m.WaitOne(30000)) m.ReleaseMutex(); } catch (AbandonedMutexException) { }
        return;
      }
      if (encerrar) return;
      Win.SetProcessDPIAware();
      Win.SetProcessShutdownParameters(0x3FF, 0); // é avisado do desligamento antes dos outros programas
      Application.EnableVisualStyles();
      Application.Run(new Guardiao());
      GC.KeepAlive(m);
    }
  }
}

class Guardiao : Form {
  const int WM_QUERYENDSESSION = 0x11, WM_ENDSESSION = 0x16;
  const long CRITICO = 0x40000000;
  readonly NotifyIcon icone;
  readonly ManualResetEvent respondeu = new ManualResetEvent(false);
  readonly object trava = new object();
  Process servidor;
  bool abrirQuandoPronto = true, pronto, parando;
  bool salvoOk; string salvoMotivo = "";
  int quedas; DateTime ligadoEm;
  Alerta alerta, recado;

  public Guardiao() {
    // O Windows só respeita o bloqueio de quem tem janela visível; esta é transparente e fica fora da tela.
    Text = "Fernando Cell (guardião)"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; Opacity = 0;
    StartPosition = FormStartPosition.Manual; Location = new Point(-32000, -32000); Size = new Size(1, 1);
    Icon ic = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    Icon = ic;
    ContextMenuStrip menu = new ContextMenuStrip();
    menu.Items.Add("Abrir Fernando Cell", null, delegate { Abrir(); });
    menu.Items.Add("Encerrar", null, delegate { Encerrar(); });
    icone = new NotifyIcon { Icon = ic, Text = "Fernando Cell", ContextMenuStrip = menu, Visible = true };
    icone.MouseClick += delegate(object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Abrir(); };
  }

  protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x80 | 0x08000000; return p; } }
  protected override bool ShowWithoutActivation { get { return true; } }

  protected override void OnShown(EventArgs e) {
    base.OnShown(e);
    Escutar(Programa.PedidoAbrir, Abrir); Escutar(Programa.PedidoEncerrar, Encerrar);
    Ligar();
  }

  void Escutar(EventWaitHandle sinal, Action acao) {
    ThreadPool.RegisterWaitForSingleObject(sinal, delegate { Na(acao); }, null, -1, false);
  }
  void Na(Action acao) { try { if (IsHandleCreated) BeginInvoke(acao); } catch (InvalidOperationException) { } }

  static string Node() {
    List<string> onde = new List<string>();
    onde.Add(Path.Combine(Programa.Pasta, "runtime"));
    onde.Add(Path.Combine(Environment.GetEnvironmentVariable("ProgramW6432") ?? "C:\\Program Files", "nodejs"));
    onde.AddRange((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
    foreach (string p in onde) try { string f = Path.Combine(p.Trim('"', ' '), "node.exe"); if (File.Exists(f)) return f; } catch (ArgumentException) { }
    return null;
  }

  static ProcessStartInfo Comando(string argumentos) {
    ProcessStartInfo i = new ProcessStartInfo(Node() ?? "node.exe", argumentos);
    i.UseShellExecute = false; i.CreateNoWindow = true; i.WorkingDirectory = Programa.Pasta;
    return i;
  }

  void Ligar() {
    if (parando) return;
    pronto = false;
    if (Node() == null) { MessageBox.Show("O Node.js não foi encontrado. Rode o INSTALAR.bat de novo.", "Fernando Cell"); Sair(); return; }
    ProcessStartInfo i = Comando("--disable-warning=ExperimentalWarning --max-old-space-size=256 \"" + Path.Combine(Programa.Pasta, "server\\index.js") + "\"");
    i.RedirectStandardInput = true; i.RedirectStandardOutput = true; i.StandardOutputEncoding = Encoding.UTF8;
    i.EnvironmentVariables["FERNANDO_GUARDIAO"] = "1";
    Process p = new Process { StartInfo = i, EnableRaisingEvents = true };
    p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) Recebeu(p, e.Data); };
    p.Exited += delegate { Na(delegate { Caiu(p); }); };
    try { p.Start(); p.BeginOutputReadLine(); lock (trava) servidor = p; ligadoEm = DateTime.Now; }
    catch (Exception) { Religar(); }
  }

  void Caiu(Process p) {
    if (p != servidor || parando) return;
    FecharAlerta(); FecharRecado();
    if ((DateTime.Now - ligadoEm).TotalMinutes > 5) quedas = 0;
    Religar();
  }

  void Religar() {
    quedas++;
    System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = Math.Min(30, quedas * quedas) * 1000 };
    t.Tick += delegate { t.Dispose(); Ligar(); };
    t.Start();
  }

  static string Texto(string b64) { return Encoding.UTF8.GetString(Convert.FromBase64String(b64)); }

  // Chega em outra linha de execução: SALVO precisa ser visto mesmo com a janela esperando no desligamento.
  void Recebeu(Process p, string linha) {
    string[] c = linha.Split('\t');
    try {
      if (c[0] == "SALVO") { salvoOk = c[1] == "ok"; salvoMotivo = Texto(c[2]); respondeu.Set(); }
      else if (c[0] == "PRONTO") Na(delegate { pronto = true; if (abrirQuandoPronto) { abrirQuandoPronto = false; Abrir(); } });
      else if (c[0] == "ALARME") { string a = Texto(c[1]), b = Texto(c[2]), som = Texto(c[3]); Na(delegate { MostrarAlerta(a, b, som); }); }
      else if (c[0] == "RECADO") { string a = Texto(c[1]), b = Texto(c[2]), som = Texto(c[3]); Na(delegate { MostrarRecado(a, b, som); }); }
      else if (c[0] == "ALARME_FIM") Na(FecharAlerta);
      else if (c[0] == "ENCERRAR") Na(Encerrar);
    } catch (Exception) { }
  }

  void Mandar(string comando) {
    try { Process p; lock (trava) p = servidor; if (p != null && !p.HasExited) { p.StandardInput.WriteLine(comando); p.StandardInput.Flush(); } } catch (Exception) { }
  }

  void Abrir() {
    if (!pronto) { abrirQuandoPronto = true; return; }
    IntPtr h = Win.FindWindow("Chrome_WidgetWin_1", "Fernando Cell");
    if (h != IntPtr.Zero) { if (Win.IsIconic(h)) Win.ShowWindow(h, 9); Win.SetForegroundWindow(h); return; }
    try { Process.Start(Comando("\"" + Path.Combine(Programa.Pasta, "abrir.js") + "\"")).Dispose(); } catch (Exception) { }
  }

  /* ---------- Conferir e sair ---------- */

  /// Pede ao programa para gravar, conferir e fechar. Devolve null se deu certo, ou o motivo.
  string Conferir(int limite, bool fecharJanela) {
    parando = true;
    Process p; lock (trava) p = servidor;
    if (p == null || p.HasExited) return null; // nada aberto, nada a perder: o banco grava a cada alteração
    respondeu.Reset();
    Mandar(fecharJanela ? "SALVAR_E_FECHAR" : "SALVAR");
    Stopwatch s = Stopwatch.StartNew();
    while (!respondeu.WaitOne(100)) {
      if (p.HasExited && !respondeu.WaitOne(300)) return "O programa fechou antes de confirmar.";
      if (s.ElapsedMilliseconds > limite) return "A conferência demorou demais.";
    }
    if (!salvoOk) return salvoMotivo;
    p.WaitForExit(3000);
    return null;
  }

  void Encerrar() {
    if (parando) return;
    FecharAlerta(); FecharRecado();
    string motivo = Conferir(25000, true);
    if (motivo != null && MessageBox.Show("Não consegui confirmar que tudo foi salvo:\n" + motivo + "\n\nEncerrar mesmo assim?", "Fernando Cell", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) { Voltar(); return; }
    Sair();
  }

  void Voltar() {
    try { Process p; lock (trava) p = servidor; if (p != null && !p.HasExited) p.Kill(); } catch (Exception) { }
    parando = false; quedas = 0; Ligar();
  }

  void Sair() { icone.Visible = false; Application.Exit(); }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_QUERYENDSESSION) {
      // Enquanto esta resposta não sai, o Windows não desliga. Se demorar, ele mostra este texto na tela.
      Win.ShutdownBlockReasonCreate(Handle, "Conferindo se tudo foi salvo. O desligamento continua sozinho.");
      bool critico = (m.LParam.ToInt64() & CRITICO) != 0;
      string motivo = Conferir(critico ? 4000 : 25000, false);
      if (motivo == null || critico) { Win.ShutdownBlockReasonDestroy(Handle); m.Result = new IntPtr(1); }
      else { Win.ShutdownBlockReasonDestroy(Handle); Win.ShutdownBlockReasonCreate(Handle, "Não consegui confirmar que tudo foi salvo. Cancele e abra o app. " + motivo); m.Result = IntPtr.Zero; }
      return;
    }
    if (m.Msg == WM_ENDSESSION) {
      Win.ShutdownBlockReasonDestroy(Handle);
      if (m.WParam != IntPtr.Zero) Sair();
      else Voltar(); // o desligamento foi cancelado: volta a trabalhar
      m.Result = IntPtr.Zero;
      return;
    }
    base.WndProc(ref m);
  }

  /* ---------- Alarme ---------- */
  void MostrarAlerta(string titulo, string texto, string som) {
    FecharAlerta();
    alerta = new Alerta(titulo, texto, som, false);
    alerta.Entendi += delegate { FecharAlerta(); Mandar("ENTENDI"); };
    alerta.Adiar += delegate { FecharAlerta(); Mandar("ADIAR"); };
    alerta.Show();
  }
  /// Um cliente respondeu e a janela do app não está na frente. Some sozinho.
  void MostrarRecado(string titulo, string texto, string som) {
    FecharRecado();
    recado = new Alerta(titulo, texto, som, true);
    recado.Entendi += delegate { FecharRecado(); Mandar("CONVERSA"); Abrir(); };
    recado.Adiar += FecharRecado;
    if (alerta != null) recado.Top -= alerta.Height + 12;
    recado.Show();
  }
  void FecharRecado() { if (recado != null) { Alerta a = recado; recado = null; a.Close(); a.Dispose(); } }
  void FecharAlerta() { if (alerta != null) { Alerta a = alerta; alerta = null; a.Close(); a.Dispose(); } }
}

/// Aviso pequeno no canto da tela, por cima das outras janelas e sem roubar o teclado.
class Alerta : Form {
  public event Action Entendi, Adiar;
  /// Recado: toca uma vez só e some em 10 segundos. Cada tipo tem o seu canal de som, para um não calar o outro.
  readonly string canal;
  readonly System.Windows.Forms.Timer silencio = new System.Windows.Forms.Timer { Interval = 20000 };

  public Alerta(string titulo, string texto, string som, bool ehRecado) {
    canal = ehRecado ? "fcrecado" : "fcalarme";
    if (ehRecado) silencio.Interval = 10000;
    float k; using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
    Func<int, int> e = delegate(int n) { return (int)Math.Round(n * k); };
    Text = ehRecado ? "Mensagem no Fernando Cell" : "Alarme do Fernando Cell"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
    BackColor = Color.FromArgb(15, 21, 26); ForeColor = Color.FromArgb(238, 244, 247);
    Size = new Size(e(372), e(156));
    Rectangle area = Screen.PrimaryScreen.WorkingArea;
    Location = new Point(area.Right - Width - e(16), area.Bottom - Height - e(16));
    Controls.Add(new Label { Text = titulo, Font = new Font("Segoe UI Semibold", 11.5f), UseMnemonic = false, AutoEllipsis = true, Location = new Point(e(18), e(16)), Size = new Size(Width - e(36), e(24)) });
    Controls.Add(new Label { Text = texto, Font = new Font("Segoe UI", 10f), ForeColor = Color.FromArgb(148, 164, 175), UseMnemonic = false, AutoEllipsis = true, Location = new Point(e(18), e(42)), Size = new Size(Width - e(36), e(48)) });
    int meio = (Width - e(46)) / 2;
    Controls.Add(Botao(ehRecado ? "Depois" : "Adiar 10 min", e(18), Height - e(54), meio, e(38), Color.FromArgb(26, 35, 43), Color.FromArgb(85, 176, 255), delegate { if (Adiar != null) Adiar(); }));
    Controls.Add(Botao(ehRecado ? "Abrir" : "Entendi", e(28) + meio, Height - e(54), meio, e(38), Color.FromArgb(55, 162, 255), Color.FromArgb(0, 19, 31), delegate { if (Entendi != null) Entendi(); }));
    Shown += delegate { int redondo = 2; try { Win.DwmSetWindowAttribute(Handle, 33, ref redondo, 4); } catch (Exception) { } Tocar(som); };
    FormClosed += delegate { Calar(); silencio.Dispose(); };
    silencio.Tick += delegate { Calar(); if (ehRecado && Adiar != null) Adiar(); };
  }

  static Button Botao(string t, int x, int y, int w, int h, Color fundo, Color letra, Action clique) {
    Button b = new Button { Text = t, Bounds = new Rectangle(x, y, w, h), BackColor = fundo, ForeColor = letra, FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI Semibold", 10f), TabStop = false };
    b.FlatAppearance.BorderSize = 0;
    b.Click += delegate { clique(); };
    return b;
  }

  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x8 | 0x80 | 0x08000000; return p; } }
  protected override void OnPaint(PaintEventArgs e) { base.OnPaint(e); using (Pen p = new Pen(Color.FromArgb(55, 162, 255))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1); }

  void Tocar(string som) {
    silencio.Start();
    if (som.Length > 0 && Win.mciSendString("open \"" + Curto(som) + "\" type mpegvideo alias " + canal, null, 0, IntPtr.Zero) == 0
      && Win.mciSendString("play " + canal + (canal == "fcalarme" ? " repeat" : ""), null, 0, IntPtr.Zero) == 0) return;
    System.Media.SystemSounds.Exclamation.Play();
  }
  /// O tocador do Windows recusa caminhos compridos: nesse caso toca uma cópia com nome curto.
  string Curto(string som) {
    if (som.Length < 100) return som;
    string copia = Path.Combine(Path.GetTempPath(), canal + Path.GetExtension(som));
    try { File.Copy(som, copia, true); return copia; } catch (Exception) { return File.Exists(copia) ? copia : som; }
  }
  void Calar() { silencio.Stop(); Win.mciSendString("close " + canal, null, 0, IntPtr.Zero); }
}
