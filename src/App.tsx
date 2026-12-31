import {
  BookOpen,
  CheckCircle2,
  FileText,
  FolderOpen,
  Link2,
  Loader2,
  PenTool,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AnswerSheetPanel, AnswerSheetTab } from './components/AnswerSheetPanel';
import { MarketingHomePage } from './components/MarketingHomePage';
import { RichMathText } from './components/MathBlock';
import { PaperQuestionPicker } from './components/PaperQuestionPicker';
import {
  EngineeringBranch,
  ExamPaperSolution,
  IndexedQuestion,
  MarksValue,
  OutputMode,
  SolvedQuestion,
  UploadedAttachment,
} from './types/exam';
import { detectIOEMarks } from './utils/marksDetector';
import { playCompletionChime, unlockNotificationAudio } from './utils/notificationSound';
import { sortQuestionsInPaperOrder } from './utils/pdfExport';

const SOLVING_MESSAGES = [
  'Reading your question and checking IOE marks weightage...',
  'Listing given data in SI units and key equations...',
  'Working through derivations step by step with ⇒ arrows...',
  'Sketching neat, non-overlapping pencil diagrams...',
  'Double-checking calculations, signs, and final units...',
  'Writing neatly onto your black-pen answer sheet...',
];

type ActiveSection = 'home' | 'studio' | 'saved' | 'script_view' | 'guide';

function parseRoute(pathname: string): { section: ActiveSection; scriptId: string | null } {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/solver-studio') return { section: 'studio', scriptId: null };
  if (clean === '/saved-scripts') return { section: 'saved', scriptId: null };
  if (clean.startsWith('/saved-scripts/')) {
    const rawId = clean.slice('/saved-scripts/'.length).split('/')[0];
    try {
      const id = decodeURIComponent(rawId);
      return id ? { section: 'script_view', scriptId: id } : { section: 'saved', scriptId: null };
    } catch {
      return rawId ? { section: 'script_view', scriptId: rawId } : { section: 'saved', scriptId: null };
    }
  }
  if (clean === '/marking-guide') return { section: 'guide', scriptId: null };
  return { section: 'home', scriptId: null };
}

function sectionToPath(section: ActiveSection, scriptId?: string | null): string {
  switch (section) {
    case 'studio':
      return '/solver-studio';
    case 'saved':
      return '/saved-scripts';
    case 'script_view':
      return scriptId ? `/saved-scripts/${encodeURIComponent(scriptId)}` : '/saved-scripts';
    case 'guide':
      return '/marking-guide';
    case 'home':
    default:
      return '/';
  }
}

const STORAGE_KEY = 'examscript_saved_papers_v1';

function loadSavedPapersFromStorage(): ExamPaperSolution[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ExamPaperSolution[];
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && p.id !== 'demo-thevenin-01')
      : [];
  } catch {
    return [];
  }
}

const BRANCH_OPTIONS: EngineeringBranch[] = [
  'Auto-Detect',
  'Electrical Engineering',
  'Electronics & Communication',
  'Mechanical Engineering',
  'Civil Engineering',
  'Computer Engineering',
  'Chemical Engineering',
  'Automobile Engineering',
  'Control & Instrumentation',
  'Mechatronics',
];

const MARKS_OPTIONS: MarksValue[] = [2, 4, 5, 6, 8, 10, 12, 16];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function readJsonSafely<T = Record<string, unknown>>(response: Response): Promise<T> {
  const rawText = await response.text();
  if (!rawText.trim()) {
    throw new Error(`Server returned an empty response (HTTP ${response.status}).`);
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (response.status === 413) {
      throw new Error(
        'Uploaded file is too large for the server. Try a smaller file or a public Google Drive link.'
      );
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        `The server timed out or was temporarily unavailable (HTTP ${response.status}). Please try again.`
      );
    }
    throw new Error(
      `Unexpected non-JSON response from server (HTTP ${response.status}). Please try again.`
    );
  }
}

interface SolvePayloadResult {
  paperTitle?: string;
  detectedBranch?: EngineeringBranch;
  questions?: ExamPaperSolution['questions'];
  indexedQuestions?: IndexedQuestion[];
  error?: string;
}

async function requestSolveStream(
  body: Record<string, unknown>,
  signal: AbortSignal,
  onStatus?: (message: string) => void
): Promise<SolvePayloadResult> {
  const response = await fetch('/api/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  // Standard JSON error (e.g. HTTP 400 validation) or fallback non-SSE response
  if (!contentType.includes('text/event-stream')) {
    const payload = await readJsonSafely<SolvePayloadResult>(response);
    if (!response.ok) {
      throw new Error(payload.error || `Solver request failed (HTTP ${response.status}).`);
    }
    return payload;
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable. Please try again.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: SolvePayloadResult | null = null;

  const processBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      const trimmed = line.replace(/\r$/, '');
      if (!trimmed || trimmed.startsWith(':')) continue;
      if (trimmed.startsWith('event:')) {
        eventName = trimmed.slice(6).trim();
      } else if (trimmed.startsWith('data:')) {
        dataLines.push(trimmed.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'status' && typeof parsed.message === 'string' && onStatus) {
      onStatus(parsed.message);
    } else if (eventName === 'error') {
      throw new Error(
        typeof parsed.error === 'string'
          ? parsed.error
          : 'Unexpected error while solving the question.'
      );
    } else if (eventName === 'result') {
      finalResult = parsed as unknown as SolvePayloadResult;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx >= 0) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      processBlock(block);
      sepIdx = buffer.indexOf('\n\n');
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    processBlock(buffer);
  }

  if (!finalResult) {
    throw new Error('Connection closed before the solution finished. Please try again.');
  }

  return finalResult;
}

export default function App() {
  const [savedPapers, setSavedPapers] = useState<ExamPaperSolution[]>(() =>
    loadSavedPapersFromStorage()
  );
  const initialRoute = useMemo(
    () => parseRoute(typeof window !== 'undefined' ? window.location.pathname : '/'),
    []
  );
  const [activeSection, setActiveSection] = useState<ActiveSection>(initialRoute.section);
  const [questionText, setQuestionText] = useState<string>('');
  const [branch, setBranch] = useState<EngineeringBranch>('Auto-Detect');
  const [marks, setMarks] = useState<MarksValue>('auto');
  const [outputMode, setOutputMode] = useState<OutputMode>('mode_a');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [driveLinkInput, setDriveLinkInput] = useState<string>('');
  const [isFetchingDrive, setIsFetchingDrive] = useState<boolean>(false);

  const detectedMarks = useMemo(() => detectIOEMarks(questionText), [questionText]);

  const [solution, setSolution] = useState<ExamPaperSolution | null>(null);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0);
  const [studioTab, setStudioTab] = useState<AnswerSheetTab>('mode_a');
  const [openedSavedPaper, setOpenedSavedPaper] = useState<ExamPaperSolution | null>(() => {
    if (initialRoute.section === 'script_view' && initialRoute.scriptId) {
      return loadSavedPapersFromStorage().find((p) => p.id === initialRoute.scriptId) || null;
    }
    return null;
  });
  const [savedQuestionIdx, setSavedQuestionIdx] = useState<number>(0);
  const [savedTab, setSavedTab] = useState<AnswerSheetTab>('mode_a');
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [solvingElapsed, setSolvingElapsed] = useState<number>(0);
  const [solvingStageIdx, setSolvingStageIdx] = useState<number>(0);
  const [solvingStatusOverride, setSolvingStatusOverride] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [solvingIds, setSolvingIds] = useState<string[]>([]);
  const [isBatchSolving, setIsBatchSolving] = useState<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const autoSolveTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedPapers.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedPapers]);

  useEffect(() => {
    if (!isSolving) {
      setSolvingElapsed(0);
      setSolvingStageIdx(0);
      return;
    }

    const elapsedTimer = window.setInterval(() => {
      setSolvingElapsed((prev) => prev + 1);
    }, 1000);

    const stageTimer = window.setInterval(() => {
      setSolvingStageIdx((prev) => (prev + 1) % SOLVING_MESSAGES.length);
    }, 3500);

    return () => {
      window.clearInterval(elapsedTimer);
      window.clearInterval(stageTimer);
    };
  }, [isSolving]);

  const handleFilesAdded = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMessage(null);
    const added: UploadedAttachment[] = [];

    const docxMime =
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    for (const file of Array.from(files).slice(0, 6)) {
      const lowerName = file.name.toLowerCase();
      const isImage = file.type.startsWith('image/');
      const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
      const isDocx = file.type === docxMime || lowerName.endsWith('.docx');

      if (!isImage && !isPdf && !isDocx) {
        setErrorMessage(
          `Unsupported file "${file.name}". Please upload images (PNG/JPG/WebP), PDF, or Word (.docx) question papers.`
        );
        continue;
      }

      const normalizedMime = isDocx ? docxMime : isPdf ? 'application/pdf' : file.type;
      const data = await fileToBase64(file);
      const previewUrl = isImage ? `data:${file.type};base64,${data}` : undefined;
      added.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: normalizedMime,
        data,
        previewUrl,
      });
    }
    setAttachments((prev) => [...prev, ...added].slice(0, 6));
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFilesAdded(e.dataTransfer.files);
  };

  const handleAddDriveLink = async () => {
    const trimmed = driveLinkInput.trim();
    if (!trimmed) return;
    if (attachments.length >= 6) {
      setErrorMessage('You can attach up to 6 files per solve request.');
      return;
    }

    setIsFetchingDrive(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/fetch-drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const payload = await readJsonSafely<{
        id?: string;
        name?: string;
        mimeType?: string;
        data?: string;
        error?: string;
      }>(response);
      if (!response.ok) {
        throw new Error(payload.error || 'Could not fetch the Google Drive link.');
      }
      if (!payload.data || !payload.mimeType) {
        throw new Error('Google Drive file data was incomplete. Please try again.');
      }

      const driveMime = payload.mimeType;
      const driveData = payload.data;
      const isImage = driveMime.startsWith('image/');
      const previewUrl = isImage ? `data:${driveMime};base64,${driveData}` : undefined;
      setAttachments((prev) =>
        [
          ...prev,
          {
            id: `drive-${payload.id || Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: payload.name || 'drive-document',
            mimeType: driveMime,
            data: driveData,
            previewUrl,
          },
        ].slice(0, 6)
      );
      setDriveLinkInput('');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to fetch the Google Drive file.'
      );
    } finally {
      setIsFetchingDrive(false);
    }
  };

  const handleCancelSolve = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSolvingStatusOverride(null);
    setIsSolving(false);
    setErrorMessage(null);
  };

  const handleSolve = async () => {
    if (!questionText.trim() && attachments.length === 0) {
      setErrorMessage('Enter an engineering question or attach an image, PDF, or Word (.docx) examination paper.');
      return;
    }

    unlockNotificationAudio();

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setSolvingStatusOverride(null);
    setIsSolving(true);
    setErrorMessage(null);
    setActiveSection('studio');

    try {
      const payload = await requestSolveStream(
        {
          questionText,
          branch,
          marks,
          attachments: attachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            data: a.data,
          })),
        },
        controller.signal,
        (msg) => {
          if (!controller.signal.aborted) {
            setSolvingStatusOverride(msg);
          }
        }
      );

      const newSolution: ExamPaperSolution = {
        id: `exam-${Date.now()}`,
        createdAt: new Date().toISOString(),
        paperTitle: payload.paperTitle || 'Solved Engineering Examination',
        detectedBranch: payload.detectedBranch || branch,
        requestedMarks: marks,
        questions: Array.isArray(payload.questions) ? payload.questions : [],
        indexedQuestions: Array.isArray(payload.indexedQuestions)
          ? payload.indexedQuestions
          : undefined,
      };

      if (newSolution.questions.length === 0) {
        throw new Error('No questions could be extracted or solved from the input.');
      }

      if (controller.signal.aborted) return;

      setSolution(newSolution);
      setActiveQuestionIdx(0);
      setStudioTab(outputMode);
      setSavedPapers((prev) => [newSolution, ...prev.filter((p) => p.id !== newSolution.id)].slice(0, 15));
      playCompletionChime();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (controller.signal.aborted) {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to solve the question right now.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsSolving(false);
      }
    }
  };

  const navigateTo = (section: ActiveSection, scriptPaper?: ExamPaperSolution | null) => {
    if (section === 'script_view' && scriptPaper) {
      setOpenedSavedPaper(scriptPaper);
      setSavedQuestionIdx(0);
      setSavedTab('mode_a');
    }
    const targetPath = sectionToPath(
      section,
      scriptPaper?.id ?? (section === 'script_view' ? openedSavedPaper?.id : null)
    );
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ section }, '', targetPath);
    }
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    section: ActiveSection,
    scriptPaper?: ExamPaperSolution | null
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    navigateTo(section, scriptPaper);
  };

  const handleResetComposer = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSolvingStatusOverride(null);
    setIsSolving(false);
    setQuestionText('');
    setAttachments([]);
    setDriveLinkInput('');
    setErrorMessage(null);
    navigateTo('studio');
  };

  // Auto-fetch and auto-solve when opened via /solver-studio?solveurl=<google drive url>
  useEffect(() => {
    if (autoSolveTriggeredRef.current || typeof window === 'undefined') return;
    if (parseRoute(window.location.pathname).section !== 'studio') return;

    const params = new URLSearchParams(window.location.search);
    let solveUrl = '';
    for (const [key, value] of params.entries()) {
      if (key.toLowerCase() === 'solveurl' && value.trim()) {
        solveUrl = value.trim();
        break;
      }
    }

    if (!solveUrl) return;

    // Preserve unencoded Drive "open?id=..." query strings if split by '&'
    const siblingId = params.get('id');
    if (siblingId && /drive\.google\.com\/open/i.test(solveUrl) && !/[?&]id=/.test(solveUrl)) {
      solveUrl = `${solveUrl}${solveUrl.includes('?') ? '&' : '?'}id=${siblingId}`;
    }

    autoSolveTriggeredRef.current = true;
    // Strip ?solveurl=... from the address bar so a page refresh doesn't re-trigger solving
    window.history.replaceState({ section: 'studio' }, '', '/solver-studio');

    const runAutoSolve = async () => {
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setActiveSection('studio');
      setErrorMessage(null);
      setIsSolving(true);
      setSolvingStatusOverride('Fetching your question paper from Google Drive...');

      try {
        const driveRes = await fetch('/api/fetch-drive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ url: solveUrl }),
        });
        const drivePayload = await readJsonSafely<{
          id?: string;
          name?: string;
          mimeType?: string;
          data?: string;
          error?: string;
        }>(driveRes);
        if (!driveRes.ok) {
          throw new Error(drivePayload.error || 'Could not fetch the Google Drive link.');
        }
        if (!drivePayload.data || !drivePayload.mimeType) {
          throw new Error('Google Drive file data was incomplete. Please try again.');
        }

        if (controller.signal.aborted) return;

        const isImage =
          typeof drivePayload.mimeType === 'string' &&
          drivePayload.mimeType.startsWith('image/');
        const fetchedAttachment: UploadedAttachment = {
          id: `drive-${drivePayload.id || Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: drivePayload.name || 'drive-document',
          mimeType: drivePayload.mimeType,
          data: drivePayload.data,
          previewUrl: isImage ? `data:${drivePayload.mimeType};base64,${drivePayload.data}` : undefined,
        };

        setAttachments([fetchedAttachment]);
        setSolvingStatusOverride(null);

        const payload = await requestSolveStream(
          {
            questionText: '',
            branch: 'Auto-Detect',
            marks: 'auto',
            attachments: [
              {
                name: fetchedAttachment.name,
                mimeType: fetchedAttachment.mimeType,
                data: fetchedAttachment.data,
              },
            ],
          },
          controller.signal,
          (msg) => {
            if (!controller.signal.aborted) {
              setSolvingStatusOverride(msg);
            }
          }
        );

        const newSolution: ExamPaperSolution = {
          id: `exam-${Date.now()}`,
          createdAt: new Date().toISOString(),
          paperTitle: payload.paperTitle || 'Solved Engineering Examination',
          detectedBranch: payload.detectedBranch || 'Auto-Detect',
          requestedMarks: 'auto',
          questions: Array.isArray(payload.questions) ? payload.questions : [],
          indexedQuestions: Array.isArray(payload.indexedQuestions)
            ? payload.indexedQuestions
            : undefined,
        };

        if (newSolution.questions.length === 0) {
          throw new Error('No questions could be extracted or solved from the Google Drive file.');
        }

        if (controller.signal.aborted) return;

        setSolution(newSolution);
        setActiveQuestionIdx(0);
        setStudioTab('mode_a');
        setSavedPapers((prev) =>
          [newSolution, ...prev.filter((p) => p.id !== newSolution.id)].slice(0, 15)
        );
        playCompletionChime();
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (controller.signal.aborted) {
          return;
        }
        setDriveLinkInput(solveUrl);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to fetch or solve the Google Drive file.'
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setSolvingStatusOverride(null);
          setIsSolving(false);
        }
      }
    };

    void runAutoSolve();
  }, []);

  // Sync browser Back/Forward navigation with app sections & saved scripts
  useEffect(() => {
    const onPopState = () => {
      const route = parseRoute(window.location.pathname);
      if (route.section === 'script_view' && route.scriptId) {
        const matched = savedPapers.find((p) => p.id === route.scriptId) || null;
        setOpenedSavedPaper(matched);
        setSavedQuestionIdx(0);
        setSavedTab('mode_a');
      }
      setActiveSection(route.section);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [savedPapers]);

  // Keep page <title>, canonical URL, and og:url synchronized with the active route
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedPath = sectionToPath(
      activeSection,
      activeSection === 'script_view' ? openedSavedPaper?.id : null
    );
    const canonicalUrl = `${window.location.origin}${expectedPath}`;

    const pageTitle =
      activeSection === 'studio'
        ? 'Solver Studio | IOE SolveMate'
        : activeSection === 'saved'
          ? 'Saved Scripts | IOE SolveMate'
          : activeSection === 'script_view' && openedSavedPaper
            ? `${openedSavedPaper.paperTitle} | IOE SolveMate`
            : activeSection === 'guide'
              ? 'IOE Marking Guide | IOE SolveMate'
              : 'IOE SolveMate — Prepare smarter. Write like a topper.';
    document.title = pageTitle;

    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.setAttribute('content', canonicalUrl);
  }, [activeSection, openedSavedPaper]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 1 row, 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8 no-print">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="/"
          onClick={(e) => handleLinkClick(e, 'home')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          IOE SolveMate
        </a>

        {/* Zone 2: 4 concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, 'home')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors hover:text-slate-900 ${
              activeSection === 'home' ? 'text-blue-700 border-b-2 border-blue-700' : ''
            }`}
          >
            Home
          </a>
          <a
            href="/solver-studio"
            onClick={(e) => handleLinkClick(e, 'studio')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors hover:text-slate-900 ${
              activeSection === 'studio' ? 'text-blue-700 border-b-2 border-blue-700' : ''
            }`}
          >
            Solver Studio
          </a>
          <a
            href="/saved-scripts"
            onClick={(e) => handleLinkClick(e, 'saved')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors hover:text-slate-900 ${
              activeSection === 'saved' || activeSection === 'script_view'
                ? 'text-blue-700 border-b-2 border-blue-700'
                : ''
            }`}
          >
            Saved Scripts ({savedPapers.length})
          </a>
          <a
            href="/marking-guide"
            onClick={(e) => handleLinkClick(e, 'guide')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors hover:text-slate-900 ${
              activeSection === 'guide' ? 'text-blue-700 border-b-2 border-blue-700' : ''
            }`}
          >
            Marking Guide
          </a>
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <div className="shrink-0">
          {activeSection === 'studio' ? (
            <button
              type="button"
              onClick={handleResetComposer}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              New Question
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigateTo('studio')}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Open Solver
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      {activeSection === 'home' ? (
        <main className="flex-1 w-full">
          <MarketingHomePage
            onStartSolving={() => navigateTo('studio')}
            onOpenGuide={() => navigateTo('guide')}
          />
        </main>
      ) : (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeSection === 'studio' && isSolving ? (
          <div className="min-h-[68vh] flex items-center justify-center px-2">
            <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center shadow-xs space-y-6">
              <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
                <span
                  className="absolute inset-0 rounded-2xl bg-blue-100 animate-ping opacity-55"
                  aria-hidden="true"
                />
                <div className="relative w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center">
                  <PenTool className="w-7 h-7 text-blue-700 animate-pulse" />
                </div>
              </div>

              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-slate-900">
                  Preparing Your IOE Answer Sheet
                </h1>
                <p className="text-sm text-slate-600 min-h-[1.5rem] transition-opacity">
                  {solvingStatusOverride || SOLVING_MESSAGES[solvingStageIdx]}
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-blue-700 rounded-full transition-all duration-700 ${
                      [
                        'w-1/6',
                        'w-2/6',
                        'w-3/6',
                        'w-4/6',
                        'w-5/6',
                        'w-11/12',
                      ][solvingStageIdx] || 'w-1/6'
                    }`}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                    Sit tight — a soft chime will play when ready
                  </span>
                  <span className="font-mono tabular-nums">
                    {`${String(Math.floor(solvingElapsed / 60)).padStart(2, '0')}:${String(
                      solvingElapsed % 60
                    ).padStart(2, '0')}`}
                  </span>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleCancelSolve}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors"
                >
                  <X className="w-4 h-4" />
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : activeSection === 'studio' ? (
          <div className="flex flex-col lg:flex-row items-start gap-6">
            {/* Left Composer Column */}
            <aside className="w-full lg:w-[390px] xl:w-[410px] shrink-0 bg-white border border-slate-200 rounded-xl p-5 space-y-5 lg:sticky lg:top-22 no-print">
              <div className="space-y-1">
                <h1 className="text-lg font-semibold text-slate-900">
                  Examination Question Input
                </h1>
                <p className="text-xs text-slate-500">
                  Type a problem or upload textbook photos, circuit schematics, or scanned exam papers.
                </p>
              </div>

              {/* Question Textarea */}
              <div className="space-y-1.5">
                <label htmlFor="question-input" className="block text-xs font-medium text-slate-700">
                  Question(s) or Exam Paper Prompt
                </label>
                <textarea
                  id="question-input"
                  rows={6}
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder="Paste one or multiple university exam questions here..."
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-600 resize-y"
                />
              </div>

              {/* Multimodal Upload Dropzone */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">
                  Question Paper Photo / Circuit / Scan (Optional)
                </span>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`border border-dashed rounded-lg p-3.5 text-center transition-colors ${
                    isDragging
                      ? 'border-blue-600 bg-blue-50/50'
                      : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                  }`}
                >
                  <label className="cursor-pointer flex flex-col items-center gap-1.5">
                    <Upload className="w-5 h-5 text-slate-500" />
                    <span className="text-xs font-medium text-slate-700">
                      Upload photo, circuit image, PDF, or Word paper
                    </span>
                    <span className="text-[11px] text-slate-500">
                      PNG, JPG, WebP, PDF, or DOCX (up to 6 files)
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      multiple
                      onChange={(e: ChangeEvent<HTMLInputElement>) => handleFilesAdded(e.target.files)}
                      className="sr-only"
                    />
                  </label>
                </div>

                {/* Public Google Drive / Docs Link Input */}
                <div className="space-y-1.5 pt-1">
                  <label htmlFor="drive-link-input" className="block text-[11px] font-medium text-slate-600">
                    Or paste a public Google Drive / Docs link
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="drive-link-input"
                        type="text"
                        value={driveLinkInput}
                        onChange={(e) => setDriveLinkInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddDriveLink();
                          }
                        }}
                        placeholder="drive.google.com/file/d/.../view"
                        className="w-full text-xs border border-slate-200 rounded-lg pl-8 pr-2.5 py-2 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isFetchingDrive || !driveLinkInput.trim()}
                      onClick={() => void handleAddDriveLink()}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                    >
                      {isFetchingDrive ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Adding
                        </>
                      ) : (
                        'Add Link'
                      )}
                    </button>
                  </div>
                </div>

                {attachments.length > 0 && (
                  <ul className="space-y-1.5">
                    {attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {att.previewUrl ? (
                            <img
                              src={att.previewUrl}
                              alt={att.name}
                              className="w-7 h-7 object-cover rounded border border-slate-200 shrink-0"
                            />
                          ) : (
                            <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <span className="truncate text-slate-700">{att.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                          className="p-1 text-slate-400 hover:text-rose-600 transition-colors shrink-0"
                          aria-label={`Remove ${att.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Engineering Branch */}
              <div className="space-y-1.5">
                <label htmlFor="branch-select" className="block text-xs font-medium text-slate-700">
                  Engineering Discipline
                </label>
                <select
                  id="branch-select"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value as EngineeringBranch)}
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                >
                  {BRANCH_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              {/* IOE Nepal Marks Weightage Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">IOE Marks Weightage</span>
                  <span className="text-xs font-mono text-slate-500 tabular-nums truncate">
                    {marks === 'auto'
                      ? detectedMarks
                        ? `Auto · ${detectedMarks.total}M`
                        : 'Auto-Detect (TU/IOE)'
                      : `${marks} Marks (TU/IOE)`}
                  </span>
                </div>

                <div className="bg-slate-100 p-1 rounded-lg space-y-1">
                  <button
                    type="button"
                    onClick={() => setMarks('auto')}
                    className={`w-full py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      marks === 'auto'
                        ? 'bg-white text-blue-700 font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Auto-Detect from Question (e.g. [4], (4), [4+6])
                  </button>
                  <div className="grid grid-cols-4 gap-1">
                    {MARKS_OPTIONS.filter((m): m is Exclude<MarksValue, 'auto'> => m !== 'auto').map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMarks(m)}
                        className={`py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                          marks === m
                            ? 'bg-white text-blue-700 font-semibold shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {m}M
                      </button>
                    ))}
                  </div>
                </div>

                {marks === 'auto' && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {detectedMarks
                      ? `Detected: ${detectedMarks.summaryText}`
                      : 'Reads tags like (4), [4], [4+4], or 8 marks from text and uploaded images, PDFs, or DOCX files.'}
                  </p>
                )}
              </div>

              {/* Output Mode */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-700">Output Mode</span>
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setOutputMode('mode_a');
                      setStudioTab('mode_a');
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      outputMode === 'mode_a'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Handwritten
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOutputMode('mode_b');
                      setStudioTab('mode_b');
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      outputMode === 'mode_b'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Academic
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOutputMode('mode_c');
                      setStudioTab('mode_c');
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      outputMode === 'mode_c'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Both Modes
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 leading-relaxed">
                  {errorMessage}
                </div>
              )}

              <button
                type="button"
                disabled={isSolving}
                onClick={handleSolve}
                className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {isSolving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Solving & Drafting Answer Sheet...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Solve Exam Question
                  </>
                )}
              </button>
            </aside>

            {/* Right Answer Workspace */}
            <section className="flex-1 min-w-0 w-full">
              {!solution ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 sm:p-16 flex flex-col items-center justify-center text-center space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center">
                    <PenTool className="w-6 h-6 text-slate-700" />
                  </div>
                  <div className="space-y-1.5 max-w-md">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Ready to Write Your Handwritten Answer Sheet
                    </h2>
                    <p className="text-sm text-slate-500 leading-relaxed">
                      Type an engineering question or upload a textbook photo, circuit diagram, PDF, or Word (.docx) question paper on the left, then click Solve Exam Question.
                    </p>
                  </div>
                  <p className="text-xs font-mono text-slate-500">
                    Default: Handwritten Mode · Black pen on ruled TU/IOE answer sheet
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {solution.indexedQuestions && solution.indexedQuestions.length > 1 && (
                    <PaperQuestionPicker
                      indexedQuestions={solution.indexedQuestions}
                      solvedQuestions={solution.questions}
                      activeQuestionIdx={activeQuestionIdx}
                      solvingIds={solvingIds}
                      isBatchSolving={isBatchSolving}
                      onOpenSolved={setActiveQuestionIdx}
                      onSolveOne={async (targetQ) => {
                        unlockNotificationAudio();
                        if (solvingIds.includes(targetQ.id)) return;
                        setErrorMessage(null);
                        setSolvingIds((prev) => [...prev, targetQ.id]);
                        try {
                          const res = await fetch('/api/solve-question', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              question: targetQ,
                              branch: solution.detectedBranch || branch,
                              requestedMarks: solution.requestedMarks,
                              attachments: targetQ.needsVisualRef
                                ? attachments.map((a) => ({
                                    name: a.name,
                                    mimeType: a.mimeType,
                                    data: a.data,
                                  }))
                                : [],
                            }),
                          });
                          const data = await readJsonSafely<{
                            question?: SolvedQuestion;
                            error?: string;
                          }>(res);
                          if (!res.ok || !data.question) {
                            throw new Error(data.error || 'Could not solve this question.');
                          }
                          const solvedQ = data.question;
                          setSolution((prev) => {
                            if (!prev) return prev;
                            const existsIdx = prev.questions.findIndex(
                              (q) => q.sourceId && q.sourceId === solvedQ.sourceId
                            );
                            const merged =
                              existsIdx >= 0
                                ? prev.questions.map((q, i) => (i === existsIdx ? solvedQ : q))
                                : [...prev.questions, solvedQ];
                            const nextQs = sortQuestionsInPaperOrder(merged, prev.indexedQuestions);
                            const sortedIdx = nextQs.findIndex((q) =>
                              solvedQ.sourceId ? q.sourceId === solvedQ.sourceId : q === solvedQ
                            );
                            const updated: ExamPaperSolution = { ...prev, questions: nextQs };
                            setSavedPapers((sp) =>
                              [updated, ...sp.filter((p) => p.id !== updated.id)].slice(0, 15)
                            );
                            setActiveQuestionIdx(sortedIdx >= 0 ? sortedIdx : nextQs.length - 1);
                            return updated;
                          });
                          playCompletionChime();
                        } catch (err: unknown) {
                          setErrorMessage(
                            err instanceof Error ? err.message : 'Unable to solve this question.'
                          );
                        } finally {
                          setSolvingIds((prev) => prev.filter((id) => id !== targetQ.id));
                        }
                      }}
                      onSolvePaper={async (_paperLabel, targetQuestions) => {
                        unlockNotificationAudio();
                        if (isBatchSolving || targetQuestions.length === 0) return;
                        if (batchAbortRef.current) batchAbortRef.current.abort();
                        const controller = new AbortController();
                        batchAbortRef.current = controller;
                        setIsBatchSolving(true);
                        setErrorMessage(null);

                        try {
                          const BATCH_SIZE = 4;
                          for (let i = 0; i < targetQuestions.length; i += BATCH_SIZE) {
                            if (controller.signal.aborted) break;
                            const chunk = targetQuestions.slice(i, i + BATCH_SIZE);
                            setSolvingIds((prev) => [
                              ...prev,
                              ...chunk.map((c) => c.id).filter((id) => !prev.includes(id)),
                            ]);

                            await Promise.all(
                              chunk.map(async (q) => {
                                try {
                                  const res = await fetch('/api/solve-question', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    signal: controller.signal,
                                    body: JSON.stringify({
                                      question: q,
                                      branch: solution.detectedBranch || branch,
                                      requestedMarks: solution.requestedMarks,
                                      attachments: q.needsVisualRef
                                        ? attachments.map((a) => ({
                                            name: a.name,
                                            mimeType: a.mimeType,
                                            data: a.data,
                                          }))
                                        : [],
                                    }),
                                  });
                                  const data = await readJsonSafely<{
                                    question?: SolvedQuestion;
                                    error?: string;
                                  }>(res);
                                  if (!res.ok || !data.question || controller.signal.aborted) {
                                    return;
                                  }
                                  const solvedQ = data.question;
                                  setSolution((prev) => {
                                    if (!prev) return prev;
                                    const existsIdx = prev.questions.findIndex(
                                      (x) => x.sourceId && x.sourceId === solvedQ.sourceId
                                    );
                                    const merged =
                                      existsIdx >= 0
                                        ? prev.questions.map((x, idx) =>
                                            idx === existsIdx ? solvedQ : x
                                          )
                                        : [...prev.questions, solvedQ];
                                    const nextQs = sortQuestionsInPaperOrder(
                                      merged,
                                      prev.indexedQuestions
                                    );
                                    const updated: ExamPaperSolution = {
                                      ...prev,
                                      questions: nextQs,
                                    };
                                    setSavedPapers((sp) =>
                                      [updated, ...sp.filter((p) => p.id !== updated.id)].slice(
                                        0,
                                        15
                                      )
                                    );
                                    return updated;
                                  });
                                } finally {
                                  setSolvingIds((prev) => prev.filter((id) => id !== q.id));
                                }
                              })
                            );
                          }
                          if (!controller.signal.aborted) {
                            playCompletionChime();
                          }
                        } finally {
                          if (batchAbortRef.current === controller) {
                            batchAbortRef.current = null;
                            setIsBatchSolving(false);
                            setSolvingIds([]);
                          }
                        }
                      }}
                      onCancelBatch={() => {
                        if (batchAbortRef.current) {
                          batchAbortRef.current.abort();
                          batchAbortRef.current = null;
                        }
                        setIsBatchSolving(false);
                        setSolvingIds([]);
                      }}
                    />
                  )}
                  <AnswerSheetPanel
                    paper={solution}
                    activeQuestionIdx={activeQuestionIdx}
                    onSelectQuestionIdx={setActiveQuestionIdx}
                    activeTab={studioTab}
                    onSelectTab={(tab) => {
                      setStudioTab(tab);
                      if (tab !== 'diagrams') {
                        setOutputMode(tab);
                      }
                    }}
                  />
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* Saved Scripts Section */}
        {activeSection === 'saved' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h1 className="text-2xl font-semibold text-slate-900">Saved Answer Scripts</h1>
                <p className="text-sm text-slate-500 mt-1">
                  Open any saved examination paper on its own dedicated answer-sheet page.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('studio')}
                className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                Back to Solver Studio
              </button>
            </div>

            {savedPapers.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-800">No saved scripts yet</p>
                <p className="text-xs text-slate-500">
                  Solved examination papers will be saved here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedPapers.map((paper) => (
                  <div
                    key={paper.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="text-xs text-slate-500">
                        {paper.detectedBranch} ·{' '}
                        {paper.requestedMarks === 'auto'
                          ? `${paper.questions.reduce((acc, q) => acc + (q.marks || 0), 0)} Marks (Auto)`
                          : `${paper.requestedMarks} Marks`}{' '}
                        · {paper.questions.length} Q
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 line-clamp-2">
                        <RichMathText text={paper.paperTitle} />
                      </h3>
                      <p className="text-xs text-slate-400 font-mono">
                        {new Date(paper.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <a
                        href={sectionToPath('script_view', paper.id)}
                        onClick={(e) => handleLinkClick(e, 'script_view', paper)}
                        className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                      >
                        Open Answer Sheet
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedPapers((prev) => prev.filter((p) => p.id !== paper.id));
                          if (openedSavedPaper?.id === paper.id) {
                            setOpenedSavedPaper(null);
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                        aria-label={`Delete ${paper.paperTitle}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dedicated Saved Script Answer Viewer Page (separate from Solver Studio) */}
        {activeSection === 'script_view' && (
          <div className="max-w-[1160px] mx-auto">
            {openedSavedPaper ? (
              <AnswerSheetPanel
                paper={openedSavedPaper}
                activeQuestionIdx={savedQuestionIdx}
                onSelectQuestionIdx={setSavedQuestionIdx}
                activeTab={savedTab}
                onSelectTab={setSavedTab}
                onBack={() => navigateTo('saved')}
                backLabel="Back to Saved Scripts"
              />
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-800">No saved script selected</p>
                <button
                  type="button"
                  onClick={() => navigateTo('saved')}
                  className="text-sm font-semibold text-blue-700 hover:underline"
                >
                  Return to Saved Scripts
                </button>
              </div>
            )}
          </div>
        )}

        {/* IOE Nepal Marking Guide Section */}
        {activeSection === 'guide' && (
          <div className="max-w-4xl space-y-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h1 className="text-2xl font-semibold text-slate-900">
                  IOE Nepal (TU) Examination Writing & Marking Guide
                </h1>
                <p className="text-sm text-slate-500 mt-1">
                  How to earn full marks on Institute of Engineering B.E. scripts, black-pen presentation standards, and marks weightage depth.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('studio')}
                className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                Back to Solver Studio
              </button>
            </div>

            {/* How to Get Full Marks Guide */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-slate-900">
                  How to Get Full Marks in IOE Examinations
                </h2>
                <p className="text-sm text-slate-500">
                  TU/IOE examiners award step marks quickly when an answer sheet is structured, accurate, and effortless to scan.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    title: '1. Neat Question Number & Minimal Given Data',
                    detail:
                      'Write the exact question number and sub-part clearly in the left margin, underline it with a ruler, and list known values converted into SI units under a brief "Given:" line.',
                  },
                  {
                    title: '2. Start Directly With Relevant Theory',
                    detail:
                      'Skip filler headings like "To Find" or "Relevant Theory:". Open immediately with the governing principle, law, or definition and clearly state any standard assumption (e.g., g = 9.81 m/s², ideal op-amp, negligible losses).',
                  },
                  {
                    title: '3. Box Key Governing Formulae',
                    detail:
                      'Write each standard formula separately before substituting numbers, and enclose key equations in a neat single black-pen box so the examiner can award formula marks immediately.',
                  },
                  {
                    title: '4. Draw Clean Pencil Diagrams for Every Key Step',
                    detail:
                      'Use a sharp pencil and ruler for circuits, FBDs, SFD/BMD, P-V/T-S cycles, and block diagrams. Label all axes, units, polarities, force/current directions, and intermediate circuit reductions (Fig. 1.1, Fig. 1.2).',
                  },
                  {
                    title: '5. Show Every Substitution with Real ⇒ Transitions',
                    detail:
                      'Never skip algebraic or arithmetic steps. Align equations line by line with clean ⇒ arrows, keep 3–4 decimal places during intermediate steps, and carry SI units consistently.',
                  },
                  {
                    title: '6. Verify, Box the Final Answer & Conclude',
                    detail:
                      'Run a fast sanity check (KVL/KCL, nodal check, ΣFy = 0, or dimensional consistency). Double-underline or box the final value with its exact SI unit and add a concise one-line conclusion.',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1.5"
                  >
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed pl-6">{item.detail}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div className="p-4 rounded-lg bg-blue-50/60 border border-blue-200/70 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    New Syllabus · Time Management (3 Hrs · 60 Marks)
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-5">
                    <li>Use the first 5 minutes to read the entire paper and mark the questions you know best.</li>
                    <li>Budget roughly 2.5–2.7 min per mark (~5 min for 2M, ~11 min for 4M, ~16 min for 6M, ~22 min for 8M, ~27 min for 10M, ~32 min for 12M).</li>
                    <li>Extra time per mark means examiners expect sharper theory, cleaner step-by-step derivations, and fully labelled diagrams.</li>
                    <li>Write neat intermediate checks (KVL/nodal/equilibrium) to lock in full conceptual and numerical marks.</li>
                    <li>Reserve the final 15 minutes to review SI units, signs, diagram labels, and boxed final answers.</li>
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Old Syllabus · Time Management (3 Hrs · 80 Marks)
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-5">
                    <li>Use the first 5 minutes to scan all questions and plan your attempting order.</li>
                    <li>Budget roughly 1.8–2.0 min per mark (~7 min for 4M, ~15 min for 8M, ~20 min for 10M, ~30 min for 16M).</li>
                    <li>Keep explanations concise and formula-driven so you do not run out of time on late long questions.</li>
                    <li>Move on if a calculation stalls after 2–3 minutes; leave clean space and return during review.</li>
                    <li>Reserve the last 10–15 minutes to verify units, signs, diagram labels, and final answer boxes.</li>
                  </ul>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Copy Discipline & Presentation
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-5">
                    <li>Write cleanly with a single dark black pen; keep generous line spacing and clear margins.</li>
                    <li>Draw diagrams with a sharp pencil and ruler, leaving breathing room around every label.</li>
                    <li>Keep all sub-parts (a, b, c) of the same question together whenever possible.</li>
                    <li>On theory questions, favor crisp technical bullets, comparisons, and neat sketches over walls of text.</li>
                    <li>Strike through errors neatly with a single straight horizontal line instead of scribbling.</li>
                  </ul>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Common Mistakes That Lose Marks
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-5">
                    <li>Omitting SI units on intermediate or final numerical values.</li>
                    <li>Drawing unlabelled, freehand-sloppy, or overlapping diagrams.</li>
                    <li>Rounding intermediate results too early (keep 3–4 decimals until the end).</li>
                    <li>Skipping sign conventions or failing to state assumed constants.</li>
                    <li>Leaving the final result buried in prose without a box or underline.</li>
                  </ul>
                </div>
              </div>
            </section>

            {/* Marks Weightage Guide */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">
                Marks Weightage Expectations
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    marks: '2 Marks',
                    scope: 'Crisp IOE definition, 2–3 core technical points, and governing formula with SI units.',
                  },
                  {
                    marks: '4 Marks',
                    scope: 'Standard IOE short sub-question: clear theory or concise derivation, neat mini-diagram, and direct substitution.',
                  },
                  {
                    marks: '5 Marks',
                    scope: 'Given data (if any), direct relevant theory, formula, neatly labelled pencil diagram, step-by-step calculation, and boxed result.',
                  },
                  {
                    marks: '6 Marks',
                    scope: 'Medium IOE sub-question: governing principle, derivation or full numerical steps, diagram, and concluding sentence.',
                  },
                  {
                    marks: '8 Marks',
                    scope: 'Classic IOE half/full question: detailed derivation or working principle, proportional figure, intermediate steps, verification, and conclusion.',
                  },
                  {
                    marks: '10 Marks',
                    scope: 'Comprehensive IOE long answer: complete theory, full derivation, diagrams, comparison/truth table, SI unit rigor, and boxed answer.',
                  },
                  {
                    marks: '12 Marks',
                    scope: 'Extended multi-part IOE problem with explicit assumptions, coordinated figures, full derivations, tabulated values, and verification.',
                  },
                  {
                    marks: '16 Marks',
                    scope: 'Full IOE flagship question (e.g., FBD + SFD + BMD or complete circuit/machine design) with exhaustive working and maximum TU distinction depth.',
                  },
                ].map((tier) => (
                  <div key={tier.marks} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <BookOpen className="w-4 h-4 text-blue-700 shrink-0" />
                      <span className="font-mono">{tier.marks}</span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">{tier.scope}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
        </main>
      )}

      {/* Global Branding Footer */}
      <footer className="border-t border-slate-200 bg-white no-print">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="space-y-1">
            <p className="font-display text-base font-bold text-slate-900">IOE SolveMate</p>
            <p className="text-xs text-slate-500">
              Prepare smarter. Write like a topper. · Tribhuvan University, Nepal
            </p>
          </div>

          <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-600">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, 'home')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Home
            </a>
            <a
              href="/solver-studio"
              onClick={(e) => handleLinkClick(e, 'studio')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Solver Studio
            </a>
            <a
              href="/saved-scripts"
              onClick={(e) => handleLinkClick(e, 'saved')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Saved Scripts
            </a>
            <a
              href="/marking-guide"
              onClick={(e) => handleLinkClick(e, 'guide')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Marking Guide
            </a>
          </nav>

          <p className="text-xs font-medium text-slate-700">
            Developed By Nischal KEC, IOE Student live Since 2026.
          </p>
        </div>
      </footer>
    </div>
  );
}
