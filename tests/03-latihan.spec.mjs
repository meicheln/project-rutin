/**
 * Modul latihan. Selain ngetes UI, spec ini ngejaga aturan program:
 * hari lower nggak boleh barengan basket, durasi nggak boleh lewat batas,
 * dan menit tiap blok harus njumlah pas ke durasi sesi.
 */
import { bukaAplikasi } from './bantu.mjs';

export const nama = 'Latihan — aturan program, sesi, timer, integrasi';

export async function jalan(t) {
  const app = await bukaAplikasi();
  const { page } = app;
  await app.masukLokal();

  // ---------- aturan program ----------
  const prog = await page.evaluate(() => Object.entries(PROGRAM).map(([k, p]) => {
    const ex = p.blok.flatMap(b => b.ex);
    return {
      id: k, jenis: p.jenis, menit: p.menit,
      menitBlok: p.blok.reduce((s, b) => s + b.m, 0),
      gerakan: ex.length,
      kontak: ex.reduce((s, e) => s + (e.kontak || 0), 0),
      tanpaCue: ex.filter(e => !e.cue).length,
      idDobel: ex.length !== new Set(ex.map(e => e.id)).size,
      setTakSah: ex.filter(e => !(e.set >= 1) || !e.rep).length,
    };
  }));

  for (const p of prog) {
    const batas = p.jenis === 'gym' ? 90 : 120;
    t.ok(p.menit <= batas, `${p.id}: ${p.menit} menit masih di bawah batas ${batas} menit`);
    t.eq(p.menitBlok, p.menit, `${p.id}: menit tiap blok njumlah pas ke durasi sesi`);
    t.eq(p.tanpaCue, 0, `${p.id}: semua gerakan punya petunjuk teknik`);
    t.ok(!p.idDobel, `${p.id}: nggak ada id gerakan yang kembar`);
    t.eq(p.setTakSah, 0, `${p.id}: semua gerakan punya set & rep yang sah`);
  }
  t.eq(prog.length, 13, 'ada 13 sesi di katalog (9 lama + 4 gaya CBum)');

  // ---------- aturan jadwal ----------
  const jad = await page.evaluate(() => {
    const L = LT();
    let langgar = [], gym = 0, basket = 0, kontak = 0;
    for (let w = 0; w < 7; w++) {
      const list = L.jadwal[w] || [];
      if (list.some(s => s.startsWith('lower')) && list.some(s => PROGRAM[s].jenis === 'basket')) langgar.push(w);
      gym += list.filter(s => PROGRAM[s].jenis === 'gym').length;
      basket += list.filter(s => PROGRAM[s].jenis === 'basket').length;
      kontak += list.reduce((s, x) => s + kontakSesi(x), 0);
    }
    return { langgar, gym, basket, kontak, cap: KONTAK_CAP };
  });
  t.eq(jad.langgar, [], 'nggak ada hari yang nggabungin lower sama basket');
  t.eq(jad.gym, 5, '5 sesi gym seminggu');
  t.eq(jad.basket, 0, 'program bodybuilding: nggak ada sesi basket yang dijadwalin');
  t.ok(prog.some(p => p.id === 'basketA') && prog.some(p => p.id === 'lowerA'),
    'sesi basket & lompat tetep ada di katalog walau nggak dijadwalin — biar gampang dibalikin');
  t.ok(jad.kontak <= jad.cap, `kontak lompatan seminggu ${jad.kontak} nggak lewat batas ${jad.cap}`);
  t.eq(jad.kontak, 0, 'nol kontak plyo terjadwal, jadi rem lompatan nggak ikut ngitung');

  // ---------- buka sesi & isi ----------
  await page.click('nav .tab[data-go="prog"]'); await page.waitForTimeout(500);
  await page.click('[data-lihat="lowerA"]'); await page.waitForTimeout(700);
  t.ok(await page.evaluate(() => document.getElementById('ses').classList.contains('on')), 'panel sesi kebuka');

  // scroll + buka petunjuk, lalu centang: dua-duanya harus bertahan
  await page.evaluate(() => document.getElementById('sesLog').scrollTop = 900);
  await page.waitForTimeout(250);
  await page.click('[data-excue="la_m1"]'); await page.waitForTimeout(350);
  const sblm = await page.evaluate(() => document.getElementById('sesLog').scrollTop);
  await page.click('[data-exceklis="la_m1"]'); await page.waitForTimeout(450);
  const ssdh = await page.evaluate(() => ({
    scroll: document.getElementById('sesLog').scrollTop,
    cue: document.getElementById('cue_la_m1').classList.contains('on'),
    tercentang: document.querySelector('[data-exceklis="la_m1"]').classList.contains('on'),
  }));
  t.dekat(ssdh.scroll, sblm, 8, 'posisi scroll bertahan waktu nyentang gerakan');
  t.ok(ssdh.cue, 'petunjuk yang lagi kebuka nggak ikut ketutup');
  t.ok(ssdh.tercentang, 'centangnya kepasang');

  // catat beban
  for (let i = 0; i < 3; i++) {
    await page.fill(`[data-setkg="la_m1"][data-i="${i}"]`, String(70 + i * 5));
    await page.fill(`[data-setrep="la_m1"][data-i="${i}"]`, '3');
  }
  await page.waitForTimeout(400);
  const vol = await page.evaluate(() => volumeAngkat(today()));
  t.eq(vol, (70 + 75 + 80) * 3, 'volume angkat = jumlah kg × rep');

  // catatan kekurangan + rasa
  await page.fill('#sesKurang', 'Depth jump kerasa lambat mantulnya. Lutut kiri agak nyeri.');
  await page.click('[data-rasa="2"]'); await page.waitForTimeout(400);
  const log = await page.evaluate(() => logSesi(today(), 'lowerA'));
  t.ok(log.kurang.includes('lambat'), 'catatan kekurangan kesimpan');
  t.eq(log.rasa, 2, 'penilaian rasa kesimpan');

  // ---------- pindah jadwal lompat -> bodybuilding ----------
  const pindah = await page.evaluate(() => {
    const simpan = JSON.parse(JSON.stringify(LT().jadwal));
    const hasil = {};

    // pengguna lama yang jadwalnya masih bawaan lama -> dipindahin
    S.latihan.jadwal = JSON.parse(JSON.stringify(JADWAL_LOMPAT));
    hasil.lama = JSON.stringify(LT().jadwal) === JSON.stringify(JADWAL_BAKU);

    // jadwal yang pernah diatur sendiri -> JANGAN disentuh
    const sendiri = { 0:[], 1:['push'], 2:[], 3:['pull'], 4:[], 5:['upper'], 6:[] };
    S.latihan.jadwal = JSON.parse(JSON.stringify(sendiri));
    hasil.sendiri = JSON.stringify(LT().jadwal) === JSON.stringify(sendiri);

    // jadwal baru yang udah kepindah nggak dipindahin lagi (idempoten)
    S.latihan.jadwal = JSON.parse(JSON.stringify(JADWAL_BAKU));
    hasil.idempoten = JSON.stringify(LT().jadwal) === JSON.stringify(JADWAL_BAKU);

    S.latihan.jadwal = simpan;
    return hasil;
  });
  t.ok(pindah.lama, 'jadwal lompat bawaan kepindah sendiri ke jadwal bodybuilding');
  t.ok(pindah.sendiri, 'jadwal yang diatur sendiri nggak ketimpa \u2014 itu keputusan, bukan setelan pabrik');
  t.ok(pindah.idempoten, 'jadwal yang udah baru nggak diotak-atik lagi');

  // ---------- set per kelompok otot ----------
  const so = await page.evaluate(() => {
    const L = LT(), simpan = L.sesi, simpanGanti = L.ganti;
    const hariIni = today();
    const centangSemua = sid => { const c = {};
      sesi(sid).blok.forEach(b => b.ex.forEach(e => { c[e.id] = true; })); return c; };

    L.ganti = {};
    L.sesi = [{ id:'o1', d:hariIni, sid:'push', ceklis:centangSemua('push'), set:{} }];
    const penuh = setPerOtot();

    // cuma satu gerakan dicentang -> cuma set gerakan itu yang kehitung
    L.sesi = [{ id:'o2', d:hariIni, sid:'push', ceklis:{ pu_a3:true }, set:{} }];
    const sebagian = setPerOtot();

    // sesi di luar minggu ini nggak boleh ikut
    L.sesi = [{ id:'o3', d:'2026-01-01', sid:'push', ceklis:centangSemua('push'), set:{} }];
    const mingguLain = setPerOtot();

    // gerakan pengganti harus mewarisi kelompok otot slotnya
    const altId = ALT['pu_a1'][0].id;
    L.ganti = { pu_a1: altId };
    L.sesi = [{ id:'o4', d:hariIni, sid:'push', ceklis:{ [altId]:true }, set:{} }];
    const sesudahGanti = setPerOtot();
    const ototAlt = gerakan('pu_a1').otot;

    L.sesi = simpan; L.ganti = simpanGanti;
    return { penuh, sebagian, mingguLain, sesudahGanti, ototAlt,
             totalOtot: Object.keys(penuh).length };
  });
  t.ok(so.penuh.dada >= 10, `push penuh ngasih ${so.penuh.dada} set dada`);
  t.ok(so.penuh.bahu >= 7, `push penuh ngasih ${so.penuh.bahu} set bahu`);
  t.ok(so.penuh.trisep >= 7, `push penuh ngasih ${so.penuh.trisep} set trisep`);
  t.ok(!so.penuh.hamstring, 'hari push nggak nambah set hamstring');
  t.eq(so.sebagian, { bahu: 4 }, 'cuma gerakan yang dicentang yang kehitung');
  t.eq(so.mingguLain, {}, 'sesi di luar minggu ini nggak ikut kehitung');
  t.eq(so.ototAlt, 'dada', 'gerakan pengganti mewarisi kelompok otot slot bawaannya');
  t.ok(so.sesudahGanti.dada > 0,
    'set gerakan yang udah diganti tetep kehitung \u2014 kalau nggak, remnya ngelaporin angka kekecilan');

  // ---------- set terakhir & rekor ----------
  const ref = await page.evaluate(() => {
    const L = LT(), simpan = L.sesi;
    L.sesi = [
      { id:'r1', d:'2026-03-01', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:60,rep:10},{kg:60,rep:9}] } },
      { id:'r2', d:'2026-03-08', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:65,rep:8},{kg:65,rep:7}] } },
      // baris kosong nggak boleh keitung sebagai sesi terakhir
      { id:'r3', d:'2026-03-15', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:'',rep:''}] } },
    ];
    const hasil = {};
    const t = setTerakhir('pu_m1', '2026-03-20');
    hasil.tanggal = t && t.d;
    hasil.set0 = t && { kg:t.set[0].kg, rep:t.set[0].rep };

    // sesi hari ini sendiri nggak boleh jadi pembanding
    hasil.kecualiHariItu = (setTerakhir('pu_m1', '2026-03-08') || {}).d;

    // gerakan yang belum pernah dicatat
    hasil.belumAda = setTerakhir('pl_m1', '2026-03-20');

    // rekor: 60x10 -> 80,0 ; 65x8 -> 82,3 -> rekornya 82,3
    hasil.rekor = Math.round(rekorGerakan('pu_m1', '2026-03-20') * 10) / 10;
    hasil.rekorTanpaSesiTerbaik = Math.round(rekorGerakan('pu_m1', '2026-03-08') * 10) / 10;
    hasil.rekorKosong = rekorGerakan('pl_m1', '2026-03-20');

    // rep kebangetan dibuang dari rekor, sama kayak grafiknya
    L.sesi.push({ id:'r4', d:'2026-03-22', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:30,rep:40}] } });
    hasil.rekorAbaikanRepGila = Math.round(rekorGerakan('pu_m1', '2026-03-25') * 10) / 10;

    L.sesi = simpan;
    return hasil;
  });
  t.eq(ref.tanggal, '2026-03-08', 'yang diambil sesi terakhir yang ADA angkanya, bukan yang kosong');
  t.eq(ref.set0, { kg:65, rep:8 }, 'set ke-1 sesi terakhir kebaca buat disalin');
  t.eq(ref.kecualiHariItu, '2026-03-01', 'sesi yang lagi dikerjain nggak dipakai jadi pembandingnya sendiri');
  t.eq(ref.belumAda, null, 'gerakan yang belum pernah dicatat balik null, nggak nabrak');
  t.eq(ref.rekor, 82.3, 'rekor 1RM diambil dari set terbaik lintas sesi');
  t.eq(ref.rekorTanpaSesiTerbaik, 80, 'sesi yang dikecualiin nggak ikut ngitung rekor');
  t.eq(ref.rekorKosong, 0, 'gerakan tanpa riwayat rekornya nol \u2014 jadi sesi pertama nggak diklaim rekor');
  t.eq(ref.rekorAbaikanRepGila, 82.3, 'set di atas 12 rep dibuang dari rekor, sama kayak di grafik');


  // ---------- progres beban ----------
  const progres = await page.evaluate(() => {
    const L = LT();
    const simpan = L.sesi;          // balikin lagi: tes sesudah ini butuh sesi yang asli
    L.sesi = [
      // kg naik tapi rep turun banyak: 1RM-nya TURUN. Grafik yang cuma baca kg
      // bakal bilang naik, dan itu yang bikin orang ngerasa maju padahal nggak.
      { id:'s1', d:'2026-01-01', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:60,rep:10}] } },
      { id:'s2', d:'2026-01-08', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:70,rep:3}] } },
      // set terbaik dipilih dari beberapa set di hari yang sama
      { id:'s3', d:'2026-01-15', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:60,rep:5},{kg:65,rep:6},{kg:62,rep:4}] } },
      // rep kebangetan dibuang: rumusnya ngaco di situ
      { id:'s4', d:'2026-01-22', sid:'push', ceklis:{}, set:{ pu_m1:[{kg:20,rep:40}] } },
      // cuma sekali kecatat -> belum bisa digambar
      { id:'s5', d:'2026-01-29', sid:'pull', ceklis:{}, set:{ pl_m1:[{kg:10,rep:5}] } },
      // baris kosong nggak boleh bikin titik
      { id:'s6', d:'2026-02-01', sid:'push', ceklis:{}, set:{ pu_m2:[{kg:'',rep:''},{}] } },
    ];
    const t = progresiGerakan('pu_m1');
    const daftar = gerakanBerprogres();
    const hasil = {
      jumlahTitik: t.length,
      tanggal: t.map(x => x.d),
      setTerbaik: t[2] && { kg:t[2].kg, rep:t[2].rep },
      turun: t[1].e < t[0].e,
      repGila: t.some(x => x.rep > 12),
      namaKepakai: (daftar.find(g => g.exId === 'pu_m1') || {}).nama,
      sekaliDoang: daftar.some(g => g.exId === 'pl_m1'),
      kosong: daftar.some(g => g.exId === 'pu_m2'),
    };

    // gerakan pengganti kebaca namanya juga, bukan cuma id mentah
    L.ganti = { pu_a1: ALT['pu_a1'][0].id };
    const altId = ALT['pu_a1'][0].id;
    L.sesi.push({ id:'s7', d:'2026-02-03', sid:'push', ceklis:{}, set:{ [altId]:[{kg:40,rep:8}] } });
    L.sesi.push({ id:'s8', d:'2026-02-10', sid:'push', ceklis:{}, set:{ [altId]:[{kg:45,rep:8}] } });
    hasil.namaAlt = (gerakanBerprogres().find(g => g.exId === altId) || {}).nama;

    L.sesi = simpan; L.ganti = {};
    return hasil;
  });
  t.eq(progres.jumlahTitik, 3, 'satu titik per sesi, sesi tanpa angka sah nggak kehitung');
  t.eq(progres.tanggal, ['2026-01-01','2026-01-08','2026-01-15'], 'titiknya urut dari tanggal paling lama');
  t.eq(progres.setTerbaik, { kg:65, rep:6 }, 'set terbaik sehari dipilih dari perkiraan 1RM, bukan kg paling gede');
  t.ok(progres.turun, '60kg x 10 -> 70kg x 3 dibaca TURUN, bukan naik — rep ikut dihitung');
  t.ok(!progres.repGila, 'set di atas 12 rep dibuang, bukan dipaksain masuk rumus');
  t.eq(progres.namaKepakai, 'Bench press', 'gerakan bawaan kebaca namanya');
  t.ok(!progres.sekaliDoang, 'gerakan yang baru sekali kecatat belum digambar');
  t.ok(!progres.kosong, 'set kosong nggak bikin gerakan nongol di daftar');
  t.ok(/Incline barbell press/i.test(progres.namaAlt || ''), 'gerakan pengganti kebaca namanya juga, bukan id mentah');

  // ---------- gerakan pengganti ----------
  // Aturan yang sama kayak PROGRAM dipakai juga ke katalog pengganti. Kalau nggak,
  // ganti gerakan jadi pintu belakang buat masukin gerakan tanpa petunjuk teknik.
  const katalog = await page.evaluate(() => {
    const semua = [];
    for (const slot in ALT) ALT[slot].forEach(g => semua.push({ slot, ...g }));
    const idProgram = Object.keys(SLOT);
    const idAlt = semua.map(g => g.id);
    return {
      jumlah: semua.length,
      slot: Object.keys(ALT).length,
      tanpaCue: semua.filter(g => !g.cue || g.cue.length < 15).map(g => g.id),
      tanpaSet: semua.filter(g => !g.set || !g.rep).map(g => g.id),
      idKembar: idAlt.filter((x, i) => idAlt.indexOf(x) !== i),
      tabrakProgram: idAlt.filter(x => idProgram.includes(x)),
      slotNgawur: Object.keys(ALT).filter(sl => !SLOT[sl]),
      kontakGila: semua.filter(g => g.kontak && (g.kontak < 1 || g.kontak > 40)).map(g => g.id),
    };
  });
  t.ok(katalog.jumlah > 100, `katalog pengganti keisi (${katalog.jumlah} gerakan buat ${katalog.slot} slot)`);
  t.eq(katalog.tanpaCue, [], 'tiap gerakan pengganti punya petunjuk teknik');
  t.eq(katalog.tanpaSet, [], 'tiap gerakan pengganti punya set & rep');
  t.eq(katalog.idKembar, [], 'nggak ada id pengganti yang kembar');
  t.eq(katalog.tabrakProgram, [], 'id pengganti nggak nabrak id bawaan program');
  t.eq(katalog.slotNgawur, [], 'tiap slot di katalog beneran ada di program');
  t.eq(katalog.kontakGila, [], 'jumlah kontak tiap pengganti masih masuk akal');

  const ganti = await page.evaluate(() => {
    const L = LT();
    L.ganti = {};
    const sebelum = { nama: gerakan('pu_a1').n, kontak: kontakSesi('lowerA') };

    // ganti biasa
    L.ganti['pu_a1'] = ALT['pu_a1'][0].id;
    const sesudah = gerakan('pu_a1');
    const diSesi = sesi('push').blok.flatMap(b => b.ex).find(e => e.slot === 'pu_a1');

    // rem cedera harus ngikutin gerakan yang beneran dipasang
    const altPlyo = ALT['la_p2'].find(g => g.kontak !== SLOT['la_p2'].ex.kontak);
    L.ganti['la_p2'] = altPlyo.id;
    const kontakBaru = kontakSesi('lowerA');
    const selisihBenar = kontakBaru - sebelum.kontak === altPlyo.kontak - SLOT['la_p2'].ex.kontak;

    // durasi sesi & blok nggak boleh berubah gara-gara ganti gerakan
    const durasiTetap = sesi('lowerA').menit === PROGRAM.lowerA.menit
      && sesi('lowerA').blok.reduce((t,b)=>t+b.m,0) === PROGRAM.lowerA.blok.reduce((t,b)=>t+b.m,0);
    const jumlahGerakTetap = sesi('lowerA').blok.reduce((t,b)=>t+b.ex.length,0)
      === PROGRAM.lowerA.blok.reduce((t,b)=>t+b.ex.length,0);

    // pilihan basi (gerakan dihapus dari katalog) harus mundur ke bawaan, bukan bikin macet
    L.ganti['pu_a2'] = 'gerakan-yang-udah-nggak-ada';
    const basi = gerakan('pu_a2').n === SLOT['pu_a2'].ex.n;

    // balik ke bawaan
    delete L.ganti['pu_a1'];
    const balik = gerakan('pu_a1').n;

    L.ganti = {};
    return { sebelum, sesudahNama: sesudah.n, sesudahId: sesudah.id, diSesiNama: diSesi && diSesi.n,
             selisihBenar, durasiTetap, jumlahGerakTetap, basi, balik,
             kontakLama: sebelum.kontak, kontakBaru };
  });
  t.ok(ganti.sesudahNama !== ganti.sebelum.nama, 'gerakan kepasang berubah sesudah dipilih');
  t.eq(ganti.diSesiNama, ganti.sesudahNama, 'sesi() ikut nampilin gerakan penggantinya, bukan bawaan');
  t.ok(ganti.sesudahId !== 'pu_a1', 'pengganti punya id sendiri — log bebannya kepisah dari gerakan lama');
  t.ok(ganti.selisihBenar, `penghitung kontak ngikutin gerakan yang dipasang (${ganti.kontakLama} → ${ganti.kontakBaru})`);
  t.ok(ganti.durasiTetap, 'durasi sesi & blok nggak berubah gara-gara ganti gerakan');
  t.ok(ganti.jumlahGerakTetap, 'jumlah gerakan per sesi tetap — slot diisi, bukan ditambah');
  t.ok(ganti.basi, 'pilihan yang gerakannya udah nggak ada mundur ke bawaan, bukan bikin macet');
  t.eq(ganti.balik, ganti.sebelum.nama, 'hapus pilihan = balik ke gerakan bawaan');

  // log beban kepisah per gerakan, bukan per slot
  const riwayat = await page.evaluate(() => {
    const L = LT(); L.ganti = {};
    const d = today();
    const asli = SLOT['pu_a1'].ex.id, alt = ALT['pu_a1'][0].id;
    const s = bukaLog(d, 'push');
    s.ceklis = {}; s.set = {};
    s.set[asli] = [{ kg: 30, rep: 8 }];
    L.ganti['pu_a1'] = alt;
    s.set[alt] = [{ kg: 60, rep: 8 }];
    const hasil = { asli: s.set[asli][0].kg, alt: s.set[alt][0].kg };
    L.ganti = {}; s.set = {}; s.ceklis = {};
    return hasil;
  });
  t.eq(riwayat.asli, 30, 'beban gerakan bawaan tetap tersimpan sesudah diganti');
  t.eq(riwayat.alt, 60, 'beban gerakan pengganti kesimpen terpisah, bukan nimpa yang lama');

  // alat asisten
  const alatGanti = await page.evaluate(() => {
    LT().ganti = {};
    const hasil = {};
    hasil.ganti = AI_RUN.ganti_gerakan({ gerakan: 'incline dumbbell press', jadi: 'incline barbell press' });
    hasil.terpasang = gerakan('pu_a1').n;
    hasil.salahPilihan = AI_RUN.ganti_gerakan({ gerakan: 'incline barbell press', jadi: 'squat' });
    hasil.takAda = AI_RUN.ganti_gerakan({ gerakan: 'gerakan ngaco banget', jadi: 'apa aja' });
    hasil.balik = AI_RUN.ganti_gerakan({ gerakan: 'incline barbell press', jadi: 'bawaan' });
    hasil.sesudahBalik = gerakan('pu_a1').n;
    LT().ganti = {};
    return hasil;
  });
  t.ok(/Incline barbell press/i.test(alatGanti.terpasang), 'asisten bisa ganti gerakan dari nama biasa');
  t.ok(/bukan pilihan/i.test(alatGanti.salahPilihan), 'pengganti yang polanya beda ditolak, bukan dipaksain');
  t.ok(/Nggak nemu/i.test(alatGanti.takAda), 'nama gerakan yang ngaco dijawab jelas');
  t.eq(alatGanti.sesudahBalik, 'Incline dumbbell press', 'asisten bisa mbalikin ke bawaan');

  // ---------- timer istirahat ----------
  await page.click('[data-ist="2,5 mnt"]'); await page.waitForTimeout(1400);
  const timer = await page.evaluate(() => ({
    tampil: document.getElementById('istBar').classList.contains('on'),
    padding: document.getElementById('ses').classList.contains('istaktif'),
    teks: document.getElementById('istWaktu').textContent,
  }));
  t.ok(timer.tampil, 'bar istirahat muncul');
  t.ok(timer.padding, 'isi layar dikasih ruang biar nggak ketutupan bar');
  t.ok(/^2:2[0-9]$/.test(timer.teks), `timer mundur dari 2:30 (sekarang ${timer.teks})`);
  t.ok(await page.evaluate(() => { const r = LS.get('rutin.ist', null); return !!(r && r.akhir > Date.now()); }),
    'waktu selesai istirahat disimpan, bukan cuma dihitung di memori');

  // timer harus selamat waktu layar mati — yang dipegang jam selesainya, bukan jumlah tik
  const lanjut = await page.evaluate(async () => {
    clearInterval(timerIst);                       // tiru setInterval yang direm browser pas layar mati
    const det = (LS.get('rutin.ist', null) || {}).det || 150;
    stopIstirahat();                               // bar ditutup, kayak sesi ditutup atau app dibunuh
    LS.set('rutin.ist', { akhir: Date.now() + 42000, det });   // tapi jam selesainya masih tersimpan
    pulihkanIstirahat();                           // buka sesinya lagi
    await new Promise(x => setTimeout(x, 400));
    return { tampil: document.getElementById('istBar').classList.contains('on'),
             teks: document.getElementById('istWaktu').textContent };
  });
  t.ok(lanjut.tampil, 'istirahat yang belum abis dilanjutin waktu sesi dibuka lagi');
  t.ok(/^0:4[012]$/.test(lanjut.teks), `sisa waktu diitung ulang dari jam, bukan dari tik (${lanjut.teks})`);

  const abis = await page.evaluate(async () => {
    stopIstirahat();
    LS.set('rutin.ist', { akhir: Date.now() - 1000, det: 150 });   // istirahat yang udah lewat
    pulihkanIstirahat();
    await new Promise(x => setTimeout(x, 200));
    return { tampil: document.getElementById('istBar').classList.contains('on'), sisa: LS.get('rutin.ist', null) };
  });
  t.ok(!abis.tampil, 'istirahat yang udah lewat nggak dibuka lagi');
  t.ok(!abis.sisa, 'sisa timer basi dibersihin');

  await page.evaluate(() => { mulaiIstirahat('2,5 mnt'); });
  await page.waitForTimeout(300);
  await page.click('#istLewati'); await page.waitForTimeout(350);
  t.ok(!await page.evaluate(() => document.getElementById('istBar').classList.contains('on')), 'tombol lewati nutup timer');
  t.ok(!await page.evaluate(() => LS.get('rutin.ist', null)), 'lewati juga ngebuang waktu selesai yang tersimpan');

  // ---------- selesaikan sesi ----------
  await page.evaluate(() => {
    const s = logSesi(today(), 'lowerA');
    PROGRAM.lowerA.blok.forEach(b => b.ex.forEach(e => s.ceklis[e.id] = true));
    commit(false); gambarSesi();
  });
  await page.waitForTimeout(400);
  await page.click('#sesSelesai'); await page.waitForTimeout(800);

  const efek = await page.evaluate(() => ({
    blok: (dayRO(today()).blocks || []).filter(b => b.c === 'olahraga').length,
    latihan: S.badan.latihan.filter(l => l.d === today()).length,
    kontak: Math.round(kontakMinggu()),
    tutup: !document.getElementById('ses').classList.contains('on'),
  }));
  t.eq(efek.blok, 1, 'sesi selesai otomatis jadi blok waktu di linimasa harian');
  t.eq(efek.latihan, 1, 'sesi selesai otomatis masuk log latihan tab Badan');
  t.eq(efek.kontak, 57, 'kontak lompatan minggu ini kehitung dari sesi yang kelar');
  t.ok(efek.tutup, 'panel sesi ketutup setelah diselesaikan');

  // nggak boleh dobel catat kalau dibuka lalu diselesaikan lagi
  await page.click('[data-lihat="lowerA"]'); await page.waitForTimeout(600);
  await page.click('#sesSelesai'); await page.waitForTimeout(700);
  t.eq(await page.evaluate(() => S.badan.latihan.filter(l => l.d === today()).length), 1,
    'nyelesaiin sesi dua kali nggak bikin catatan dobel');

  // ---------- atur jadwal ----------
  await page.click('[data-sheet="jadwalLatihan"]'); await page.waitForTimeout(600);
  await page.click('[data-jw="0"][data-js="pull"]'); await page.waitForTimeout(300);
  t.ok(await page.evaluate(() => (LT().jadwal[0] || []).includes('pull')), 'sesi bisa ditambah ke hari Minggu');
  await page.click('[data-jw="0"][data-js="pull"]'); await page.waitForTimeout(300);
  t.ok(!await page.evaluate(() => (LT().jadwal[0] || []).includes('pull')), 'ketuk lagi ngelepas sesi dari hari itu');
  await page.click('#jlReset'); await page.waitForTimeout(500);
  t.eq(await page.evaluate(() => JSON.stringify(LT().jadwal) === JSON.stringify(JADWAL_BAKU)), true,
    'tombol kembalikan ngebalikin jadwal bawaan');

  // ---------- ketuk set terakhir & toast rekor (lewat UI) ----------
  const ui = await page.evaluate(async () => {
    const L = LT(), simpan = L.sesi;
    L.sesi = [
      { id:'u1', d:addDays(today(), -14), sid:'push', ceklis:{}, set:{ pu_m1:[{kg:60,rep:10},{kg:60,rep:9}] } },
      { id:'u2', d:addDays(today(), -7),  sid:'push', ceklis:{}, set:{ pu_m1:[{kg:65,rep:8},{kg:65,rep:8}] } },
    ];
    commit(false);
    bukaSesi('push');
    await new Promise(r => setTimeout(r, 500));
    const h = {};

    const tombol = document.querySelector('[data-isi^="pu_m1|0"]');
    h.adaTombol = !!tombol;
    h.labelTombol = tombol && tombol.textContent.trim();
    tombol.click();
    await new Promise(r => setTimeout(r, 200));
    h.kg  = document.querySelector('[data-setkg="pu_m1"][data-i="0"]').value;
    h.rep = document.querySelector('[data-setrep="pu_m1"][data-i="0"]').value;
    // yang kesalin harus bener-bener masuk ke data, bukan cuma nempel di kotaknya
    h.kesimpan = JSON.stringify((bukaLog(sesiAktif.d, sesiAktif.sid).set || {}).pu_m1?.[0]);

    // 65x8 = 82,3. 70x9 = 91,0 -> rekor baru
    const ikg  = document.querySelector('[data-setkg="pu_m1"][data-i="1"]');
    const irep = document.querySelector('[data-setrep="pu_m1"][data-i="1"]');
    ikg.value = '70';  ikg.dispatchEvent(new Event('input', { bubbles:true }));
    irep.value = '9';  irep.dispatchEvent(new Event('input', { bubbles:true }));
    await new Promise(r => setTimeout(r, 200));
    h.toast = document.getElementById('toast').textContent;

    // cuma sekali per gerakan per sesi
    document.getElementById('toast').textContent = '';
    const a = document.querySelector('[data-setkg="pu_m1"][data-i="0"]');
    const b = document.querySelector('[data-setrep="pu_m1"][data-i="0"]');
    a.value = '80'; a.dispatchEvent(new Event('input', { bubbles:true }));
    b.value = '9';  b.dispatchEvent(new Event('input', { bubbles:true }));
    await new Promise(r => setTimeout(r, 200));
    h.toastKedua = document.getElementById('toast').textContent;

    tutupSesi();
    await new Promise(r => setTimeout(r, 400));
    L.sesi = simpan; commit(false);
    return h;
  });
  t.ok(ui.adaTombol, 'tombol set terakhir kegambar di baris set');
  t.eq(ui.labelTombol, '65\u00d78', 'tombolnya nunjukin kg\u00d7rep sesi terakhir');
  t.eq(ui.kg, '65', 'ketuk tombolnya ngisi kolom kg');
  t.eq(ui.rep, '8', 'ketuk tombolnya ngisi kolom rep');
  t.eq(ui.kesimpan, '{"kg":"65","rep":"8"}', 'yang kesalin beneran masuk ke data, bukan cuma nempel di kotak');
  t.ok(/Rekor baru/.test(ui.toast) && /70kg/.test(ui.toast), `rekor baru diumumin: ${ui.toast}`);
  t.eq(ui.toastKedua, '', 'rekor cuma diumumin sekali per gerakan per sesi, bukan tiap ketikan');

  // ---------- kolom "terakhir" di layar sesi ----------
  // Ditaruh paling ujung: dia nutup layar sesi, dan tes timer di tengah spec
  // ngandelin layar sesi yang dibuka tes sebelumnya masih kebuka.
  // Minggu lalu cuma 2 dari 4 set yang dicatat. Orangnya tetap ngangkat set 3–4,
  // cuma nggak nulis — dulu baris itu kosong "–" dan dia harus nebak dari nol.
  // Diuji di layar yang kerender, bukan cuma fungsinya.
  const kolom = await page.evaluate(async () => {
    const L = LT(), simpan = L.sesi;
    L.sesi = [{ id:'k1', d:'2026-03-08', sid:'push', ceklis:{},
                set:{ pu_m1:[{kg:65,rep:8},{kg:65,rep:7}] } }];
    bukaSesi('push');
    await new Promise(r => setTimeout(r, 300));
    const baris = [...document.querySelectorAll('#ses .setlalu')]
      .filter(b => !b.dataset.isi || b.dataset.isi.startsWith('pu_m1|'))
      .slice(0, PROGRAM.push.blok.flatMap(b => b.ex).find(e => e.id === 'pu_m1').set)
      .map(b => b.textContent.trim());
    tutupSesi();
    L.sesi = simpan;
    return baris;
  });
  t.eq(kolom.length, 4, 'empat baris set bench press kerender');
  t.eq(kolom[0], '65×8', 'baris 1 nunjukin set 1 minggu lalu persis');
  t.eq(kolom[1], '65×7', 'baris 2 nunjukin set 2 minggu lalu persis');
  t.eq(kolom[2], '65×7', 'baris 3 yang minggu lalu nggak dicatat nunjukin set terakhir yang kecatat, bukan kosong');
  t.eq(kolom[3], '65×7', 'baris 4 juga — nggak ada baris "–" selama minggu lalu ada angkanya');

  // ---------- ganti jadwal per hari ----------
  // Dulu daftar "Jadwal mingguan" cuma tulisan: orang mencet "Selasa" buat ganti
  // dan nggak terjadi apa-apa, sementara editornya ngumpet di tombol kecil dengan
  // 91 pilihan. Diuji pakai klik beneran, termasuk jam pengingat yang nggak boleh
  // diam-diam keriset sama lembar satu hari yang nggak punya kolom jam.
  await page.evaluate(() => {
    if ($('#ses').classList.contains('on')) tutupSesi();
    LT().jadwal = JSON.parse(JSON.stringify(JADWAL_BAKU)); LT().jamIngat = '05:15'; commit(false);
    progTab = 'latihan'; go('prog');
  });
  await page.waitForTimeout(500);
  await page.click('[data-jwhari="2"]'); await page.waitForTimeout(400);
  t.ok(/Selasa/.test(await page.textContent('#sheet h3')), 'mencet baris Selasa ngebuka jadwal hari Selasa doang');
  await page.click('[data-jw="2"][data-js="push"]');
  await page.click('[data-jw="2"][data-js="pull"]');
  await page.click('#jlSimpan'); await page.waitForTimeout(500);
  const jwSelasa = await page.evaluate(() => ({ selasa: LT().jadwal[2], jam: LT().jamIngat,
    baris: document.querySelector('[data-jwhari="2"]').innerText }));
  t.eq(JSON.stringify(jwSelasa.selasa), '["push"]', 'Selasa jadi Push doang');
  t.eq(jwSelasa.jam, '05:15', 'jam pengingat nggak keriset ke 06:30 sama lembar satu hari');
  t.ok(/Push/.test(jwSelasa.baris), 'barisnya langsung nunjukin jadwal yang baru');

  await page.click('[data-jwhari="1"]'); await page.waitForTimeout(400);
  await page.click('[data-jwlibur]');
  await page.click('#jlSimpan'); await page.waitForTimeout(500);
  const jwSenin = await page.evaluate(() => ({ senin: LT().jadwal[1],
    baris: document.querySelector('[data-jwhari="1"]').innerText }));
  t.eq(JSON.stringify(jwSenin.senin), '[]', 'tombol Libur ngosongin harinya');
  t.ok(/Libur/.test(jwSenin.baris), 'baris Senin langsung nunjukin Libur');

  // ---------- gerakan sendiri: opsi lain di ⇄ + tambah gerakan ke sesi ----------
  // Dulu tombol ⇄ cuma muncul buat gerakan yang punya daftar pengganti — semua 27
  // gerakan CBum nggak punya, jadi nol pilihan. Dan nambah gerakan ke sesi nggak
  // ada jalannya sama sekali.
  await page.evaluate(() => {
    if ($('#ses').classList.contains('on')) tutupSesi();
    if (document.querySelector('#sheet.on, .sheet.on')) closeSheet();
    LT().ganti = {}; LT().altKu = {}; LT().tambahan = {}; commit(false);
    bukaSesi('cbPush');
  });
  await page.waitForTimeout(500);
  const gsTombol = await page.evaluate(() => ({
    gerakan: PROGRAM.cbPush.blok.flatMap(b => b.ex).length,
    tombol: document.querySelectorAll('#ses [data-ganti]').length,
    polosTetapPolos: sesi('push') === PROGRAM.push,
  }));
  t.eq(gsTombol.tombol, gsTombol.gerakan, 'tiap gerakan program punya tombol ⇄, termasuk yang nggak punya daftar pengganti');
  t.ok(gsTombol.polosTetapPolos, 'sesi tanpa ganti/tambahan tetap balikin PROGRAM apa adanya');

  await page.click('#ses [data-ganti="cbd_v1"]'); await page.waitForTimeout(400);
  await page.fill('#kuNama', 'Pec deck');
  await page.click('#kuPakai'); await page.waitForTimeout(500);
  await page.click('#ses [data-ganti="cbd_v1"]'); await page.waitForTimeout(400);
  await page.fill('#kuNama', 'pec DECK');
  await page.click('#kuPakai'); await page.waitForTimeout(500);
  const gsKu = await page.evaluate(() => {
    const g = gerakan('cbd_v1');
    return { n: g.n, set: g.set, rep: g.rep, otot: g.otot, id: g.id, jml: LT().altKu.cbd_v1.length,
             tampil: /Pec deck/.test(document.querySelector('#ses').innerText) };
  });
  t.eq(gsKu.n, 'Pec deck', 'gerakan ketikan sendiri gantiin bawaannya');
  t.eq(`${gsKu.set}|${gsKu.rep}|${gsKu.otot}`, '10|10|dada', 'set, rep, sama ototnya ngikut slot — 10×10 dada');
  t.ok(/^ku_/.test(gsKu.id), 'punya id sendiri, jadi riwayat bebannya nggak nyampur sama bawaannya');
  t.eq(gsKu.jml, 1, 'ngetik nama yang sama (beda huruf besar) nggak bikin dobel');
  t.ok(gsKu.tampil, 'nama barunya langsung nongol di layar sesi');

  // kontak lompatan ikut diwarisin: ngitung kelebihan lebih aman buat rem cedera
  const gsKontak = await page.evaluate(() => {
    LT().altKu.la_p1 = [{ id: 'ku_tes', n: 'Box jump' }]; LT().ganti.la_p1 = 'ku_tes';
    const k = gerakan('la_p1').kontak, asli = PROGRAM.lowerA.blok.flatMap(b => b.ex).find(e => e.id === 'la_p1').kontak;
    delete LT().ganti.la_p1; delete LT().altKu.la_p1;
    return { k, asli };
  });
  t.eq(gsKontak.k, gsKontak.asli, 'gerakan ketikan di slot lompatan tetap kehitung kontaknya di rem 200/minggu');

  await page.click('#ses [data-tbtambah]'); await page.waitForTimeout(400);
  await page.click('#sheetSave'); await page.waitForTimeout(300);
  const tanpaNama = await page.evaluate(() => (LT().tambahan.cbPush || []).length);
  t.eq(tanpaNama, 0, 'gerakan tambahan tanpa nama ditolak');
  await page.fill('#tbN', 'Cable fly');
  await page.fill('#tbSet', '3');
  await page.fill('#tbRep', '12');
  await page.click('#sheet [data-chip="tbOtot"][data-val="dada"]');
  await page.click('#sheetSave'); await page.waitForTimeout(500);
  const gsTb = await page.evaluate(async () => {
    const tb = LT().tambahan.cbPush[0], blok = sesi('cbPush').blok.map(b => b.n);
    const dada0 = setPerOtot().dada || 0;
    const k = document.querySelector(`#ses [data-setkg="${tb.id}"][data-i="0"]`);
    const r = document.querySelector(`#ses [data-setrep="${tb.id}"][data-i="0"]`);
    k.value = '15'; k.dispatchEvent(new Event('input', { bubbles: true })); k.dispatchEvent(new Event('change', { bubbles: true }));
    r.value = '12'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector(`#ses [data-exceklis="${tb.id}"]`).click();
    await new Promise(x => setTimeout(x, 300));
    const h = { tb: [tb.n, tb.set, tb.rep, tb.otot], blok,
      tampil: /Cable fly/.test(document.querySelector('#ses').innerText),
      dadaNambah: (setPerOtot().dada || 0) - dada0,
      kecatat: (logSesi(today(), 'cbPush').set[tb.id] || [])[0] };
    window.confirm = () => true;
    document.querySelector('#ses [data-tbedit]').click(); await new Promise(x => setTimeout(x, 400));
    document.querySelector('#sheetDel').click(); await new Promise(x => setTimeout(x, 400));
    h.sesudahHapus = { diSesi: /Cable fly/.test(document.querySelector('#ses').innerText),
      riwayat: !!(logSesi(today(), 'cbPush').set[tb.id] || [])[0] };
    tutupSesi(); LT().ganti = {}; LT().altKu = {}; LT().tambahan = {}; commit(false);
    return h;
  });
  t.eq(JSON.stringify(gsTb.tb), JSON.stringify(['Cable fly', 3, '12', 'dada']), 'gerakan tambahan kesimpen lengkap');
  t.eq(gsTb.blok.slice(-2).join(' › '), 'Tambahan lo › Pendinginan', 'diselipin sebelum pendinginan, urutan program nggak keacak');
  t.ok(gsTb.tampil, 'gerakan tambahan nongol di layar sesi');
  t.eq(gsTb.dadaNambah, 3, 'dicentang = 3 setnya masuk hitungan set per otot');
  t.eq(gsTb.kecatat && `${gsTb.kecatat.kg}×${gsTb.kecatat.rep}`, '15×12', 'bebannya bisa dicatat kayak gerakan program');
  t.ok(!gsTb.sesudahHapus.diSesi, 'dihapus = ilang dari sesi');
  t.ok(gsTb.sesudahHapus.riwayat, 'tapi set yang udah dicatat tetap ada di riwayat');

  t.ok(app.galat.length === 0, 'nggak ada galat di console: ' + app.galat.join(' | '));
  await app.tutup();
}
