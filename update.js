// Yeni build yayınlandıysa "Yeni sürüm hazır" penceresi gösterir
(() => {
  const build = Number(document.querySelector('meta[name="APP_BUILD"]').content);
  const pencere = document.getElementById('surum');

  async function kontrol() {
    try {
      const yanit = await fetch('version.json', { cache: 'no-store' });
      if (yanit.ok && (await yanit.json()).build > build && !pencere.open) pencere.showModal();
    } catch { /* bağlantı yoksa sonraki denemede bakılır */ }
  }

  document.getElementById('surumYenile').addEventListener('click', () => location.reload());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kontrol(); });
  setInterval(kontrol, 5 * 60 * 1000);
  kontrol();
})();
