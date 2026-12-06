import { DARS_1 } from './dars1';
import { DARS_2 } from './dars2';
import { DARS_3 } from './dars3';
import { AbilityTier, DarsDefinition } from '../types/elkpd';

export const CURRICULUM_DARS: DarsDefinition[] = [DARS_1, DARS_2, DARS_3];

export const TIER_META: Record<
  AbilityTier,
  {
    code: AbilityTier;
    groupLabel: string;
    titleAr: string;
    titleId: string;
    tagline: string;
    description: string;
    highlights: string[];
    accentClass: string;
    softBgClass: string;
    borderClass: string;
    textClass: string;
  }
> = {
  LOW: {
    code: 'LOW',
    groupLabel: 'Kelompok 1 (LOW)',
    titleAr: 'المُسْتَوَى الْمُنْخَفِضُ',
    titleId: 'Kelompok 1 · Tingkat Dasar (LOW)',
    tagline: 'Fondasi Kosakata & Kalimat Sederhana',
    description:
      'Dirancang bertahap dengan kalimat pendek berharakat lengkap, latihan menyimak menjodohkan audio dengan kartu, membaca 2 teks + susun kata sederhana, serta menulis terbimbing.',
    highlights: [
      "Istima': 5 soal audio mencocokkan suara dengan kartu kosakata Arab",
      "Kalam: 2 tugas suara perkenalan & 3 fakta diri disertai contoh kosakata",
      "Qira'ah & Kitabah: 2 teks (10 soal) + susun kata & tulis 3–4 kalimat terbimbing",
    ],
    accentClass: 'bg-sky-600 text-white',
    softBgClass: 'bg-sky-50',
    borderClass: 'border-sky-200',
    textClass: 'text-sky-700',
  },
  MIDDLE: {
    code: 'MIDDLE',
    groupLabel: 'Kelompok 2 (MIDDLE)',
    titleAr: 'المُسْتَوَى الْمُتَوَسِّطُ',
    titleId: 'Kelompok 2 · Tingkat Menengah (MIDDLE)',
    tagline: 'Variasi Kalimat & Struktur Dialog',
    description:
      'Menghadirkan informasi audio lebih panjang (3 pilihan), 2 teks bacaan bervariasi + susun kalimat berpola lengkap, latihan berbicara, dan menulis dengan prompt terbuka.',
    highlights: [
      "Istima': 5 soal audio informatif dengan 3 pilihan jawaban Arab",
      'Kalam: 2 tugas berbicara terstruktur tentang diri dan lingkungan sekolah',
      "Qira'ah & Kitabah: 2 teks (10 soal) + susun kalimat panjang & tulis 4–5 kalimat",
    ],
    accentClass: 'bg-emerald-600 text-white',
    softBgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
    textClass: 'text-emerald-700',
  },
  HIGH: {
    code: 'HIGH',
    groupLabel: 'Kelompok 3 (HIGH)',
    titleAr: 'المُسْتَوَى الْمُرْتَفِعُ',
    titleId: 'Kelompok 3 · Tingkat Lanjut (HIGH)',
    tagline: 'Hiwar Mendalam & Produksi Bahasa Mandiri',
    description:
      'Menantang siswa menyimak hiwar 6 giliran dua penutur, presentasi lisan koheren mandiri, menganalisis 2 wacana + menjodohkan tanya jawab teks, dan menulis paragraf 5–7 kalimat.',
    highlights: [
      "Istima': Hiwar 6 giliran (2 tokoh) + 5 soal audio 4 pilihan analisis",
      'Kalam: 2 tugas presentasi lisan koheren secara mandiri',
      "Qira'ah & Kitabah: 2 teks analisis (10 soal) + jodohkan Q&A & paragraf 5–7 kalimat",
    ],
    accentClass: 'bg-indigo-600 text-white',
    softBgClass: 'bg-indigo-50',
    borderClass: 'border-indigo-200',
    textClass: 'text-indigo-700',
  },
};

export const CLASS_OPTIONS = [
  'VII A',
  'VII B',
  'VII C',
  'VII D',
  'VII E',
  'VII F',
  'VII G',
  'VII H',
  'VII I',
];
