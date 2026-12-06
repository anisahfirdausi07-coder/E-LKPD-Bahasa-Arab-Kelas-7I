import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Volume2,
  Pause,
  Play,
  Square,
  RotateCcw,
  Mic,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Headphones,
  BookOpen,
  MessageCircle,
  PenTool,
  Loader2,
  ArrowUpDown,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  AbilityTier,
  DarsProgressRecord,
  EvaluasiContent,
  EvaluationQuestionReview,
  EvaluationResult,
  EvaluationStatus,
  KitabahTask,
  MahfudzatContent,
  StudentProfile,
} from '../../types/elkpd';
import {
  normalizeArabic,
  normalizeArabicStrictLetters,
  pauseArabicAudio,
  playArabicFusha,
  playFeedbackTone,
  resumeArabicAudio,
  stopArabicAudio,
} from '../../utils/arabicSpeech';
import { ArabicKeyboard } from '../ArabicKeyboard';
import { evaluateSpeakingTaskScore } from './KalamSection';
import { MahfudzatSection } from './MahfudzatSection';

interface EvaluasiSectionProps {
  student: StudentProfile;
  darsNumber: number;
  darsTitleId: string;
  tier: AbilityTier;
  evaluasi: EvaluasiContent;
  mahfudzat: MahfudzatContent;
  existingResult?: EvaluationResult;
  hasNextDars: boolean;
  onSaveEvaluation: (
    result: EvaluationResult
  ) => Promise<{ ok: boolean; message: string; record?: DarsProgressRecord }>;
  onGoToNextDars: () => void;
  onGoToRapor: () => void;
}

type EvalTabKey = 'istima' | 'qiraah' | 'kalam' | 'kitabah';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface KalamDraftState {
  blob?: Blob;
  audioUrl?: string;
  transcript: string;
  durationSec: number;
}

function gradeKitabahEvalTask(
  task: KitabahTask,
  rawText: string,
  tier: AbilityTier
): { score: number; feedback: string } {
  const trimmed = rawText.trim();
  const normStudent = normalizeArabic(trimmed, true);
  const normStrict = normalizeArabicStrictLetters(trimmed);
  const hasArabic = /[\u0600-\u06FF]/.test(trimmed);
  const words = normStudent.split(' ').filter(Boolean);
  const helpers = task.helperVocabAr || [];
  const matchedHelpers = helpers.filter((h) =>
    normStudent.includes(normalizeArabic(h, true))
  ).length;

  if (trimmed.length < 2) {
    return { score: 0, feedback: 'Belum dijawab.' };
  }

  if (tier === 'LOW') {
    const matchedExact = (task.expectedAnswersAr || []).some((exp) => {
      const nExp = normalizeArabic(exp, true);
      return (
        normStudent === nExp ||
        normStudent.includes(nExp) ||
        normStrict === normalizeArabicStrictLetters(exp)
      );
    });
    if (matchedExact) {
      return {
        score: 100,
        feedback: 'Sempurna! Tulisan Arabmu tepat (dengan/tanpa harakat diterima).',
      };
    }
    if (hasArabic && matchedHelpers >= 1 && words.length >= 2) {
      return {
        score: 88,
        feedback: 'Bagus! Kalimat memuat kosakata bantu dan struktur yang bermakna.',
      };
    }
    if (hasArabic && words.length >= 2) {
      return {
        score: 76,
        feedback: 'Cukup baik. Gunakan kosakata bantu agar kalimat lebih lengkap.',
      };
    }
    return {
      score: 62,
      feedback: 'Sudah mencoba menjawab. Gunakan huruf Arab agar skor maksimal.',
    };
  }

  const targetWords = tier === 'HIGH' ? 10 : 5;
  if (hasArabic && words.length >= targetWords && (helpers.length === 0 || matchedHelpers >= 1)) {
    return {
      score: 94,
      feedback: 'Sangat baik! Paragraf/kalimat Arab tersusun rapi dan sesuai stimulus.',
    };
  }
  if (hasArabic && words.length >= Math.max(3, Math.floor(targetWords / 2))) {
    return {
      score: 84,
      feedback: 'Bagus! Penulisan huruf Arab sudah baik; kembangkan kalimat lebih lengkap.',
    };
  }
  if (hasArabic) {
    return {
      score: 74,
      feedback: 'Cukup baik. Perpanjang kalimat Arab sesuai instruksi soal.',
    };
  }
  return {
    score: 60,
    feedback: 'Gunakan huruf Arab untuk menjawab tugas menulis.',
  };
}

export const EvaluasiSection: React.FC<EvaluasiSectionProps> = ({
  student,
  darsNumber,
  darsTitleId,
  tier,
  evaluasi,
  mahfudzat,
  existingResult,
  hasNextDars,
  onSaveEvaluation,
  onGoToNextDars,
  onGoToRapor,
}) => {
  const [activeTab, setActiveTab] = useState<EvalTabKey>('istima');
  const [submitted, setSubmitted] = useState<boolean>(Boolean(existingResult?.completed));
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Tab 1 & Tab 2 objective answers
  const [istimaAnswers, setIstimaAnswers] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (existingResult?.userAnswers) {
      evaluasi.istimaQuestions.forEach((q) => {
        if (existingResult.userAnswers[q.id]) init[q.id] = existingResult.userAnswers[q.id];
      });
    }
    return init;
  });

  const [qiraahMcqAnswers, setQiraahMcqAnswers] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (existingResult?.userAnswers) {
      evaluasi.qiraah.passages.forEach((p) =>
        p.questions.forEach((q) => {
          if (existingResult.userAnswers[q.id]) init[q.id] = existingResult.userAnswers[q.id];
        })
      );
    }
    return init;
  });

  const [wordOrders, setWordOrders] = useState<Record<string, number[]>>({});
  const [qaAnswers, setQaAnswers] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (existingResult?.userAnswers && evaluasi.qiraah.qaMatchingPairs) {
      evaluasi.qiraah.qaMatchingPairs.forEach((pair) => {
        if (existingResult.userAnswers[pair.id]) init[pair.id] = existingResult.userAnswers[pair.id];
      });
    }
    return init;
  });

  // Tab 2 audio passage state
  const [playingPassageId, setPlayingPassageId] = useState<string | null>(null);
  const [audioPaused, setAudioPaused] = useState(false);

  // Tab 3 Kalam voice recording state
  const [kalamDrafts, setKalamDrafts] = useState<Record<string, KalamDraftState>>(() => {
    const init: Record<string, KalamDraftState> = {};
    if (existingResult?.kalamResponses) {
      Object.entries(existingResult.kalamResponses).forEach(([taskId, val]) => {
        init[taskId] = {
          transcript: val.transcript || '',
          durationSec: val.durationSec || 0,
        };
      });
    }
    return init;
  });
  const [activeRecTaskId, setActiveRecTaskId] = useState<string | null>(null);
  const [micError, setMicError] = useState('');

  // Tab 4 Kitabah writing state
  const [kitabahInputs, setKitabahInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (existingResult?.kitabahResponses) {
      Object.entries(existingResult.kitabahResponses).forEach(([taskId, val]) => {
        init[taskId] = val.textAr || '';
      });
    }
    return init;
  });
  const [activeKitabahTaskId, setActiveKitabahTaskId] = useState<string>(
    evaluasi.kitabahTasks[0]?.id || ''
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const recStartMsRef = useRef<number>(0);

  useEffect(() => {
    setSubmitted(Boolean(existingResult?.completed));
    setActiveKitabahTaskId(evaluasi.kitabahTasks[0]?.id || '');
    return () => {
      stopArabicAudio();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [darsNumber, tier, evaluasi, existingResult?.completed]);

  const allQiraahMcqs = useMemo(
    () => evaluasi.qiraah.passages.flatMap((p) => p.questions),
    [evaluasi.qiraah.passages]
  );

  const shuffledQaChoices = useMemo(() => {
    if (!evaluasi.qiraah.qaMatchingPairs) return [];
    return [...evaluasi.qiraah.qaMatchingPairs]
      .map((p) => p.answerAr)
      .sort((a, b) => a.localeCompare(b, 'ar'));
  }, [evaluasi.qiraah.qaMatchingPairs]);

  // Live completion counters per Maharah
  const istimaAnsweredCount = evaluasi.istimaQuestions.filter((q) =>
    Boolean(istimaAnswers[q.id])
  ).length;

  const qiraahMcqAnsweredCount = allQiraahMcqs.filter((q) =>
    Boolean(qiraahMcqAnswers[q.id])
  ).length;
  const qiraahExtraTotal =
    evaluasi.qiraah.exerciseMode === 'word-order'
      ? evaluasi.qiraah.scrambleTasks?.length || 0
      : evaluasi.qiraah.qaMatchingPairs?.length || 0;
  const qiraahExtraAnsweredCount =
    evaluasi.qiraah.exerciseMode === 'word-order'
      ? (evaluasi.qiraah.scrambleTasks || []).filter(
          (t) => (wordOrders[t.id] || []).length === t.scrambledWordsAr.length
        ).length
      : (evaluasi.qiraah.qaMatchingPairs || []).filter((p) => Boolean(qaAnswers[p.id])).length;

  const qiraahAnsweredCount = qiraahMcqAnsweredCount + qiraahExtraAnsweredCount;
  const qiraahTotalCount = allQiraahMcqs.length + qiraahExtraTotal;

  const kalamAnsweredCount = evaluasi.kalamTasks.filter((t) => {
    const d = kalamDrafts[t.id];
    return Boolean(d?.blob || (d?.transcript && d.transcript.trim().length > 0));
  }).length;

  const kitabahAnsweredCount = evaluasi.kitabahTasks.filter(
    (t) => (kitabahInputs[t.id] || '').trim().length >= 2
  ).length;

  const totalAllItems =
    evaluasi.istimaQuestions.length +
    qiraahTotalCount +
    evaluasi.kalamTasks.length +
    evaluasi.kitabahTasks.length;
  const totalAnsweredCount =
    istimaAnsweredCount + qiraahAnsweredCount + kalamAnsweredCount + kitabahAnsweredCount;
  const totalUnansweredCount = Math.max(0, totalAllItems - totalAnsweredCount);

  // Audio controls for Qiraah passages
  const handlePlayPassage = (passageId: string, titleAr: string, paragraphsAr: string[]) => {
    const fullText = `${titleAr}. ${paragraphsAr.join(' ')}`;
    setAudioPaused(false);
    playArabicFusha(fullText, {
      rate: 0.92,
      callbacks: {
        onStart: () => setPlayingPassageId(passageId),
        onEnd: () => {
          setPlayingPassageId((cur) => (cur === passageId ? null : cur));
          setAudioPaused(false);
        },
        onError: () => {
          setPlayingPassageId((cur) => (cur === passageId ? null : cur));
          setAudioPaused(false);
        },
      },
    });
  };

  const handlePauseOrResume = () => {
    if (!playingPassageId) return;
    if (audioPaused) {
      resumeArabicAudio();
      setAudioPaused(false);
    } else {
      pauseArabicAudio();
      setAudioPaused(true);
    }
  };

  const handleStopAudio = () => {
    stopArabicAudio();
    setPlayingPassageId(null);
    setAudioPaused(false);
  };

  // Word-order helpers
  const handlePickWord = (taskId: string, wordIdx: number) => {
    setWordOrders((prev) => {
      const current = prev[taskId] || [];
      if (current.includes(wordIdx)) return prev;
      return { ...prev, [taskId]: [...current, wordIdx] };
    });
  };

  const handleRemoveWord = (taskId: string, posIdx: number) => {
    setWordOrders((prev) => {
      const current = prev[taskId] || [];
      return { ...prev, [taskId]: current.filter((_, i) => i !== posIdx) };
    });
  };

  const handleClearWords = (taskId: string) => {
    setWordOrders((prev) => ({ ...prev, [taskId]: [] }));
  };

  // Kalam recording controls
  const startRecording = async (taskId: string) => {
    if (activeRecTaskId) return;
    setMicError('');
    stopArabicAudio();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError(
        'Browser ini tidak mendukung mikrofon. Kamu dapat menuliskan bacaan Arabmu pada kotak catatan di bawah atau langsung simpan.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recStartMsRef.current = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const durationSec = Math.max(1, Math.round((Date.now() - recStartMsRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setKalamDrafts((prev) => {
          if (prev[taskId]?.audioUrl) URL.revokeObjectURL(prev[taskId].audioUrl!);
          return {
            ...prev,
            [taskId]: {
              blob,
              audioUrl: url,
              transcript: prev[taskId]?.transcript || '',
              durationSec,
            },
          };
        });
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setActiveRecTaskId(taskId);

      const Win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const SpeechRec = Win.SpeechRecognition || Win.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = 'ar-SA';
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          rec.onresult = (event) => {
            const texts: string[] = [];
            for (let i = 0; i < event.results.length; i += 1) {
              texts.push(event.results[i][0].transcript);
            }
            const spoken = texts.join(' ').trim();
            setKalamDrafts((prev) => ({
              ...prev,
              [taskId]: {
                ...(prev[taskId] || { durationSec: 0 }),
                transcript: spoken,
              },
            }));
          };
          rec.onerror = () => {};
          rec.start();
          speechRecRef.current = rec;
        } catch {
          // ignore
        }
      }
    } catch {
      setMicError(
        'Izin mikrofon ditolak atau perangkat tidak memiliki mikrofon. Kamu tetap bisa mengetikkan bacaan Arabmu atau menyimpan hasil evaluasi.'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setActiveRecTaskId(null);
  };

  const playRecording = (audioUrl?: string) => {
    if (!audioUrl) return;
    stopArabicAudio();
    const audio = new Audio(audioUrl);
    audio.play().catch(() => {});
  };

  // Kitabah keyboard handlers
  const handleInsertChar = (ch: string) => {
    if (!activeKitabahTaskId || submitted) return;
    setKitabahInputs((prev) => ({
      ...prev,
      [activeKitabahTaskId]: (prev[activeKitabahTaskId] || '') + ch,
    }));
  };

  const handleBackspace = () => {
    if (!activeKitabahTaskId || submitted) return;
    setKitabahInputs((prev) => ({
      ...prev,
      [activeKitabahTaskId]: (prev[activeKitabahTaskId] || '').slice(0, -1),
    }));
  };

  const handleClearActiveKitabah = () => {
    if (!activeKitabahTaskId || submitted) return;
    setKitabahInputs((prev) => ({ ...prev, [activeKitabahTaskId]: '' }));
  };

  // ALWAYS ENABLED SAVE HANDLER (Partial or Complete)
  const handleSaveAndFinish = async () => {
    if (saving) return;
    if (activeRecTaskId) stopRecording();
    stopArabicAudio();
    setSaving(true);
    setSaveMessage('');

    const reviews: EvaluationQuestionReview[] = [];
    const userAnswersMap: Record<string, string> = {};
    let qCounter = 0;

    // 1. Istima' (10 Audio MCQs)
    let istimaCorrect = 0;
    evaluasi.istimaQuestions.forEach((q) => {
      qCounter += 1;
      const picked = istimaAnswers[q.id];
      const isAnswered = Boolean(picked);
      const isCorrect = isAnswered && picked === q.correctAnswer;
      if (isCorrect) istimaCorrect += 1;
      if (picked) userAnswersMap[q.id] = picked;

      const pickedText = q.options.find((o) => o.id === picked)?.text || 'Belum dijawab';
      const correctText = q.options.find((o) => o.id === q.correctAnswer)?.text || q.correctAnswer;

      reviews.push({
        questionNumber: qCounter,
        maharah: 'istima',
        prompt: `${q.question} (Teks Audio: ${q.audioPromptAr})`,
        studentAnswer: pickedText,
        correctAnswer: correctText,
        isCorrect,
        isAnswered,
        explanation: q.explanation,
      });
    });
    const istimaScore = Math.round(
      (istimaCorrect / Math.max(1, evaluasi.istimaQuestions.length)) * 100
    );

    // 2. Qira'ah (2 Passages × 5 MCQ + Scramble / QA Matching)
    let qiraahCorrect = 0;
    allQiraahMcqs.forEach((q) => {
      qCounter += 1;
      const picked = qiraahMcqAnswers[q.id];
      const isAnswered = Boolean(picked);
      const isCorrect = isAnswered && picked === q.correctOptionId;
      if (isCorrect) qiraahCorrect += 1;
      if (picked) userAnswersMap[q.id] = picked;

      const pickedText = q.optionsAr.find((o) => o.id === picked)?.textAr || 'Belum dijawab';
      const correctText =
        q.optionsAr.find((o) => o.id === q.correctOptionId)?.textAr || q.correctOptionId;

      reviews.push({
        questionNumber: qCounter,
        maharah: 'qiraah',
        prompt: q.questionAr,
        studentAnswer: pickedText,
        correctAnswer: correctText,
        isCorrect,
        isAnswered,
        explanation: q.explanationId,
      });
    });

    if (evaluasi.qiraah.exerciseMode === 'word-order' && evaluasi.qiraah.scrambleTasks) {
      evaluasi.qiraah.scrambleTasks.forEach((task) => {
        qCounter += 1;
        const pickedIndices = wordOrders[task.id] || [];
        const isAnswered = pickedIndices.length === task.scrambledWordsAr.length;
        const builtSentence = pickedIndices.map((idx) => task.scrambledWordsAr[idx]).join(' ');
        const isCorrect =
          isAnswered &&
          normalizeArabic(builtSentence, true) === normalizeArabic(task.correctSentenceAr, true);
        if (isCorrect) qiraahCorrect += 1;
        if (builtSentence) userAnswersMap[task.id] = builtSentence;

        reviews.push({
          questionNumber: qCounter,
          maharah: 'qiraah',
          prompt: `Susun kata: ${task.instruction}`,
          studentAnswer: isAnswered ? builtSentence : 'Belum dijawab',
          correctAnswer: task.correctSentenceAr,
          isCorrect,
          isAnswered,
          explanation: task.translationId,
        });
      });
    } else if (evaluasi.qiraah.qaMatchingPairs) {
      evaluasi.qiraah.qaMatchingPairs.forEach((pair) => {
        qCounter += 1;
        const picked = qaAnswers[pair.id];
        const isAnswered = Boolean(picked);
        const isCorrect = isAnswered && picked === pair.answerAr;
        if (isCorrect) qiraahCorrect += 1;
        if (picked) userAnswersMap[pair.id] = picked;

        reviews.push({
          questionNumber: qCounter,
          maharah: 'qiraah',
          prompt: `Jodohkan: ${pair.questionAr}`,
          studentAnswer: picked || 'Belum dijawab',
          correctAnswer: pair.answerAr,
          isCorrect,
          isAnswered,
          explanation: `Jawaban tepat untuk pertanyaan "${pair.questionAr}" adalah "${pair.answerAr}".`,
        });
      });
    }
    const qiraahScore = Math.round((qiraahCorrect / Math.max(1, qiraahTotalCount)) * 100);

    // 3. Kalam (2 Speaking Tasks)
    const kalamResponses: Record<string, { transcript: string; score: number; durationSec?: number }> =
      {};
    let kalamSum = 0;
    evaluasi.kalamTasks.forEach((task) => {
      qCounter += 1;
      const draft = kalamDrafts[task.id];
      const hasBlob = Boolean(draft?.blob);
      const transcript = (draft?.transcript || '').trim();
      const isAnswered = hasBlob || transcript.length > 0;
      const graded = isAnswered
        ? evaluateSpeakingTaskScore(task, transcript, hasBlob, tier)
        : { score: 0, feedback: 'Belum dijawab.' };

      kalamSum += graded.score;
      kalamResponses[task.id] = {
        transcript:
          transcript || (hasBlob ? `[Rekaman suara tersimpan (${draft?.durationSec || 1} dtk)]` : ''),
        score: graded.score,
        durationSec: draft?.durationSec || 0,
      };

      const isCorrect = isAnswered && graded.score >= 60;
      reviews.push({
        questionNumber: qCounter,
        maharah: 'kalam',
        prompt: `${task.titleId}: ${task.promptAr}`,
        studentAnswer: isAnswered
          ? kalamResponses[task.id].transcript
          : 'Belum dijawab',
        correctAnswer: task.sampleAr || task.promptAr,
        isCorrect,
        isAnswered,
        explanation: `${graded.feedback} (Skor tugas: ${graded.score}/100)`,
      });
    });
    const kalamScore = Math.round(kalamSum / Math.max(1, evaluasi.kalamTasks.length));

    // 4. Kitabah (2 Writing Tasks)
    const kitabahResponses: Record<string, { textAr: string; score: number; feedback: string }> = {};
    let kitabahSum = 0;
    evaluasi.kitabahTasks.forEach((task, idx) => {
      qCounter += 1;
      const rawText = (kitabahInputs[task.id] || '').trim();
      const isAnswered = rawText.length >= 2;
      const graded = gradeKitabahEvalTask(task, rawText, tier);

      kitabahSum += graded.score;
      kitabahResponses[task.id] = {
        textAr: rawText,
        score: graded.score,
        feedback: graded.feedback,
      };

      const isCorrect = isAnswered && graded.score >= 60;
      reviews.push({
        questionNumber: qCounter,
        maharah: 'kitabah',
        prompt: `Menulis ${idx + 1}: ${task.instruction}`,
        studentAnswer: isAnswered ? rawText : 'Belum dijawab',
        correctAnswer: task.exampleAr || (task.expectedAnswersAr?.[0] ?? 'Kalimat Arab sesuai instruksi'),
        isCorrect,
        isAnswered,
        explanation: `${graded.feedback} (Skor tugas: ${graded.score}/100)`,
      });
    });
    const kitabahScore = Math.round(kitabahSum / Math.max(1, evaluasi.kitabahTasks.length));

    const overallScore = Math.round((istimaScore + qiraahScore + kalamScore + kitabahScore) / 4);
    const totalObjective = reviews.length;
    const unansweredCount = reviews.filter((r) => !r.isAnswered).length;
    const answeredCount = totalObjective - unansweredCount;
    const correctCount = reviews.filter((r) => r.isAnswered && r.isCorrect).length;
    const wrongCount = Math.max(0, answeredCount - correctCount);
    const evalStatus: EvaluationStatus = unansweredCount === 0 ? 'SELESAI' : 'PARSIAL';

    const resultPayload: EvaluationResult = {
      completed: true,
      status: evalStatus,
      attemptNumber: (existingResult?.attemptNumber || 0) + 1,
      istimaScore,
      qiraahScore,
      kalamScore,
      kitabahScore,
      correctCount,
      wrongCount,
      unansweredCount,
      answeredCount,
      totalObjective,
      score: overallScore,
      userAnswers: userAnswersMap,
      kalamResponses,
      kitabahResponses,
      reviews,
      completedAt: new Date().toISOString(),
    };

    const saveRes = await onSaveEvaluation(resultPayload);
    setSaving(false);
    setSubmitted(true);
    setSaveMessage(saveRes.message);
    playFeedbackTone(overallScore >= 70);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRetake = () => {
    setSubmitted(false);
    setSaveMessage('');
    setActiveTab('istima');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleClearAllAnswers = () => {
    setIstimaAnswers({});
    setQiraahMcqAnswers({});
    setWordOrders({});
    setQaAnswers({});
    setKalamDrafts({});
    setKitabahInputs({});
  };

  // POST-SAVE REVIEW + MAHFUDZAT VIEW
  if (submitted && existingResult) {
    const isPartial = existingResult.status === 'PARSIAL' || existingResult.unansweredCount > 0;
    const reviews = existingResult.reviews || [];

    return (
      <div className="space-y-6">
        {saveMessage && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-emerald-950 text-sm font-medium">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{saveMessage}</span>
          </div>
        )}

        {/* Summary Card */}
        <div className="bg-white border border-sky-200 rounded-3xl p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-extrabold ${
                    isPartial
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                  }`}
                >
                  Status: {existingResult.status}
                </span>
                <span className="px-3 py-1 rounded-lg text-xs font-bold bg-sky-50 text-sky-800 border border-sky-200 tabular-nums">
                  Percobaan Ke-{existingResult.attemptNumber || 1}
                </span>
              </div>
              <p className="font-arabic text-2xl font-bold text-sky-900" dir="rtl" lang="ar">
                نَتِيجَةُ التَّقْيِيمِ النِّهَائِيِّ
              </p>
              <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                Hasil Evaluasi 4 Maharah — Dars {darsNumber}: {darsTitleId} ({tier})
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {student.fullName} · Kelas {student.className} · Absen {student.absenNumber}
              </p>
            </div>

            <div className="bg-sky-600 text-white rounded-2xl px-6 py-4 text-center shrink-0">
              <p className="text-xs font-medium text-sky-100">Nilai Rata-rata Evaluasi</p>
              <p className="text-3xl font-extrabold tabular-nums">{existingResult.score}</p>
            </div>
          </div>

          {/* 4 Maharah Breakdown */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[
              { label: "Istima'", score: existingResult.istimaScore, tone: 'bg-sky-50 border-sky-200 text-sky-900' },
              { label: "Qira'ah", score: existingResult.qiraahScore, tone: 'bg-amber-50 border-amber-200 text-amber-900' },
              { label: 'Kalam', score: existingResult.kalamScore, tone: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
              { label: 'Kitabah', score: existingResult.kitabahScore, tone: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
            ].map((m) => (
              <div key={m.label} className={`rounded-2xl border p-4 text-center ${m.tone}`}>
                <p className="text-xs font-bold uppercase tracking-wider">{m.label}</p>
                <p className="text-2xl font-extrabold tabular-nums mt-1">{m.score}</p>
              </div>
            ))}
          </div>

          {/* Item Counts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <p className="text-xs text-slate-500">Dijawab</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums">
                {existingResult.answeredCount} / {existingResult.totalObjective}
              </p>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              <p className="text-xs text-emerald-700">Benar / Tuntas</p>
              <p className="text-lg font-bold text-emerald-900 tabular-nums">
                {existingResult.correctCount}
              </p>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
              <p className="text-xs text-rose-700">Salah / Perlu Latihan</p>
              <p className="text-lg font-bold text-rose-900 tabular-nums">
                {existingResult.wrongCount}
              </p>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
              <p className="text-xs text-amber-800">Belum Dijawab</p>
              <p className="text-lg font-bold text-amber-950 tabular-nums">
                {existingResult.unansweredCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Kerjakan Ulang Evaluasi</span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onGoToRapor}
                className="px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
              >
                Buka Rapor Dars {darsNumber}
              </button>
              {hasNextDars && (
                <button
                  type="button"
                  onClick={onGoToNextDars}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
                >
                  Lanjut ke Dars {darsNumber + 1}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Post-Evaluation Motivational Mahfudzat Card (Quiz-Free) */}
        <MahfudzatSection
          darsTitleId={darsTitleId}
          content={mahfudzat}
          hasNextDars={hasNextDars}
          onGoToNextDars={onGoToNextDars}
          onGoToRapor={onGoToRapor}
        />

        {/* Detailed Itemized Pembahasan */}
        {reviews.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-base font-bold text-slate-900">
              Pembahasan Lengkap Seluruh {reviews.length} Item Evaluasi
            </h4>
            {reviews.map((rv) => (
              <div
                key={`${rv.questionNumber}-${rv.maharah}`}
                className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-2 ${
                  !rv.isAnswered
                    ? 'border-amber-200 bg-amber-50/20'
                    : rv.isCorrect
                      ? 'border-emerald-200'
                      : 'border-rose-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-900" dir="auto">
                    #{rv.questionNumber} ({rv.maharah.toUpperCase()}) · {rv.prompt}
                  </p>
                  {!rv.isAnswered ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 shrink-0">
                      <AlertCircle className="w-4 h-4" />
                      <span>Belum Dijawab</span>
                    </span>
                  ) : rv.isCorrect ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Benar</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 shrink-0">
                      <XCircle className="w-4 h-4" />
                      <span>Salah</span>
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600" dir="auto">
                  Jawabanmu: <strong className="text-slate-900">{rv.studentAnswer}</strong> · Kunci/Contoh:{' '}
                  <strong className="text-emerald-800">{rv.correctAnswer}</strong>
                </p>
                <p className="text-xs text-slate-700 bg-sky-50/60 p-3 rounded-xl">{rv.explanation}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ACTIVE 4-MAHARAH EVALUASI VIEW
  const tabs: Array<{
    key: EvalTabKey;
    label: string;
    ar: string;
    done: number;
    total: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'istima',
      label: "1. Istima'",
      ar: 'الِاسْتِمَاعُ',
      done: istimaAnsweredCount,
      total: evaluasi.istimaQuestions.length,
      icon: Headphones,
    },
    {
      key: 'qiraah',
      label: "2. Qira'ah",
      ar: 'الْقِرَاءَةُ',
      done: qiraahAnsweredCount,
      total: qiraahTotalCount,
      icon: BookOpen,
    },
    {
      key: 'kalam',
      label: '3. Kalam',
      ar: 'الْكَلَامُ',
      done: kalamAnsweredCount,
      total: evaluasi.kalamTasks.length,
      icon: MessageCircle,
    },
    {
      key: 'kitabah',
      label: '4. Kitabah',
      ar: 'الْكِتَابَةُ',
      done: kitabahAnsweredCount,
      total: evaluasi.kitabahTasks.length,
      icon: PenTool,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-sky-50 border border-sky-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="font-arabic text-2xl font-bold text-sky-900" dir="rtl" lang="ar">
            التَّقْيِيمُ الشَّامِلُ لِلْمَهَارَاتِ الْأَرْبَعِ
          </p>
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Evaluasi Akhir Dars {darsNumber}: {darsTitleId} ({tier})
          </h3>
          <p className="text-xs text-slate-600">
            Peserta: <strong>{student.fullName}</strong> ({student.className}) · Mencakup 4 Maharah. Kamu boleh berpindah tab dan menyimpan hasil kapan saja.
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0">
          <span className="text-xs font-bold text-sky-800 bg-white border border-sky-200 px-3 py-1.5 rounded-xl tabular-nums">
            Terjawab: {totalAnsweredCount} / {totalAllItems} item
          </span>
          {totalAnsweredCount > 0 && (
            <button
              type="button"
              onClick={handleClearAllAnswers}
              className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              Bersihkan Semua Jawaban
            </button>
          )}
        </div>
      </div>

      {/* 4 Maharah Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          const full = tab.done === tab.total && tab.total > 0;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                stopArabicAudio();
                setActiveTab(tab.key);
              }}
              className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                active
                  ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                  : full
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70'
                    : 'bg-white text-slate-800 border-sky-100 hover:border-sky-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-sky-600'}`} />
                <div className="truncate">
                  <p className="text-xs sm:text-sm font-bold truncate">{tab.label}</p>
                  <p
                    className={`font-arabic text-xs ${active ? 'text-sky-100' : 'text-slate-500'}`}
                    dir="rtl"
                  >
                    {tab.ar}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-extrabold px-2 py-0.5 rounded-lg tabular-nums shrink-0 ${
                  active
                    ? 'bg-sky-500 text-white'
                    : full
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {tab.done}/{tab.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ISTIMA' (10 Audio MCQs, 3 options A/B/C) */}
      {activeTab === 'istima' && (
        <div className="space-y-4">
          <div className="bg-sky-50/70 border border-sky-200 rounded-2xl p-4 text-xs sm:text-sm text-sky-950">
            <strong>Petunjuk Istima&apos;:</strong> Tekan tombol <strong>Putar Audio</strong> pada setiap nomor (1–10), dengarkan pelafalan Arab Fusha, lalu pilih jawaban yang paling tepat (A, B, atau C).
          </div>

          {evaluasi.istimaQuestions.map((q) => {
            const picked = istimaAnswers[q.id];
            return (
              <div key={q.id} className="bg-white border border-sky-100 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-extrabold text-sky-700 tabular-nums">
                    Soal Istima&apos; {q.number} / {evaluasi.istimaQuestions.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => playArabicFusha(q.audioPromptAr, { rate: 0.92 })}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>Putar Audio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => playArabicFusha(q.audioPromptAr, { rate: 0.84 })}
                      className="inline-flex items-center gap-1 px-3 py-2 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Ulangi</span>
                    </button>
                  </div>
                </div>

                <p className="text-sm sm:text-base font-bold text-slate-900">{q.question}</p>

                <div className="grid grid-cols-1 gap-2.5">
                  {q.options.map((opt) => {
                    const selected = picked === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIstimaAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                        className={`px-4 py-3 rounded-xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                          selected
                            ? 'bg-sky-50 border-sky-500 text-sky-950 ring-2 ring-sky-100'
                            : 'bg-slate-50/70 hover:bg-sky-50 border-slate-200 text-slate-800'
                        }`}
                      >
                        <span className="text-xs font-bold uppercase text-slate-500 shrink-0">
                          {opt.id}.
                        </span>
                        <span className="flex-1 text-right font-arabic text-xl" dir="auto">
                          {opt.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: QIRA'AH (2 Passages × 5 MCQ + Scramble / QA Matching) */}
      {activeTab === 'qiraah' && (
        <div className="space-y-6">
          <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 text-xs sm:text-sm text-amber-950">
            <strong>Petunjuk Qira&apos;ah:</strong> Bacalah dua teks berikut (tersedia pemutar audio Fusha), jawab 10 soal pilihan ganda, dan selesaikan latihan tambahan di bagian bawah.
          </div>

          {evaluasi.qiraah.passages.map((passage) => {
            const isPlayingThis = playingPassageId === passage.id;
            return (
              <div
                key={passage.id}
                className="bg-white border border-amber-200 rounded-3xl p-5 sm:p-7 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <p className="text-xs font-bold text-amber-800 uppercase">
                      Teks Bacaan {passage.passageNumber}
                    </p>
                    <h4 className="text-lg font-bold text-slate-900">{passage.titleId}</h4>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handlePlayPassage(passage.id, passage.titleAr, passage.paragraphsAr)
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>Dengarkan Bacaan</span>
                    </button>
                    {isPlayingThis && (
                      <>
                        <button
                          type="button"
                          onClick={handlePauseOrResume}
                          className="inline-flex items-center gap-1 px-3 py-2 bg-amber-50 text-amber-900 border border-amber-200 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          {audioPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          <span>{audioPaused ? 'Lanjut' : 'Jeda'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleStopAudio}
                          className="inline-flex items-center gap-1 px-3 py-2 bg-rose-50 text-rose-800 border border-rose-200 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>Stop</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="bg-amber-50/40 border border-amber-100 rounded-2xl p-5 space-y-3" dir="rtl" lang="ar">
                  <p className="font-arabic text-2xl font-bold text-sky-950 text-center">
                    {passage.titleAr}
                  </p>
                  {passage.paragraphsAr.map((para, i) => (
                    <p key={i} className="font-arabic text-xl sm:text-2xl text-slate-900 leading-[2.2] text-right">
                      {para}
                    </p>
                  ))}
                </div>

                <div className="space-y-4">
                  {passage.questions.map((q) => {
                    const picked = qiraahMcqAnswers[q.id];
                    return (
                      <div key={q.id} className="bg-slate-50/60 border border-slate-200 rounded-2xl p-4 space-y-3">
                        <p className="font-arabic text-xl font-bold text-slate-900 text-right" dir="rtl" lang="ar">
                          {q.number}. {q.questionAr}
                        </p>
                        <div className="grid grid-cols-1 gap-2">
                          {q.optionsAr.map((opt) => {
                            const selected = picked === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setQiraahMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                                }
                                className={`px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer ${
                                  selected
                                    ? 'bg-amber-50 border-amber-500 text-amber-950 ring-2 ring-amber-100'
                                    : 'bg-white hover:bg-amber-50/50 border-slate-200 text-slate-800'
                                }`}
                              >
                                <span className="text-xs font-bold uppercase text-slate-400">
                                  {opt.id}.
                                </span>
                                <span className="flex-1 text-right font-arabic text-xl" dir="rtl" lang="ar">
                                  {opt.textAr}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Tier-Specific Qira'ah Exercise */}
          {evaluasi.qiraah.exerciseMode === 'word-order' && evaluasi.qiraah.scrambleTasks && (
            <div className="bg-white border border-amber-200 rounded-3xl p-5 sm:p-7 space-y-5">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-base">
                <ArrowUpDown className="w-5 h-5" />
                <span>Latihan Menyusun Kata Acak (RTL)</span>
              </div>

              {evaluasi.qiraah.scrambleTasks.map((task) => {
                const pickedIndices = wordOrders[task.id] || [];
                return (
                  <div key={task.id} className="border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 bg-slate-50/50">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900">
                        {task.number}. {task.instruction}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleClearWords(task.id)}
                        className="text-xs font-semibold text-sky-700 hover:underline cursor-pointer"
                      >
                        Reset Susunan
                      </button>
                    </div>

                    {/* Built Sentence Area */}
                    <div
                      dir="rtl"
                      lang="ar"
                      className="min-h-[60px] p-3 rounded-xl border-2 border-dashed border-amber-300 bg-white flex flex-wrap gap-2 items-center"
                    >
                      {pickedIndices.length === 0 ? (
                        <span className="text-xs font-sans text-slate-400" dir="ltr">
                          Klik kata-kata di bawah sesuai urutan kalimat bahasa Arab (kanan ke kiri)...
                        </span>
                      ) : (
                        pickedIndices.map((wIdx, pos) => (
                          <button
                            key={`${wIdx}-${pos}`}
                            type="button"
                            onClick={() => handleRemoveWord(task.id, pos)}
                            className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-rose-100 text-amber-950 font-arabic text-xl font-bold border border-amber-300 cursor-pointer"
                            title="Klik untuk hapus"
                          >
                            {task.scrambledWordsAr[wIdx]}
                          </button>
                        ))
                      )}
                    </div>

                    {/* Word Bank */}
                    <div className="flex flex-wrap gap-2" dir="rtl" lang="ar">
                      {task.scrambledWordsAr.map((w, idx) => {
                        const used = pickedIndices.includes(idx);
                        return (
                          <button
                            key={`${w}-${idx}`}
                            type="button"
                            disabled={used}
                            onClick={() => handlePickWord(task.id, idx)}
                            className={`px-3.5 py-2 rounded-xl border font-arabic text-xl font-bold transition-colors ${
                              used
                                ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed'
                                : 'bg-white hover:bg-sky-50 text-slate-900 border-sky-200 cursor-pointer'
                            }`}
                          >
                            {w}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {evaluasi.qiraah.exerciseMode === 'qa-matching' && evaluasi.qiraah.qaMatchingPairs && (
            <div className="bg-white border border-amber-200 rounded-3xl p-5 sm:p-7 space-y-4">
              <h4 className="text-base font-bold text-slate-900">
                Latihan Menjodohkan Tanya-Jawab Berdasarkan Teks
              </h4>
              {evaluasi.qiraah.qaMatchingPairs.map((pair) => (
                <div
                  key={pair.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-2xl"
                >
                  <p className="font-arabic text-xl font-bold text-sky-950 text-right md:flex-1" dir="rtl" lang="ar">
                    {pair.number}. {pair.questionAr}
                  </p>
                  <select
                    dir="rtl"
                    value={qaAnswers[pair.id] || ''}
                    onChange={(e) =>
                      setQaAnswers((prev) => ({ ...prev, [pair.id]: e.target.value }))
                    }
                    className="md:w-80 px-4 py-2.5 bg-white border border-amber-300 rounded-xl font-arabic text-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="" dir="ltr">-- Pilih jawaban yang tepat --</option>
                    {shuffledQaChoices.map((ans) => (
                      <option key={ans} value={ans}>
                        {ans}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: KALAM (2 Speaking Tasks with MediaRecorder & Speech Recognition) */}
      {activeTab === 'kalam' && (
        <div className="space-y-5">
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 text-xs sm:text-sm text-emerald-950">
            <strong>Petunjuk Kalam:</strong> Rekam suara bahasa Arab Fusha untuk kedua tugas berbicara di bawah ini. Tekan <strong>Rekam Suara</strong>, ucapkan kalimatmu, lalu tekan <strong>Hentikan Rekaman</strong>.
          </div>

          {micError && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-amber-900 text-xs sm:text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{micError}</span>
            </div>
          )}

          {evaluasi.kalamTasks.map((task) => {
            const draft = kalamDrafts[task.id];
            const isRecThis = activeRecTaskId === task.id;
            const hasSavedRec = Boolean(draft?.blob || (draft?.transcript && draft.transcript.trim()));
            return (
              <div key={task.id} className="bg-white border border-emerald-200 rounded-3xl p-5 sm:p-7 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-emerald-700 uppercase">
                      Tugas Berbicara {task.number}
                    </p>
                    <h4 className="text-base sm:text-lg font-bold text-slate-900">{task.titleId}</h4>
                    <p className="font-arabic text-2xl font-bold text-emerald-950 mt-1" dir="rtl" lang="ar">
                      {task.promptAr}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1">{task.instruction}</p>
                  </div>

                  {task.sampleAr && tier !== 'HIGH' && (
                    <button
                      type="button"
                      onClick={() => playArabicFusha(task.sampleAr!, { rate: 0.88 })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>Dengar Contoh</span>
                    </button>
                  )}
                </div>

                {task.guidePoints && task.guidePoints.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
                    <p className="text-xs font-bold text-slate-700">Poin Panduan Berbicara:</p>
                    <div className="flex flex-wrap gap-2" dir="rtl" lang="ar">
                      {task.guidePoints.map((gp) => (
                        <span
                          key={gp}
                          className="px-3 py-1 bg-white border border-slate-200 rounded-lg font-arabic text-lg text-slate-800"
                        >
                          {gp}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {!isRecThis ? (
                    <button
                      type="button"
                      disabled={Boolean(activeRecTaskId)}
                      onClick={() => startRecording(task.id)}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-2xl text-xs sm:text-sm font-bold cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>{hasSavedRec ? 'Rekam Ulang Suara' : 'Mulai Rekam Suara'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs sm:text-sm font-bold cursor-pointer animate-pulse"
                    >
                      <Square className="w-4 h-4" />
                      <span>Hentikan Rekaman</span>
                    </button>
                  )}

                  {draft?.audioUrl && (
                    <button
                      type="button"
                      onClick={() => playRecording(draft.audioUrl)}
                      className="inline-flex items-center gap-2 px-4 py-3 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-2xl text-xs font-bold cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Putar Rekaman ({draft.durationSec} dtk)</span>
                    </button>
                  )}

                  {hasSavedRec && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Suara Tersimpan</span>
                    </span>
                  )}
                </div>

                {draft?.transcript && (
                  <div className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3">
                    <p className="text-[11px] font-bold text-emerald-800 mb-1">Transkrip Terdeteksi:</p>
                    <p className="font-arabic text-xl text-slate-900 text-right" dir="rtl" lang="ar">
                      {draft.transcript}
                    </p>
                  </div>
                )}

                {micError && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-600">
                      Alternatif Teks Ucapan Arab (khusus jika perangkat tidak memiliki mikrofon):
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      lang="ar"
                      value={draft?.transcript || ''}
                      onChange={(e) =>
                        setKalamDrafts((prev) => ({
                          ...prev,
                          [task.id]: {
                            ...(prev[task.id] || { durationSec: 0 }),
                            transcript: e.target.value,
                          },
                        }))
                      }
                      placeholder="اُكْتُبْ مَا تَقُولُهُ هُنَا..."
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-200 font-arabic text-xl text-right"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: KITABAH (2 Writing Tasks + ArabicKeyboard) */}
      {activeTab === 'kitabah' && (
        <div className="space-y-5">
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 text-xs sm:text-sm text-indigo-950">
            <strong>Petunjuk Kitabah:</strong> Kerjakan dua tugas menulis bahasa Arab berikut menggunakan keyboard perangkat atau keyboard virtual Arab di bawah. Penulisan dengan atau tanpa harakat diterima.
          </div>

          {evaluasi.kitabahTasks.map((task, idx) => {
            const isActive = activeKitabahTaskId === task.id;
            return (
              <div
                key={task.id}
                onClick={() => setActiveKitabahTaskId(task.id)}
                className={`bg-white rounded-3xl border p-5 sm:p-7 space-y-4 transition-all ${
                  isActive ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-indigo-100'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-extrabold text-indigo-700 uppercase">
                      Tugas Menulis {idx + 1}
                    </p>
                    <p className="text-sm sm:text-base font-bold text-slate-900">{task.instruction}</p>
                    {task.minSentencesHint && (
                      <p className="text-xs text-indigo-700 font-medium">{task.minSentencesHint}</p>
                    )}
                  </div>
                  {isActive && (
                    <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg shrink-0">
                      Sedang Aktif
                    </span>
                  )}
                </div>

                {task.blankPrompt && (
                  <div className="bg-sky-50/70 border border-sky-200 rounded-2xl p-4 space-y-2" dir="rtl">
                    <p className="text-xs font-bold text-sky-800 font-sans text-left" dir="ltr">
                      Kalimat Rumpang (Lengkapi pada kolom ketik di bawah):
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 leading-[2.4]" lang="ar">
                      {task.blankPrompt.beforeAr && (
                        <span className="font-arabic text-2xl font-bold text-slate-900">
                          {task.blankPrompt.beforeAr}
                        </span>
                      )}
                      <span
                        dir="ltr"
                        className="inline-flex items-center px-3.5 py-1 rounded-xl border-2 border-dashed border-sky-400 bg-white text-sky-800 text-xs font-sans font-bold"
                      >
                        {task.blankPrompt.blankLabel || 'Isi bagian rumpang'}
                      </span>
                      {task.blankPrompt.afterAr && (
                        <span className="font-arabic text-2xl font-bold text-slate-900">
                          {task.blankPrompt.afterAr}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {task.helperVocabAr && task.helperVocabAr.length > 0 && (
                  <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-2">
                    <p className="text-xs font-bold text-amber-900">
                      {tier === 'LOW' ? 'Kosakata Bantu (Klik untuk memasukkan):' : 'Kosakata Stimulus:'}
                    </p>
                    <div className="flex flex-wrap gap-2" dir="rtl">
                      {task.helperVocabAr.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveKitabahTaskId(task.id);
                            setKitabahInputs((prev) => ({
                              ...prev,
                              [task.id]: ((prev[task.id] || '') + ' ' + w).trimStart(),
                            }));
                          }}
                          className="px-3 py-1 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg font-arabic text-xl font-bold text-amber-950 cursor-pointer"
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <textarea
                  dir="rtl"
                  lang="ar"
                  rows={tier === 'HIGH' ? 5 : 3}
                  value={kitabahInputs[task.id] || ''}
                  onFocus={() => setActiveKitabahTaskId(task.id)}
                  onChange={(e) =>
                    setKitabahInputs((prev) => ({ ...prev, [task.id]: e.target.value }))
                  }
                  placeholder="اُكْتُبْ إِجَابَتَكَ الْعَرَبِيَّةَ هُنَا..."
                  className="w-full p-4 rounded-2xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-arabic text-2xl leading-[2.2] text-right text-slate-900"
                />
              </div>
            );
          })}

          <ArabicKeyboard
            onInsert={handleInsertChar}
            onBackspace={handleBackspace}
            onClear={handleClearActiveKitabah}
          />
        </div>
      )}

      {/* ALWAYS-ENABLED PRIMARY SAVE ACTION BAR */}
      <div className="bg-white border-2 border-emerald-200 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-1 rounded-lg">
            <Sparkles className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              Terjawab {totalAnsweredCount} dari {totalAllItems} item (
              {totalUnansweredCount} belum dijawab — boleh langsung disimpan kapan saja)
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Item yang belum dijawab otomatis tercatat sebagai <strong>Belum Dijawab</strong> (0 poin) dengan status{' '}
            <strong>{totalUnansweredCount === 0 ? 'SELESAI' : 'PARSIAL'}</strong> dan langsung tersimpan ke Google Spreadsheet.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAndFinish}
          className="inline-flex flex-col sm:flex-row items-center justify-center gap-2.5 px-7 py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-extrabold rounded-2xl shadow-sm transition-colors cursor-pointer shrink-0"
        >
          {saving ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Save className="w-5 h-5" />
          )}
          <span className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-center">
            <span className="font-arabic text-lg leading-none" dir="rtl" lang="ar">
              حفظ النتائج وإنهاء التقييم
            </span>
            <span className="hidden sm:inline opacity-75">·</span>
            <span className="text-sm">
              {saving ? 'Menyimpan Hasil...' : 'Simpan Hasil dan Selesaikan Evaluasi'}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
};
