export type AbilityTier = 'LOW' | 'MIDDLE' | 'HIGH';

export type MaharahKey = 'istima' | 'kalam' | 'qiraah' | 'kitabah';

export type DarsStepId =
  | 'tujuan'
  | 'materi'
  | 'mufradat'
  | 'istima'
  | 'kalam'
  | 'qiraah'
  | 'kitabah'
  | 'evaluasi'
  | 'rapor';

export type EvaluationStatus = 'BELUM DIMULAI' | 'PARSIAL' | 'SELESAI';

export interface StudentProfile {
  studentId: string;
  fullName: string;
  className: string;
  absenNumber: string;
  tier: AbilityTier | null;
  loginDate: string;
}

export interface RubricCriterionScore {
  name: string;
  score: number;
  maxScore: number;
  feedback: string;
}

export interface KalamExchangeLog {
  turnNumber: number;
  aiPromptAr: string;
  studentTranscriptAr: string;
  aiCorrectionId?: string;
  aiReplyAr: string;
  aiReplyId?: string;
  taskTitle?: string;
  durationSec?: number;
}

export interface KitabahSubmissionLog {
  taskId: string;
  promptLabel: string;
  studentTextAr: string;
  feedbackId: string;
  score?: number;
}

export interface MaharahActivityResult {
  completed: boolean;
  isPartial?: boolean;
  score: number; // 0-100
  latihan1Score?: number;
  latihan2Score?: number;
  strengthsId?: string;
  improvementsId?: string;
  rubric?: RubricCriterionScore[];
  details?: string;
  kalamLogs?: KalamExchangeLog[];
  kitabahLogs?: KitabahSubmissionLog[];
  completedAt: string;
}

export interface EvaluationQuestionReview {
  questionNumber: number;
  maharah: MaharahKey;
  prompt: string;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  isAnswered: boolean;
  explanation: string;
}

export interface EvaluationAttemptSnapshot {
  attemptNumber: number;
  savedAt: string;
  status: EvaluationStatus;
  istimaScore: number;
  qiraahScore: number;
  kalamScore: number;
  kitabahScore: number;
  overallScore: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalObjective: number;
}

export interface EvaluationResult {
  completed: boolean;
  status: EvaluationStatus;
  attemptNumber: number;
  istimaScore: number;
  qiraahScore: number;
  kalamScore: number;
  kitabahScore: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  answeredCount: number;
  totalObjective: number;
  score: number; // Overall evaluation score (0-100)
  userAnswers: Record<string, string>;
  kalamResponses?: Record<string, { transcript: string; score: number; durationSec?: number }>;
  kitabahResponses?: Record<string, { textAr: string; score: number; feedback: string }>;
  reviews?: EvaluationQuestionReview[];
  attemptHistory?: EvaluationAttemptSnapshot[];
  completedAt: string;
}

export interface DarsProgressRecord {
  darsNumber: number;
  darsTitleAr: string;
  darsTitleId: string;
  visitedSteps: DarsStepId[];
  maharah: {
    istima?: MaharahActivityResult;
    kalam?: MaharahActivityResult;
    qiraah?: MaharahActivityResult;
    kitabah?: MaharahActivityResult;
  };
  mahfudzatCompleted: boolean;
  evaluation?: EvaluationResult;
  finalScore: number;
  predicate: string;
  status: 'BELUM DIMULAI' | 'SEDANG BERLANGSUNG' | 'PARSIAL' | 'SELESAI';
  attemptNumber?: number;
  savedToSpreadsheet: boolean;
  savedMode?: 'spreadsheet' | 'local';
  savedAt?: string;
}

export interface VocabItem {
  ar: string;
  translit: string;
  id: string;
  iconKey: string;
}

export interface GrammarPoint {
  title: string;
  explanation: string;
  examples: Array<{ ar: string; id: string }>;
}

export interface IstimaAudioQuestion {
  id: string;
  number: number;
  audioTextAr: string; // Spoken ONLY via audio; NEVER displayed before answering
  optionsAr: Array<{ id: string; textAr: string; iconKey?: string; meaningId?: string }>;
  correctOptionId: string;
  explanationId: string;
}

export interface IstimaMatchPair {
  id: string;
  number: number;
  audioTextAr: string; // Spoken ONLY via audio; NEVER shown before answer check
  targetWordAr: string;
  meaningId: string;
  iconKey: string;
}

export interface IstimaContent {
  objectiveAr: string;
  objectiveId: string;
  instruction: string;
  mode?: 'audio-matching' | 'mcq';
  // LOW tier: 5 audio-matching items (play audio -> match with Arabic word/icon card)
  matchingItems?: IstimaMatchPair[];
  // HIGH tier has a 6-turn hiwar between 2 speakers
  hiwar?: {
    titleAr: string;
    titleId: string;
    speaker1Name: string;
    speaker2Name: string;
    turns: Array<{ speaker: 1 | 2; nameAr: string; textAr: string }>; // Always 6 turns
  };
  questions: IstimaAudioQuestion[];
}

export interface KalamSpeakingTask {
  id: string;
  number: number;
  category: 'taaruf' | 'wasf';
  titleAr: string;
  titleId: string;
  instruction: string;
  promptAr: string;
  promptId: string;
  guidePoints?: string[];
  helperVocabAr?: string[];
  sampleAr?: string;
  minWordsExpected: number;
}

export interface KalamAiConversationConfig {
  titleAr: string;
  titleId: string;
  themeAr: string;
  themeId: string;
  instruction: string;
  openingAiPromptAr: string;
  openingAiPromptId: string;
  helperVocabAr?: string[];
  maxTurns: number; // Always 4 turns
}

export interface KalamContent {
  objectiveAr: string;
  objectiveId: string;
  instruction: string;
  scenarioTitle: string;
  openingAiPromptAr: string;
  openingAiPromptId: string;
  topicContextForAi: string;
  maxStudentTurns: number;
  tasks: KalamSpeakingTask[]; // Kept compatible; tasks[0] = Latihan 1 Perkenalan Diri
  aiConversation?: KalamAiConversationConfig; // Latihan 2: 4-turn interactive AI dialogue
}

export interface QiraahPassageMcq {
  id: string;
  number: number;
  questionAr: string;
  optionsAr: Array<{ id: string; textAr: string }>;
  correctOptionId: string;
  explanationId: string;
}

export interface QiraahPassage {
  id: string;
  passageNumber: 1 | 2;
  titleAr: string;
  titleId: string;
  paragraphsAr: string[];
  questions: QiraahPassageMcq[]; // Always 5 MCQs per passage (total 10)
}

export interface QiraahScrambleTask {
  id: string;
  number: number;
  instruction: string;
  scrambledWordsAr: string[];
  correctSentenceAr: string;
  translationId: string;
}

export interface QiraahMatchingTask {
  id: string;
  number: number;
  questionAr: string;
  answerAr: string;
}

export interface QiraahContent {
  objectiveAr: string;
  objectiveId: string;
  instruction: string;
  // 2 Arabic reading passages × 5 MCQ = 10 MCQs
  passages: [QiraahPassage, QiraahPassage];
  exerciseMode: 'word-order' | 'qa-matching';
  // LOW & MIDDLE: word-ordering tasks
  scrambleTasks?: QiraahScrambleTask[];
  // HIGH: unique 1-to-1 Q&A matching pairs from text
  qaMatchingPairs?: QiraahMatchingTask[];
}

export interface KitabahBlankSegment {
  beforeAr?: string;
  afterAr?: string;
  blankLabel?: string;
}

export interface KitabahTask {
  id: string;
  mode: 'picture-guided' | 'stimulus-compose' | 'picture-productive';
  instruction: string;
  imageUrl?: string;
  imageCaption?: string;
  // Clean structured blank template so RTL dots never collide with Arabic letters/harakat
  blankPrompt?: KitabahBlankSegment;
  helperVocabAr?: string[];
  structureHint?: string;
  exampleAr?: string;
  expectedAnswersAr?: string[];
  minSentencesHint?: string;
  rubricTopic: string;
}

export interface KitabahContent {
  objectiveAr: string;
  objectiveId: string;
  instruction: string;
  tasks: KitabahTask[]; // 2 writing tasks per tier
}

export interface MahfudzatContent {
  ar: string;
  id: string;
  moral: string;
}

export interface EvaluasiIstimaMcq {
  id: string;
  number: number; // 1..10
  audioPromptAr: string;
  question: string;
  options: [
    { id: 'a'; text: string },
    { id: 'b'; text: string },
    { id: 'c'; text: string }
  ];
  correctAnswer: 'a' | 'b' | 'c';
  explanation: string;
}

export interface EvaluasiContent {
  istimaQuestions: EvaluasiIstimaMcq[]; // Always 10 audio MCQs (A, B, C)
  qiraah: QiraahContent; // 2 passages × 5 MCQ (10 MCQs) + tier-specific word-order / QA matching
  kalamTasks: KalamSpeakingTask[]; // 2 speaking tasks
  kitabahTasks: KitabahTask[]; // 2 writing tasks
}

export interface TierDarsContent {
  objectivesPerMaharah: Record<MaharahKey, string>;
  materiTitle: string;
  materiSummary: string;
  grammar: GrammarPoint;
  vocab: VocabItem[];
  istima: IstimaContent;
  kalam: KalamContent;
  qiraah: QiraahContent;
  kitabah: KitabahContent;
  evaluasi: EvaluasiContent;
}

export interface DarsDefinition {
  darsNumber: number;
  titleAr: string;
  titleId: string;
  subtitle: string;
  imageUrl: string;
  mahfudzat: MahfudzatContent;
  tiers: Record<AbilityTier, TierDarsContent>;
}
