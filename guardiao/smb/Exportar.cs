// Lê o programa antigo (SMB Store, em Access) e grava cada tabela em JSON. Só leitura: nada muda no SMB.
using System; using System.Collections.Generic; using System.Data; using System.Data.OleDb; using System.Globalization; using System.IO; using System.Text; using System.Text.RegularExpressions;

public static class Exportar {
  static readonly CultureInfo Neutra = CultureInfo.InvariantCulture;
  // Usuários, senhas, permissões e licença do SMB ficam de fora.
  static readonly Regex Fora = new Regex("Senha|Usu.rios|^MSys|^hd$|^tblRibbons$|^tblFun", RegexOptions.IgnoreCase);

  static void Texto(StringBuilder b, string s) {
    b.Append('"');
    foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.AppendFormat("\\u{0:x4}", (int)c); else b.Append(c); }
    b.Append('"');
  }
  static void Valor(StringBuilder b, object v) {
    if (v is DBNull) b.Append("null");
    else if (v is bool) b.Append((bool)v ? "true" : "false");
    else if (v is DateTime) Texto(b, ((DateTime)v).ToString("yyyy-MM-ddTHH:mm:ss", Neutra));
    else if (v is string) Texto(b, (string)v);
    else if (v is byte[]) Texto(b, Convert.ToBase64String((byte[])v));
    else if (v is Guid) Texto(b, v.ToString());
    else if (v is double) b.Append(((double)v).ToString("R", Neutra));
    else if (v is float) b.Append(((float)v).ToString("R", Neutra));
    else b.Append(Convert.ToString(v, Neutra));
  }
  static void Gravar(string arquivo, string texto) { File.WriteAllText(arquivo, texto, new UTF8Encoding(false)); }

  public static string Rodar(string programa, string destino) {
    Directory.CreateDirectory(destino);
    foreach (string velho in Directory.GetFiles(destino, "*.json")) File.Delete(velho);
    using (OleDbConnection c = Abrir(programa)) {
      List<string> tabelas = new List<string>();
      foreach (DataRow r in c.GetSchema("Tables").Rows) {
        string nome = (string)r["TABLE_NAME"], tipo = (string)r["TABLE_TYPE"];
        if ((tipo == "LINK" || nome == "cs_fluxo_caixa") && !Fora.IsMatch(nome)) tabelas.Add(nome);
      }
      if (!tabelas.Contains("Tbl_Cad_Produtos") || !tabelas.Contains("Pedidos_Vendas")) throw new Exception("Este arquivo não parece ser o SMB Store.");
      StringBuilder indice = new StringBuilder(); int total = 0;
      // Com uma tabela sempre aberta, o Access não reabre o banco protegido a cada leitura: de um minuto para poucos segundos.
      using (OleDbCommand presa = new OleDbCommand("SELECT * FROM [Tbl_Cad_Produtos]", c)) using (OleDbDataReader aberta = presa.ExecuteReader()) { aberta.Read();
      foreach (string t in tabelas) {
        int n = 0; StringBuilder b = new StringBuilder("[\n");
        using (OleDbCommand q = new OleDbCommand("SELECT * FROM [" + t + "]", c)) using (OleDbDataReader r = q.ExecuteReader()) {
          while (r.Read()) {
            if (n++ > 0) b.Append(",\n");
            b.Append('{');
            for (int i = 0; i < r.FieldCount; i++) { if (i > 0) b.Append(','); Texto(b, r.GetName(i)); b.Append(':'); Valor(b, r.GetValue(i)); }
            b.Append('}');
          }
        }
        using (OleDbCommand q = new OleDbCommand("SELECT count(*) FROM [" + t + "]", c)) { int devia = Convert.ToInt32(q.ExecuteScalar()); if (devia != n) throw new Exception("A tabela " + t + " mudou durante a leitura. Feche o SMB e tente de novo."); }
        string nomeArquivo = t.Replace('/', '-');
        Gravar(Path.Combine(destino, nomeArquivo + ".json"), b.Append("\n]\n").ToString());
        if (indice.Length > 0) indice.Append(",\n");
        indice.Append("    "); Texto(indice, nomeArquivo); indice.Append(": ").Append(n); total += n;
      }
      }
      // Por último: sem este arquivo, o app entende que a exportação não terminou.
      Gravar(Path.Combine(destino, "pronto.json"), "{\n  \"em\": \"" + DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss", Neutra) + "\",\n  \"tabelas\": {\n" + indice + "\n  }\n}\n");
      return tabelas.Count + " tabelas, " + total + " linhas";
    }
  }
  static OleDbConnection Abrir(string programa) {
    Exception ultimo = null;
    foreach (string v in new[] { "16.0", "12.0" }) {
      try { OleDbConnection c = new OleDbConnection("Provider=Microsoft.ACE.OLEDB." + v + ";Mode=Read;Data Source=" + programa); c.Open(); return c; }
      catch (InvalidOperationException e) { ultimo = e; }
    }
    throw new Exception("SEM_MOTOR", ultimo);
  }
}
