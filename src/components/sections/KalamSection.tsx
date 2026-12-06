import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Volume2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Play,
  Sparkles,
  Send,
  Loader2,
  Eye,
  EyeOff,
  Bot,
  User,
  Award,
  LogOut,
  BookOpen,
} from 'lucide-react';
import {
  AbilityTier,
  KalamContent,
  KalamExchangeLog,
  KalamSpeakingTask,
  MaharahActivityResult,
  RubricCriterionScore,
} from '../../types/elkpd';
import {
  normalizeArabic,
  playArabicFusha,
  playBase64WavAudio,
  playFeedbackTone,
  stopArabicAudio,
} from '../../utils/arabicSpeech';

interface KalamSectionProps {
  tier: AbilityTier;
  darsNumber: number;
  darsTitle?: string;
  studentName?: string;
  content: KalamContent;
  existingResult?: MaharahActivityResult;
  onComplete: (result: MaharahActivityResult) => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface RecordedAudioState {
  blob?: Blob;
  audioUrl?: string;
  audioBase64?: string;
  audioMimeType?: string;
  transcript: string;
  durationSec: number;
}

interface ActiveAiTurnState {
  turnNumber: number;
  aiReplyAr: string;
  aiReplyId: string;
  helperVocabAr: string[];
  aiAudioBase64: string | null;
  aiAudioMimeType: string | null;
}

interface AiEvaluationResponse {
  latihan1TranscriptAr: string;
  latihan1Score: number;
  latihan1FeedbackId: string;
  latihan2Score: number;
  overallScore: number;
  aspects: RubricCriterionScore[];
  strengthsId: string;
  improvementsId: string;
}

type AiLiveStatus = 'idle' | 'ai_speaking' | 'student_recording' | 'ai_processing';

export function evaluateSpeakingTaskScore(
  task: KalamSpeakingTask,
  transcript: string,
  hasAudioBlob: boolean,
  tier: AbilityTier
): { score: number; feedback: string } {
  const clean = normalizeArabic(transcript, true);
  const words = clean.split(' ').filter(Boolean);
  const hasArabic = /[\u0600-\u06FF]/.test(transcript);

  if (!hasAudioBlob && words.length === 0) {
    return { score: 0, feedback: 'Belum direkam atau diisi.' };
  }

  const base = tier === 'LOW' ? 84 : tier === 'MIDDLE' ? 80 : 76;
  let bonus = 0;
  if (hasAudioBlob) bonus += 6;
  if (hasArabic) bonus += 4;
  if (words.length >= task.minWordsExpected) bonus += 6;
  else if (words.length >= Math.max(2, Math.floor(task.minWordsExpected / 2))) bonus += 3;

  const score = Math.min(98, base + bonus);
  const feedback = hasArabic
    ? `Pelafalan terekam baik (${words.length} kata Arab terdeteksi). Terus latih intonasi Fusha!`
    : 'Rekaman suara tersimpan dengan baik. Pastikan mengucapkan setiap kata Arab dengan jelas.';
  return { score, feedback };
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Gagal memproses file audio rekaman.'));
    reader.readAsDataURL(blob);
  });
}

export const KalamSection: React.FC<KalamSectionProps> = ({
  tier,
  darsNumber,
  darsTitle,
  studentName,
  content,
  existingResult,
  onComplete,
}) => {
  const latihan1Task = content.tasks[0];
  const aiConv = content.aiConversation || {
    titleAr: 'الْمُحَادَثَةُ التَّفَاعُلِيَّةُ',
    titleId: 'Latihan 2: Percakapan Interaktif dengan AI (4 Putaran)',
    themeAr: 'التَّعَارُفُ',
    themeId: content.scenarioTitle,
    instruction:
      'AI memulai percakapan dengan suara Arab Fusha. Dengarkan setiap putaran lalu jawab langsung menggunakan suaramu selama 4 putaran.',
    openingAiPromptAr: content.openingAiPromptAr,
    openingAiPromptId: content.openingAiPromptId,
    helperVocabAr: [],
    maxTurns: 4,
  };
  const maxTurns = aiConv.maxTurns || 4;

  const [activeExerciseTab, setActiveExerciseTab] = useState<'latihan1' | 'latihan2'>('latihan1');

  // Latihan 1 state
  const [lat1Recording, setLat1Recording] = useState<RecordedAudioState | null>(null);
  const [lat1Submitted, setLat1Submitted] = useState<boolean>(false);

  // Latihan 2 AI Interactive state
  const [conversationStarted, setConversationStarted] = useState<boolean>(false);
  const [conversationFinished, setConversationFinished] = useState<boolean>(false);
  const [activeTurn, setActiveTurn] = useState<ActiveAiTurnState | null>(null);
  const [exchanges, setExchanges] = useState<KalamExchangeLog[]>([]);
  const [closingMessage, setClosingMessage] = useState<{
    aiReplyAr: string;
    aiReplyId: string;
    aiAudioBase64: string | null;
    aiAudioMimeType: string | null;
  } | null>(null);
  const [lat2DraftRecording, setLat2DraftRecording] = useState<RecordedAudioState | null>(null);
  const [showTranslation, setShowTranslation] = useState<boolean>(tier === 'LOW');
  const [showMiddleVocab, setShowMiddleVocab] = useState<boolean>(false);

  // Shared recording / playback / evaluation state
  const [recordingTarget, setRecordingTarget] = useState<'latihan1' | 'latihan2' | null>(null);
  const [liveStatus, setLiveStatus] = useState<AiLiveStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [evalResult, setEvalResult] = useState<AiEvaluationResponse | null>(null);

  // Saved snapshot from existingResult
  const [savedScore, setSavedScore] = useState<number | undefined>(existingResult?.score);
  const [savedRubric, setSavedRubric] = useState<RubricCriterionScore[] | undefined>(
    existingResult?.rubric
  );
  const [savedLogs, setSavedLogs] = useState<KalamExchangeLog[] | undefined>(
    existingResult?.kalamLogs
  );
  const [savedStrengths, setSavedStrengths] = useState<string | undefined>(
    existingResult?.strengthsId
  );
  const [savedImprovements, setSavedImprovements] = useState<string | undefined>(
    existingResult?.improvementsId
  );
  const [savedLat1Score, setSavedLat1Score] = useState<number | undefined>(
    existingResult?.latihan1Score
  );
  const [savedLat2Score, setSavedLat2Score] = useState<number | undefined>(
    existingResult?.latihan2Score
  );
  const [savedIsPartial, setSavedIsPartial] = useState<boolean>(
    Boolean(existingResult?.isPartial)
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const recStartMsRef = useRef<number>(0);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopAnyPlayback = () => {
    stopArabicAudio();
    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current.currentTime = 0;
      playbackAudioRef.current = null;
    }
  };

  useEffect(() => {
    setSavedScore(existingResult?.score);
    setSavedRubric(existingResult?.rubric);
    setSavedLogs(existingResult?.kalamLogs);
    setSavedStrengths(existingResult?.strengthsId);
    setSavedImprovements(existingResult?.improvementsId);
    setSavedLat1Score(existingResult?.latihan1Score);
    setSavedLat2Score(existingResult?.latihan2Score);
    setSavedIsPartial(Boolean(existingResult?.isPartial));
  }, [existingResult]);

  useEffect(() => {
    // Reset active session state when switching Dars or tier
    stopAnyPlayback();
    setActiveExerciseTab('latihan1');
    setLat1Recording(null);
    setLat1Submitted(false);
    setConversationStarted(false);
    setConversationFinished(false);
    setActiveTurn(null);
    setExchanges([]);
    setClosingMessage(null);
    setLat2DraftRecording(null);
    setShowTranslation(tier === 'LOW');
    setShowMiddleVocab(false);
    setRecordingTarget(null);
    setLiveStatus('idle');
    setErrorMsg('');
    setEvaluating(false);
    setEvalResult(null);

    return () => {
      stopAnyPlayback();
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
  }, [content, darsNumber, tier]);

  const playAiVoice = (
    textAr: string,
    audioBase64: string | null,
    audioMimeType: string | null
  ) => {
    stopAnyPlayback();
    const speechRate = tier === 'LOW' ? 0.8 : tier === 'MIDDLE' ? 0.9 : 0.96;

    if (audioBase64) {
      playBase64WavAudio(audioBase64, audioMimeType || 'audio/wav', {
        onStart: () => setLiveStatus('ai_speaking'),
        onEnd: () => setLiveStatus((cur) => (cur === 'ai_speaking' ? 'idle' : cur)),
        onError: () => {
          playArabicFusha(textAr, {
            rate: speechRate,
            callbacks: {
              onStart: () => setLiveStatus('ai_speaking'),
              onEnd: () => setLiveStatus((cur) => (cur === 'ai_speaking' ? 'idle' : cur)),
            },
          });
        },
      });
    } else {
      playArabicFusha(textAr, {
        rate: speechRate,
        callbacks: {
          onStart: () => setLiveStatus('ai_speaking'),
          onEnd: () => setLiveStatus((cur) => (cur === 'ai_speaking' ? 'idle' : cur)),
          onError: () => setLiveStatus((cur) => (cur === 'ai_speaking' ? 'idle' : cur)),
        },
      });
    }
  };

  const startVoiceRecording = async (target: 'latihan1' | 'latihan2') => {
    if (recordingTarget || liveStatus === 'ai_processing') return;
    setErrorMsg('');
    stopAnyPlayback();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Browser ini tidak mendukung akses mikrofon untuk merekam suara.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chosenMime = pickSupportedMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recStartMsRef.current = Date.now();

      if (target === 'latihan1') {
        setLat1Recording((prev) => {
          if (prev?.audioUrl) URL.revokeObjectURL(prev.audioUrl);
          return { transcript: '', durationSec: 0 };
        });
      } else {
        setLat2DraftRecording((prev) => {
          if (prev?.audioUrl) URL.revokeObjectURL(prev.audioUrl);
          return { transcript: '', durationSec: 0 };
        });
      }

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const durationSec = Math.max(1, Math.round((Date.now() - recStartMsRef.current) / 1000));
        const actualMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: actualMime });
        const url = URL.createObjectURL(blob);
        let audioBase64 = '';
        try {
          audioBase64 = await blobToBase64(blob);
        } catch {
          audioBase64 = '';
        }

        if (target === 'latihan1') {
          setLat1Recording((prev) => ({
            blob,
            audioUrl: url,
            audioBase64,
            audioMimeType: actualMime,
            transcript: prev?.transcript || '',
            durationSec,
          }));
        } else {
          setLat2DraftRecording((prev) => ({
            blob,
            audioUrl: url,
            audioBase64,
            audioMimeType: actualMime,
            transcript: prev?.transcript || '',
            durationSec,
          }));
        }
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingTarget(target);
      setLiveStatus('student_recording');

      // Live Arabic SpeechRecognition preview when browser supports it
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
            if (target === 'latihan1') {
              setLat1Recording((prev) => ({
                ...(prev || { durationSec: 0 }),
                transcript: spoken,
              }));
            } else {
              setLat2DraftRecording((prev) => ({
                ...(prev || { durationSec: 0 }),
                transcript: spoken,
              }));
            }
          };
          rec.onerror = () => {};
          rec.start();
          speechRecRef.current = rec;
        } catch {
          // ignore if unavailable
        }
      }
    } catch {
      setErrorMsg(
        'Izin mikrofon ditolak atau mikrofon tidak ditemukan. Pastikan izin mikrofon aktif di browsermu.'
      );
      setRecordingTarget(null);
      setLiveStatus('idle');
    }
  };

  const stopVoiceRecording = () => {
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
    setRecordingTarget(null);
    setLiveStatus('idle');
  };

  const playRecordedAudio = (audioUrl?: string) => {
    if (!audioUrl) return;
    stopAnyPlayback();
    const audio = new Audio(audioUrl);
    playbackAudioRef.current = audio;
    audio.onended = () => {
      if (playbackAudioRef.current === audio) playbackAudioRef.current = null;
    };
    audio.play().catch(() => {});
  };

  // Latihan 1 Actions
  const handleReRecordLatihan1 = () => {
    if (lat1Recording?.audioUrl) URL.revokeObjectURL(lat1Recording.audioUrl);
    setLat1Recording(null);
    setLat1Submitted(false);
    setErrorMsg('');
    void startVoiceRecording('latihan1');
  };

  const handleSubmitLatihan1 = () => {
    if (!lat1Recording?.blob) {
      setErrorMsg('Silakan rekam suara perkenalan dirimu terlebih dahulu sebelum mengirim.');
      return;
    }
    setErrorMsg('');
    setLat1Submitted(true);
    playFeedbackTone(true);
  };

  // Latihan 2 Actions: AI always starts Turn 1
  const handleStartAiConversation = async () => {
    if (liveStatus === 'ai_processing') return;
    setErrorMsg('');
    stopAnyPlayback();
    setLiveStatus('ai_processing');

    try {
      const resp = await fetch('/api/kalam/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          tier,
          darsNumber,
          darsTopic: darsTitle || content.topicContextForAi,
          studentName: studentName || 'Siswa',
          turnNumber: 1,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        turnNumber?: number;
        aiReplyAr?: string;
        aiReplyId?: string;
        helperVocabAr?: string[];
        aiAudioBase64?: string | null;
        aiAudioMimeType?: string | null;
      };

      if (!resp.ok || !data.aiReplyAr) {
        throw new Error(data.error || 'Gagal memulai percakapan AI. Periksa koneksi server.');
      }

      setConversationStarted(true);
      setConversationFinished(false);
      setExchanges([]);
      setClosingMessage(null);
      setLat2DraftRecording(null);
      const firstTurn: ActiveAiTurnState = {
        turnNumber: 1,
        aiReplyAr: data.aiReplyAr,
        aiReplyId: data.aiReplyId || '',
        helperVocabAr: Array.isArray(data.helperVocabAr) ? data.helperVocabAr : [],
        aiAudioBase64: data.aiAudioBase64 || null,
        aiAudioMimeType: data.aiAudioMimeType || null,
      };
      setActiveTurn(firstTurn);
      playAiVoice(firstTurn.aiReplyAr, firstTurn.aiAudioBase64, firstTurn.aiAudioMimeType);
    } catch (err) {
      setLiveStatus('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Terjadi gangguan saat memulai percakapan AI.'
      );
    }
  };

  const handleReRecordTurn = () => {
    if (lat2DraftRecording?.audioUrl) URL.revokeObjectURL(lat2DraftRecording.audioUrl);
    setLat2DraftRecording(null);
    setErrorMsg('');
    void startVoiceRecording('latihan2');
  };

  const handleSendTurnVoiceReply = async () => {
    if (!activeTurn || !lat2DraftRecording?.blob || liveStatus === 'ai_processing') return;
    setErrorMsg('');
    stopAnyPlayback();
    setLiveStatus('ai_processing');

    try {
      const historyPayload = exchanges.map((ex) => ({
        turnNumber: ex.turnNumber,
        aiPromptAr: ex.aiPromptAr,
        studentTranscriptAr: ex.studentTranscriptAr,
      }));

      const resp = await fetch('/api/kalam/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reply',
          tier,
          darsNumber,
          darsTopic: darsTitle || content.topicContextForAi,
          studentName: studentName || 'Siswa',
          turnNumber: activeTurn.turnNumber,
          audioBase64: lat2DraftRecording.audioBase64 || '',
          audioMimeType: lat2DraftRecording.audioMimeType || 'audio/webm',
          browserTranscript: lat2DraftRecording.transcript || '',
          history: historyPayload,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        turnNumber?: number;
        nextTurnNumber?: number;
        conversationFinished?: boolean;
        studentTranscriptAr?: string;
        aiCorrectionId?: string;
        aiReplyAr?: string;
        aiReplyId?: string;
        helperVocabAr?: string[];
        aiAudioBase64?: string | null;
        aiAudioMimeType?: string | null;
      };

      if (!resp.ok || !data.aiReplyAr) {
        throw new Error(data.error || 'AI gagal memproses jawaban suaramu.');
      }

      const completedExchange: KalamExchangeLog = {
        turnNumber: activeTurn.turnNumber,
        taskTitle: `Latihan 2 — Putaran ${activeTurn.turnNumber}`,
        aiPromptAr: activeTurn.aiReplyAr,
        studentTranscriptAr:
          data.studentTranscriptAr ||
          lat2DraftRecording.transcript ||
          `[Rekaman suara ${lat2DraftRecording.durationSec} dtk]`,
        aiCorrectionId: data.aiCorrectionId || '',
        aiReplyAr: data.aiReplyAr,
        aiReplyId: data.aiReplyId || '',
        durationSec: lat2DraftRecording.durationSec,
      };

      const nextExchanges = [...exchanges, completedExchange];
      setExchanges(nextExchanges);

      if (lat2DraftRecording.audioUrl) URL.revokeObjectURL(lat2DraftRecording.audioUrl);
      setLat2DraftRecording(null);

      const isDone = Boolean(data.conversationFinished || activeTurn.turnNumber >= maxTurns);

      if (isDone) {
        setConversationFinished(true);
        setActiveTurn(null);
        const closing = {
          aiReplyAr: data.aiReplyAr,
          aiReplyId: data.aiReplyId || '',
          aiAudioBase64: data.aiAudioBase64 || null,
          aiAudioMimeType: data.aiAudioMimeType || null,
        };
        setClosingMessage(closing);
        playAiVoice(closing.aiReplyAr, closing.aiAudioBase64, closing.aiAudioMimeType);

        // If Latihan 1 was already submitted, automatically run final 5-aspect evaluation!
        if (lat1Submitted) {
          void runKalamEvaluation(true, nextExchanges);
        }
      } else {
        const nextTurn: ActiveAiTurnState = {
          turnNumber: data.nextTurnNumber || activeTurn.turnNumber + 1,
          aiReplyAr: data.aiReplyAr,
          aiReplyId: data.aiReplyId || '',
          helperVocabAr: Array.isArray(data.helperVocabAr) ? data.helperVocabAr : [],
          aiAudioBase64: data.aiAudioBase64 || null,
          aiAudioMimeType: data.aiAudioMimeType || null,
        };
        setActiveTurn(nextTurn);
        playAiVoice(nextTurn.aiReplyAr, nextTurn.aiAudioBase64, nextTurn.aiAudioMimeType);
      }
    } catch (err) {
      setLiveStatus('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim jawaban suara ke AI. Silakan coba lagi.'
      );
    }
  };

  // Comprehensive 5-aspect evaluation (works for full OR partial progress)
  const runKalamEvaluation = async (
    overrideLat1Submitted?: boolean,
    overrideExchanges?: KalamExchangeLog[]
  ) => {
    const isLat1Done = overrideLat1Submitted ?? lat1Submitted;
    const targetExchanges = overrideExchanges ?? exchanges;

    if (!isLat1Done && targetExchanges.length === 0) {
      setErrorMsg('Selesaikan minimal Latihan 1 atau 1 putaran Latihan 2 sebelum menyimpan.');
      return;
    }

    setEvaluating(true);
    setErrorMsg('');

    try {
      const resp = await fetch('/api/kalam/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier,
          darsNumber,
          darsTopic: darsTitle || content.topicContextForAi,
          latihan1AudioBase64: isLat1Done ? lat1Recording?.audioBase64 || '' : '',
          latihan1AudioMimeType: isLat1Done ? lat1Recording?.audioMimeType || 'audio/webm' : '',
          latihan1Transcript: isLat1Done ? lat1Recording?.transcript || '' : '',
          latihan1Completed: isLat1Done,
          exchanges: targetExchanges.map((ex) => ({
            turnNumber: ex.turnNumber,
            aiPromptAr: ex.aiPromptAr,
            studentTranscriptAr: ex.studentTranscriptAr,
            aiCorrectionId: ex.aiCorrectionId,
          })),
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as Partial<AiEvaluationResponse> & {
        error?: string;
      };

      if (!resp.ok || typeof data.overallScore !== 'number' || !Array.isArray(data.aspects)) {
        throw new Error(data.error || 'Gagal mengevaluasi hasil Maharah Kalam.');
      }

      const cleanScore = Math.max(1, Math.min(100, Math.round(data.overallScore)));
      const cleanLat1Score = Math.max(0, Math.min(100, Math.round(data.latihan1Score || 0)));
      const cleanLat2Score = Math.max(0, Math.min(100, Math.round(data.latihan2Score || 0)));
      const isPartial = !(isLat1Done && targetExchanges.length >= maxTurns);

      const finalEval: AiEvaluationResponse = {
        latihan1TranscriptAr: data.latihan1TranscriptAr || lat1Recording?.transcript || '-',
        latihan1Score: cleanLat1Score,
        latihan1FeedbackId: data.latihan1FeedbackId || '',
        latihan2Score: cleanLat2Score,
        overallScore: cleanScore,
        aspects: data.aspects,
        strengthsId: data.strengthsId || '',
        improvementsId: data.improvementsId || '',
      };

      const combinedLogs: KalamExchangeLog[] = [];
      if (isLat1Done) {
        combinedLogs.push({
          turnNumber: 0,
          taskTitle: 'Latihan 1: التَّعَارُفُ بِالنَّفْسِ (Perkenalan Diri)',
          aiPromptAr: latihan1Task?.promptAr || '',
          studentTranscriptAr:
            finalEval.latihan1TranscriptAr ||
            lat1Recording?.transcript ||
            `[Rekaman suara ${lat1Recording?.durationSec || 1} detik]`,
          aiCorrectionId: finalEval.latihan1FeedbackId,
          aiReplyAr: 'أَحْسَنْتَ فِي التَّعَارُفِ بِالنَّفْسِ!',
          durationSec: lat1Recording?.durationSec || 1,
        });
      }
      targetExchanges.forEach((ex) => combinedLogs.push(ex));

      setEvalResult(finalEval);
      setSavedScore(cleanScore);
      setSavedRubric(finalEval.aspects);
      setSavedLogs(combinedLogs);
      setSavedStrengths(finalEval.strengthsId);
      setSavedImprovements(finalEval.improvementsId);
      setSavedLat1Score(cleanLat1Score);
      setSavedLat2Score(cleanLat2Score);
      setSavedIsPartial(isPartial);
      playFeedbackTone(cleanScore >= 70);

      onComplete({
        completed: true,
        isPartial,
        score: cleanScore,
        latihan1Score: cleanLat1Score,
        latihan2Score: cleanLat2Score,
        strengthsId: finalEval.strengthsId,
        improvementsId: finalEval.improvementsId,
        rubric: finalEval.aspects,
        kalamLogs: combinedLogs,
        details: isPartial
          ? `Progres parsial Kalam (${tier}: L1 ${isLat1Done ? 'selesai' : 'belum'}, L2 ${targetExchanges.length}/${maxTurns} putaran)`
          : `2 latihan Kalam lengkap (${tier}: L1 ${cleanLat1Score}, L2 ${cleanLat2Score}, Total ${cleanScore})`,
        completedAt: new Date().toISOString(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menghitung nilai Maharah Kalam.'
      );
    } finally {
      setEvaluating(false);
    }
  };

  const handleRestartAll = () => {
    stopAnyPlayback();
    if (lat1Recording?.audioUrl) URL.revokeObjectURL(lat1Recording.audioUrl);
    if (lat2DraftRecording?.audioUrl) URL.revokeObjectURL(lat2DraftRecording.audioUrl);
    setLat1Recording(null);
    setLat1Submitted(false);
    setConversationStarted(false);
    setConversationFinished(false);
    setActiveTurn(null);
    setExchanges([]);
    setClosingMessage(null);
    setLat2DraftRecording(null);
    setEvalResult(null);
    setSavedScore(undefined);
    setSavedRubric(undefined);
    setSavedLogs(undefined);
    setSavedStrengths(undefined);
    setSavedImprovements(undefined);
    setSavedLat1Score(undefined);
    setSavedLat2Score(undefined);
    setSavedIsPartial(false);
    setErrorMsg('');
    setLiveStatus('idle');
    setActiveExerciseTab('latihan1');
  };

  const canSaveAnything = lat1Submitted || exchanges.length > 0;
  const bothFinished = lat1Submitted && conversationFinished;

  return (
    <div className="space-y-6">
      {/* Objective Header */}
      <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
            Tujuan Maharah Kalam ({tier}) · 2 Latihan Berbicara
          </p>
          <p className="font-arabic text-xl font-bold text-emerald-950 text-right sm:text-left" dir="rtl" lang="ar">
            {content.objectiveAr}
          </p>
          <p className="text-sm text-slate-700">{content.objectiveId}</p>
        </div>
        {typeof savedScore === 'number' && (
          <div className="bg-white border border-emerald-200 rounded-2xl px-5 py-3 text-center shrink-0">
            <p className="text-xs text-slate-500">
              Nilai Kalam {savedIsPartial ? '(Parsial)' : ''}
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">{savedScore}</p>
          </div>
        )}
      </div>

      {/* 2 Exercise Switcher Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveExerciseTab('latihan1')}
          className={`text-left rounded-2xl border p-4 transition-all cursor-pointer flex items-center justify-between gap-3 ${
            activeExerciseTab === 'latihan1'
              ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
              : lat1Submitted
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100/70'
                : 'bg-white border-sky-100 text-slate-800 hover:border-sky-300'
          }`}
        >
          <div>
            <p className="text-xs font-bold opacity-85">Latihan 1 · التَّعَارُفُ بِالنَّفْسِ</p>
            <p className="text-sm font-extrabold mt-0.5">Perkenalan Diri (Rekam Suara)</p>
          </div>
          {lat1Submitted && (
            <CheckCircle2
              className={`w-5 h-5 shrink-0 ${
                activeExerciseTab === 'latihan1' ? 'text-white' : 'text-emerald-600'
              }`}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveExerciseTab('latihan2')}
          className={`text-left rounded-2xl border p-4 transition-all cursor-pointer flex items-center justify-between gap-3 ${
            activeExerciseTab === 'latihan2'
              ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
              : conversationFinished
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100/70'
                : 'bg-white border-sky-100 text-slate-800 hover:border-sky-300'
          }`}
        >
          <div>
            <p className="text-xs font-bold opacity-85">
              Latihan 2 · الْمُحَادَثَةُ التَّفَاعُلِيَّةُ
            </p>
            <p className="text-sm font-extrabold mt-0.5">
              Percakapan Interaktif AI ({Math.min(exchanges.length, maxTurns)}/{maxTurns} Putaran)
            </p>
          </div>
          {conversationFinished && (
            <CheckCircle2
              className={`w-5 h-5 shrink-0 ${
                activeExerciseTab === 'latihan2' ? 'text-white' : 'text-emerald-600'
              }`}
            />
          )}
        </button>
      </div>

      {/* Live Status Indicator */}
      {liveStatus !== 'idle' && (
        <div
          className={`rounded-2xl border px-5 py-3.5 flex items-center gap-3 text-sm font-bold ${
            liveStatus === 'ai_speaking'
              ? 'bg-indigo-50 border-indigo-200 text-indigo-900 animate-pulse'
              : liveStatus === 'student_recording'
                ? 'bg-rose-50 border-rose-200 text-rose-900 animate-pulse'
                : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {liveStatus === 'ai_speaking' && (
            <>
              <Volume2 className="w-5 h-5 text-indigo-600 shrink-0" />
              <span>AI sedang berbicara Bahasa Arab Fusha... Dengarkan dengan seksama.</span>
            </>
          )}
          {liveStatus === 'student_recording' && (
            <>
              <Mic className="w-5 h-5 text-rose-600 shrink-0" />
              <span>Siswa sedang merekam suara... Tekan &quot;Selesai Merekam&quot; jika sudah selesai.</span>
            </>
          )}
          {liveStatus === 'ai_processing' && (
            <>
              <Loader2 className="w-5 h-5 text-amber-600 animate-spin shrink-0" />
              <span>AI sedang memproses jawaban suaramu...</span>
            </>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-rose-800 text-xs sm:text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* =================================================================== */}
      {/* LATIHAN 1: PERKENALAN DIRI (التَّعَارُفُ بِالنَّفْسِ)                 */}
      {/* =================================================================== */}
      {activeExerciseTab === 'latihan1' && latihan1Task && (
        <div className="bg-white border border-sky-100 rounded-3xl p-6 sm:p-7 space-y-5 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700">
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-600 text-white">
                  Latihan 1
                </span>
                <span className="font-arabic text-lg" dir="rtl" lang="ar">
                  {latihan1Task.titleAr}
                </span>
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-1">{latihan1Task.titleId}</h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{latihan1Task.instruction}</p>
            </div>

            {lat1Recording?.blob && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {lat1Submitted
                    ? `Jawaban Terkirim (${lat1Recording.durationSec} dtk)`
                    : `Rekaman Siap (${lat1Recording.durationSec} dtk)`}
                </span>
              </span>
            )}
          </div>

          {/* Prompt Box */}
          <div className="bg-sky-50/70 border border-sky-100 rounded-2xl p-4 sm:p-5 space-y-2">
            <p
              className="font-arabic text-xl sm:text-2xl font-bold text-sky-950 text-right leading-loose"
              dir="rtl"
              lang="ar"
            >
              {latihan1Task.promptAr}
            </p>
            <p className="text-xs sm:text-sm text-slate-700">{latihan1Task.promptId}</p>
          </div>

          {/* LOW & MIDDLE: Guide Points & Helper Vocab (HIGH stays independent without scaffolding) */}
          {tier !== 'HIGH' && latihan1Task.guidePoints && latihan1Task.guidePoints.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-bold text-amber-900">
                {tier === 'LOW'
                  ? 'Panduan Susunan Kalimat (Kelompok LOW):'
                  : 'Poin yang Harus Disebutkan (5–7 Kalimat Mandiri):'}
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm text-slate-800 list-disc pl-5">
                {latihan1Task.guidePoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {tier !== 'HIGH' &&
            latihan1Task.helperVocabAr &&
            latihan1Task.helperVocabAr.length > 0 && (
              <div className="bg-sky-50/40 border border-sky-100 rounded-2xl p-4 space-y-2">
                <p className="text-xs font-bold text-sky-900">
                  Kosakata Bantuan (klik untuk mendengar pelafalan Fusha):
                </p>
                <div className="flex flex-wrap items-center gap-2" dir="rtl">
                  {latihan1Task.helperVocabAr.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => playAiVoice(w, null, null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-sky-100 border border-sky-200 rounded-xl font-arabic text-lg font-bold text-sky-950 cursor-pointer"
                      lang="ar"
                    >
                      <span>{w}</span>
                      <Volume2 className="w-3.5 h-3.5 text-sky-600" />
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* LOW ONLY: Full Arabic Example Sentence */}
          {tier === 'LOW' && latihan1Task.sampleAr && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold text-emerald-800">
                  Contoh Kalimat Lengkap (Kelompok LOW — Baca sebelum merekam):
                </p>
                <p
                  className="font-arabic text-xl font-bold text-emerald-950 text-right sm:text-left leading-loose"
                  dir="rtl"
                  lang="ar"
                >
                  {latihan1Task.sampleAr}
                </p>
              </div>
              <button
                type="button"
                onClick={() => playAiVoice(latihan1Task.sampleAr!, null, null)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer shrink-0"
              >
                <Volume2 className="w-4 h-4" />
                <span>Dengarkan Contoh</span>
              </button>
            </div>
          )}

          {/* Voice Recording Buttons (Required 5 buttons) */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3">
            {recordingTarget !== 'latihan1' ? (
              <button
                type="button"
                disabled={Boolean(recordingTarget) || liveStatus === 'ai_processing'}
                onClick={() => void startVoiceRecording('latihan1')}
                className="inline-flex items-center gap-2 px-5 py-3 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white font-bold text-xs sm:text-sm rounded-2xl cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>Mulai Merekam</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopVoiceRecording}
                className="inline-flex items-center gap-2 px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm rounded-2xl cursor-pointer animate-pulse"
              >
                <Square className="w-4 h-4 fill-white" />
                <span>Selesai Merekam</span>
              </button>
            )}

            {lat1Recording?.audioUrl && recordingTarget !== 'latihan1' && (
              <>
                <button
                  type="button"
                  onClick={() => playRecordedAudio(lat1Recording.audioUrl)}
                  className="inline-flex items-center gap-2 px-4 py-3 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-2xl text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Putar Ulang Rekaman</span>
                </button>

                <button
                  type="button"
                  onClick={handleReRecordLatihan1}
                  className="inline-flex items-center gap-2 px-4 py-3 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-2xl text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Rekam Ulang</span>
                </button>

                <button
                  type="button"
                  onClick={handleSubmitLatihan1}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{lat1Submitted ? 'Terkirim ✓ (Perbarui)' : 'Kirim Jawaban'}</span>
                </button>
              </>
            )}
          </div>

          {lat1Recording?.transcript && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600">
              Pratinjau ucapan terdeteksi:{' '}
              <span className="font-arabic text-base font-bold text-slate-900" dir="rtl" lang="ar">
                {lat1Recording.transcript}
              </span>
            </div>
          )}

          {lat1Submitted && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-emerald-900 font-medium">
                Rekaman Perkenalan Diri (Latihan 1) siap dinilai! Lanjutkan ke{' '}
                <strong>Latihan 2 (Percakapan AI 4 Putaran)</strong> atau simpan progresmu kapan saja.
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveExerciseTab('latihan2')}
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Lanjut ke Latihan 2 →
                </button>
                {!conversationFinished && (
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => void runKalamEvaluation(true, exchanges)}
                    className="px-4 py-2 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {evaluating ? 'Menilai...' : 'Simpan Progres Parsial'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* LATIHAN 2: PERCAKAPAN INTERAKTIF DENGAN AI (الْمُحَادَثَةُ التَّفَاعُلِيَّةُ) */}
      {/* =================================================================== */}
      {activeExerciseTab === 'latihan2' && (
        <div className="bg-white border border-sky-100 rounded-3xl p-6 sm:p-7 space-y-5 shadow-2xs">
          {/* Header & Turn Progress */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <span className="inline-flex items-center gap-2 text-xs font-bold text-indigo-700">
                <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white">
                  Latihan 2
                </span>
                <span className="font-arabic text-lg" dir="rtl" lang="ar">
                  {aiConv.titleAr}
                </span>
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-1">{aiConv.titleId}</h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{aiConv.instruction}</p>
            </div>

            <div className="text-right space-y-1 shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-900">
                <span>Tema:</span>
                <span className="font-arabic text-sm" dir="rtl" lang="ar">
                  {aiConv.themeAr}
                </span>
              </span>
              <p className="text-xs font-bold text-slate-700 tabular-nums">
                Putaran Selesai: {exchanges.length} / {maxTurns}
              </p>
            </div>
          </div>

          {/* Step progress dots (1..4) */}
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4].map((n) => {
              const isDone = exchanges.some((ex) => ex.turnNumber === n);
              const isCurrent = activeTurn?.turnNumber === n && !conversationFinished;
              return (
                <div
                  key={n}
                  className={`rounded-xl border px-3 py-2 text-center text-xs font-bold transition-colors ${
                    isDone
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : isCurrent
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  Putaran {n} {isDone ? '✓' : isCurrent ? '• Aktif' : ''}
                </div>
              );
            })}
          </div>

          {/* Start Card (Before Turn 1 starts) */}
          {!conversationStarted && (
            <div className="bg-sky-50/60 border border-sky-200 rounded-2xl p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-sky-600 text-white mx-auto flex items-center justify-center">
                <Bot className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-lg mx-auto">
                <h4 className="text-base font-bold text-slate-900">
                  Siap Berbicara Bahasa Arab dengan AI?
                </h4>
                <p className="text-xs sm:text-sm text-slate-600">
                  AI akan menyapamu lebih dulu dalam Bahasa Arab Fusha pada Putaran 1. Setiap
                  pertanyaan ditampilkan satu per satu mengikuti jawaban suaramu selama 4 putaran.
                </p>
              </div>
              <button
                type="button"
                disabled={liveStatus === 'ai_processing'}
                onClick={handleStartAiConversation}
                className="inline-flex items-center gap-2 px-6 py-3.5 bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 text-white font-bold text-sm rounded-2xl cursor-pointer"
              >
                {liveStatus === 'ai_processing' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MessageCircle className="w-4 h-4" />
                )}
                <span>Mulai Percakapan AI (Putaran 1)</span>
              </button>
            </div>
          )}

          {/* Completed Dialogue History (Previous turns only) */}
          {exchanges.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Riwayat Putaran Sebelumnya
              </p>
              {exchanges.map((ex) => (
                <div
                  key={ex.turnNumber}
                  className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800">
                      <Bot className="w-3.5 h-3.5" />
                      <span>AI (Putaran {ex.turnNumber})</span>
                    </span>
                    <p
                      className="font-arabic text-lg font-bold text-slate-900 text-right"
                      dir="rtl"
                      lang="ar"
                    >
                      {ex.aiPromptAr}
                    </p>
                  </div>

                  <div className="flex items-start justify-between gap-2 pt-2 border-t border-slate-200/70">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                      <User className="w-3.5 h-3.5" />
                      <span>Jawabanmu</span>
                    </span>
                    <p
                      className="font-arabic text-lg font-bold text-emerald-950 text-right"
                      dir="rtl"
                      lang="ar"
                    >
                      {ex.studentTranscriptAr}
                    </p>
                  </div>

                  {ex.aiCorrectionId && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-emerald-900">
                      <strong>Koreksi &amp; Apresiasi AI:</strong> {ex.aiCorrectionId}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ACTIVE SINGLE TURN (Never reveals upcoming turns 2..4 ahead of time) */}
          {conversationStarted && !conversationFinished && activeTurn && (
            <div className="bg-sky-50/70 border-2 border-sky-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-extrabold text-sky-900 bg-white border border-sky-200 px-3 py-1 rounded-xl">
                  <Bot className="w-4 h-4 text-sky-600" />
                  <span>AI Berbicara · Putaran {activeTurn.turnNumber} dari {maxTurns}</span>
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      playAiVoice(
                        activeTurn.aiReplyAr,
                        activeTurn.aiAudioBase64,
                        activeTurn.aiAudioMimeType
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Putar Ulang Suara AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTranslation((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    {showTranslation ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    <span>{showTranslation ? 'Sembunyikan Arti' : 'Lihat Terjemahan'}</span>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-sky-100 rounded-2xl p-4 sm:p-5 space-y-2">
                <p
                  className="font-arabic text-2xl sm:text-3xl font-bold text-sky-950 text-right leading-loose"
                  dir="rtl"
                  lang="ar"
                >
                  {activeTurn.aiReplyAr}
                </p>
                {showTranslation && activeTurn.aiReplyId && (
                  <p className="text-xs sm:text-sm text-slate-600 pt-1 border-t border-slate-100">
                    Arti: {activeTurn.aiReplyId}
                  </p>
                )}
              </div>

              {/* Tier-specific vocabulary support for Latihan 2 */}
              {tier === 'LOW' && activeTurn.helperVocabAr.length > 0 && (
                <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 space-y-2">
                  <p className="text-xs font-bold text-amber-900">
                    Kosakata Bantuan Putaran {activeTurn.turnNumber} (klik untuk dengar):
                  </p>
                  <div className="flex flex-wrap gap-2" dir="rtl">
                    {activeTurn.helperVocabAr.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => playAiVoice(w, null, null)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-white hover:bg-amber-100 border border-amber-300 rounded-xl font-arabic text-base font-bold text-amber-950 cursor-pointer"
                        lang="ar"
                      >
                        <span>{w}</span>
                        <Volume2 className="w-3 h-3 text-amber-700" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {tier === 'MIDDLE' && activeTurn.helperVocabAr.length > 0 && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowMiddleVocab((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 hover:underline cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {showMiddleVocab ? 'Tutup Bantuan Kosakata' : 'Buka Bantuan Kosakata'}
                    </span>
                  </button>
                  {showMiddleVocab && (
                    <div className="flex flex-wrap gap-2 bg-amber-50/70 border border-amber-200 rounded-xl p-3" dir="rtl">
                      {activeTurn.helperVocabAr.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => playAiVoice(w, null, null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-amber-200 rounded-xl font-arabic text-base font-bold text-amber-950 cursor-pointer"
                          lang="ar"
                        >
                          <span>{w}</span>
                          <Volume2 className="w-3 h-3 text-amber-700" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Student Reply Voice Controls */}
              <div className="pt-2 border-t border-sky-200/70 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  {recordingTarget !== 'latihan2' ? (
                    <button
                      type="button"
                      disabled={Boolean(recordingTarget) || liveStatus === 'ai_processing'}
                      onClick={() => void startVoiceRecording('latihan2')}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white font-bold text-xs sm:text-sm rounded-2xl cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Mulai Merekam Jawaban</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceRecording}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm rounded-2xl cursor-pointer animate-pulse"
                    >
                      <Square className="w-4 h-4 fill-white" />
                      <span>Selesai Merekam</span>
                    </button>
                  )}

                  {lat2DraftRecording?.audioUrl && recordingTarget !== 'latihan2' && (
                    <>
                      <button
                        type="button"
                        onClick={() => playRecordedAudio(lat2DraftRecording.audioUrl)}
                        className="inline-flex items-center gap-2 px-4 py-3 bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 rounded-2xl text-xs sm:text-sm font-semibold cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        <span>Putar Rekaman Saya</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleReRecordTurn}
                        className="inline-flex items-center gap-2 px-4 py-3 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-2xl text-xs sm:text-sm font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Rekam Ulang</span>
                      </button>

                      <button
                        type="button"
                        disabled={liveStatus === 'ai_processing'}
                        onClick={() => void handleSendTurnVoiceReply()}
                        className="inline-flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-2xl text-xs sm:text-sm font-bold cursor-pointer"
                      >
                        {liveStatus === 'ai_processing' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>Kirim Jawaban Suara</span>
                      </button>
                    </>
                  )}
                </div>

                {lat2DraftRecording?.transcript && (
                  <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
                    Pratinjau ucapanmu:{' '}
                    <span className="font-arabic text-base font-bold text-slate-900" dir="rtl" lang="ar">
                      {lat2DraftRecording.transcript}
                    </span>
                  </div>
                )}

                {canSaveAnything && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={evaluating || liveStatus === 'ai_processing' || Boolean(recordingTarget)}
                      onClick={() => void runKalamEvaluation(lat1Submitted, exchanges)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Keluar &amp; Simpan Progres Parsial</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Conversation Completed Banner */}
          {conversationFinished && closingMessage && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>4 Putaran Percakapan Selesai!</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    playAiVoice(
                      closingMessage.aiReplyAr,
                      closingMessage.aiAudioBase64,
                      closingMessage.aiAudioMimeType
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Putar Penutup AI</span>
                </button>
              </div>
              <p
                className="font-arabic text-2xl font-bold text-emerald-950 text-right leading-loose"
                dir="rtl"
                lang="ar"
              >
                {closingMessage.aiReplyAr}
              </p>
              {closingMessage.aiReplyId && (
                <p className="text-xs sm:text-sm text-emerald-800">{closingMessage.aiReplyId}</p>
              )}
              {!lat1Submitted && (
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveExerciseTab('latihan1')}
                    className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Lengkapi Latihan 1 (Perkenalan Diri) →
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* PENILAIAN 5 ASPEK MAHARAH KALAM (1-100)                             */}
      {/* =================================================================== */}
      {canSaveAnything && !savedRubric && (
        <div className="bg-white border border-emerald-200 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900">
              {bothFinished
                ? 'Latihan 1 dan Latihan 2 telah selesai!'
                : 'Simpan Progres & Hitung Nilai Maharah Kalam'}
            </p>
            <p className="text-xs text-slate-600">
              AI akan menilai 5 aspek resmi Maharah Kalam (1–100) dari rekaman suaramu.
            </p>
          </div>
          <button
            type="button"
            disabled={evaluating || liveStatus === 'ai_processing' || Boolean(recordingTarget)}
            onClick={() => void runKalamEvaluation(lat1Submitted, exchanges)}
            className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-sm rounded-2xl cursor-pointer"
          >
            {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{evaluating ? 'Menilai Rekaman Suara...' : 'Nilai & Simpan Hasil Kalam'}</span>
          </button>
        </div>
      )}

      {typeof savedScore === 'number' && savedRubric && savedRubric.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">
                  Hasil Penilaian Maharah Kalam {savedIsPartial ? '(Progres Parsial)' : '(Lengkap)'}
                </h4>
                <p className="text-xs text-slate-600">
                  {typeof savedLat1Score === 'number' && typeof savedLat2Score === 'number'
                    ? `Latihan 1 (Perkenalan Diri): ${savedLat1Score} · Latihan 2 (Percakapan AI): ${savedLat2Score}`
                    : existingResult?.details || 'Penilaian 5 aspek resmi Maharah Kalam (1–100).'}
                </p>
              </div>
            </div>

            <div className="text-right">
              <p className="text-xs text-slate-500">Total Skor (1–100)</p>
              <p className="text-3xl font-extrabold text-emerald-700 tabular-nums">{savedScore}</p>
            </div>
          </div>

          {/* 5 Official Aspects */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {savedRubric.map((r) => (
              <div
                key={r.name}
                className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between text-sm font-bold text-slate-900">
                  <span>{r.name}</span>
                  <span className="text-sky-700 tabular-nums">
                    {r.score} / {r.maxScore}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{r.feedback}</p>
              </div>
            ))}
          </div>

          {/* Strengths & Improvements */}
          {(savedStrengths || savedImprovements || evalResult) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(savedStrengths || evalResult?.strengthsId) && (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-1">
                  <p className="text-xs font-bold text-emerald-900">Kelebihan Berbicara:</p>
                  <p className="text-xs sm:text-sm text-emerald-950 leading-relaxed">
                    {savedStrengths || evalResult?.strengthsId}
                  </p>
                </div>
              )}
              {(savedImprovements || evalResult?.improvementsId) && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-1">
                  <p className="text-xs font-bold text-amber-900">Hal yang Perlu Diperbaiki:</p>
                  <p className="text-xs sm:text-sm text-amber-950 leading-relaxed">
                    {savedImprovements || evalResult?.improvementsId}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Saved Logs Summary (if restored from localStorage) */}
          {savedLogs && savedLogs.length > 0 && !conversationStarted && (
            <div className="bg-sky-50/50 border border-sky-100 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-bold text-sky-900">Catatan Rekaman &amp; Dialog Tersimpan:</p>
              <div className="space-y-2">
                {savedLogs.map((l) => (
                  <div
                    key={`${l.turnNumber}-${l.taskTitle || ''}`}
                    className="text-xs bg-white border border-sky-100 rounded-xl p-3 space-y-1"
                  >
                    <p className="font-bold text-slate-700">
                      {l.taskTitle || `Putaran ${l.turnNumber}`}
                    </p>
                    <p className="font-arabic text-base font-bold text-slate-900 text-right" dir="rtl" lang="ar">
                      {l.studentTranscriptAr}
                    </p>
                    {l.aiCorrectionId && <p className="text-emerald-800">{l.aiCorrectionId}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRestartAll}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Latihan Ulang Maharah Kalam</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
