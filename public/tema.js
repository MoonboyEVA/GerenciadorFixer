// Antes da primeira pintura, para a tela não piscar na cor errada.
(() => {
  const escuro = matchMedia('(prefers-color-scheme: dark)');
  window.aplicarTema = () => {
    const t = localStorage.getItem('tema') || 'escuro';
    document.documentElement.dataset.tema = t === 'auto' ? (escuro.matches ? 'escuro' : 'claro') : t;
  };
  escuro.addEventListener('change', window.aplicarTema);
  window.aplicarTema();
})();
