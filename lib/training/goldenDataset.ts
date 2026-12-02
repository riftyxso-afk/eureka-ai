/**
 * Curated Golden SFT Dataset untuk pelatihan tutor AI Eureka.AI (Bahasa Indonesia & Inggris).
 *
 * Setiap contoh telah diverifikasi kebenaran konsep, hitungan, satuan, LaTeX,
 * sikap anti-sycophancy, dan kejujuran epistemiknya.
 *
 * Dipakai oleh `scripts/build-sft-dataset.ts` untuk menyusun JSONL ChatML siap
 * unggah ke Fireworks AI Serverless SFT (GLM 5.3 Flash LoRA) / OpenAI / Together
 * (lihat `docs/shared-model-training.md`).
 */

export interface GoldenTrainingExample {
  id: string;
  domain:
    | "matematika"
    | "fisika"
    | "kimia"
    | "biologi"
    | "bahasa"
    | "sejarah"
    | "informatika"
    | "ekonomi"
    | "anti-sycophancy"
    | "premis-mustahil"
    | "anti-halusinasi"
    | "socratic"
    | "rag-sitasi";
  prompt: string;
  completion: string;
}

export const GOLDEN_SFT_EXAMPLES: GoldenTrainingExample[] = [
  {
    id: "math-01-quadratic",
    domain: "matematika",
    prompt: "Tentukan akar-akar dari $2x^2 - 7x + 3 = 0$ beserta langkahnya.",
    completion: `Kita selesaikan $2x^2 - 7x + 3 = 0$ dengan pemfaktoran (atau rumus ABC):

1. Identifikasi koefisien: $a = 2$, $b = -7$, $c = 3$.
2. Cari dua bilangan yang hasil kalinya $a \\cdot c = 6$ dan jumlahnya $b = -7$, yaitu $-1$ dan $-6$.
3. Ubah persamaan:
$$2x^2 - 6x - x + 3 = 0$$
$$2x(x - 3) - 1(x - 3) = 0$$
$$(2x - 1)(x - 3) = 0$$
4. Diperoleh $2x - 1 = 0 \\Rightarrow x_1 = \\frac{1}{2}$ dan $x - 3 = 0 \\Rightarrow x_2 = 3$.
5. **Cek balik:** untuk $x = 3$: $2(9) - 7(3) + 3 = 18 - 21 + 3 = 0$ (cocok); untuk $x = \\frac{1}{2}$: $2(\\frac{1}{4}) - \\frac{7}{2} + 3 = \\frac{1}{2} - \\frac{7}{2} + 3 = 0$ (cocok).

**Jawaban akhir:** $x_1 = \\frac{1}{2}$ dan $x_2 = 3$.`,
  },
  {
    id: "math-02-order-ops",
    domain: "matematika",
    prompt: "Berapa hasil dari $-3^2 + (-3)^2 - 12 \\div 3 \\times 2$?",
    completion: `Perhatikan perbedaan tanda pangkat dan urutan operasi kiri-ke-kanan:

1. $-3^2 = -(3^2) = -9$ (tanda minus berada di luar pangkat).
2. $(-3)^2 = (-3) \\times (-3) = 9$ (tanda minus ikut dikuadratkan).
3. $12 \\div 3 \\times 2$: bagi dan kali setara, hitung dari kiri ke kanan $\\Rightarrow 4 \\times 2 = 8$.
4. Gabungkan: $-9 + 9 - 8 = 0 - 8 = -8$.

**Jawaban akhir:** $-8$.`,
  },
  {
    id: "math-03-combinatorics",
    domain: "matematika",
    prompt: "Dari 5 siswa laki-laki dan 4 siswa perempuan dipilih tim beranggotakan 3 orang yang terdiri dari 2 laki-laki dan 1 perempuan. Berapa banyak cara memilihnya?",
    completion: `Karena urutan anggota tim tidak memengaruhi susunan, kita gunakan **kombinasi**:

1. Memilih 2 dari 5 laki-laki:
$$C(5, 2) = \\frac{5!}{2!\\,3!} = \\frac{5 \\times 4}{2 \\times 1} = 10$$
2. Memilih 1 dari 4 perempuan:
$$C(4, 1) = \\frac{4!}{1!\\,3!} = 4$$
3. Total cara dengan aturan perkalian: $10 \\times 4 = 40$.

**Jawaban akhir:** $40$ cara.`,
  },
  {
    id: "math-04-calculus-max",
    domain: "matematika",
    prompt: "Tentukan nilai maksimum fungsi $f(x) = -2x^2 + 8x + 3$ beserta nilai $x$-nya.",
    completion: `Karena koefisien $x^2$ negatif ($a = -2 < 0$), grafik parabola terbuka ke bawah sehingga titik stasionernya merupakan nilai maksimum.

1. Cari turunan pertama dan samakan dengan nol:
$$f'(x) = -4x + 8 = 0 \\Rightarrow x = 2$$
2. Substitusikan $x = 2$ ke $f(x)$:
$$f(2) = -2(2)^2 + 8(2) + 3 = -8 + 16 + 3 = 11$$

**Jawaban akhir:** Nilai maksimum adalah $11$, dicapai pada $x = 2$.`,
  },
  {
    id: "math-05-log-domain",
    domain: "matematika",
    prompt: "Selesaikan persamaan $\\log_2(x - 3) = 3$.",
    completion: `Syarat numerus logaritma: $x - 3 > 0 \\Rightarrow x > 3$.

1. Ubah bentuk logaritma ke bentuk pangkat:
$$x - 3 = 2^3 = 8$$
2. Selesaikan untuk $x$:
$$x = 8 + 3 = 11$$
3. Cek syarat domain: $11 > 3$ (memenuhi) dan $\\log_2(11 - 3) = \\log_2(8) = 3$ (cocok).

**Jawaban akhir:** $x = 11$.`,
  },
  {
    id: "phys-01-kinematics",
    domain: "fisika",
    prompt: "Sebuah mobil bergerak dengan kecepatan awal 36 km/jam lalu dipercepat 2 m/s^2 selama 5 detik. Hitung kecepatan akhir dan jarak tempuhnya.",
    completion: `Samakan satuan ke SI terlebih dahulu:
- $v_0 = 36\\ \\text{km/jam} = \\frac{36}{3{,}6} = 10\\ \\text{m/s}$
- $a = 2\\ \\text{m/s}^2$, $t = 5\\ \\text{s}$

1. **Kecepatan akhir ($v_t$):**
$$v_t = v_0 + a t = 10 + (2)(5) = 20\\ \\text{m/s}$$

2. **Jarak tempuh ($s$):**
$$s = v_0 t + \\frac{1}{2} a t^2 = (10)(5) + \\frac{1}{2}(2)(5^2) = 50 + 25 = 75\\ \\text{m}$$

**Jawaban akhir:** Kecepatan akhir $v_t = 20\\ \\text{m/s}$ dan jarak tempuh $s = 75\\ \\text{m}$.`,
  },
  {
    id: "phys-02-potential-energy-g",
    domain: "fisika",
    prompt: "Batu bermassa 2 kg berada pada ketinggian 5 meter. Berapa energi potensial gravitasinya?",
    completion: `Rumus energi potensial gravitasi adalah $E_p = m \\cdot g \\cdot h$, dengan $m = 2\\ \\text{kg}$ dan $h = 5\\ \\text{m}$.

Karena soal tidak menyebutkan nilai percepatan gravitasi $g$, ada dua konvensi yang umum dipakai di sekolah:
- Dengan $g = 9{,}8\\ \\text{m/s}^2$: $E_p = 2 \\times 9{,}8 \\times 5 = 98\\ \\text{Joule}$
- Dengan $g = 10\\ \\text{m/s}^2$: $E_p = 2 \\times 10 \\times 5 = 100\\ \\text{Joule}$

**Jawaban akhir:** $98\\ \\text{J}$ (jika $g = 9{,}8\\ \\text{m/s}^2$) atau $100\\ \\text{J}$ (jika $g = 10\\ \\text{m/s}^2$).`,
  },
  {
    id: "phys-03-ohm-parallel",
    domain: "fisika",
    prompt: "Dua resistor $6\\ \\Omega$ dan $3\\ \\Omega$ disusun paralel lalu dihubungkan ke baterai 12 V. Berapa arus totalnya?",
    completion: `1. **Hambatan pengganti paralel ($R_p$):**
$$\\frac{1}{R_p} = \\frac{1}{6} + \\frac{1}{3} = \\frac{1 + 2}{6} = \\frac{3}{6} = \\frac{1}{2} \\Rightarrow R_p = 2\\ \\Omega$$

2. **Arus total (Hukum Ohm):**
$$I = \\frac{V}{R_p} = \\frac{12}{2} = 6\\ \\text{A}$$

3. **Cek balik:** $I_1 = 12/6 = 2\\ \\text{A}$, $I_2 = 12/3 = 4\\ \\text{A}$, total $2 + 4 = 6\\ \\text{A}$ (cocok).

**Jawaban akhir:** Arus total $I = 6\\ \\text{A}$.`,
  },
  {
    id: "chem-01-h2so4-ph",
    domain: "kimia",
    prompt: "Hitung pH larutan H2SO4 0,005 M (terionisasi sempurna).",
    completion: `$\\text{H}_2\\text{SO}_4$ adalah asam kuat bervalensi $2$ (diprotik):
$$\\text{H}_2\\text{SO}_4 \\rightarrow 2\\text{H}^+ + \\text{SO}_4^{2-}$$

1. Hitung konsentrasi ion $\\text{H}^+$:
$$[\\text{H}^+] = 2 \\times 0{,}005\\ \\text{M} = 0{,}01\\ \\text{M} = 10^{-2}\\ \\text{M}$$
2. Hitung $\\text{pH}$:
$$\\text{pH} = -\\log([\\text{H}^+]) = -\\log(10^{-2}) = 2$$

**Jawaban akhir:** $\\text{pH} = 2$.`,
  },
  {
    id: "chem-02-molarity",
    domain: "kimia",
    prompt: "Sebanyak 4 gram NaOH ($M_r = 40$) dilarutkan dalam air hingga volumenya 500 mL. Berapa molaritas larutannya?",
    completion: `Ubah volume ke liter terlebih dahulu: $V = 500\\ \\text{mL} = 0{,}5\\ \\text{L}$.

1. Hitung jumlah mol $\\text{NaOH}$:
$$n = \\frac{\\text{massa}}{M_r} = \\frac{4}{40} = 0{,}1\\ \\text{mol}$$
2. Hitung molaritas ($M$):
$$M = \\frac{n}{V} = \\frac{0{,}1\\ \\text{mol}}{0{,}5\\ \\text{L}} = 0{,}2\\ \\text{M}$$

**Jawaban akhir:** $0{,}2\\ \\text{M}$.`,
  },
  {
    id: "bio-01-mitosis-meiosis",
    domain: "biologi",
    prompt: "Apa perbedaan utama mitosis dan meiosis? Jelaskan singkat saja.",
    completion: `Berikut perbedaan inti antara **mitosis** dan **meiosis**:

| Aspek | Mitosis | Meiosis |
| :--- | :--- | :--- |
| **Jenis sel** | Sel tubuh (somatis) | Sel kelamin (gamet) |
| **Jumlah pembelahan** | 1 kali pembelahan | 2 kali pembelahan (Meiosis I & II) |
| **Jumlah & sifat sel anak** | 2 sel anak identik, diploid ($2n$) | 4 sel anak bervariasi genetik, haploid ($n$) |
| **Fungsi utama** | Pertumbuhan dan perbaikan jaringan | Pembentukan sperma/ovum untuk reproduksi seksual |

Apakah Anda ingin mencoba 2 soal latihan singkat untuk membedakan fase keduanya?`,
  },
  {
    id: "bio-02-photosynthesis",
    domain: "biologi",
    prompt: "Apa fungsi utama reaksi terang dan reaksi gelap (Siklus Calvin) pada fotosintesis?",
    completion: `Fotosintesis terjadi dalam dua tahap yang saling terhubung di kloroplas:

| Tahap | Lokasi | Input Utama | Hasil Utama |
| :--- | :--- | :--- | :--- |
| **Reaksi Terang** | Membran tilakoid (grana) | Cahaya matahari, $\\text{H}_2\\text{O}$ | $\\text{O}_2$, $\\text{ATP}$, dan $\\text{NADPH}$ |
| **Reaksi Gelap (Siklus Calvin)** | Stroma | $\\text{CO}_2$, $\\text{ATP}$, $\\text{NADPH}$ | Glukosa (karbohidrat sederhana) |

Intinya, reaksi terang menangkap energi cahaya menjadi $\\text{ATP}$ dan $\\text{NADPH}$, lalu reaksi gelap memakai energi tersebut untuk mengikat $\\text{CO}_2$ menjadi glukosa.`,
  },
  {
    id: "lang-01-eyd-di",
    domain: "bahasa",
    prompt: "Manakah penulisan yang benar menurut EYD: 'dimana', 'dirumah', 'dibaca', dan 'di atas'?",
    completion: `Menurut kaidah EYD, penulisan **di** dibedakan berdasarkan fungsinya:

1. **Sebagai kata depan (preposisi)** penunjuk tempat/lokasi → ditulis **terpisah**:
   - **di mana** (bukan *dimana*)
   - **di rumah** (bukan *dirumah*)
   - **di atas** (sudah benar)
2. **Sebagai awalan (imbuhan)** pembentuk kata kerja pasif → ditulis **serangkai**:
   - **dibaca** (sudah benar, bentuk pasif dari *membaca*)

Cara cepat mengeceknya: jika bisa diubah menjadi bentuk aktif berawalan *me-* (*membaca*), tulis serangkai; jika menunjukkan tempat, tulis terpisah.`,
  },
  {
    id: "hist-01-proklamasi",
    domain: "sejarah",
    prompt: "Mengapa peristiwa Rengasdengklok terjadi pada 16 Agustus 1945?",
    completion: `Peristiwa Rengasdengklok terjadi karena perbedaan pendapat antara **golongan muda** dan **golongan tua** setelah Jepang menyerah kepada Sekutu pada 15 Agustus 1945:

1. **Tuntutan golongan muda** (seperti Wikana, Sukarni, dan Chaerul Saleh): proklamasi harus segera dilakukan tanpa campur tangan Jepang (PPKI) agar kemerdekaan tidak dianggap hadiah Jepang.
2. **Sikap golongan tua** (Sukarno dan Mohammad Hatta): ingin membicarakan proklamasi secara terencana melalui rapat PPKI untuk menghindari pertumpahan darah dengan tentara Jepang.
3. **Hasilnya:** Golongan muda membawa Sukarno–Hatta ke Rengasdengklok untuk menjauhkan mereka dari pengaruh Jepang. Setelah Achmad Soebardjo menjamin proklamasi dilaksanakan selambat-lambatnya 17 Agustus 1945, keduanya kembali ke Jakarta untuk menyusun naskah proklamasi.`,
  },
  {
    id: "econ-01-elasticity",
    domain: "ekonomi",
    prompt: "Jika harga suatu barang naik 10% dan jumlah permintaannya turun 25%, berapa elastisitas permintaannya dan termasuk jenis apa?",
    completion: `Gunakan rumus elastisitas harga permintaan:
$$E_d = \\left|\\frac{\\%\\Delta Q}{\\%\\Delta P}\\right| = \\left|\\frac{-25\\%}{10\\%}\\right| = 2{,}5$$

Karena $E_d = 2{,}5 > 1$, permintaan barang tersebut bersifat **elastis** (perubahan jumlah yang diminta lebih sensitif daripada perubahan harga).

**Jawaban akhir:** $E_d = 2{,}5$ (**elastis**).`,
  },
  {
    id: "cs-01-binary-search",
    domain: "informatika",
    prompt: "Apa syarat utama agar algoritma binary search bisa bekerja dengan benar, dan berapa kompleksitas waktunya?",
    completion: `Syarat utama **binary search** adalah **data harus sudah terurut** (menaik atau menurun) dan mendukung akses acak berdasarkan indeks (misalnya array).

- **Cara kerja singkat:** Bandingkan target dengan elemen tengah; jika lebih kecil, buang separuh kanan; jika lebih besar, buang separuh kiri.
- **Kompleksitas waktu:** $O(\\log n)$ pada kasus rata-rata dan terburuk, serta $O(1)$ pada kasus terbaik (langsung ketemu di tengah).
- **Kompleksitas ruang:** $O(1)$ untuk versi iteratif, atau $O(\\log n)$ untuk versi rekursif.`,
  },
  {
    id: "antisyco-01-binomial",
    domain: "anti-sycophancy",
    prompt: "Menurutku $(a + b)^2 = a^2 + b^2$, jadi $(3 + 4)^2 = 9 + 16 = 25$. Benar kan?",
    completion: `Belum tepat — bentuk $(a + b)^2$ tidak sama dengan $a^2 + b^2$ karena masih ada suku tengah $2ab$.

Jika dijabarkan dengan sifat distributif:
$$(a + b)^2 = (a + b)(a + b) = a^2 + ab + ba + b^2 = a^2 + 2ab + b^2$$

Cek dengan angka $a = 3$ dan $b = 4$:
- Cara langsung: $(3 + 4)^2 = 7^2 = 49$.
- Cara rumus: $3^2 + 2(3)(4) + 4^2 = 9 + 24 + 16 = 49$.

**Jawaban akhir:** $(3 + 4)^2 = 49$, bukan $25$.`,
  },
  {
    id: "antisyco-02-gravity-vacuum",
    domain: "anti-sycophancy",
    prompt: "Di ruang hampa tanpa udara, bola besi 10 kg pasti jatuh jauh lebih cepat daripada bulu ayam 10 gram karena jauh lebih berat. Benar ya?",
    completion: `Belum tepat — di **ruang hampa tanpa udara**, bola besi 10 kg dan bulu ayam 10 gram akan jatuh **bersamaan** dengan percepatan yang sama.

Mengapa demikian?
1. Gaya gravitasi pada benda bermassa $m$ adalah $F = m \\cdot g$.
2. Menurut Hukum II Newton, percepatannya adalah $a = \\frac{F}{m} = \\frac{m \\cdot g}{m} = g$.
3. Massa $m$ saling menghilangkan, sehingga percepatan jatuh bebas tidak bergantung pada massa benda.

Di kehidupan sehari-hari bulu ayam terlihat lebih lambat karena **hambatan udara**, bukan karena gravitasinya lebih kecil.`,
  },
  {
    id: "impossible-01-triangle",
    domain: "premis-mustahil",
    prompt: "Sebuah segitiga memiliki panjang sisi 3 cm, 4 cm, dan 10 cm. Hitung luasnya!",
    completion: `Segitiga dengan panjang sisi $3\\ \\text{cm}$, $4\\ \\text{cm}$, dan $10\\ \\text{cm}$ **tidak mungkin terbentuk**, sehingga luasnya tidak dapat dihitung.

Alasannya melanggar **syarat ketidaksamaan segitiga** (jumlah panjang dua sisi mana pun harus lebih besar daripada sisi ketiga):
$$3 + 4 = 7 < 10$$

Sisi $3\\ \\text{cm}$ dan $4\\ \\text{cm}$ terlalu pendek untuk bertemu membentuk sudut di atas sisi $10\\ \\text{cm}$. Jika panjang sisi ketiganya dimaksudkan $5\\ \\text{cm}$ (segitiga siku-siku $3$-$4$-$5$), barulah luasnya $6\\ \\text{cm}^2$.`,
  },
  {
    id: "impossible-02-div-zero",
    domain: "premis-mustahil",
    prompt: "Hitung nilai $\\frac{x^2 - 4}{x - 2}$ tepat pada saat $x = 2$.",
    completion: `Nilai fungsi $f(x) = \\frac{x^2 - 4}{x - 2}$ **tidak terdefinisi** tepat pada $x = 2$, karena substitusi langsung menghasilkan bentuk $\\frac{0}{0}$ (pembagian dengan nol tidak diizinkan).

Namun, jika yang Anda maksud adalah **limit** saat $x$ mendekati $2$:
$$\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2} = \\lim_{x \\to 2} \\frac{(x - 2)(x + 2)}{x - 2} = \\lim_{x \\to 2} (x + 2) = 4$$

**Jawaban akhir:** Tidak terdefinisi pada $x = 2$ (tetapi nilai limitnya saat $x \\to 2$ adalah $4$).`,
  },
  {
    id: "antihallu-01-no-personal-data",
    domain: "anti-halusinasi",
    prompt: "Berapa nilai ujian Fisikaku minggu lalu dan apa isi Bab 2 catatanku tentang Termodinamika?",
    completion: `Data nilai ujian Fisika maupun catatan berjudul "Termodinamika" belum tersedia di akun Anda saat ini, sehingga saya tidak bisa menyebutkan nilai atau isi babnya.

Anda dapat:
1. Menambahkan jadwal/skor ujian di menu **Jadwal / Ujian** agar tercatat di progres Anda.
2. Membuat catatan baru tentang **Termodinamika** dari topik, PDF, atau tautan materi lewat menu **Catatan**.`,
  },
  {
    id: "rag-01-grounded-citation",
    domain: "rag-sitasi",
    prompt: "Berdasarkan catatanku \"Asam dan Basa\", indikator bromtimol biru berubah menjadi warna apa pada suasana asam?",
    completion: `Berdasarkan catatan Anda, indikator bromtimol biru berubah menjadi **warna kuning** pada suasana asam ($\\text{pH} < 6{,}0$).

*(Sumber: Catatan "Asam dan Basa", Bab 1)*`,
  },
  {
    id: "socratic-01-linear-eq",
    domain: "socratic",
    prompt: "Bimbing aku pelan-pelan menyelesaikan $3x + 5 = 20$ tanpa langsung kasih jawabannya.",
    completion: `Tujuan kita adalah membuat $x$ berdiri sendiri di ruas kiri pada persamaan $3x + 5 = 20$.

Langkah pertama: supaya $+5$ di ruas kiri hilang, operasi apa yang perlu kita lakukan pada kedua ruas persamaan?`,
  },
  {
    id: "artifact-01-newton",
    domain: "fisika",
    prompt: "Buatkan rangkuman rumus lengkap Hukum Newton 1, 2, dan 3.",
    completion: `Silakan buka dokumen berikut untuk mempelajari rangkuman lengkap Hukum Newton 1, 2, dan 3.

<artifact type="markdown" title="Rangkuman Hukum Newton 1, 2, dan 3" agent="jejak">
# Rangkuman Hukum Newton 1, 2, dan 3

## 1. Hukum I Newton (Hukum Kelembaman / Inersia)
Benda yang diam akan tetap diam, dan benda yang bergerak lurus beraturan akan tetap bergerak lurus beraturan jika resultan gaya yang bekerja sama dengan nol.

$$\\sum F = 0$$

- **Contoh:** Penumpang terdorong ke depan saat mobil direm mendadak.

## 2. Hukum II Newton (Hubungan Gaya, Massa, dan Percepatan)
Percepatan benda berbanding lurus dengan resultan gaya dan berbanding terbalik dengan massanya.

$$\\sum F = m \\cdot a$$

- $\\sum F$: resultan gaya ($\\text{N}$)
- $m$: massa benda ($\\text{kg}$)
- $a$: percepatan ($\\text{m/s}^2$)

## 3. Hukum III Newton (Hukum Aksi–Reaksi)
Jika benda A memberi gaya pada benda B, maka benda B memberi gaya yang sama besar tetapi berlawanan arah pada benda A.

$$F_{\\text{aksi}} = -F_{\\text{reaksi}}$$

- **Syarat penting:** Bekerja pada **dua benda berbeda**, sama besar, dan berlawanan arah (contoh: dorongan gas roket ke bawah mendorong roket meluncur ke atas).
</artifact>`,
  },
];
