(() => {
  const db = window.supabase.createClient(AYAR.url, AYAR.anahtar, {
    auth: { storage: window.sessionStorage }
  });
  // Her sekmenin oturumu ayrıdır: sekmeler arası bildirim kapatılır (supabase-js 2.120.0 iç özelliği;
  // kütüphane güncellenirse iki sekme testi tekrarlanmalı)
  db.auth.broadcastChannel?.close();
  db.auth.broadcastChannel = null;
  const $ = (id) => document.getElementById(id);
  let kayitlar = [];
  let rehber = []; // Supabase'deki sabit birim/kişi listesi
  let dahililer = new Map(); // dahili -> rehber adı
  let otomatikAd = null; // dahiliden otomatik yazılan ad
  let istekNo = 0;
  let duzenlenen = null;
  let silinecek = null;
  let onayAni = 0;
  let admin = false;
  let kanal = null;
  let yoklama = null;
  let bekleyen = null;
  let ilkYukleme = true;
  // Yeni düşen kayıtlar parlar: kayıt id'si -> göründüğü an
  const PARLAMA = 2500;
  const yeniler = new Map();
  let sonId = null;

  const bicim = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

  // Sunucudaki ad_soyad_kaydet ile aynı kural; asıl düzeltme sunucuda yapılır
  function adBicimle(metin) {
    return metin.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR')
      .replace(/(^|[ -])([^ -])/g, (_, once, harf) => once + harf.toLocaleUpperCase('tr-TR'));
  }

  // '@' yoksa kullanıcı adıdır: Türkçe harfler sadeleşir, alan adı eklenir
  function girisEpostasi(metin) {
    const ad = metin.trim();
    if (ad.includes('@')) return ad;
    const harfler = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
    return ad.toLocaleLowerCase('tr-TR').replace(/[çğıöşü]/g, (h) => harfler[h]) + '@arama.local';
  }

  function svgIkon(ad) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ikon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#icon-${ad}`);
    svg.append(use);
    return svg;
  }

  function durumSatiri(sinif, ikonAdi, metin, donsun) {
    const tr = document.createElement('tr');
    tr.className = sinif;
    const td = document.createElement('td');
    td.colSpan = 6;
    const sarmal = document.createElement('div');
    sarmal.className = 'durum-mesaji';
    const ikon = svgIkon(ikonAdi);
    if (donsun) ikon.classList.add('donen');
    const span = document.createElement('span');
    span.textContent = metin;
    sarmal.append(ikon, span);
    td.append(sarmal);
    tr.append(td);
    return tr;
  }

  // tur: 'hata' | 'liste' (yükleme hatası) | 'tamam'
  function bildir(metin, tur = 'hata') {
    $('durum').textContent = metin;
    $('durum').dataset.tur = metin ? tur : '';
  }

  // Alan bazlı doğrulama: input kırmızıya döner, altında kısa mesaj çıkar
  function alanGecersiz(id, mesaj) {
    $(id).classList.add('gecersiz');
    $(id).setAttribute('aria-invalid', 'true');
    $(`${id}Hata`).textContent = mesaj;
  }

  function alanGecerli(id) {
    $(id).classList.remove('gecersiz');
    $(id).removeAttribute('aria-invalid');
    $(`${id}Hata`).textContent = '';
  }

  function tumAlanlarGecerli() {
    for (const alan of ['dahili', 'arayan', 'konu']) alanGecerli(alan);
  }

  // Yazarken otomatik temizlik: "." sonrası boşluk tamamen silinir, art arda boşluk teke iner.
  // İmleç konumu, silinen karakterlere göre yeniden hesaplanır (yazarken sıçramasın diye).
  function girdiTemizle(e) {
    const girdi = e.target;
    const ham = girdi.value;
    const imlec = girdi.selectionStart;
    let temiz = '', dusenOncesi = 0, bosluktaydi = false, noktadaydi = false;
    for (let i = 0; i < ham.length; i++) {
      const h = ham[i];
      let tutulsun;
      if (h === ' ') {
        tutulsun = !bosluktaydi && !noktadaydi;
        bosluktaydi = true;
      } else {
        tutulsun = true;
        bosluktaydi = false;
        noktadaydi = h === '.';
      }
      if (tutulsun) temiz += h;
      else if (i < imlec) dusenOncesi++;
    }
    if (temiz === ham) return;
    girdi.value = temiz;
    const yeniImlec = imlec - dusenOncesi;
    girdi.setSelectionRange(yeniImlec, yeniImlec);
  }

  function isaretle() {
    for (const tr of $('liste').rows) tr.classList.toggle('duzenleniyor', tr.dataset.id === String(duzenlenen));
  }

  function ciz() {
    const q = $('ara').value.trim().toLocaleLowerCase('tr');
    sayilariCiz();
    const gorunen = kayitlar.filter((k) =>
      [k.dahili, k.arayan, k.konu].join(' ').toLocaleLowerCase('tr').includes(q));
    if (!gorunen.length) {
      $('liste').replaceChildren(durumSatiri('bos-durum', 'search', 'Kayıt bulunamadı.', false));
    } else {
      $('liste').replaceChildren(...gorunen.map((k) => {
        const tr = document.createElement('tr');
        tr.dataset.id = k.id;
        if (silinecek === k.id) tr.className = 'onay';
        const alanlar = [bicim.format(new Date(k.aranma_saati)), k.dahili, k.arayan, k.konu, k.profiles?.ad ?? '-'];
        for (const deger of alanlar) tr.insertCell().textContent = deger;
        const islem = tr.insertCell();
        islem.className = 'islem';
        if (admin || k.created_by === acikKullanici) {
          const onay = silinecek === k.id;
          const grup = document.createElement('div');
          grup.className = 'islem-grup';
          grup.append(
            dugme('edit', 'Düzenle', 'sade ikon-dugme', () => duzenle(k)),
            dugme('delete', 'Sil', 'sade ikon-dugme', () => sil(k.id)));
          // Onay düğmesi ikisinin üstünü kaplar; çift tıklama yanlışlıkla silmesin
          if (onay) grup.append(dugme('alert', 'Silmeyi onayla', 'tehlike ikon-dugme onay-dugme',
            () => { if (performance.now() - onayAni > 400) sil(k.id); }));
          islem.append(grup);
        }
        // Liste yeniden çizilirse parlama kaldığı yerden sürer
        const gecen = performance.now() - yeniler.get(k.id);
        if (gecen < PARLAMA) {
          tr.classList.add('yeni');
        } else yeniler.delete(k.id);
        return tr;
      }));
    }
    isaretle();
    isikCiz();
    $('sayi').textContent = gorunen.length ? `${gorunen.length} kayıt` : 'Kayıt yok';
  }

  // Kişi başı kayıt sayısı; arama kutusundan etkilenmez
  function sayilariCiz() {
    const kisiler = new Map();
    for (const k of kayitlar) {
      const kisi = kisiler.get(k.created_by) ?? { ad: k.profiles?.ad ?? '-', adet: 0 };
      kisi.adet++;
      kisiler.set(k.created_by, kisi);
    }
    const sirali = [...kisiler.values()].sort((a, b) => b.adet - a.adet || a.ad.localeCompare(b.ad, 'tr'));
    const satirlar = sirali.length ? sirali.map((k) => `${k.ad}: ${k.adet} kayıt`) : ['Kayıt yok'];
    $('sayiListe').replaceChildren(...satirlar.map((metin) => {
      const li = document.createElement('li');
      li.textContent = metin;
      return li;
    }));
  }

  // Yeni satır efekti: renk hücrelere verilmez, süre bitince silinen ayrı bir katmandadır; tablo yeniden çizilirse kaldığı yerden sürer
  function isikCiz() {
    const alan = $('liste').closest('.kaydir');
    alan.querySelectorAll('.isik').forEach((e) => e.remove());
    const kutu = alan.getBoundingClientRect();
    for (const tr of $('liste').querySelectorAll('tr.yeni')) {
      const gecen = performance.now() - yeniler.get(Number(tr.dataset.id));
      const r = tr.getBoundingClientRect();
      const isik = document.createElement('div');
      isik.className = 'isik';
      isik.setAttribute('aria-hidden', 'true');
      Object.assign(isik.style, {
        top: `${r.top - kutu.top + alan.scrollTop}px`, left: `${r.left - kutu.left + alan.scrollLeft}px`,
        width: `${r.width}px`, height: `${r.height}px`
      });
      isik.style.setProperty('--gecikme', `-${gecen}ms`);
      setTimeout(() => isik.remove(), PARLAMA - gecen);
      alan.append(isik);
    }
  }

  function dugme(ikonAdi, metin, sinif, tikla) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = sinif;
    b.title = metin;
    b.append(svgIkon(ikonAdi));
    const span = document.createElement('span');
    span.textContent = metin;
    b.append(span);
    b.addEventListener('click', tikla);
    return b;
  }

  function formuSifirla() {
    duzenlenen = null;
    otomatikAd = null;
    $('kayitForm').reset();
    tumAlanlarGecerli();
    onerileriKapat();
    arayanIpucuKapat();
    $('kaydet').lastChild.textContent = 'Kaydet';
    $('vazgec').hidden = true;
    $('formBaslik').textContent = 'Yeni Kayıt';
    isaretle();
  }

  function duzenle(k) {
    duzenlenen = k.id;
    otomatikAd = null;
    onerileriKapat();
    arayanIpucuKapat();
    tumAlanlarGecerli();
    for (const alan of ['dahili', 'arayan', 'konu']) $(alan).value = k[alan];
    $('kaydet').lastChild.textContent = 'Güncelle';
    $('vazgec').hidden = false;
    $('formBaslik').textContent = 'Kayıt Düzenleme';
    bildir('');
    isaretle();
    $('dahili').focus();
  }

  async function sil(id) {
    if (silinecek !== id) {
      silinecek = id;
      onayAni = performance.now();
      ciz();
      setTimeout(() => { if (silinecek === id) { silinecek = null; ciz(); } }, 4000);
      return;
    }
    silinecek = null;
    const { data, error } = await db.from('calls').delete().eq('id', id).select('id');
    if (duzenlenen === id && !error) formuSifirla();
    await yukle();
    if (error || !data.length) bildir('Silinemedi. Kayıt silinmiş ya da yetkiniz yok olabilir.');
  }

  // Art arda gelen değişiklikleri tek yüklemede topla
  function tazele() {
    clearTimeout(bekleyen);
    bekleyen = setTimeout(yukle, 200);
  }

  function canliKapat() {
    if (kanal) db.removeChannel(kanal);
    kanal = null;
    clearInterval(yoklama);
    yoklama = null;
    clearTimeout(bekleyen);
    $('canli').textContent = '';
    $('canli').dataset.mod = '';
  }

  function baglantiYok() {
    canliKapat();
    $('canli').textContent = 'Bağlantı yok';
    $('canli').dataset.mod = 'yok';
  }

  function canliAc() {
    if (!navigator.onLine) {
      baglantiYok();
      return;
    }
    // Her açılışta yeni kanal; kapatılan kanalın geç gelen bildirimi yok sayılır
    const yeniKanal = db.channel(`calls-canli-${Date.now()}`);
    kanal = yeniKanal
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, tazele)
      .subscribe((durum) => {
        if (kanal !== yeniKanal) return;
        if (durum === 'SUBSCRIBED') {
          clearInterval(yoklama);
          yoklama = null;
          $('canli').textContent = 'Canlı';
          $('canli').dataset.mod = 'canli';
          tazele();
        } else {
          // WebSocket engellenirse 10 saniyede bir yenile
          $('canli').textContent = '10 sn’de bir yenileniyor';
          $('canli').dataset.mod = 'yoklama';
          yoklama ??= setInterval(yukle, 10000);
        }
      });
  }

  async function yukle() {
    const no = ++istekNo;
    if (ilkYukleme) $('liste').replaceChildren(durumSatiri('yukleniyor', 'refresh', 'Yükleniyor…', true));
    let sorgu = db.from('calls').select('*, profiles(ad)')
      .order('aranma_saati', { ascending: false }).limit(500);
    const { data, error } = await sorgu;
    if (no !== istekNo) return;
    ilkYukleme = false;
    if (error) bildir('Liste alınamadı. Bağlantıyı kontrol edip sayfayı yenileyin.', 'liste');
    else if ($('durum').dataset.tur === 'liste') bildir('');
    if (error) { $('liste').replaceChildren(durumSatiri('bos-durum', 'alert', 'Liste alınamadı.', false)); return; }
    if (sonId !== null) {
      for (const k of data) if (k.id > sonId) yeniler.set(k.id, performance.now());
    }
    sonId = Math.max(sonId ?? 0, ...data.map((k) => k.id));
    kayitlar = data;
    ciz();
  }

  let acikKullanici = null;
  function oturum(session) {
    $('girisForm').hidden = !!session;
    const id = session?.user.id ?? null;
    if (id === acikKullanici) return;
    acikKullanici = id;
    $('uygulama').hidden = true;
    $('adForm').hidden = true;
    $('adForm').reset();
    $('adHata').textContent = '';
    $('adOnizleme').textContent = '';
    $('kapatOnay').close();
    $('rehberPencere').close();
    sayacDurdur();
    $('kullaniciAd').textContent = '';
    istekNo++;
    kayitlar = [];
    rehber = [];
    dahililer = new Map();
    ilkYukleme = true;
    sonId = null;
    yeniler.clear();
    ciz();
    canliKapat();
    silinecek = null;
    formuSifirla();
    bildir('');
    admin = session?.user.app_metadata?.role === 'admin';
    if (!session) return;
    profilAc(id);
  }

  function uygulamaAc(ad) {
    $('adForm').hidden = true;
    $('uygulama').hidden = false;
    $('kullaniciAd').textContent = ad;
    $('kapat').hidden = !admin;
    $('rehberDugme').hidden = !admin;
    sayacBaslat();
    rehberYukle();
    yukle();
    canliAc();
  }

  // Liste alınamazsa tamamlama yalnızca ekrandaki kayıtlardan çalışır
  async function rehberYukle() {
    const id = acikKullanici;
    const { data, error } = await db.from('rehber').select('ad, rehber_dahili(dahili)').order('ad');
    if (error || id !== acikKullanici) return false;
    rehber = data.map((r) => r.ad);
    dahililer = new Map(data.flatMap((r) => r.rehber_dahili.map((d) => [d.dahili, r.ad])));
    rehberCiz();
    return true;
  }

  // ---- Rehber penceresi (yalnızca admin; yetkiyi sunucuda RLS denetler) ----
  function rehberBildir(metin, tur = 'hata') {
    $('rehberDurum').textContent = metin;
    $('rehberDurum').dataset.tur = metin ? tur : '';
  }

  // Düzenlenen ad ve henüz kaydedilmemiş hali; liste yeniden çizilse de korunur
  let rehberDuzenlenen = null;
  let rehberTaslak = '';
  let rehberSilinecek = null;
  let rehberOnayAni = 0;
  let rehberDahiliTaslak = '';
  // Numaraları açık olan ad (yalnızca 2 ve üzeri numarada)
  let rehberAcik = null;
  let yeniDahiliTaslak = '';
  let dahiliSilinecek = null;
  let dahiliOnayAni = 0;

  const numaralar = (ad) => [...dahililer].filter(([, a]) => a === ad).map(([d]) => d).sort();

  // Girilen numaralar geçerli ve boşta mı; sorun varsa mesaj döner
  function dahiliSorunu(liste, ad) {
    const bozuk = liste.find((d) => !/^[0-9]{4}$/.test(d));
    if (bozuk !== undefined) return `Dahili 4 haneli olmalı: ${bozuk}`;
    const dolu = liste.find((d) => dahililer.has(d) && dahililer.get(d) !== ad);
    return dolu ? `${dolu} zaten tanımlı: ${dahililer.get(dolu)}` : '';
  }

  const dahiliHataMetni = (error) => error?.code === '23505'
    ? 'Bu dahili zaten tanımlı.' : 'Dahili kaydedilemedi. Bağlantıyı kontrol edip tekrar deneyin.';

  async function dahiliEkle(ad, girdi) {
    const d = girdi.value.trim();
    if (!d) return;
    const sorun = numaralar(ad).includes(d) ? 'Bu dahili zaten ekli.' : dahiliSorunu([d], ad);
    if (sorun) { rehberBildir(sorun); return; }
    const { error } = await db.from('rehber_dahili').insert({ dahili: d, ad });
    if (error) { rehberBildir(dahiliHataMetni(error)); return; }
    yeniDahiliTaslak = '';
    await rehberYukle();
    rehberBildir(`Eklendi: ${d}`, 'tamam');
    $('rehberYeniDahili')?.focus();
  }

  async function dahiliSil(d) {
    if (dahiliSilinecek !== d) {
      dahiliSilinecek = d;
      dahiliOnayAni = performance.now();
      rehberCiz();
      setTimeout(() => { if (dahiliSilinecek === d) { dahiliSilinecek = null; rehberCiz(); } }, 4000);
      return;
    }
    if (performance.now() - dahiliOnayAni <= 400) return;
    dahiliSilinecek = null;
    const { data, error } = await db.from('rehber_dahili').delete().eq('dahili', d).select('dahili');
    await rehberYukle();
    if (error || !data.length) rehberBildir('Silinemedi. Listeyi kontrol edip tekrar deneyin.');
    else rehberBildir(`Silindi: ${d}`, 'tamam');
  }

  function rehberPanel(ad) {
    const panel = document.createElement('div');
    panel.className = 'rehber-panel';
    for (const d of numaralar(ad)) {
      const onay = dahiliSilinecek === d;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = onay ? 'tehlike dahili-cip' : 'sade dahili-cip';
      b.textContent = onay ? `${d} silinsin mi?` : `${d} ×`;
      b.setAttribute('aria-label', onay ? `${d} silmeyi onayla` : `${d} numarasını sil`);
      b.addEventListener('click', () => dahiliSil(d));
      panel.append(b);
    }
    const girdi = document.createElement('input');
    girdi.id = 'rehberYeniDahili';
    girdi.inputMode = 'numeric';
    girdi.maxLength = 4;
    girdi.autocomplete = 'off';
    girdi.placeholder = 'Yeni dahili';
    girdi.setAttribute('aria-label', 'Yeni dahili');
    girdi.value = yeniDahiliTaslak;
    girdi.addEventListener('input', () => {
      girdi.value = girdi.value.replace(/[^0-9]/g, '');
      yeniDahiliTaslak = girdi.value;
      rehberBildir('');
    });
    girdi.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) dahiliEkle(ad, girdi); }
    });
    const ekle = document.createElement('button');
    ekle.type = 'button';
    ekle.textContent = 'Ekle';
    ekle.addEventListener('click', () => dahiliEkle(ad, girdi));
    panel.append(girdi, ekle);
    return panel;
  }

  function rehberDuzenle(ad) {
    rehberDuzenlenen = ad;
    rehberSilinecek = null;
    rehberTaslak = ad ?? '';
    rehberDahiliTaslak = ad ? numaralar(ad).join(', ') : '';
    rehberAcik = null;
    rehberBildir('');
    rehberCiz();
    $('rehberDuzenGirdi')?.focus();
  }

  function rehberDuzenSatiri() {
    const li = document.createElement('li');
    const girdi = document.createElement('input');
    girdi.id = 'rehberDuzenGirdi';
    girdi.maxLength = 100;
    girdi.autocomplete = 'off';
    girdi.setAttribute('aria-label', 'Yeni ad');
    girdi.value = rehberTaslak;
    const kaydet = dugme('check', 'Güncelle', 'ikon-dugme onay-dugme', () => rehberGuncelle(kaydet));
    girdi.addEventListener('input', girdiTemizle);
    girdi.addEventListener('input', () => { rehberTaslak = girdi.value; rehberBildir(''); });
    girdi.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (!kaydet.disabled) rehberGuncelle(kaydet); }
      if (e.key === 'Escape') { e.preventDefault(); rehberDuzenle(null); } // pencere açık kalır
    });
    const dahiliGirdi = document.createElement('input');
    dahiliGirdi.id = 'rehberDuzenDahili';
    dahiliGirdi.autocomplete = 'off';
    dahiliGirdi.placeholder = 'Dahililer (virgülle)';
    dahiliGirdi.setAttribute('aria-label', 'Dahililer, virgülle ayırın');
    dahiliGirdi.value = rehberDahiliTaslak;
    dahiliGirdi.addEventListener('input', () => { rehberDahiliTaslak = dahiliGirdi.value; rehberBildir(''); });
    dahiliGirdi.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (!kaydet.disabled) rehberGuncelle(kaydet); }
      if (e.key === 'Escape') { e.preventDefault(); rehberDuzenle(null); }
    });
    // Düzenle ve Sil görünmez kalıp ölçü verir; yeni düğmeler tam üstlerine oturur
    const yerine = (ikon, metin, ustDugme) => {
      const kutu = document.createElement('div');
      kutu.className = 'islem-grup';
      const olcu = dugme(ikon, metin, 'sade ikon-dugme', () => {});
      olcu.style.visibility = 'hidden';
      kutu.append(olcu, ustDugme);
      return kutu;
    };
    const grup = document.createElement('div');
    grup.className = 'rehber-duzen';
    grup.append(
      yerine('edit', 'Düzenle', kaydet),
      yerine('delete', 'Sil', dugme('cancel', 'Vazgeç', 'sade ikon-dugme onay-dugme', () => rehberDuzenle(null))));
    li.append(girdi, dahiliGirdi, grup);
    return li;
  }

  async function rehberGuncelle(b) {
    const eski = rehberDuzenlenen;
    const yeni = rehberTaslak.trim();
    const girilen = [...new Set(rehberDahiliTaslak.split(/[\s,;]+/).filter(Boolean))];
    const onceki = numaralar(eski);
    const eklenecek = girilen.filter((d) => !onceki.includes(d));
    const silinecekler = onceki.filter((d) => !girilen.includes(d));
    if (yeni === eski && !eklenecek.length && !silinecekler.length) { rehberDuzenle(null); return; }
    if (yeni.length < 2) { rehberBildir('En az 2 karakter yazın.'); return; }
    if (rehber.some((r) => r !== eski && sade(r) === sade(yeni))) { rehberBildir('Bu ad rehberde zaten var.'); return; }
    const sorun = dahiliSorunu(eklenecek, eski);
    if (sorun) { rehberBildir(sorun); return; }
    b.disabled = true;
    if (yeni !== eski) {
      const { data, error } = await db.from('rehber').update({ ad: yeni }).eq('ad', eski).select('ad');
      if (error || !data.length) {
        b.disabled = false;
        rehberBildir(error?.code === '23505' ? 'Bu ad rehberde zaten var.' : 'Güncellenemedi. Bağlantıyı kontrol edip tekrar deneyin.');
        return;
      }
      // Numaralar veritabanında yeni ada kendiliğinden taşınır
      rehber = rehber.map((r) => (r === eski ? yeni : r));
      for (const [d, a] of dahililer) if (a === eski) dahililer.set(d, yeni);
      rehberDuzenlenen = yeni;
    }
    // Önce ekle, sonra sil: ekleme olmazsa eski numaralar kaybolmasın
    let hata = null;
    if (eklenecek.length) ({ error: hata } = await db.from('rehber_dahili').insert(eklenecek.map((d) => ({ dahili: d, ad: yeni }))));
    if (!hata && silinecekler.length) ({ error: hata } = await db.from('rehber_dahili').delete().in('dahili', silinecekler));
    await rehberYukle();
    if (hata) {
      b.disabled = false;
      rehberCiz();
      rehberBildir(dahiliHataMetni(hata));
      return;
    }
    rehberDuzenle(null);
    rehberBildir(`Güncellendi: ${yeni}`, 'tamam');
  }

  function rehberCiz() {
    const odak = document.activeElement?.id;
    if (rehberAcik !== null && numaralar(rehberAcik).length < 2) rehberAcik = null;
    const q = sade($('rehberAd').value);
    const satirlar = [...rehber].sort((a, b) => a.localeCompare(b, 'tr'))
      .filter((ad) => ad === rehberDuzenlenen || sade(ad).includes(q))
      .map((ad) => {
        if (ad === rehberDuzenlenen) return rehberDuzenSatiri();
        const li = document.createElement('li');
        const nolar = numaralar(ad);
        const coklu = nolar.length > 1;
        const span = document.createElement(coklu ? 'button' : 'span');
        span.textContent = nolar.length === 1 ? `${ad} · ${nolar[0]}` : ad;
        if (coklu) {
          span.type = 'button';
          span.className = 'rehber-ac';
          span.setAttribute('aria-expanded', rehberAcik === ad);
          const adet = document.createElement('b');
          adet.append(svgIkon('link'), String(nolar.length));
          span.append(adet);
          li.addEventListener('click', (e) => {
            if (e.target.closest('.islem-grup, .rehber-panel')) return;
            rehberAcik = rehberAcik === ad ? null : ad;
            yeniDahiliTaslak = '';
            dahiliSilinecek = null;
            rehberBildir('');
            rehberCiz();
            $('rehberListe').querySelector('[aria-expanded="true"]')?.focus();
          });
        }
        const grup = document.createElement('div');
        grup.className = 'islem-grup';
        grup.append(
          dugme('edit', 'Düzenle', 'sade ikon-dugme', () => rehberDuzenle(ad)),
          dugme('delete', 'Sil', 'sade ikon-dugme', () => rehberSil(ad)));
        // Arama listesindeki gibi: onay düğmesi ikisinin üstünü kaplar; çift tıklama yanlışlıkla silmesin
        if (rehberSilinecek === ad) {
          li.className = 'onay';
          grup.append(dugme('alert', 'Silmeyi onayla', 'tehlike ikon-dugme onay-dugme',
            () => { if (performance.now() - rehberOnayAni > 400) rehberSil(ad); }));
        }
        li.append(span, grup);
        if (coklu && rehberAcik === ad) li.append(rehberPanel(ad));
        return li;
      });
    if (!satirlar.length) {
      const li = document.createElement('li');
      li.textContent = rehber.length ? 'Eşleşen ad yok.' : 'Rehber boş.';
      satirlar.push(li);
    }
    $('rehberListe').replaceChildren(...satirlar);
    $('rehberSayi').textContent = `${rehber.length} birim/kişi`;
    if (['rehberDuzenGirdi', 'rehberDuzenDahili', 'rehberYeniDahili'].includes(odak)) $(odak)?.focus();
  }

  async function rehberSil(ad) {
    if (rehberSilinecek !== ad) {
      rehberSilinecek = ad;
      rehberOnayAni = performance.now();
      rehberCiz();
      setTimeout(() => { if (rehberSilinecek === ad) { rehberSilinecek = null; rehberCiz(); } }, 4000);
      return;
    }
    rehberSilinecek = null;
    rehberCiz();
    const { data, error } = await db.from('rehber').delete().eq('ad', ad).select('ad');
    await rehberYukle();
    if (error || !data.length) rehberBildir('Silinemedi. Listeyi kontrol edip tekrar deneyin.');
    else rehberBildir(`Silindi: ${ad}`);
  }

  $('rehberDugme').addEventListener('click', async () => {
    $('rehberForm').reset();
    rehberDuzenlenen = null;
    rehberSilinecek = null;
    rehberAcik = null;
    dahiliSilinecek = null;
    rehberBildir('');
    rehberCiz();
    $('rehberPencere').showModal();
    if (!(await rehberYukle())) rehberBildir('Rehber alınamadı. Bağlantıyı kontrol edin.');
  });
  $('rehberKapat').addEventListener('click', () => $('rehberPencere').close());
  // Yazarken liste süzülür (aynı ad var mı görülsün)
  $('rehberAd').addEventListener('input', girdiTemizle);
  $('rehberAd').addEventListener('input', () => { rehberBildir(''); rehberCiz(); });
  $('rehberForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ad = $('rehberAd').value.trim();
    if (ad.length < 2) { rehberBildir('En az 2 karakter yazın.'); return; }
    if (rehber.some((r) => sade(r) === sade(ad))) { rehberBildir('Bu ad rehberde zaten var.'); return; }
    $('rehberEkle').disabled = true;
    const { error } = await db.from('rehber').insert({ ad });
    $('rehberEkle').disabled = false;
    if (error) {
      rehberBildir(error.code === '23505' ? 'Bu ad rehberde zaten var.' : 'Eklenemedi. Bağlantıyı kontrol edip tekrar deneyin.');
      return;
    }
    $('rehberForm').reset();
    await rehberYukle();
    rehberBildir(`Eklendi: ${ad}`, 'tamam');
    $('rehberAd').focus();
  });

  // ---- Sayaç ve hatırlatma (bilgisayarın saatiyle) ----
  let sayacZamani = null;
  let sonBakis = 0;
  let hatirlatmaAcik = false;

  // Günün planı: [görünme zamanı, hedefler]. Pazar boş; son hedef günü kapatma saatidir
  function gunPlani(simdi) {
    const saat = (s, d = 0) => new Date(simdi).setHours(s, d, 0, 0);
    const gun = simdi.getDay();
    if (gun === 0) return null;
    return gun === 6 ? [saat(8), [saat(13)]] : [saat(7, 45), [saat(14), saat(17)]];
  }

  function sayacGuncelle() {
    const simdi = Date.now();
    const [baslangic, hedefler] = gunPlani(new Date(simdi)) ?? [0, []];
    const gecen = hedefler.filter((h) => h > sonBakis && h <= simdi);
    sonBakis = simdi;
    if (gecen.length) hatirlat(gecen.at(-1), admin && gecen.includes(hedefler.at(-1)));
    const hedef = hedefler.find((h) => h > simdi);
    $('sayac').hidden = !hedef || simdi < baslangic;
    if ($('sayac').hidden) return;
    const sn = Math.ceil((hedef - simdi) / 1000);
    const iki = (n) => String(n).padStart(2, '0');
    $('sayac').textContent = `Rapor gönderimine kalan süre: ${iki(Math.floor(sn / 3600))}:${iki(Math.floor(sn / 60) % 60)}:${iki(sn % 60)}`;
  }

  function hatirlat(hedef, gunSonu) {
    $('hatirlatmaSaat').textContent = `Saat ${new Date(hedef).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
    $('hatirlatmaNot').hidden = !gunSonu;
    hatirlatmaAcik = true;
    if (!$('hatirlatma').open) $('hatirlatma').showModal();
  }

  function sayacBaslat() {
    sayacDurdur();
    sonBakis = Date.now();
    sayacGuncelle();
    sayacZamani = setInterval(sayacGuncelle, 1000);
  }

  function sayacDurdur() {
    clearInterval(sayacZamani);
    $('sayac').hidden = true;
    hatirlatmaAcik = false;
    $('hatirlatma').close();
  }

  $('hatirlatmaKapat').addEventListener('click', () => { hatirlatmaAcik = false; $('hatirlatma').close(); });
  // Yalnızca Kapat düğmesi: Esc engellenir, tarayıcı yine de kapatırsa yeniden açılır
  $('hatirlatma').addEventListener('cancel', (e) => e.preventDefault());
  $('hatirlatma').addEventListener('close', () => { if (hatirlatmaAcik && !$('hatirlatma').open) $('hatirlatma').showModal(); });

  // Ad Soyad kaydedilmeden uygulama açılmaz
  async function profilAc(id) {
    const { data, error } = await db.from('profiles').select('ad, ad_onayli').eq('id', id).single();
    if (id !== acikKullanici) return;
    if (!error && data.ad_onayli) {
      uygulamaAc(data.ad);
      return;
    }
    $('adForm').hidden = false;
    $('adKaydet').disabled = !!error;
    if (error) $('adHata').textContent = 'Profil alınamadı. Sayfayı yenileyin.';
    else $('adSoyad').focus();
  }
  // ---- Excel (herkes) ve Günü Kapat (yalnızca admin; silme yetkisini sunucuda RLS denetler) ----
  const BASLIKLAR = ['Sıra', 'Tarih', 'Saat', 'Dahili', 'Birim/Kişi', 'Konu', 'Kaydeden'];
  let kapanacak = [];

  // Listedeki 500 sınırından bağımsız, tüm kayıtlar; boş sayfa gelene kadar
  async function tumKayitlar() {
    const hepsi = [];
    for (;;) {
      const { data, error } = await db.from('calls').select('*, profiles(ad)')
        .order('aranma_saati').order('id').range(hepsi.length, hepsi.length + 999);
      if (error) throw error;
      if (!data.length) return hepsi;
      hepsi.push(...data);
    }
  }

  const degerler = (k, n) => {
    const t = new Date(k.aranma_saati);
    return [n + 1, new Date(t.getFullYear(), t.getMonth(), t.getDate()), t, k.dahili, k.arayan, k.konu, k.profiles?.ad ?? '-'];
  };
  const iz = (k) => JSON.stringify([k.dahili, k.arayan, k.konu]);
  function dosyaAdi() {
    const t = new Date(), iki = (n) => String(n).padStart(2, '0');
    return `arama-kayit-${t.getFullYear()}-${iki(t.getMonth() + 1)}-${iki(t.getDate())}-${iki(t.getHours())}${iki(t.getMinutes())}`;
  }

  // Ortak hazırlık: düğmeleri kilitle, kayıtları al
  async function kayitIslemi(is) {
    const id = acikKullanici;
    $('excel').disabled = $('kapat').disabled = true;
    bildir('');
    try {
      const hepsi = await tumKayitlar();
      if (id !== acikKullanici) return;
      if (!hepsi.length) bildir('Aktarılacak kayıt yok.');
      else await is(hepsi);
    } catch {
      bildir('Kayıtlar alınamadı. Hiçbir şey silinmedi.');
    } finally {
      $('excel').disabled = $('kapat').disabled = false;
    }
  }

  async function excelIndir(hepsi) {
    const id = acikKullanici;
    // Logo alınamazsa dosya logosuz üretilir
    const logo = await fetch('img/acibadem-logo.png?v=1')
      .then(async (y) => (y.ok ? new Uint8Array(await y.arrayBuffer()) : null)).catch(() => null);
    if (id !== acikKullanici) return false;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(window.excelOlustur({
      baslik: 'Arama Kayıt Listesi',
      bilgi: `Dışa aktarma: ${bicim.format(new Date())}   |   Toplam: ${hepsi.length} kayıt`,
      basliklar: BASLIKLAR,
      satirlar: hepsi.map(degerler),
      genislikler: [7, 13, 9, 10, 30, 60, 24],
      ortali: [0, 3],
      saatSutunu: 2,
      logo
    }));
    a.download = `${dosyaAdi()}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return true;
  }

  async function gunuKapat(hepsi) {
    if (!(await excelIndir(hepsi)) || !admin) return;
    kapanacak = hepsi;
    $('kapatMetin').textContent = `${hepsi.length} kayıt Excel dosyasına aktarıldı. İndirilen dosyayı kontrol ettiyseniz silin. Silinen kayıtlar geri gelmez.`;
    $('kapatOnay').showModal();
  }

  // Yalnızca dosyaya giren ve o zamandan beri değişmeyen kayıtlar silinir
  async function gunuSil() {
    const liste = kapanacak;
    kapanacak = [];
    $('kapatOnay').close();
    if (!admin || !liste.length) return;
    $('excel').disabled = $('kapat').disabled = true;
    let silinen = 0;
    try {
      const guncel = new Map((await tumKayitlar()).map((k) => [k.id, iz(k)]));
      if (liste.some((k) => guncel.has(k.id) && guncel.get(k.id) !== iz(k))) {
        bildir('Dosya indirildikten sonra kayıt değişmiş. Hiçbir şey silinmedi, Günü Kapat’a yeniden basın.');
        return;
      }
      for (let i = 0; i < liste.length; i += 100) {
        const { data, error } = await db.from('calls').delete()
          .in('id', liste.slice(i, i + 100).map((k) => k.id)).select('id');
        if (error) throw error;
        silinen += data.length;
      }
      formuSifirla();
      bildir(`Gün kapatıldı, ${silinen} kayıt silindi.`, 'tamam');
    } catch {
      bildir(`Silme tamamlanamadı (${silinen} kayıt silindi). İndirilen dosyayı saklayıp yeniden deneyin.`);
    } finally {
      $('excel').disabled = $('kapat').disabled = false;
      yukle();
    }
  }

  $('excel').addEventListener('click', () => kayitIslemi(excelIndir));
  $('kapat').addEventListener('click', () => kayitIslemi(gunuKapat));
  $('kapatSil').addEventListener('click', gunuSil);
  $('kapatVazgec').addEventListener('click', () => { kapanacak = []; $('kapatOnay').close(); });

  window.addEventListener('offline', () => { if (!$('uygulama').hidden) baglantiYok(); });
  window.addEventListener('online', () => {
    if ($('uygulama').hidden) return;
    canliKapat();
    canliAc();
    yukle();
  });
  // Geri çağrı içinde doğrudan sorgu yapılmaz (supabase-js kilitlenebilir)
  db.auth.onAuthStateChange((_olay, session) => setTimeout(() => oturum(session), 0));

  $('girisForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('girisHata').textContent = '';
    const { error } = await db.auth.signInWithPassword({
      email: girisEpostasi($('eposta').value), password: $('sifre').value
    });
    if (error) $('girisHata').textContent = error.status === 400
      ? 'Kullanıcı adı veya şifre hatalı.' : 'Giriş yapılamadı. Bağlantıyı kontrol edin.';
    else $('girisForm').reset();
  });
  $('adSoyad').addEventListener('input', () => {
    const ad = adBicimle($('adSoyad').value);
    $('adOnizleme').textContent = ad ? `Şöyle kaydedilecek: ${ad}` : '';
  });
  $('adForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ad = adBicimle($('adSoyad').value);
    if (!ad.includes(' ')) {
      $('adHata').textContent = 'Ad ve soyadı birlikte yazın.';
      return;
    }
    const id = acikKullanici;
    $('adHata').textContent = '';
    $('adKaydet').disabled = true;
    const { error } = await db.rpc('ad_soyad_kaydet', { p_ad: ad });
    if (id !== acikKullanici) return;
    if (error) {
      $('adKaydet').disabled = false;
      $('adHata').textContent = 'Kaydedilemedi. Sayfayı yenileyip tekrar deneyin.';
    } else await profilAc(id); // ekranda veritabanına yazılan ad görünsün
  });
  $('adCikis').addEventListener('click', () => db.auth.signOut({ scope: 'local' }));
  $('cikis').addEventListener('click', () => db.auth.signOut({ scope: 'local' }));

  // ---- Aranma konusu önerileri (liste: js/konular.js) ----
  const sade = (m) => m.toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (h) => 'cgiosu'['çğıöşü'.indexOf(h)]).replace(/\s+/g, ' ').trim();
  let oneriler = [];
  let secili = 0;

  // 0: konu yazılanla başlıyor, 1: bir kelimesi başlıyor, 2: içinde geçiyor, 3: tüm kelimeler geçiyor
  function uyum(konu, q) {
    const k = sade(konu);
    if (k.startsWith(q)) return 0;
    if (k.includes(` ${q}`)) return 1;
    if (k.includes(q)) return 2;
    return q.split(' ').every((parca) => k.includes(parca)) ? 3 : -1;
  }

  function onerileriKapat() {
    oneriler = [];
    $('oneriler').hidden = true;
    $('oneriler').classList.remove('tumu');
    $('oneriler').replaceChildren();
    $('konu').setAttribute('aria-expanded', 'false');
    $('konu').removeAttribute('aria-activedescendant');
  }

  function sec(sira) {
    secili = (sira + oneriler.length) % oneriler.length;
    [...$('oneriler').children].forEach((li, i) => li.setAttribute('aria-selected', i === secili));
    $('konu').setAttribute('aria-activedescendant', `oneri-${secili}`);
    $('oneriler').children[secili].scrollIntoView({ block: 'nearest' });
  }

  function onayla(sira) {
    $('konu').value = oneriler[sira];
    onerileriKapat();
  }

  function oner() {
    const q = sade($('konu').value);
    onerileriKapat();
    if (q.length < 2) return;
    const bulunan = (window.KONULAR ?? []).map((konu) => [uyum(konu, q), konu])
      .filter(([puan]) => puan >= 0).sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, konu]) => konu);
    // Konu zaten tam yazılmışsa liste açılmaz, Enter doğrudan kaydeder
    if (!bulunan.length || bulunan.includes($('konu').value)) return;
    listele(bulunan, 0);
  }

  function listele(konular, ilk) {
    oneriler = konular;
    $('oneriler').replaceChildren(...oneriler.map((konu, i) => {
      const li = document.createElement('li');
      li.id = `oneri-${i}`;
      li.setAttribute('role', 'option');
      li.textContent = konu;
      li.addEventListener('mousedown', (e) => { e.preventDefault(); onayla(i); });
      return li;
    }));
    $('oneriler').hidden = false;
    $('konu').setAttribute('aria-expanded', 'true');
    sec(ilk);
  }

  $('konu').addEventListener('input', girdiTemizle);
  $('konu').addEventListener('input', oner);
  $('konu').addEventListener('input', () => alanGecerli('konu'));
  // Hazır Konular: tüm sabit konular; yeniden basınca kapanır
  $('hazirKonular').addEventListener('mousedown', (e) => e.preventDefault());
  $('hazirKonular').addEventListener('click', () => {
    const acik = $('oneriler').classList.contains('tumu');
    onerileriKapat();
    $('konu').focus();
    const konular = window.KONULAR ?? [];
    if (acik || !konular.length) return;
    $('oneriler').classList.add('tumu');
    listele(konular, Math.max(0, konular.indexOf($('konu').value)));
  });
  // Kaydırma çubuğuna basınca liste kapanmasın
  $('oneriler').addEventListener('mousedown', (e) => e.preventDefault());
  $('konu').addEventListener('blur', onerileriKapat);
  $('konu').addEventListener('keydown', (e) => {
    // Enter basılı tutulursa öneri onayı kayda dönüşmesin
    if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; }
    if (!oneriler.length || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') sec(secili + (e.key === 'ArrowDown' ? 1 : -1));
    else if (e.key === 'Enter') onayla(secili);
    else if (e.key === 'Escape') onerileriKapat();
    else return;
    e.preventDefault();
  });

  // ---- Arayan birim/kişi: satır içi tamamlama (ghost text) ----
  // Kaynak: önce sabit rehber, sonra ekrandaki kayıtlardaki tekil değerler (ikisi de sıklığa göre).
  // "Günü Kapat" yalnızca kayıtları siler; rehber kalır.
  let arayanIpucu = null;

  function arayanAdaylari() {
    const sayac = new Map();
    for (const k of kayitlar) {
      if (!k.arayan) continue;
      const anahtar = sade(k.arayan);
      const kayit = sayac.get(anahtar);
      if (kayit) kayit.sayi++; else sayac.set(anahtar, { orijinal: k.arayan, sayi: 1 });
    }
    const sabit = new Map(rehber.map((ad) => [sade(ad), { orijinal: ad, sayi: sayac.get(sade(ad))?.sayi ?? 0 }]));
    const sirala = (liste) => liste.sort((a, b) => b.sayi - a.sayi).map((k) => k.orijinal);
    return [...sirala([...sabit.values()]),
      ...sirala([...sayac].filter(([anahtar]) => !sabit.has(anahtar)).map(([, k]) => k))];
  }

  function arayanIpucuKapat() {
    arayanIpucu = null;
    $('arayan').classList.remove('ipuclu');
    $('arayanIpucu').hidden = true;
    $('arayanIpucuGizli').textContent = '';
    $('arayanIpucuSoluk').textContent = '';
  }

  function arayanIpucuGuncelle() {
    const girilen = $('arayan').value;
    // Baştaki boşluk sayılmaz (öneri kaymasın); sondaki boşluk kelime sonu demektir
    const yazilan = girilen.trimStart();
    const q = sade(yazilan) + (/\s$/.test(yazilan) ? ' ' : '');
    // Kutu boşken dahilinin adı önerilir; yazılırken de uyuyorsa önceliklidir
    const dahiliAdi = dahililer.get($('dahili').value);
    if (q.length < 2 && !(dahiliAdi && !q)) { arayanIpucuKapat(); return; }
    const aday = [...(dahiliAdi ? [dahiliAdi] : []), ...arayanAdaylari()].find((a) => {
      const an = sade(a);
      return an.length > q.length && an.startsWith(q);
    });
    if (!aday) { arayanIpucuKapat(); return; }
    arayanIpucu = aday;
    $('arayanIpucuGizli').textContent = girilen;
    $('arayanIpucuSoluk').textContent = aday.slice(yazilan.length);
    $('arayanIpucu').hidden = false;
    $('arayan').classList.add('ipuclu');
  }

  function ipucuKabul() {
    if (!$('arayan').value.trim()) otomatikAd = arayanIpucu;
    $('arayan').value = arayanIpucu;
    arayanIpucuKapat();
    alanGecerli('arayan');
    $('konu').focus();
  }

  $('arayan').addEventListener('blur', arayanIpucuKapat);
  $('arayan').addEventListener('focus', () => { if (!$('arayan').value) arayanIpucuGuncelle(); });
  $('arayan').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !arayanIpucu || e.repeat) return;
    e.preventDefault();
    ipucuKabul();
  });

  // Dahili yalnızca 4 rakam
  $('dahili').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
    alanGecerli('dahili');
    // Otomatik yazılan ad elle değiştirilmediyse numarayla birlikte temizlenir
    if (otomatikAd !== null && $('arayan').value === otomatikAd) $('arayan').value = '';
    otomatikAd = null;
    if ($('arayan').value) arayanIpucuKapat();
    else arayanIpucuGuncelle();
  });
  $('dahili').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !arayanIpucu || $('arayan').value) return;
    e.preventDefault();
    if (!e.repeat) ipucuKabul();
  });
  $('dahili').addEventListener('blur', (e) => { if (e.relatedTarget !== $('arayan')) arayanIpucuKapat(); });
  $('arayan').addEventListener('input', girdiTemizle);
  $('arayan').addEventListener('input', () => { alanGecerli('arayan'); arayanIpucuGuncelle(); });

  $('kayitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kayit = {
      dahili: $('dahili').value.trim(),
      arayan: $('arayan').value.trim(),
      konu: $('konu').value.trim()
    };
    let ilkGecersiz = null;
    for (const alan of ['dahili', 'arayan', 'konu']) {
      if (!kayit[alan]) {
        alanGecersiz(alan, 'Bu alan zorunlu.');
        ilkGecersiz ??= alan;
      } else if (alan === 'dahili' && !/^[0-9]{4}$/.test(kayit.dahili)) {
        alanGecersiz(alan, 'Dahili 4 haneli olmalı.');
        ilkGecersiz ??= alan;
      } else {
        alanGecerli(alan);
      }
    }
    if (ilkGecersiz) {
      $(ilkGecersiz).focus();
      return;
    }
    bildir('');
    const yeni = duzenlenen === null;
    $('kaydet').disabled = true;
    const { data, error } = duzenlenen === null
      ? await db.from('calls').insert(kayit).select('aranma_saati')
      : await db.from('calls').update(kayit).eq('id', duzenlenen).select('aranma_saati');
    $('kaydet').disabled = false;
    if (error || !data.length) {
      bildir('Kaydedilemedi. Bağlantıyı kontrol edip tekrar deneyin.');
      return;
    }
    formuSifirla();
    bildir(`${bicim.format(new Date(data[0].aranma_saati))} kaydı ${yeni ? 'eklendi' : 'güncellendi'}.`, 'tamam');
    $('dahili').focus();
    yukle();
  });

  // Kesilen hücre metninin tamamını ipucu olarak göster
  $('liste').addEventListener('mouseover', (e) => {
    const td = e.target.closest('td');
    if (!td || td.classList.contains('islem') || td.colSpan > 1) return;
    if (td.scrollWidth > td.clientWidth) td.title = td.textContent;
    else td.removeAttribute('title');
  });
  $('vazgec').addEventListener('click', formuSifirla);
  $('ara').addEventListener('input', ciz);
  // Liste düğmenin altında, sağ kenarları hizalı açılır
  $('sayilar').addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const r = $('sayiDugme').getBoundingClientRect();
    $('sayilar').style.top = `${r.bottom + 6}px`;
    $('sayilar').style.right = `${document.documentElement.clientWidth - r.right}px`;
  });
})();
