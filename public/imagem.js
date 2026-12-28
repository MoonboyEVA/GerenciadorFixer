/** Reduz a foto antes de guardar ou enviar. Devolve JPEGs em base64. */
export async function reduzir(arquivo, lado = 1280, ladoMini = 72) {
  const img = await createImageBitmap(arquivo).catch(() => {
    throw new Error(/hei[cf]/i.test(arquivo.type + arquivo.name)
      ? 'Foto em HEIC não abre no Windows. No iPhone, use Ajustes, Câmera, Formatos, Mais compatível.' : 'Não consegui abrir esta imagem');
  });
  const jpeg = (max, qualidade) => {
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', qualidade).split(',')[1];
  };
  const r = { imagem: jpeg(lado, .82), miniatura: jpeg(ladoMini, .7) };
  img.close();
  return r;
}
