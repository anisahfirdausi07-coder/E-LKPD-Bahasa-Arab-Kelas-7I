import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateArabicTtsBase64(
  textAr: string,
  tier: 'LOW' | 'MIDDLE' | 'HIGH'
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const ttsAi = getTtsClient();
  if (!ttsAi || !textAr.trim()) return null;

  const style =
    tier === 'LOW'
      ? 'Warm, patient Arabic teacher speaking slowly and clearly in Modern Standard Arabic (Fusha) for a 7th-grade beginner.'
      : tier === 'MIDDLE'
        ? 'Friendly, clear Modern Standard Arabic (Fusha) conversation partner at a comfortable learning pace.'
        : 'Natural, articulate, expressive Modern Standard Arabic (Fusha) dialogue partner.';

  try {
    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: textAr,
              speechMetadata: { style },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      return { audioBase64: base64Audio, mimeType: 'audio/wav' };
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeMimeType(mime?: string): string {
  if (!mime) return 'audio/webm';
  const base = mime.split(';')[0].trim().toLowerCase();
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/wav' ||
    base === 'audio/ogg'
  ) {
    return base;
  }
  return 'audio/webm';
}

function buildTierDialogueRules(tier: 'LOW' | 'MIDDLE' | 'HIGH', darsNumber: number, darsTopic: string): string {
  if (tier === 'LOW') {
    return `Tingkat kemampuan siswa: LOW (مستوى منخفض) — pemula kelas 7 MTs.
Tema utama: التَّعَارُفُ (Perkenalan dasar) dengan keterkaitan ringan pada materi Dars ${darsNumber} (${darsTopic}).
Aturan ketat untuk LOW:
- Gunakan bahasa Arab Fusha yang SANGAT sederhana, kalimat pendek (3-7 kata), berharakat lengkap (tasykil penuh).
- Putaran 1: Sapa siswa dengan salam dan ajukan 1 pertanyaan perkenalan sangat dasar (misal: السَّلَامُ عَلَيْكُمْ، مَا اسْمُكَ؟).
- Putaran 2: Beri respons positif singkat atas jawaban siswa lalu tanyakan asal daerah/tempat tinggal (misal: مِنْ أَيْنَ أَنْتَ؟).
- Putaran 3: Beri respons singkat lalu tanyakan kelas atau sekolah (misal: فِي أَيِّ صَفٍّ أَنْتَ؟).
- Putaran 4: Beri respons singkat lalu tanyakan hobi/kesukaan sederhana (misal: مَا هِوَايَتُكَ؟).
- JANGAN langsung memberikan jawaban penuh untuk siswa! Sediakan 3-4 kosakata bantuan berharakat pada helperVocabAr.`;
  }
  if (tier === 'MIDDLE') {
    return `Tingkat kemampuan siswa: MIDDLE (مستوى متوسط) — menengah kelas 7 MTs.
Tema utama: التَّعَارُفُ وَالْحَيَاةُ الْيَوْمِيَّةُ (Perkenalan dan kehidupan sehari-hari) dikaitkan dengan Dars ${darsNumber} (${darsTopic}).
Aturan ketat untuk MIDDLE:
- Gunakan bahasa Arab Fusha berharakat lengkap yang variatif, mendorong siswa menjawab 1-2 kalimat (bukan hanya 1 kata).
- Putaran 1: Sapa siswa hangat dan tanyakan kabar serta keadaannya hari ini (misal: مَرْحَبًا! كَيْفَ حَالُكَ الْيَوْمَ؟).
- Putaran 2: MERUJUK pada jawaban sebelumnya, tanyakan kegiatan siswa setelah pulang sekolah atau aktivitas di lingkungan sekolah.
- Putaran 3: MERUJUK pada jawaban sebelumnya, tanyakan mata pelajaran/fasilitas/alat belajar yang disukai beserta alasannya (وَلِمَاذَا؟).
- Putaran 4: MERUJUK pada jawaban sebelumnya, tanyakan cita-cita siswa di masa depan.
- Sediakan 3 kosakata bantuan berharakat pada helperVocabAr untuk membantu siswa menyusun kalimat.`;
  }
  return `Tingkat kemampuan siswa: HIGH (مستوى مرتفع) — mahir kelas 7 MTs.
Tema utama: الْحَيَاةُ الْمَدْرَسِيَّةُ وَالْأُسْرَةُ وَالْهِوَايَاتُ dikaitkan dengan konteks Dars ${darsNumber} (${darsTopic}).
Aturan ketat untuk HIGH:
- Gunakan bahasa Arab Fusha berharakat yang elegan, terbuka, dan analitis, mendorong jawaban spontan 2-3 kalimat.
- DILARANG mengajukan pertanyaan terlalu sederhana seperti hanya menanyakan nama atau kelas!
- Putaran 1: Ajak siswa memperkenalkan dirinya dan keluarganya secara utuh (misal: أُرِيدُ أَنْ أَتَعَرَّفَ إِلَيْكَ أَكْثَرَ. هَلْ يُمْكِنُ أَنْ تُحَدِّثَنِي عَنْ نَفْسِكَ وَأُسْرَتِكَ؟).
- Putaran 2: WAJIB merujuk ke jawaban siswa pada putaran 1, lalu tanyakan aktivitas yang disukai bersama keluarga atau di sekolah beserta alasannya.
- Putaran 3: WAJIB merujuk ke jawaban sebelumnya, tanyakan kesulitan/tantangan dalam belajar bahasa Arab dan bagaimana cara mengatasinya.
- Putaran 4: WAJIB merujuk ke jawaban sebelumnya, tanyakan pendapat siswa tentang bagaimana bahasa Arab dapat membantu meraih cita-cita masa depannya.
- Kosongkan helperVocabAr (array kosong) karena tingkat HIGH berbicara mandiri tanpa panduan kosakata.`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // 1. Standalone Arabic Fusha TTS endpoint
  app.post('/api/kalam/tts', async (req, res) => {
    try {
      const { textAr, tier = 'LOW' } = req.body as {
        textAr?: string;
        tier?: 'LOW' | 'MIDDLE' | 'HIGH';
      };
      if (!textAr || !textAr.trim()) {
        res.status(400).json({ error: 'Teks bahasa Arab tidak boleh kosong.' });
        return;
      }
      const tts = await generateArabicTtsBase64(textAr, tier);
      if (!tts) {
        res.status(502).json({ error: 'Gagal menghasilkan audio Fusha dari server.' });
        return;
      }
      res.json(tts);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Kesalahan server TTS.';
      res.status(500).json({ error: message });
    }
  });

  // 2. Interactive 4-Turn AI Conversation endpoint (AI ALWAYS starts & responds dynamically)
  app.post('/api/kalam/turn', async (req, res) => {
    try {
      const ai = getGeminiClient();
      const {
        tier = 'LOW',
        darsNumber = 1,
        darsTopic = 'At-Taaruf',
        studentName = 'Siswa',
        turnNumber = 1,
        action = 'start',
        audioBase64,
        audioMimeType,
        browserTranscript = '',
        history = [],
      } = req.body as {
        tier?: 'LOW' | 'MIDDLE' | 'HIGH';
        darsNumber?: number;
        darsTopic?: string;
        studentName?: string;
        turnNumber?: number;
        action?: 'start' | 'reply';
        audioBase64?: string;
        audioMimeType?: string;
        browserTranscript?: string;
        history?: Array<{ turnNumber: number; aiPromptAr: string; studentTranscriptAr: string }>;
      };

      const tierRules = buildTierDialogueRules(tier, darsNumber, darsTopic);

      if (action === 'start') {
        const startPrompt = `Kamu adalah guru sekaligus teman berbicara bahasa Arab Fusha yang ramah untuk siswa kelas 7 MTs bernama "${studentName}".
${tierRules}

Tugasmu sekarang: MEMULAI PERCAKAPAN PUTARAN 1 dari 4 putaran.
Hasilkan HANYA ucapan pembuka + pertanyaan putaran 1 dalam bahasa Arab Fusha berharakat lengkap, terjemahan singkat bahasa Indonesia, dan daftar kosakata bantu (sesuai aturan tier).`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: startPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                aiReplyAr: {
                  type: Type.STRING,
                  description: 'Ucapan pembuka dan pertanyaan putaran 1 berbahasa Arab Fusha berharakat lengkap.',
                },
                aiReplyId: {
                  type: Type.STRING,
                  description: 'Terjemahan singkat bahasa Indonesia dari pertanyaan putaran 1.',
                },
                helperVocabAr: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3-4 kosakata bantu berharakat untuk LOW/MIDDLE, atau kosong [] untuk HIGH.',
                },
              },
              required: ['aiReplyAr', 'aiReplyId', 'helperVocabAr'],
            },
          },
        });

        const parsed = JSON.parse((response.text || '{}').trim()) as {
          aiReplyAr: string;
          aiReplyId: string;
          helperVocabAr: string[];
        };

        const tts = await generateArabicTtsBase64(parsed.aiReplyAr || '', tier);

        res.json({
          turnNumber: 1,
          aiReplyAr: parsed.aiReplyAr,
          aiReplyId: parsed.aiReplyId,
          helperVocabAr: Array.isArray(parsed.helperVocabAr) ? parsed.helperVocabAr : [],
          aiAudioBase64: tts?.audioBase64 || null,
          aiAudioMimeType: tts?.mimeType || null,
          conversationFinished: false,
        });
        return;
      }

      // action === 'reply': Process student's audio + context and generate next turn (or closing after turn 4)
      const isFinalTurn = turnNumber >= 4;
      const historyText =
        history.length > 0
          ? history
              .map(
                (h) =>
                  `Putaran ${h.turnNumber}:\n- AI: ${h.aiPromptAr}\n- Siswa: ${h.studentTranscriptAr}`
              )
              .join('\n')
          : '(Belum ada putaran sebelumnya)';

      const replyInstruction = `Kamu adalah teman berbicara & pembimbing bahasa Arab Fusha yang ramah untuk siswa kelas 7 MTs bernama "${studentName}".
${tierRules}

Riwayat percakapan sejauh ini:
${historyText}

Siswa baru saja merekam jawaban suara untuk PUTARAN ${turnNumber} (dari total 4 putaran).
${browserTranscript ? `Catatan transkrip sementara dari browser (verifikasi ulang dengan audio asli jika ada): "${browserTranscript}"` : ''}

Tugasmu:
1. Dengarkan audio jawaban siswa (atau baca teks jika audio pendek) lalu tulis transkrip yang paling akurat dalam huruf Arab berharakat pada "studentTranscriptAr". Jika siswa berbicara bahasa Indonesia atau kurang jelas, tetap catat apa yang terdengar dan beri arahan lembut.
2. Berikan umpan balik / koreksi singkat & membangun dalam bahasa Indonesia (maksimal 2 kalimat, boleh menyertakan contoh pelafalan/susunan Arab yang benar jika ada kekeliruan) pada "aiCorrectionId".
3. ${
        isFinalTurn
          ? 'Ini adalah PUTARAN KE-4 (TERAKHIR). Berikan respons hangat dalam bahasa Arab Fusha yang menanggapi jawaban terakhir siswa DAN kalimat penutup mengapresiasi selesainya 4 putaran percakapan (misalnya: مُمْتَازٌ! شُكْرًا عَلَى هَذِهِ الْمُحَادَثَةِ الرَّائِعَةِ، إِلَى اللِّقَاءِ!). Jangan ajukan pertanyaan baru lagi.'
          : `Berikan respons alami dalam bahasa Arab Fusha yang secara spesifik MENANGGAPI isi jawaban siswa pada putaran ${turnNumber}, lalu ajukan PERTANYAAN PUTARAN ${turnNumber + 1} sesuai tingkat ${tier} dan saling berhubungan dengan jawaban siswa barusan.`
      }
4. Berikan terjemahan bahasa Indonesia dari ucapan AI tersebut pada "aiReplyId".
5. ${isFinalTurn || tier === 'HIGH' ? 'Kosongkan "helperVocabAr" ([]).' : `Berikan 3-4 kosakata bantu berharakat pada "helperVocabAr" untuk membantu menjawab pertanyaan putaran ${turnNumber + 1}.`}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64 && audioBase64.length > 20) {
        parts.push({
          inlineData: {
            mimeType: normalizeMimeType(audioMimeType),
            data: audioBase64,
          },
        });
      }
      parts.push({ text: replyInstruction });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              studentTranscriptAr: {
                type: Type.STRING,
                description: 'Transkrip ucapan siswa dalam bahasa Arab.',
              },
              aiCorrectionId: {
                type: Type.STRING,
                description: 'Koreksi ringan dan apresiasi singkat dalam bahasa Indonesia.',
              },
              aiReplyAr: {
                type: Type.STRING,
                description: 'Respons AI berbahasa Arab Fusha berharakat lengkap (plus pertanyaan berikutnya jika belum putaran 4).',
              },
              aiReplyId: {
                type: Type.STRING,
                description: 'Terjemahan bahasa Indonesia dari aiReplyAr.',
              },
              helperVocabAr: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Kosakata bantu untuk pertanyaan berikutnya (kosong jika selesai atau HIGH).',
              },
            },
            required: ['studentTranscriptAr', 'aiCorrectionId', 'aiReplyAr', 'aiReplyId', 'helperVocabAr'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        studentTranscriptAr: string;
        aiCorrectionId: string;
        aiReplyAr: string;
        aiReplyId: string;
        helperVocabAr: string[];
      };

      const tts = await generateArabicTtsBase64(parsed.aiReplyAr || '', tier);

      res.json({
        turnNumber,
        nextTurnNumber: isFinalTurn ? 4 : turnNumber + 1,
        conversationFinished: isFinalTurn,
        studentTranscriptAr: parsed.studentTranscriptAr,
        aiCorrectionId: parsed.aiCorrectionId,
        aiReplyAr: parsed.aiReplyAr,
        aiReplyId: parsed.aiReplyId,
        helperVocabAr: Array.isArray(parsed.helperVocabAr) ? parsed.helperVocabAr : [],
        aiAudioBase64: tts?.audioBase64 || null,
        aiAudioMimeType: tts?.mimeType || null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memproses percakapan AI.';
      res.status(500).json({ error: message });
    }
  });

  // 3. Comprehensive 5-Aspect Kalam Evaluation endpoint (Latihan 1 + Latihan 2, supports partial)
  app.post('/api/kalam/evaluate', async (req, res) => {
    try {
      const ai = getGeminiClient();
      const {
        tier = 'LOW',
        darsNumber = 1,
        darsTopic = 'At-Taaruf',
        latihan1AudioBase64,
        latihan1AudioMimeType,
        latihan1Transcript = '',
        latihan1Completed = false,
        exchanges = [],
      } = req.body as {
        tier?: 'LOW' | 'MIDDLE' | 'HIGH';
        darsNumber?: number;
        darsTopic?: string;
        latihan1AudioBase64?: string;
        latihan1AudioMimeType?: string;
        latihan1Transcript?: string;
        latihan1Completed?: boolean;
        exchanges?: Array<{ turnNumber: number; aiPromptAr: string; studentTranscriptAr: string; aiCorrectionId?: string }>;
      };

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (latihan1AudioBase64 && latihan1AudioBase64.length > 20) {
        parts.push({
          inlineData: {
            mimeType: normalizeMimeType(latihan1AudioMimeType),
            data: latihan1AudioBase64,
          },
        });
      }

      const dialogueSummary =
        exchanges.length > 0
          ? exchanges
              .map(
                (ex) =>
                  `Putaran ${ex.turnNumber}:\n- Pertanyaan AI: ${ex.aiPromptAr}\n- Jawaban Siswa: ${ex.studentTranscriptAr}`
              )
              .join('\n')
          : '(Latihan 2 belum dikerjakan / belum ada putaran)';

      const evalPrompt = `Kamu adalah penilai ahli Maharah Kalam (مهارة الكلام) bahasa Arab kelas 7 MTs.
Kelompok kemampuan siswa: ${tier} | Dars ${darsNumber}: ${darsTopic}.

Data Latihan 1 (Perkenalan Diri / التَّعَارُفُ بِالنَّفْسِ):
- Status dikerjakan: ${latihan1Completed ? 'Sudah dikerjakan' : 'Belum dikerjakan'}
- Transkrip awal (jika ada): "${latihan1Transcript || '-'}"
${latihan1AudioBase64 ? '- Audio rekaman Latihan 1 terlampir untuk dinilai pelafalan dan isinya.' : ''}

Data Latihan 2 (Percakapan Interaktif 4 Putaran dengan AI / الْمُحَادَثَةُ التَّفَاعُلِيَّةُ):
- Jumlah putaran selesai: ${exchanges.length} dari 4 putaran
${dialogueSummary}

Berikan penilaian komprehensif berbahasa Indonesia (dengan contoh Arab bila relevan) berdasarkan 5 aspek resmi berikut (masing-masing skor integer 0–20, total keseluruhan 1–100):
1. الطَّلَاقَةُ (Kelancaran Berbicara)
2. النُّطْقُ (Ketepatan Pengucapan)
3. الْمُفْرَدَاتُ (Penggunaan Kosakata)
4. التَّرْكِيبُ (Ketepatan Susunan Kalimat)
5. فَهْمُ الْمَعْنَى (Kesesuaian dan Pemahaman Jawaban)

Catatan penilaian:
- Jika siswa baru menyelesaikan sebagian latihan (misalnya baru Latihan 1 atau sebagian putaran Latihan 2), tetap nilai secara adil bagian yang sudah dikerjakan dengan proporsional (jangan memberi 0 jika siswa sudah berusaha merekam jawaban).
- Pastikan overallScore antara 1–100 dan sama dengan jumlah 5 skor aspek.`;

      parts.push({ text: evalPrompt });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              latihan1TranscriptAr: {
                type: Type.STRING,
                description: 'Transkrip bahasa Arab dari rekaman Latihan 1 siswa (atau "-" jika belum ada).',
              },
              latihan1Score: { type: Type.INTEGER },
              latihan1FeedbackId: { type: Type.STRING },
              latihan2Score: { type: Type.INTEGER },
              overallScore: { type: Type.INTEGER },
              aspects: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    maxScore: { type: Type.INTEGER },
                    feedback: { type: Type.STRING },
                  },
                  required: ['name', 'score', 'maxScore', 'feedback'],
                },
              },
              strengthsId: {
                type: Type.STRING,
                description: 'Kelebihan siswa dalam berbicara bahasa Arab.',
              },
              improvementsId: {
                type: Type.STRING,
                description: 'Hal yang perlu diperbaiki atau dilatih lagi.',
              },
            },
            required: [
              'latihan1TranscriptAr',
              'latihan1Score',
              'latihan1FeedbackId',
              'latihan2Score',
              'overallScore',
              'aspects',
              'strengthsId',
              'improvementsId',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        latihan1TranscriptAr: string;
        latihan1Score: number;
        latihan1FeedbackId: string;
        latihan2Score: number;
        overallScore: number;
        aspects: Array<{ name: string; score: number; maxScore: number; feedback: string }>;
        strengthsId: string;
        improvementsId: string;
      };

      res.json(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengevaluasi hasil Maharah Kalam.';
      res.status(500).json({ error: message });
    }
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`E-LKPD Hayya Nata'allam server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
