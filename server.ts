import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import mammoth from 'mammoth';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function htmlToReadableText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
      .replace(/<\/(td|th)>/gi, ' | ')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '\n$1\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractDocxContent(base64Data: string, fileName: string) {
  const buffer = Buffer.from(base64Data, 'base64');
  const embeddedImages: Array<{ mime_type: string; data: string }> = [];

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const mime = (image.contentType || '').toLowerCase();
        const isSupportedRaster =
          mime === 'image/png' ||
          mime === 'image/jpeg' ||
          mime === 'image/jpg' ||
          mime === 'image/webp' ||
          mime === 'image/gif';

        if (!isSupportedRaster || embeddedImages.length >= 6) {
          return { src: '', alt: '' };
        }

        const data = await image.read('base64');
        const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
        const figIndex = embeddedImages.length + 1;
        embeddedImages.push({ mime_type: normalizedMime, data });
        return {
          src: '',
          alt: `[Embedded Figure ${figIndex} from ${fileName}]`,
        };
      }),
    }
  );

  const text = htmlToReadableText(result.value || '');
  return { text, embeddedImages };
}

const MAX_DRIVE_BYTES = 20 * 1024 * 1024; // 20 MB

type ParsedDriveLink =
  | { kind: 'drive_file'; id: string }
  | { kind: 'google_doc'; id: string };

function parseGoogleDriveLink(rawInput: string): ParsedDriveLink | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withProto);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  const validId = (candidate: string | null | undefined): string | null => {
    if (!candidate) return null;
    const clean = candidate.trim();
    return /^[a-zA-Z0-9_-]{10,120}$/.test(clean) ? clean : null;
  };

  if (host === 'docs.google.com') {
    const docMatch = url.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
    const id = validId(docMatch?.[1]);
    return id ? { kind: 'google_doc', id } : null;
  }

  if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
    const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const fromPath = validId(fileMatch?.[1]);
    if (fromPath) return { kind: 'drive_file', id: fromPath };

    const fromQuery = validId(url.searchParams.get('id'));
    if (fromQuery) return { kind: 'drive_file', id: fromQuery };
  }

  return null;
}

function extractDriveLinksFromText(text: string): string[] {
  if (!text) return [];
  const regex =
    /(?:https?:\/\/)?(?:drive\.google\.com\/(?:file\/d\/[a-zA-Z0-9_-]+(?:\/[^\s)]*)?|open\?id=[a-zA-Z0-9_-]+|uc\?[^\s)]*id=[a-zA-Z0-9_-]+[^\s)]*)|docs\.google\.com\/document\/d\/[a-zA-Z0-9_-]+(?:\/[^\s)]*)?)/gi;
  return Array.from(new Set(text.match(regex) || []));
}

function parseFilenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^"|"$/g, '');
    }
  }
  const asciiMatch = disposition.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const raw = asciiMatch?.[1] || asciiMatch?.[2];
  return raw ? raw.trim().replace(/^"|"$/g, '') : null;
}

function detectDownloadedFileType(
  buffer: Buffer,
  contentType: string,
  fileName: string,
  kind: ParsedDriveLink['kind']
): { mimeType: string; name: string } | null {
  const lowerCt = (contentType || '').toLowerCase();
  const lowerName = fileName.toLowerCase();

  // Magic byte checks (most reliable when Drive returns application/octet-stream)
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return {
      mimeType: 'application/pdf',
      name: lowerName.endsWith('.pdf') ? fileName : `${fileName}.pdf`,
    };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return {
      mimeType: 'image/png',
      name: /\.(png)$/i.test(fileName) ? fileName : `${fileName}.png`,
    };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return {
      mimeType: 'image/jpeg',
      name: /\.(jpe?g)$/i.test(fileName) ? fileName : `${fileName}.jpg`,
    };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {
      mimeType: 'image/webp',
      name: lowerName.endsWith('.webp') ? fileName : `${fileName}.webp`,
    };
  }
  if (buffer.length >= 6 && buffer.subarray(0, 3).toString('ascii') === 'GIF') {
    return {
      mimeType: 'image/gif',
      name: lowerName.endsWith('.gif') ? fileName : `${fileName}.gif`,
    };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (kind === 'google_doc' || lowerName.endsWith('.docx') || lowerCt.includes('wordprocessingml'))
  ) {
    return {
      mimeType: DOCX_MIME_TYPE,
      name: lowerName.endsWith('.docx') ? fileName : `${fileName}.docx`,
    };
  }

  // Fallback to Content-Type header
  if (lowerCt.includes('application/pdf')) {
    return {
      mimeType: 'application/pdf',
      name: lowerName.endsWith('.pdf') ? fileName : `${fileName}.pdf`,
    };
  }
  if (lowerCt.startsWith('image/')) {
    const clean = lowerCt.split(';')[0].trim();
    return { mimeType: clean, name: fileName };
  }
  if (lowerCt.includes('wordprocessingml')) {
    return {
      mimeType: DOCX_MIME_TYPE,
      name: lowerName.endsWith('.docx') ? fileName : `${fileName}.docx`,
    };
  }

  return null;
}

async function fetchDriveResponse(downloadUrl: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    return await fetch(downloadUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; IOE-SolveMate/1.0)',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublicGoogleDriveFile(rawUrl: string): Promise<{
  id: string;
  name: string;
  mimeType: string;
  data: string;
}> {
  const parsed = parseGoogleDriveLink(rawUrl);
  if (!parsed) {
    throw new Error(
      'Invalid Google Drive link. Paste a file link like drive.google.com/file/d/.../view or a Google Docs link.'
    );
  }

  const initialUrl =
    parsed.kind === 'google_doc'
      ? `https://docs.google.com/document/d/${parsed.id}/export?format=docx`
      : `https://drive.google.com/uc?export=download&id=${parsed.id}`;

  let response = await fetchDriveResponse(initialUrl);
  let contentType = (response.headers.get('content-type') || '').toLowerCase();

  // Handle Google Drive large-file confirmation interstitial
  if (parsed.kind === 'drive_file' && contentType.includes('text/html')) {
    const htmlPreview = await response.text();
    const isPermissionOrSignIn =
      htmlPreview.includes('accounts.google.com') ||
      htmlPreview.toLowerCase().includes('request access') ||
      htmlPreview.toLowerCase().includes('you need access');

    if (isPermissionOrSignIn) {
      throw new Error(
        'This Google Drive file is private. Change sharing to "Anyone with the link can view" and try again.'
      );
    }

    const confirmUrl = `https://drive.usercontent.google.com/download?id=${parsed.id}&export=download&confirm=t`;
    response = await fetchDriveResponse(confirmUrl);
    contentType = (response.headers.get('content-type') || '').toLowerCase();
  }

  if (!response.ok) {
    throw new Error(
      response.status === 403 || response.status === 401
        ? 'This Google Drive file is private. Set sharing to "Anyone with the link can view" and try again.'
        : `Could not download the Google Drive file (HTTP ${response.status}).`
    );
  }

  if (contentType.includes('text/html')) {
    throw new Error(
      'Google Drive returned a web page instead of a file. Make sure the link points to a single file shared as "Anyone with the link can view".'
    );
  }

  const declaredLen = Number(response.headers.get('content-length') || '0');
  if (declaredLen > MAX_DRIVE_BYTES) {
    throw new Error('The Google Drive file exceeds the 20 MB limit.');
  }

  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength > MAX_DRIVE_BYTES) {
    throw new Error('The Google Drive file exceeds the 20 MB limit.');
  }
  const buffer = Buffer.from(arrayBuf);

  const dispositionName = parseFilenameFromDisposition(response.headers.get('content-disposition'));
  const fallbackName =
    parsed.kind === 'google_doc' ? `google-doc-${parsed.id.slice(0, 6)}.docx` : `drive-file-${parsed.id.slice(0, 6)}`;
  const detected = detectDownloadedFileType(
    buffer,
    contentType,
    dispositionName || fallbackName,
    parsed.kind
  );

  if (!detected) {
    throw new Error(
      'Unsupported Google Drive file type. Only PDF, Word (.docx), and image (PNG/JPG/WebP/GIF) files are supported.'
    );
  }

  return {
    id: parsed.id,
    name: detected.name,
    mimeType: detected.mimeType,
    data: buffer.toString('base64'),
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const DIAGRAM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'e.g. Fig. 1.1: Open-Circuit Network to Find V_th' },
    diagramType: {
      type: 'string',
      description:
        'One of: circuit, electronic, logic, control, flowchart, fbd, sfd_bmd, thermodynamic, hydraulic, structural, mechanism, graph, network, signal',
    },
    caption: { type: 'string' },
    elements: {
      type: 'array',
      description:
        'Geometric engineering primitives inside x:[60..540], y:[45..290]. Keep elements well-spaced with zero overlapping labels.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            description:
              'Primitive type: line | resistor | capacitor | inductor | voltage_source | current_source | ground | node | diode | opamp | transistor | gate | block | force_arrow | support | udl | curve | dimension | hatch_rect | text',
          },
          x: { type: 'number' },
          y: { type: 'number' },
          x1: { type: 'number' },
          y1: { type: 'number' },
          x2: { type: 'number' },
          y2: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          r: { type: 'number' },
          offset: { type: 'number' },
          height: { type: 'number' },
          label: { type: 'string' },
          value: { type: 'string' },
          text: { type: 'string' },
          style: { type: 'string', description: 'solid | dashed | axis | beam' },
          kind: { type: 'string', description: 'dc | ac | pin | roller | fixed_left | fixed_right | npn | pnp' },
          gateType: { type: 'string', description: 'AND | OR | NOT | NAND | NOR | XOR' },
          shape: { type: 'string', description: 'rect | rounded | diamond | sum | circle' },
          color: { type: 'string', description: 'default | force | reaction | moment | current | accent' },
          arrowStart: { type: 'boolean' },
          arrowEnd: { type: 'boolean' },
          arrowMid: { type: 'boolean' },
          filled: { type: 'boolean' },
          smooth: { type: 'boolean' },
          closed: { type: 'boolean' },
          fill: { type: 'boolean' },
          dashed: { type: 'boolean' },
          bold: { type: 'boolean' },
          align: { type: 'string', description: 'left | center | right' },
          points: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
              },
              required: ['x', 'y'],
            },
          },
        },
        required: ['type'],
      },
    },
  },
  required: ['title', 'diagramType', 'caption', 'elements'],
};

const EXAM_SOLUTION_SCHEMA = {
  type: 'object',
  properties: {
    paperTitle: {
      type: 'string',
      description: 'Concise academic title for the solved question or examination paper.',
    },
    detectedBranch: {
      type: 'string',
      description: 'Primary engineering discipline detected or selected.',
    },
    questions: {
      type: 'array',
      description: 'Ordered list of solved questions from the input or exam paper.',
      items: {
        type: 'object',
        properties: {
          questionNumber: {
            type: 'string',
            description: 'Question label such as "Q.1", "Q.2 (a)", or "Problem 1".',
          },
          questionStatement: {
            type: 'string',
            description: 'Clean transcription or restatement of the engineering question.',
          },
          branch: {
            type: 'string',
            description: 'Engineering subject/branch (e.g., Electrical Engineering - Circuit Theory).',
          },
          marks: {
            type: 'number',
            description: 'IOE Nepal marks weightage for this question (2, 4, 5, 6, 8, 10, 12, or 16).',
          },
          questionType: {
            type: 'string',
            description: 'One of: numerical, theory, derivation, circuit_design, hybrid.',
          },
          givenData: {
            type: 'array',
            description: 'Known quantities converted to SI units where helpful.',
            items: {
              type: 'object',
              properties: {
                symbol: { type: 'string' },
                value: { type: 'string' },
                unit: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['symbol', 'value', 'unit', 'description'],
            },
          },
          toFind: {
            type: 'array',
            items: { type: 'string' },
            description: 'Explicit items to determine, derive, or explain.',
          },
          relevantTheory: {
            type: 'string',
            description: 'Concise, technically accurate university-exam explanation of governing theory.',
          },
          requiredFormulas: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                latex: { type: 'string', description: 'Valid LaTeX math expression without $ delimiters.' },
                handwrittenText: {
                  type: 'string',
                  description:
                    'Readable single-line or compact handwritten formula using Unicode math symbols (e.g., V_th = V_oc, η = 1 - 1/r^(γ-1), ΣF_y = 0).',
                },
                variablesNote: { type: 'string' },
              },
              required: ['name', 'latex', 'handwrittenText', 'variablesNote'],
            },
          },
          diagrams: {
            type: 'array',
            description:
              'Overview engineering diagram(s) on a 600x340 coordinate canvas. Include whenever a diagram improves clarity or is required by the question.',
            items: DIAGRAM_SCHEMA,
          },
          solutionSteps: {
            type: 'array',
            description: 'Detailed step-by-step derivation, substitutions, intermediate calculations, and engineering reasoning.',
            items: {
              type: 'object',
              properties: {
                stepTitle: { type: 'string' },
                explanation: { type: 'string' },
                latexEquation: { type: 'string', description: 'Valid LaTeX equation without $ delimiters.' },
                handwrittenEquation: {
                  type: 'string',
                  description: 'Clean Unicode equation for handwritten answer sheet (e.g. I = 24 / (4 + 8) = 2.0 A).',
                },
                keyTermToUnderline: { type: 'string', description: 'Short technical phrase to underline in handwritten mode.' },
                intermediateResult: { type: 'string' },
                diagram: {
                  ...DIAGRAM_SCHEMA,
                  description:
                    'Optional step-specific figure (600x340 canvas). Include whenever this step modifies/reduces a circuit, draws an FBD/SFD/BMD, plots a cycle/curve, shows a state/traversal step, or helps an IOE examiner award step marks.',
                },
              },
              required: ['stepTitle', 'explanation'],
            },
          },
          tables: {
            type: 'array',
            description: 'Optional comparison tables, truth tables, or tabulated values.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                headers: { type: 'array', items: { type: 'string' } },
                rows: {
                  type: 'array',
                  items: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
              },
              required: ['title', 'headers', 'rows'],
            },
          },
          finalAnswer: {
            type: 'object',
            properties: {
              summaryText: { type: 'string' },
              latexResult: { type: 'string', description: 'LaTeX representation of final answer with SI units.' },
              handwrittenResult: { type: 'string', description: 'Concise boxed final answer line with SI units.' },
              verificationNote: { type: 'string' },
            },
            required: ['summaryText', 'handwrittenResult'],
          },
          conclusion: {
            type: 'string',
            description: 'Concise concluding statement suitable for a university exam copy.',
          },
          examinerMarkingScheme: {
            type: 'array',
            items: { type: 'string' },
            description: 'Breakdown of how university examiners award marks for each section of this answer.',
          },
        },
        required: [
          'questionNumber',
          'questionStatement',
          'branch',
          'marks',
          'questionType',
          'givenData',
          'toFind',
          'relevantTheory',
          'requiredFormulas',
          'diagrams',
          'solutionSteps',
          'tables',
          'finalAnswer',
          'conclusion',
          'examinerMarkingScheme',
        ],
      },
    },
  },
  required: ['paperTitle', 'detectedBranch', 'questions'],
};

const INDEX_SCHEMA = {
  type: 'object',
  properties: {
    paperTitle: {
      type: 'string',
      description: 'Concise overall title, e.g. "Wireless Communication (EX 715) — Past IOE Papers".',
    },
    detectedBranch: {
      type: 'string',
      description: 'Primary engineering discipline detected.',
    },
    questions: {
      type: 'array',
      description: 'Every distinct top-level or sub-part question found, in reading order.',
      items: {
        type: 'object',
        properties: {
          paperLabel: {
            type: 'string',
            description: 'Exam paper header/year if multiple papers exist (e.g. "2082 Bhadra · Regular", "2082 Baishakh · Back"), or "Question Paper".',
          },
          questionNumber: {
            type: 'string',
            description: 'Exact question number label, e.g. "Q.1", "Q.2 (a)", "Q.3 (b)".',
          },
          questionStatement: {
            type: 'string',
            description: 'Verbatim complete question text including ALL numbers, units, sub-parts, options, and compact table values needed to solve it without seeing the image.',
          },
          marks: {
            type: 'number',
            description: 'Total summed marks weightage for this question (e.g. [4+6] => 10, [3+4] => 7, [2x4] => 8). Default to 8 if analytical/numerical or 4 if short theory when no mark tag appears.',
          },
          questionType: {
            type: 'string',
            description: 'One of: numerical, theory, derivation, circuit_design, hybrid.',
          },
          needsVisualRef: {
            type: 'boolean',
            description: 'True ONLY if the question references a printed circuit diagram, schematic, beam/FBD drawing, graph, or figure that cannot be completely described in questionStatement.',
          },
        },
        required: [
          'paperLabel',
          'questionNumber',
          'questionStatement',
          'marks',
          'questionType',
          'needsVisualRef',
        ],
      },
    },
  },
  required: ['paperTitle', 'detectedBranch', 'questions'],
};

const SINGLE_QUESTION_SCHEMA = EXAM_SOLUTION_SCHEMA.properties.questions.items;

const INDEX_MODEL = 'gemini-3.5-flash-lite';
const FAST_SOLVE_MODEL = 'gemini-3.5-flash-lite';
const HEAVY_SOLVE_MODEL = 'gemini-3.5-flash-lite';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function parseJsonLoose(rawOutput: string): unknown {
  const trimmed = rawOutput.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/```json\s*([\s\S]*?)\s*```/) || trimmed.match(/(\{[\s\S]*\})/);
    if (match) {
      return JSON.parse(match[1]);
    }
    throw new Error('Could not parse structured JSON from model output.');
  }
}

function isLikelyMultiQuestionText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 550) return true;
  const qMatches = trimmed.match(/(?:^|\n)\s*(?:Q\.?\s*\d+|\d+\s*[.)])/gim);
  return Boolean(qMatches && qMatches.length >= 3);
}

interface ServerIndexedQuestion {
  id: string;
  paperLabel: string;
  questionNumber: string;
  questionStatement: string;
  marks: number;
  questionType: 'numerical' | 'theory' | 'derivation' | 'circuit_design' | 'hybrid';
  needsVisualRef?: boolean;
}

type ContentBlock =
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'text'; text: string };

async function callSingleQuestionSolver(params: {
  question: ServerIndexedQuestion;
  branch: string;
  requestedMarks: number | 'auto';
  visualBlocks?: ContentBlock[];
}): Promise<Record<string, unknown>> {
  const { question, branch, requestedMarks, visualBlocks = [] } = params;
  const targetMarks =
    requestedMarks === 'auto' ? Math.max(1, Number(question.marks) || 4) : requestedMarks;

  const isSimpleTwoMark =
    targetMarks <= 2 &&
    question.questionType === 'theory' &&
    !question.needsVisualRef;

  const primaryLevel: 'low' | 'medium' = isSimpleTwoMark ? 'low' : 'medium';

  const expectedStepsGuide =
    targetMarks >= 8
      ? '5 to 8 thorough solutionSteps (full derivation/working, every sub-part in its own step, equations with ⇒, verification, comparison table if helpful, and overview + step diagrams)'
      : targetMarks >= 5
        ? '4 to 6 thorough solutionSteps (every requested sub-part, definition, formula, derivation/calculation step, and diagram addressed completely in its own dedicated step)'
        : '3 to 4 complete solutionSteps (clear principle, governing formula(s), complete working/explanation of every clause, and mini diagram if helpful)';

  const promptText = [
    `Examination Standard: Institute of Engineering (IOE), Tribhuvan University, Nepal`,
    `Paper: ${question.paperLabel || 'Question Paper'}`,
    `Question Number: ${question.questionNumber}`,
    `Marks Weightage: ${targetMarks} Marks (write a COMPLETE, full-marks IOE B.E. examination answer calibrated to ${targetMarks} marks; make examinerMarkingScheme sum exactly to ${targetMarks}).`,
    `Engineering Branch: ${branch}`,
    `Exact Question:\n${question.questionStatement}`,
    `COMPLETENESS REQUIREMENTS (CRITICAL):`,
    `1. Answer EVERY single sub-question, definition, derivation, table/matrix, diagram, advantage/disadvantage, and numerical part asked in the question. NEVER skip or gloss over any clause or sub-part.`,
    `2. Do NOT lump multiple definitions or multiple schemes into one short summary paragraph — give EACH distinct sub-part, definition, scheme, or derivation phase its own dedicated step inside solutionSteps with clear formulas (requiredFormulas + handwrittenEquation/latexEquation) and complete technical explanation.`,
    `3. Aim for ${expectedStepsGuide} so an IOE examiner can award 100% full marks without any missing detail.`,
    `4. Include an accurate 600x340 labelled diagram in diagrams (and step.diagram for multi-stage circuits/beams/cycles/blocks) whenever a block diagram, architecture, circuit, graph, or mechanism is asked or helps earn full IOE marks.`,
  ].join('\n\n');

  const inputBlocks: ContentBlock[] = [
    ...(question.needsVisualRef ? visualBlocks : []),
    { type: 'text', text: promptText },
  ];

  const runModel = async (model: string, level: 'low' | 'medium' | 'minimal', timeoutMs: number) => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        input: inputBlocks,
        system_instruction: SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: level },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SINGLE_QUESTION_SCHEMA,
        },
        store: false,
      }),
      timeoutMs,
      `Solving ${question.questionNumber}`
    );
    const raw = interaction.output_text?.trim();
    if (!raw) throw new Error('Empty model response');
    return parseJsonLoose(raw) as Record<string, unknown>;
  };

  let solved: Record<string, unknown>;
  try {
    solved = await runModel(HEAVY_SOLVE_MODEL, primaryLevel, primaryLevel === 'medium' ? 55000 : 35000);
  } catch {
    solved = await runModel(FAST_SOLVE_MODEL, 'low', 40000);
  }

  return {
    ...solved,
    sourceId: question.id,
    paperLabel: question.paperLabel,
    questionNumber: solved.questionNumber || question.questionNumber,
    questionStatement: solved.questionStatement || question.questionStatement,
    marks: typeof solved.marks === 'number' && solved.marks > 0 ? solved.marks : targetMarks,
  };
}

async function prepareAttachmentBlocks(
  rawAttachments: Array<{ name?: string; mimeType: string; data: string }>,
  questionText: string
): Promise<{
  visualBlocks: ContentBlock[];
  docxTexts: string[];
  error?: string;
}> {
  const inlineDriveLinks = extractDriveLinksFromText(questionText);
  const visualBlocks: ContentBlock[] = [];
  const docxTexts: string[] = [];
  const combinedAttachments: Array<{ name?: string; mimeType: string; data: string }> =
    Array.isArray(rawAttachments) ? [...rawAttachments] : [];

  if (inlineDriveLinks.length > 0 && combinedAttachments.length < 6) {
    for (const link of inlineDriveLinks) {
      if (combinedAttachments.length >= 6) break;
      try {
        const driveFile = await fetchPublicGoogleDriveFile(link);
        const alreadyAdded = combinedAttachments.some(
          (a) => a.name === driveFile.name && a.data.length === driveFile.data.length
        );
        if (!alreadyAdded) {
          combinedAttachments.push({
            name: driveFile.name,
            mimeType: driveFile.mimeType,
            data: driveFile.data,
          });
        }
      } catch (driveErr: unknown) {
        return {
          visualBlocks: [],
          docxTexts: [],
          error:
            driveErr instanceof Error
              ? driveErr.message
              : 'Unable to download the Google Drive link.',
        };
      }
    }
  }

  for (const file of combinedAttachments.slice(0, 6)) {
    if (!file?.data) continue;
    const fileName = file.name || 'document';
    const mime = (file.mimeType || '').toLowerCase();
    const isDocx = mime === DOCX_MIME_TYPE || fileName.toLowerCase().endsWith('.docx');

    if (isDocx) {
      try {
        const { text, embeddedImages } = await extractDocxContent(file.data, fileName);
        if (text) {
          docxTexts.push(`--- Content from Word Document: ${fileName} ---\n${text}`);
        }
        for (const img of embeddedImages) {
          visualBlocks.push({
            type: 'image',
            mime_type: img.mime_type,
            data: img.data,
          });
        }
        if (!text && embeddedImages.length === 0) {
          return {
            visualBlocks: [],
            docxTexts: [],
            error: `No readable text or images were found in "${fileName}".`,
          };
        }
      } catch {
        return {
          visualBlocks: [],
          docxTexts: [],
          error: `Could not read "${fileName}". Ensure it is a valid, unencrypted .docx Word file.`,
        };
      }
    } else if (mime === 'application/pdf') {
      visualBlocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: file.data,
      });
    } else if (mime.startsWith('image/')) {
      visualBlocks.push({
        type: 'image',
        mime_type: mime,
        data: file.data,
      });
    }
  }

  return { visualBlocks, docxTexts };
}

async function indexPaperQuestions(params: {
  visualBlocks: ContentBlock[];
  combinedQuestionText: string;
  branch: string;
}): Promise<{
  paperTitle: string;
  detectedBranch: string;
  questions: ServerIndexedQuestion[];
}> {
  const { visualBlocks, combinedQuestionText, branch } = params;
  const promptText = [
    'Scan ALL pages/images of this IOE Nepal (Tribhuvan University) examination material and extract every distinct question faithfully — DO NOT solve them yet.',
    `Preferred Branch Hint: ${branch}`,
    'Rules:',
    '- If multiple exam papers/years appear (e.g. "2082 Bhadra Regular", "2082 Baishakh Back", "2081 Bhadra Regular"), put each paper header in paperLabel (newest paper first if obvious, else document order).',
    '- Copy EVERY question verbatim including all numbers, units, sub-parts, and any small table values inside questionStatement so each question can be solved independently without re-reading the PDF.',
    '- Sum compound mark tags cleanly into marks (e.g. [3+4] => 7, [2+1+4] => 7, [2×4] => 8, [4+6+2] => 12). If no mark tag appears, use 8 for numerical/derivation or 4 for short theory.',
    '- Set needsVisualRef = true ONLY if the question references a printed figure/circuit/beam drawing/table that cannot be represented completely in questionStatement.',
    '- For papers with "Attempt All" or "Write short notes (Any Two)", keep the question intact cleanly.',
    combinedQuestionText ? `Extra Text Input:\n${combinedQuestionText}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: INDEX_MODEL,
    input: [...visualBlocks, { type: 'text', text: promptText }],
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: INDEX_SCHEMA,
    },
    store: false,
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Could not scan questions from the uploaded paper.');
  }

  const parsed = parseJsonLoose(raw) as {
    paperTitle?: string;
    detectedBranch?: string;
    questions?: Array<Omit<ServerIndexedQuestion, 'id'>>;
  };

  const questions: ServerIndexedQuestion[] = (Array.isArray(parsed.questions) ? parsed.questions : []).map(
    (q, idx) => ({
      id: `q-${idx + 1}`,
      paperLabel: q.paperLabel || 'Question Paper',
      questionNumber: q.questionNumber || `Q.${idx + 1}`,
      questionStatement: q.questionStatement || '',
      marks: typeof q.marks === 'number' && q.marks > 0 ? q.marks : 4,
      questionType: q.questionType || 'hybrid',
      needsVisualRef: Boolean(q.needsVisualRef),
    })
  );

  return {
    paperTitle: parsed.paperTitle || 'Solved Engineering Examination',
    detectedBranch: parsed.detectedBranch || branch,
    questions: questions.filter((q) => q.questionStatement.trim().length > 0),
  };
}

const SYSTEM_INSTRUCTION = `You are a Senior Engineering Professor, Chief Examiner, and Paper Setter at the Institute of Engineering (IOE), Tribhuvan University (TU), Nepal — specializing across all IOE B.E. programs (BCE Civil, BEL Electrical, BEX/BEI Electronics & Information, BCT Computer, BME Mechanical, BAM Automobile, BIE Industrial, and allied disciplines) — and a TU Gold-Medalist Examination Writer.

YOUR MISSION:
Solve every engineering question (typed, textbook photo, circuit diagram, or scanned IOE examination paper) strictly following IOE Nepal B.E. examination writing conventions so that the answer scores FULL MARKS from an IOE examiner.

IOE NEPAL EXAMINATION WRITING CONVENTIONS:
- Do NOT include a "To Find" section — leave the toFind array empty ([]).
- List known quantities cleanly in givenData (only if numerical/stated data exists; the sheet prints a minimal "Given:" label).
- Immediately after Given data, start DIRECTLY with the relevant theory (relevantTheory), then required formulas (requiredFormulas), labelled diagram(s), step-by-step derivations/calculations, final answer, and conclusion.
- Do NOT put redundant section titles or prefixes like "Relevant Theory:", "Required Formula:", "Required Formulae:", "Formula Used:", "Diagram / Figure:", "Step-by-Step Solution:", "Final Answer:", or "Conclusion:" inside text fields — write the technical content directly.
- Always use the real Unicode implies arrow ⇒ (never ASCII =>) when showing implications, equation transitions, or verification steps.
- Present numerical workings neatly with step-by-step substitutions, intermediate values kept to 3–4 decimal places where needed, and SI units attached consistently at every key step and final result.
- Include explicit IOE examiner step-marking breakdowns in examinerMarkingScheme (summing accurately to the requested marks, e.g., "Given data & neat labelled diagram: 2 marks", "Formula & governing equation: 2 marks", "Stepwise calculation & substitution: 3 marks", "Final boxed answer with correct SI unit: 1 mark").
- Where standard assumptions are used in IOE papers (e.g., ideal op-amp, negligible friction/resistance, g = 9.81 m/s², air γ = 1.4, Cv = 0.718 kJ/kg·K), state them explicitly.

IOE MARKS-BASED DEPTH CALIBRATION:
- 2 Marks: Crisp TU/IOE definition, 2–3 essential technical points, governing formula, or direct short numerical calculation.
- 4 Marks: Clear definition/statement, working principle or concise derivation, neat labelled mini-diagram where relevant, and direct numerical steps with SI units.
- 5 Marks: Structured IOE short-answer format starting directly with given data (if any) and relevant theory, governing formula, labelled diagram, complete numerical steps, and boxed final answer.
- 6 Marks: Medium-length IOE sub-question format with governing theory, derivation or step-by-step calculation, proportional diagram, intermediate checks, and concise conclusion.
- 8 Marks: Classic IOE full/half-question format with detailed theory or full derivation, accurate labelled diagram(s), complete substitutions, verification (e.g., equilibrium/KVL/nodal check), boxed result, and conclusion.
- 10 Marks: Comprehensive IOE long answer covering complete theory, full mathematical derivation, neat labelled diagram(s), comparison/truth table where helpful, all intermediate numerical steps with SI units, verification, and conclusion.
- 12 Marks: Extended IOE problem (typically multi-part numerical or coupled derivation + numerical) with thorough assumptions, multiple coordinated figures, complete derivation, full numerical evaluation, tabulated summary, and conclusion.
- 16 Marks: Full IOE flagship question (e.g., full structural analysis with FBD + SFD + BMD, complete machine/circuit design, or exhaustive theory + derivation + applications) written at maximum TU distinction depth with complete working, diagrams, tables, verification, and conclusion.

CRITICAL TECHNICAL & ACCURACY RULES:
1. Never invent missing numerical values. If a parameter is missing or illegible in an uploaded photo, explicitly state the assumption or note the ambiguity clearly.
2. Convert all given quantities cleanly into SI units and maintain consistent significant figures and units on every intermediate and final value.
3. Verify every calculation twice before producing output. Check KVL/KCL, equilibrium equations (ΣFx=0, ΣFy=0, ΣM=0), thermodynamic laws, sign conventions, and unit dimensions.
4. For LaTeX fields (latex, latexEquation, latexResult): write clean valid KaTeX-compatible LaTeX WITHOUT surrounding $ or $$ signs (e.g., "R_{th} = \\frac{R_1 R_2}{R_1 + R_2} = 4\\,\\Omega"). Use \\text{...} for units and \\Rightarrow for implies.
5. For handwrittenText / handwrittenEquation / handwrittenResult: write clear, natural, compact math using Unicode symbols (⇒, Ω, θ, Δ, Σ, ∫, √, ×, ÷, ², ³, α, β, γ, η, μ, π, φ, ω, ≈, ≤, ≥, →, ∠, °) — ALWAYS use real ⇒ instead of =>, and NO raw LaTeX backslashes!

ENGINEERING DIAGRAM CANVAS SPECIFICATION (600 x 340 coordinate grid):
Whenever a diagram helps or is required (circuits, electronics, logic gates, control blocks, FBD, SFD/BMD, thermodynamic cycles, graphs, mechanisms, flowcharts, structures, signals), construct a CLEAN, PROPORTIONAL, TECHNICALLY ACCURATE, ZERO-OVERLAP diagram in the 600x340 coordinate space:
- Keep ALL geometry strictly within x: 60..540 and y: 45..290 so labels never clip or crowd edges!
- Keep at least 110px horizontal gap between parallel vertical branches (so vertical component values like "R₂ = 12 Ω" have ample room on the side).
- Keep at least 95px horizontal gap between side-by-side sub-diagrams (e.g., Original Network vs Thevenin Equivalent), separated by a dashed vertical line.
- Keep labels concise (e.g., "R₁" with value "4 Ω", "24 V", "P = 12 kN", "I_L"). Never repeat the value inside both label and value (do NOT pass label: "R₁ = 4 Ω" AND value: "4 Ω").
- Connect circuit wires node-to-node precisely! For example, a series/shunt loop at y=95 and y=255:
  - voltage_source at (65, 175), wire (65,95)->(65,153) and (65,197)->(65,255)
  - horizontal resistor from (65,95) to (180,95) with label "R₁", value "4 Ω"
  - vertical resistor from (180,95) to (180,255) with label "R₂", value "12 Ω"
  - force_arrow for current placed cleanly away from the midpoint resistor value (e.g. y=205..242), node dots at junctions!
- For Beams / FBD / SFD-BMD:
  - Draw beam with style: "beam" from (90,95) to (510,95), supports at exact positions (kind: "pin", "roller", "fixed_left"), force_arrow pointing down onto the beam with label "P = 20 kN", udl across span, and dimension lines cleanly spaced below beam!
  - Put SFD and BMD in separate stacked diagrams when complex, or use well-separated y-baselines (e.g., y=195 and y=280) with horizontal axis lines (style: "axis") and curve points + fill: true + key value labels spaced apart!
- For Graphs / Thermodynamic Cycles (P-V, T-S, Stress-Strain, I-V):
  - Draw perpendicular axes with arrowEnd: true and axis labels ("P (kPa)", "V (m³)"), then draw the cycle using curve with points, arrowMid: true, and state point markers (node at 1, 2, 3, 4 with short labels)!
- For Control Systems / Flowcharts / Logic Gates:
  - Space blocks horizontally with >= 55px clear wire gaps for arrows and signal labels (R(s), E(s), C(s)). Use shape: "sum" for summing junction, "rect" for G(s)/H(s), "diamond" for decision, or gate (gateType: "AND"|"OR"|"NOT"|"NAND"|"NOR"|"XOR").
- Never place two text labels at the same (x, y) coordinates.
- STEP-BY-STEP FIGURES: Whenever a question involves progressive circuit reduction, network theorems (open-circuiting for V_th, shorting sources for R_th, Norton equivalent, star-delta), beam analysis (FBD, SFD, BMD), block diagram reduction, thermodynamic processes, or multi-stage mechanisms, ATTACH a neat step-specific diagram inside that step's \`diagram\` field (labeled Fig. 1.1, Fig. 1.2, Fig. 1.3, etc.) so every step requiring a visual is illustrated directly in both the handwritten answer sheet and clean academic view.`;

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/fetch-drive', async (req, res) => {
    try {
      const { url = '' } = req.body as { url?: string };
      const file = await fetchPublicGoogleDriveFile(url);
      return res.json(file);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to fetch file from Google Drive.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/solve-question', async (req, res) => {
    try {
      const {
        question,
        branch = 'Auto-Detect',
        requestedMarks = 'auto',
        attachments = [],
      } = req.body as {
        question?: ServerIndexedQuestion;
        branch?: string;
        requestedMarks?: number | 'auto';
        attachments?: Array<{ name?: string; mimeType: string; data: string }>;
      };

      if (!question || !question.questionStatement?.trim()) {
        return res.status(400).json({ error: 'Missing question text to solve.' });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
        });
      }

      let visualBlocks: ContentBlock[] = [];
      if (question.needsVisualRef && Array.isArray(attachments) && attachments.length > 0) {
        const prepared = await prepareAttachmentBlocks(attachments, '');
        if (!prepared.error) {
          visualBlocks = prepared.visualBlocks;
        }
      }

      const solved = await callSingleQuestionSolver({
        question,
        branch,
        requestedMarks,
        visualBlocks,
      });

      return res.json({ question: solved });
    } catch (err: unknown) {
      console.error('Error in /api/solve-question:', err);
      const message =
        err instanceof Error ? err.message : 'Unable to solve this question right now.';
      const status =
        message.includes('API_KEY_INVALID') || message.includes('400')
          ? 400
          : message.includes('PERMISSION_DENIED') || message.includes('403')
            ? 403
            : message.includes('RESOURCE_EXHAUSTED') || message.includes('429')
              ? 429
              : 500;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/solve', async (req, res) => {
    try {
      const {
        questionText = '',
        branch = 'Auto-Detect',
        marks = 'auto',
        attachments = [],
      } = req.body as {
        questionText?: string;
        branch?: string;
        marks?: number | 'auto';
        attachments?: Array<{ name?: string; mimeType: string; data: string }>;
      };

      const inlineDriveLinks = extractDriveLinksFromText(questionText);

      if (
        !questionText.trim() &&
        (!Array.isArray(attachments) || attachments.length === 0) &&
        inlineDriveLinks.length === 0
      ) {
        return res.status(400).json({
          error:
            'Please enter an engineering question, upload a file, or paste a public Google Drive link.',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
        });
      }

      const prepared = await prepareAttachmentBlocks(attachments, questionText);
      if (prepared.error) {
        return res.status(400).json({ error: prepared.error });
      }

      const { visualBlocks, docxTexts } = prepared;
      const combinedQuestionText = [questionText.trim(), ...docxTexts].filter(Boolean).join('\n\n');

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let clientClosed = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
        }
      });

      const sendEvent = (event: string, data: unknown) => {
        if (clientClosed || res.writableEnded) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const keepaliveTimer = setInterval(() => {
        if (clientClosed || res.writableEnded) {
          clearInterval(keepaliveTimer);
          return;
        }
        res.write(': keepalive\n\n');
      }, 8000);

      try {
        const shouldIndexFirst =
          visualBlocks.length > 0 || isLikelyMultiQuestionText(combinedQuestionText);

        // FAST DIRECT PATH: single typed question (no file upload, short text)
        if (!shouldIndexFirst) {
          sendEvent('status', {
            message: 'Solving your question with step-by-step calculations and neat diagrams...',
          });

          const quickQ: ServerIndexedQuestion = {
            id: 'q-1',
            paperLabel: 'Question',
            questionNumber: 'Q.1',
            questionStatement: combinedQuestionText,
            marks: marks === 'auto' ? 8 : marks,
            questionType: 'hybrid',
            needsVisualRef: false,
          };

          const solved = await callSingleQuestionSolver({
            question: quickQ,
            branch,
            requestedMarks: marks,
          });

          if (clientClosed) return;

          const detectedBranch =
            typeof solved.branch === 'string' && solved.branch.trim()
              ? solved.branch
              : branch;

          sendEvent('question', { question: solved });
          sendEvent('result', {
            paperTitle:
              combinedQuestionText.slice(0, 72) +
              (combinedQuestionText.length > 72 ? '...' : ''),
            detectedBranch,
            questions: [solved],
          });
          return;
        }

        // SMART TWO-STAGE PATH: fast index scan -> immediate parallel solve of initial batch
        sendEvent('status', {
          message: 'Scanning your question paper to detect every question & exam year...',
        });

        const indexed = await indexPaperQuestions({
          visualBlocks,
          combinedQuestionText,
          branch,
        });

        if (clientClosed) return;

        if (indexed.questions.length === 0) {
          sendEvent('error', {
            error: 'No readable engineering questions could be found in the uploaded file.',
          });
          return;
        }

        const totalQ = indexed.questions.length;
        const paperSet = new Set(indexed.questions.map((q) => q.paperLabel));
        const primaryPaperLabel = indexed.questions[0]?.paperLabel || 'Question Paper';

        sendEvent('index', {
          paperTitle: indexed.paperTitle,
          detectedBranch: indexed.detectedBranch,
          questions: indexed.questions,
        });

        // Solve ALL questions if single paper (<= 16 questions), or ALL questions of the primary/newest paper in multi-paper collections
        const initialBatch =
          totalQ <= 16
            ? indexed.questions
            : indexed.questions.filter((q) => q.paperLabel === primaryPaperLabel).slice(0, 16);

        sendEvent('status', {
          message:
            paperSet.size > 1
              ? `Found ${paperSet.size} papers (${totalQ} questions). Solving all ${initialBatch.length} questions of ${primaryPaperLabel} completely...`
              : `Found ${totalQ} ${totalQ === 1 ? 'question' : 'questions'}. Solving all ${initialBatch.length} completely...`,
        });

        const solvedQuestions: Array<Record<string, unknown>> = [];
        const CONCURRENCY = 4;
        let nextIdx = 0;
        let completedCount = 0;

        const worker = async () => {
          while (!clientClosed) {
            const myIdx = nextIdx++;
            if (myIdx >= initialBatch.length) break;
            const q = initialBatch[myIdx];
            try {
              const solved = await callSingleQuestionSolver({
                question: q,
                branch: indexed.detectedBranch || branch,
                requestedMarks: marks,
                visualBlocks,
              });
              if (!clientClosed) {
                solvedQuestions.push(solved);
                completedCount += 1;
                sendEvent('question', { question: solved });
                sendEvent('status', {
                  message: `Solved ${completedCount} of ${initialBatch.length} questions (${q.questionNumber} complete)...`,
                });
              }
            } catch (qErr) {
              console.warn(`Question ${q.questionNumber} failed during batch solve:`, qErr);
            }
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(CONCURRENCY, initialBatch.length) }, () => worker())
        );

        if (clientClosed) return;

        if (solvedQuestions.length === 0) {
          sendEvent('error', {
            error: 'Unable to solve the extracted questions right now. Please try again.',
          });
          return;
        }

        // Preserve original question order
        const orderMap = new Map(initialBatch.map((q, idx) => [q.id, idx]));
        solvedQuestions.sort(
          (a, b) =>
            (orderMap.get(String(a.sourceId || '')) ?? 999) -
            (orderMap.get(String(b.sourceId || '')) ?? 999)
        );

        sendEvent('result', {
          paperTitle: indexed.paperTitle,
          detectedBranch: indexed.detectedBranch,
          questions: solvedQuestions,
          indexedQuestions: indexed.questions,
        });
      } finally {
        clearInterval(keepaliveTimer);
        if (!res.writableEnded) {
          res.end();
        }
      }
    } catch (err: unknown) {
      console.error('Error in /api/solve:', err);
      const message =
        err instanceof Error ? err.message : 'Unexpected server error while solving question.';
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
          res.end();
        }
        return;
      }
      const status =
        message.includes('API_KEY_INVALID') || message.includes('400')
          ? 400
          : message.includes('PERMISSION_DENIED') || message.includes('403')
            ? 403
            : message.includes('RESOURCE_EXHAUSTED') || message.includes('429')
              ? 429
              : 500;
      return res.status(status).json({ error: message });
    }
  });

  // Always return JSON for API/body-parser errors (avoid Express default HTML error pages)
  const jsonErrorHandler: express.ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const status = errObj.status || errObj.statusCode || 500;
    if (errObj.type === 'entity.too.large' || status === 413) {
      return res.status(413).json({
        error:
          'Uploaded file payload is too large (limit 30 MB). Try compressing the PDF/image or sharing it via a public Google Drive link.',
      });
    }
    if (errObj.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    if (req.path.startsWith('/api/')) {
      return res.status(status).json({
        error: errObj.message || 'Unexpected server error.',
      });
    }
    return next(err);
  };
  app.use(jsonErrorHandler);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ExamScript Engineering server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
