import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Volume2,
  Pause,
  Play,
  Square,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Sparkles,
  ArrowUpDown,
} from 'lucide-react';
import { AbilityTier, MaharahActivityResult, QiraahContent } from '../../types/elkpd';
import {
  normalizeArabic,
  pauseArabicAudio,
  playArabicFusha,
  playFeedbackTone,
  resumeArabicAudio,
  stopArabicAudio,
} from '../../utils/arabicSpeech';

interface QiraahSectionProps {
  tier: AbilityTier;
  darsImage: string;
  content: QiraahContent;
  existingResult?: MaharahActivityResult;
  onComplete: (result: MaharahActivityResult) => void;
}

export const QiraahSection: React.FC<QiraahSectionProps> = ({
  tier,
  darsImage,
  content,
  existingResult,
  onComplete,
}) => {
  const [playingPassageId, setPlayingPassageId] = useState<string | null>(null);
  const [audioPaused, setAudioPaused] = useState(false);

  // Passage MCQs: 2 passages × 5 MCQ = 10 MCQs
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});
  // LOW & MIDDLE Word Ordering: taskId -> array of chosen word indices from scrambledWordsAr
  const [wordOrders, setWordOrders] = useState<Record<string, number[]>>({});
  // HIGH Q&A Matching: pairId -> chosen answerAr
  const [qaAnswers, setQaAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<boolean>(Boolean(existingResult?.completed));

  useEffect(() => {
    setSubmitted(Boolean(existingResult?.completed));
    setMcqAnswers({});
    setWordOrders({});
    setQaAnswers({});
    setPlayingPassageId(null);
    setAudioPaused(false);
    return () => stopArabicAudio();
  }, [content, existingResult?.completed]);

  const allPassagesQuestions = useMemo(
    () => content.passages.flatMap((p) => p.questions),
    [content.passages]
  );

  const shuffledQaChoices = useMemo(() => {
    if (!content.qaMatchingPairs) return [];
    return [...content.qaMatchingPairs]
      .map((p) => p.answerAr)
      .sort((a, b) => a.localeCompare(b, 'ar'));
  }, [content.qaMatchingPairs]);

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

  const handlePickWord = (taskId: string, wordIdx: number) => {
    if (submitted) return;
    setWordOrders((prev) => {
      const current = prev[taskId] || [];
      if (current.includes(wordIdx)) return prev;
      return { ...prev, [taskId]: [...current, wordIdx] };
    });
  };

  const handleRemoveWord = (taskId: string, posIdx: number) => {
    if (submitted) return;
    setWordOrders((prev) => {
      const current = prev[taskId] || [];
      return {
        ...prev,
        [taskId]: current.filter((_, i) => i !== posIdx),
      };
    });
  };

  const handleClearWords = (taskId: string) => {
    if (submitted) return;
    setWordOrders((prev) => ({ ...prev, [taskId]: [] }));
  };

  const totalMcq = allPassagesQuestions.length;
  const totalExtra =
    content.exerciseMode === 'word-order'
      ? content.scrambleTasks?.length || 0
      : content.qaMatchingPairs?.length || 0;
  const totalItems = totalMcq + totalExtra;

  const answeredMcq = allPassagesQuestions.filter((q) => Boolean(mcqAnswers[q.id])).length;
  const answeredExtra =
    content.exerciseMode === 'word-order'
      ? (content.scrambleTasks || []).filter(
          (t) => (wordOrders[t.id] || []).length === t.scrambledWordsAr.length
        ).length
      : (content.qaMatchingPairs || []).filter((p) => Boolean(qaAnswers[p.id])).length;

  const allAnswered = answeredMcq === totalMcq && answeredExtra === totalExtra;

  const handleSubmit = () => {
    if (!allAnswered) return;
    let correct = 0;

    allPassagesQuestions.forEach((q) => {
      if (mcqAnswers[q.id] === q.correctOptionId) correct += 1;
    });

    if (content.exerciseMode === 'word-order' && content.scrambleTasks) {
      content.scrambleTasks.forEach((task) => {
        const pickedIndices = wordOrders[task.id] || [];
        const built = pickedIndices.map((idx) => task.scrambledWordsAr[idx]).join(' ');
        if (normalizeArabic(built, true) === normalizeArabic(task.correctSentenceAr, true)) {
          correct += 1;
        }
      });
    } else if (content.exerciseMode === 'qa-matching' && content.qaMatchingPairs) {
      content.qaMatchingPairs.forEach((pair) => {
        if (qaAnswers[pair.id] === pair.answerAr) correct += 1;
      });
    }

    const score = Math.round((correct / Math.max(1, totalItems)) * 100);
    setSubmitted(true);
    playFeedbackTone(score >= 70);
    onComplete({
      completed: true,
      score,
      details: `Benar ${correct} dari ${totalItems} soal Qira'ah (${tier})`,
      completedAt: new Date().toISOString(),
    });
  };

  const handleReset = () => {
    setMcqAnswers({});
    setWordOrders({});
    setQaAnswers({});
    setSubmitted(false);
  };

  return (
    <div className="space-y-6">
      {/* Operational Objective Header */}
      <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold text-amber-800 uppercase tracking-wider">
            Tujuan Maharah Qira&apos;ah ({tier})
          </p>
          <p className="font-arabic text-xl font-bold text-amber-950 text-right sm:text-left" dir="rtl" lang="ar">
            {content.objectiveAr}
          </p>
          <p className="text-sm text-slate-700">{content.objectiveId}</p>
        </div>
        {existingResult?.completed && (
          <div className="bg-white border border-amber-200 rounded-2xl px-4 py-2.5 text-center shrink-0">
            <p className="text-xs text-slate-500">Nilai Qira&apos;ah</p>
            <p className="text-2xl font-extrabold text-amber-700 tabular-nums">{existingResult.score}</p>
          </div>
        )}
      </div>

      {/* Instructions */}
      <div className="bg-white border border-sky-100 rounded-2xl p-4 sm:p-5 flex items-center gap-4">
        <img
          src={darsImage}
          alt="Ilustrasi Qira'ah"
          referrerPolicy="no-referrer"
          className="w-14 h-14 rounded-xl object-cover shrink-0 border border-sky-100"
        />
        <div>
          <h3 className="text-base font-bold text-slate-900">Petunjuk Membaca (الْقِرَاءَةُ)</h3>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{content.instruction}</p>
        </div>
      </div>

      {/* 2 Reading Passages × 5 MCQ each = 10 MCQs */}
      {content.passages.map((passage) => {
        const isPlayingThis = playingPassageId === passage.id;
        return (
          <div
            key={passage.id}
            className="bg-white border border-sky-100 rounded-3xl p-6 sm:p-8 shadow-2xs space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Teks Bacaan {passage.passageNumber} (5 Soal Pemahaman)</span>
                </span>
                <h3 className="font-arabic text-2xl font-bold text-slate-900 mt-1" dir="rtl" lang="ar">
                  {passage.titleAr}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">{passage.titleId}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handlePlayPassage(passage.id, passage.titleAr, passage.paragraphsAr)
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{isPlayingThis ? 'Ulangi Audio' : 'Putar Bacaan Fusha'}</span>
                </button>
                {isPlayingThis && (
                  <>
                    <button
                      type="button"
                      onClick={handlePauseOrResume}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {audioPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                      <span>{audioPaused ? 'Lanjut' : 'Jeda'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleStopAudio}
                      className="inline-flex items-center gap-1 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="bg-sky-50/40 border border-sky-100 rounded-2xl p-5 sm:p-6 space-y-4" dir="rtl" lang="ar">
              {passage.paragraphsAr.map((p, idx) => (
                <p
                  key={idx}
                  className="font-arabic text-2xl sm:text-[1.65rem] text-slate-900 leading-[2.3] text-right"
                >
                  {p}
                </p>
              ))}
            </div>

            <div className="space-y-4">
              {passage.questions.map((q) => {
                const selected = mcqAnswers[q.id];
                const isCorrect = selected === q.correctOptionId;
                return (
                  <div
                    key={q.id}
                    className={`p-5 rounded-2xl border space-y-3 ${
                      submitted
                        ? isCorrect
                          ? 'bg-emerald-50/30 border-emerald-300'
                          : 'bg-rose-50/30 border-rose-300'
                        : 'bg-slate-50/60 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-amber-600 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-1">
                        {q.number}
                      </span>
                      <p
                        className="flex-1 font-arabic text-xl sm:text-2xl font-bold text-slate-900 text-right leading-loose"
                        dir="rtl"
                        lang="ar"
                      >
                        {q.questionAr}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5" dir="rtl">
                      {q.optionsAr.map((opt) => {
                        const isPicked = selected === opt.id;
                        const isRight = q.correctOptionId === opt.id;
                        let cls = 'bg-white border-slate-200 text-slate-900 hover:bg-sky-50';
                        if (submitted) {
                          if (isRight) cls = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold';
                          else if (isPicked) cls = 'bg-rose-50 border-rose-400 text-rose-900';
                          else cls = 'bg-white border-slate-100 text-slate-400';
                        } else if (isPicked) {
                          cls = 'bg-amber-50 border-amber-500 text-amber-950 ring-2 ring-amber-100';
                        }

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={submitted}
                            onClick={() =>
                              setMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                            }
                            className={`text-right px-4 py-3 rounded-xl border font-arabic text-lg sm:text-xl transition-all cursor-pointer disabled:cursor-default flex items-center justify-between gap-2 ${cls}`}
                          >
                            <span lang="ar">{opt.textAr}</span>
                            {submitted && isRight && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            )}
                            {submitted && isPicked && !isRight && (
                              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {submitted && (
                      <p className="text-xs text-slate-700 bg-white/80 p-3 rounded-xl border border-slate-100">
                        <strong className={isCorrect ? 'text-emerald-700' : 'text-rose-700'}>
                          {isCorrect ? 'Benar!' : 'Kurang tepat.'}
                        </strong>{' '}
                        {q.explanationId}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Tier-Specific Follow-up Exercise */}
      <div className="bg-white border border-sky-100 rounded-3xl p-6 sm:p-8 shadow-2xs space-y-5">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
            <ArrowUpDown className="w-4 h-4" />
            <span>
              {content.exerciseMode === 'word-order'
                ? tier === 'LOW'
                  ? 'Latihan Menyusun Kata Acak Sederhana (Kelompok LOW)'
                  : 'Latihan Menyusun Kalimat Lengkap Berstruktur (Kelompok MIDDLE)'
                : 'Latihan Menjodohkan Pertanyaan & Jawaban dari Teks (Kelompok HIGH)'}
            </span>
          </span>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {content.exerciseMode === 'word-order'
              ? 'Klik kata-kata Arab acak di bawah ini secara berurutan (kanan ke kiri) untuk menyusun kalimat yang tepat. Klik kata di kotak jawaban bila ingin menghapusnya.'
              : 'Pasangkan setiap pertanyaan berikut dengan jawaban yang paling tepat berdasarkan isi kedua bacaan di atas.'}
          </p>
        </div>

        {/* LOW & MIDDLE: Word-Ordering Builder */}
        {content.exerciseMode === 'word-order' && content.scrambleTasks && (
          <div className="space-y-4">
            {content.scrambleTasks.map((task) => {
              const pickedIndices = wordOrders[task.id] || [];
              const builtSentence = pickedIndices
                .map((i) => task.scrambledWordsAr[i])
                .join(' ');
              const isCorrect =
                normalizeArabic(builtSentence, true) ===
                normalizeArabic(task.correctSentenceAr, true);

              return (
                <div
                  key={task.id}
                  className={`p-5 rounded-2xl border space-y-4 ${
                    submitted
                      ? isCorrect
                        ? 'bg-emerald-50/30 border-emerald-300'
                        : 'bg-rose-50/30 border-rose-300'
                      : 'bg-slate-50/60 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                        {task.number}
                      </span>
                      <p className="text-sm font-bold text-slate-900">{task.instruction}</p>
                    </div>
                    {!submitted && pickedIndices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleClearWords(task.id)}
                        className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Reset Susunan
                      </button>
                    )}
                  </div>

                  {/* Answer Tray (RTL) */}
                  <div
                    dir="rtl"
                    className="min-h-[60px] p-3.5 bg-white border-2 border-dashed border-sky-200 rounded-2xl flex flex-wrap items-center gap-2"
                  >
                    {pickedIndices.length === 0 ? (
                      <span className="text-xs text-slate-400 font-sans" dir="ltr">
                        Klik kata Arab di bawah untuk menyusun kalimat dari kanan ke kiri...
                      </span>
                    ) : (
                      pickedIndices.map((wordIdx, posIdx) => (
                        <button
                          key={`${wordIdx}-${posIdx}`}
                          type="button"
                          disabled={submitted}
                          onClick={() => handleRemoveWord(task.id, posIdx)}
                          className="px-3.5 py-1.5 bg-sky-600 hover:bg-rose-600 text-white rounded-xl font-arabic text-xl font-bold transition-colors cursor-pointer disabled:cursor-default"
                          title="Klik untuk menghapus kata ini"
                        >
                          {task.scrambledWordsAr[wordIdx]}
                        </button>
                      ))
                    )}
                  </div>

                  {/* Scrambled Word Bank */}
                  <div className="flex flex-wrap gap-2" dir="rtl">
                    {task.scrambledWordsAr.map((word, wIdx) => {
                      const alreadyUsed = pickedIndices.includes(wIdx);
                      return (
                        <button
                          key={`${word}-${wIdx}`}
                          type="button"
                          disabled={submitted || alreadyUsed}
                          onClick={() => handlePickWord(task.id, wIdx)}
                          className={`px-4 py-2 rounded-xl border font-arabic text-xl font-bold transition-all ${
                            alreadyUsed
                              ? 'bg-slate-100 border-slate-200 text-slate-300 cursor-default'
                              : 'bg-white hover:bg-amber-50 border-amber-300 text-slate-900 shadow-2xs cursor-pointer'
                          }`}
                        >
                          {word}
                        </button>
                      );
                    })}
                  </div>

                  {submitted && (
                    <div className="bg-white/90 border border-slate-200 rounded-xl p-3.5 text-xs sm:text-sm space-y-1">
                      <p>
                        <strong className={isCorrect ? 'text-emerald-700' : 'text-rose-700'}>
                          {isCorrect ? 'Susunan Tepat!' : 'Susunan yang benar:'}
                        </strong>{' '}
                        <span className="font-arabic text-lg font-bold mx-1" dir="rtl" lang="ar">
                          {task.correctSentenceAr}
                        </span>
                      </p>
                      <p className="text-slate-600">Artinya: {task.translationId}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* HIGH: 1-to-1 Q&A Matching */}
        {content.exerciseMode === 'qa-matching' && content.qaMatchingPairs && (
          <div className="space-y-3">
            {content.qaMatchingPairs.map((pair) => {
              const selected = qaAnswers[pair.id] || '';
              const isCorrect = selected === pair.answerAr;
              return (
                <div
                  key={pair.id}
                  className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-2xl border ${
                    submitted
                      ? isCorrect
                        ? 'bg-emerald-50/40 border-emerald-300'
                        : 'bg-rose-50/40 border-rose-300'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3 flex-1" dir="rtl">
                    <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-1">
                      {pair.number}
                    </span>
                    <p className="font-arabic text-xl font-bold text-slate-900 leading-relaxed text-right" lang="ar">
                      {pair.questionAr}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 flex-1">
                    <select
                      disabled={submitted}
                      dir="rtl"
                      value={selected}
                      onChange={(e) =>
                        setQaAnswers((prev) => ({ ...prev, [pair.id]: e.target.value }))
                      }
                      className="w-full px-4 py-2.5 bg-white border border-indigo-200 rounded-xl font-arabic text-lg font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="" dir="ltr">
                        -- Pilih jawaban yang sesuai dari teks --
                      </option>
                      {shuffledQaChoices.map((ans) => (
                        <option key={ans} value={ans} dir="rtl">
                          {ans}
                        </option>
                      ))}
                    </select>
                    {submitted &&
                      (isCorrect ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                      ))}
                  </div>
                </div>
              );
            })}

            {submitted && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 text-xs text-indigo-950 space-y-1.5">
                <p className="font-bold">Kunci Pasangan Tanya-Jawab:</p>
                {content.qaMatchingPairs.map((p) => (
                  <p key={p.id} dir="rtl" className="font-arabic text-lg text-right">
                    {p.questionAr} ← <strong>{p.answerAr}</strong>
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Submit / Retry Controls */}
        <div className="pt-2 flex flex-wrap items-center gap-3">
          {!submitted ? (
            <button
              type="button"
              disabled={!allAnswered}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-7 py-3.5 bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-sm rounded-2xl transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {allAnswered
                  ? "Periksa & Simpan Nilai Qira'ah"
                  : `Selesaikan Semua Soal (${answeredMcq + answeredExtra}/${totalItems})`}
              </span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-sm font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Nilai Qira&apos;ah tersimpan: {existingResult?.score}</span>
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Kerjakan Ulang</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
