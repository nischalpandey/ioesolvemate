import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import mammoth from 'mammoth';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  latexToReadableUnicode,
  normalizeLatexExpression,
  normalizeMixedMathText,
} from './src/utils/mathText.ts';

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

const CHART_SPEC_SCHEMA = {
  type: 'object',
  description:
    'Mathematical chart specification rendered with exact engineering precision. Provide this (with elements: []) whenever the question involves a Smith chart, Bode plot, Nyquist/polar/phasor plot, s/z-plane pole-zero/root locus, or quantitative XY/semi-log graph.',
  properties: {
    kind: {
      type: 'string',
      description: 'One of: smith_chart | bode_plot | xy_plot | polar_plot | pole_zero',
    },
    smithChart: {
      type: 'object',
      properties: {
        z0: { type: 'number', description: 'Characteristic impedance Z0 in ohms (default 50).' },
        mode: { type: 'string', description: 'impedance | admittance | immittance' },
        vswrCircles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              vswr: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['vswr'],
          },
        },
        points: {
          type: 'array',
          description: 'Normalized points z = r + jx (or admittance y = g + jb when kind="y").',
          items: {
            type: 'object',
            properties: {
              r: { type: 'number', description: 'Normalized resistance r (or conductance g if kind="y").' },
              x: { type: 'number', description: 'Normalized reactance x (or susceptance b if kind="y").' },
              label: { type: 'string' },
              kind: { type: 'string', description: 'z | y | match' },
            },
            required: ['r', 'x', 'label'],
          },
        },
        arcs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fromR: { type: 'number' },
              fromX: { type: 'number' },
              toR: { type: 'number' },
              toX: { type: 'number' },
              fromKind: { type: 'string', description: 'z | y | match' },
              toKind: { type: 'string', description: 'z | y | match' },
              arcType: {
                type: 'string',
                description: 'constant_r | constant_x | constant_vswr | inversion | straight',
              },
              label: { type: 'string' },
            },
            required: ['fromR', 'fromX', 'toR', 'toX'],
          },
        },
        annotations: { type: 'array', items: { type: 'string' } },
      },
      required: ['points'],
    },
    bodePlot: {
      type: 'object',
      description:
        'Open-loop transfer function G(s)H(s) = K * prod(1+s/wz) / (s^N * prod(1+s/wp)) for exact semi-log Bode magnitude & phase. Represent s^N poles at origin strictly via systemType = N (do NOT include w=0 inside poles[]).',
      properties: {
        omegaMin: { type: 'number' },
        omegaMax: { type: 'number' },
        kGain: { type: 'number', description: 'DC / Bode gain constant K in standard time-constant form.' },
        dcGainDb: { type: 'number', description: 'Optional 20*log10(K) if K not given directly.' },
        systemType: { type: 'number', description: 'Number of poles at origin s^N (e.g. 0, 1, 2).' },
        zeros: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              w: { type: 'number' },
              multiplicity: { type: 'number' },
              rhp: { type: 'boolean' },
              damping: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['w'],
          },
        },
        poles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              w: { type: 'number' },
              multiplicity: { type: 'number' },
              rhp: { type: 'boolean' },
              damping: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['w'],
          },
        },
        timeDelaySec: { type: 'number' },
        showAsymptotic: { type: 'boolean' },
        gainCrossoverW: { type: 'number' },
        phaseCrossoverW: { type: 'number' },
        gainMarginDb: { type: 'number' },
        phaseMarginDeg: { type: 'number' },
      },
    },
    xyPlot: {
      type: 'object',
      properties: {
        xLabel: { type: 'string' },
        yLabel: { type: 'string' },
        xMin: { type: 'number' },
        xMax: { type: 'number' },
        yMin: { type: 'number' },
        yMax: { type: 'number' },
        xLog: { type: 'boolean' },
        yLog: { type: 'boolean' },
        showZeroAxes: { type: 'boolean' },
        series: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              color: { type: 'string', description: 'default | force | accent | moment | reaction' },
              dashed: { type: 'boolean' },
              fill: { type: 'boolean' },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    x: { type: 'number' },
                    y: { type: 'number' },
                    label: { type: 'string' },
                  },
                  required: ['x', 'y'],
                },
              },
            },
            required: ['name', 'points'],
          },
        },
        markers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              label: { type: 'string' },
              color: { type: 'string' },
            },
            required: ['x', 'y', 'label'],
          },
        },
        vLines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              label: { type: 'string' },
              dashed: { type: 'boolean' },
            },
            required: ['x'],
          },
        },
        hLines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              y: { type: 'number' },
              label: { type: 'string' },
              dashed: { type: 'boolean' },
            },
            required: ['y'],
          },
        },
      },
      required: ['xLabel', 'yLabel', 'series'],
    },
    polarPlot: {
      type: 'object',
      properties: {
        variant: { type: 'string', description: 'nyquist | polar | phasor | radiation' },
        maxRadius: { type: 'number' },
        showUnitCircle: { type: 'boolean' },
        markMinusOne: { type: 'boolean' },
        curves: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              color: { type: 'string' },
              dashed: { type: 'boolean' },
              arrowMid: { type: 'boolean' },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    r: { type: 'number' },
                    angleDeg: { type: 'number' },
                    label: { type: 'string' },
                  },
                  required: ['r', 'angleDeg'],
                },
              },
            },
            required: ['points'],
          },
        },
        vectors: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              r: { type: 'number' },
              angleDeg: { type: 'number' },
              label: { type: 'string' },
              color: { type: 'string' },
            },
            required: ['r', 'angleDeg', 'label'],
          },
        },
      },
    },
    poleZeroPlot: {
      type: 'object',
      properties: {
        domain: { type: 'string', description: 's | z' },
        xMin: { type: 'number' },
        xMax: { type: 'number' },
        yMin: { type: 'number' },
        yMax: { type: 'number' },
        poles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              re: { type: 'number' },
              im: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['re', 'im'],
          },
        },
        zeros: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              re: { type: 'number' },
              im: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['re', 'im'],
          },
        },
        loci: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              dashed: { type: 'boolean' },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    re: { type: 'number' },
                    im: { type: 'number' },
                  },
                  required: ['re', 'im'],
                },
              },
            },
            required: ['points'],
          },
        },
      },
      required: ['poles'],
    },
  },
  required: ['kind'],
};

const DIAGRAM_ELEMENT_SCHEMA = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      description:
        'line | resistor | capacitor | inductor | voltage_source | current_source | ground | node | diode | opamp | transistor | gate | block | force_arrow | support | udl | curve | dimension | hatch_rect | text',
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
    style: { type: 'string' },
    kind: { type: 'string' },
    gateType: { type: 'string' },
    shape: { type: 'string' },
    color: { type: 'string' },
    arrowStart: { type: 'boolean' },
    arrowEnd: { type: 'boolean' },
    arrowMid: { type: 'boolean' },
    filled: { type: 'boolean' },
    smooth: { type: 'boolean' },
    closed: { type: 'boolean' },
    fill: { type: 'boolean' },
    dashed: { type: 'boolean' },
    bold: { type: 'boolean' },
    align: { type: 'string' },
    points: {
      type: 'array',
      items: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
      },
    },
  },
  required: ['type'],
};

const STEP_DIAGRAM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    diagramType: { type: 'string' },
    caption: { type: 'string' },
    elements: { type: 'array', items: DIAGRAM_ELEMENT_SCHEMA },
  },
  required: ['title', 'diagramType', 'caption', 'elements'],
};

const DIAGRAM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    diagramType: {
      type: 'string',
      description:
        'circuit | electronic | logic | control | flowchart | fbd | sfd_bmd | thermodynamic | hydraulic | structural | mechanism | graph | network | signal | smith_chart | bode_plot | nyquist_plot | pole_zero | xy_plot',
    },
    caption: { type: 'string' },
    chartSpec: CHART_SPEC_SCHEMA,
    elements: {
      type: 'array',
      items: DIAGRAM_ELEMENT_SCHEMA,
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
            description:
              'Exact verbatim transcription of the original engineering question. Preserve all text, numbers, units, and mathematical equations inside $...$ using stacked \\frac{num}{den} for fractions (never inline a/b), plus all superscripts, subscripts, roots (\\sqrt{}), exponents, and symbols. Do not alter, simplify, or paraphrase.',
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
                latex: {
                  type: 'string',
                  description:
                    'Valid LaTeX math expression without $ delimiters. Always use stacked fractions \\frac{num}{den} (never inline a/b) and preserve all superscripts, subscripts, roots (\\sqrt{}), exponents, and operators.',
                },
                handwrittenText: {
                  type: 'string',
                  description:
                    'Clean LaTeX or Unicode math expression (prefer stacked \\frac{num}{den} for fractions).',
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
                latexEquation: {
                  type: 'string',
                  description:
                    'Valid LaTeX equation without $ delimiters. Always use stacked \\frac{num}{den} (never inline a/b), preserving all superscripts, subscripts, roots, and operators.',
                },
                handwrittenEquation: {
                  type: 'string',
                  description: 'Clean LaTeX or Unicode equation (use stacked \\frac{num}{den} for all fractions).',
                },
                keyTermToUnderline: { type: 'string', description: 'Short technical phrase to underline in handwritten mode.' },
                intermediateResult: { type: 'string' },
                diagram: {
                  ...STEP_DIAGRAM_SCHEMA,
                  description:
                    'Optional step-specific schematic/FBD figure (600x340 canvas). Put mathematical Smith/Bode/XY/Nyquist/Pole-Zero chartSpec plots inside top-level diagrams[].',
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
              latexResult: {
                type: 'string',
                description:
                  'Valid LaTeX representation of the final answer without $ delimiters, using stacked \\frac{num}{den} for any fraction and preserving exact SI units, roots, superscripts, and subscripts.',
              },
              handwrittenResult: {
                type: 'string',
                description:
                  'Clean LaTeX or boxed final answer line with SI units (use stacked \\frac{num}{den} for fractions).',
              },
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
            description:
              'Exact verbatim complete question text matching the original copy as closely as possible, preserving ALL words, numbers, units, sub-parts, options, compact table values, and mathematical equations inside $...$ with stacked \\frac{num}{den} fractions, superscripts, subscripts, roots (\\sqrt{}), and operators. Do not convert equations to plain text or alter anything.',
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

  const isHeavyAnalytical =
    targetMarks >= 5 ||
    question.questionType === 'numerical' ||
    question.questionType === 'derivation' ||
    question.questionType === 'circuit_design';

  const primaryLevel: 'low' | 'medium' | 'high' = isSimpleTwoMark
    ? 'low'
    : isHeavyAnalytical
      ? 'high'
      : 'medium';

  const expectedStepsGuide =
    targetMarks >= 8
      ? '5 to 8 thorough solutionSteps (full derivation/working, every sub-part in its own step, equations with ⇒, verification, comparison/summary table, and overview + step diagrams or Smith/Bode/XY charts)'
      : targetMarks >= 5
        ? '4 to 6 thorough solutionSteps (every requested sub-part, definition, formula, derivation/calculation step, and diagram/chart addressed completely in its own dedicated step)'
        : '3 to 4 complete solutionSteps (clear principle, governing formula(s), complete working/explanation of every clause, and mini diagram/chart if helpful)';

  const promptText = [
    `Examination Standard: Institute of Engineering (IOE), Tribhuvan University, Nepal`,
    `Paper: ${question.paperLabel || 'Question Paper'}`,
    `Question Number: ${question.questionNumber}`,
    `Marks Weightage: ${targetMarks} Marks (write a COMPLETE, full-marks IOE B.E. examination answer calibrated to ${targetMarks} marks; make examinerMarkingScheme sum exactly to ${targetMarks}).`,
    `Engineering Branch: ${branch}`,
    `Exact Question:\n${question.questionStatement}`,
    `MATHEMATICAL NOTATION & VERBATIM PRESERVATION RULES (CRITICAL):`,
    `- Copy questionStatement faithfully preserving ALL original text, numbers, equations, superscripts, subscripts, roots, operators, and symbols WITHOUT adding, removing, simplifying, or altering the original question.`,
    `- ALWAYS use LaTeX formatting and ALWAYS write EVERY fraction in stacked format \\frac{numerator}{denominator} (never inline a/b!) in latex, latexEquation, latexResult, handwrittenText, handwrittenEquation, handwrittenResult, and inside $...$ within ALL prose/table/note fields (relevantTheory, variablesNote, stepTitle, explanation, intermediateResult, tables.headers, tables.rows, summaryText, verificationNote, conclusion, examinerMarkingScheme, givenData).`,
    `- NEVER leave bare LaTeX commands (like \\frac, \\sqrt, \\Gamma, \\Omega) or subscripted symbols (Z_L, Z_0, \\omega_n) unenclosed in prose or table cells — ALWAYS wrap every math expression in balanced $...$ delimiters.`,
    `- For diagram.title, diagram.caption, and diagram.elements[].label/text, use clean readable symbols (Γ, Ω, ω, β, θ, °, ∠) without raw LaTeX backslashes or $ signs.`,
    `- Preserve all superscripts (^{...}), subscripts (_{...}), roots (\\sqrt{...}), exponents, integrals, summations, and operators faithfully — NEVER convert mathematical equations into plain text.`,
    `COMPLETENESS & ACCURACY REQUIREMENTS ("ALL INCLUDES" FULL-MARKS SYSTEM):`,
    `1. Answer EVERY single sub-question, definition, derivation, table/matrix, chart/graph, advantage/disadvantage, and numerical part asked in the question. NEVER skip or gloss over any clause or sub-part.`,
    `2. Do NOT lump multiple definitions, schemes, or calculations into one short summary paragraph — give EACH distinct sub-part, calculation phase, or derivation step its own dedicated entry inside solutionSteps with complete formulas (requiredFormulas + latexEquation) and step-by-step substitution.`,
    `3. Aim for ${expectedStepsGuide} so an IOE examiner can award 100% full marks without any missing detail.`,
    `4. MATHEMATICAL CHARTS & ENGINEERING DIAGRAMS: Whenever a question asks for or benefits from a Smith Chart (RF/microwave/stub matching/VSWR), Bode Plot (magnitude/phase/GM/PM), Nyquist/Polar/Phasor plot, Pole-Zero/Root Locus, or XY/Semi-Log Engineering Graph (I-V, P-V/T-S, Torque-Slip, Stress-Strain, SFD/BMD, frequency/step response, BER vs SNR), populate diagram.chartSpec accurately so the exact calibrated chart renders in both handwritten sheets and PDF! For circuits, beams, logic gates, control blocks, and architectures, draw clean primitives in diagram.elements.`,
    `5. Verify all numerical arithmetic twice (complex impedance/admittance, reflection coefficient Γ, VSWR, dB magnitudes, corner frequencies, phase angles, equilibrium, KVL/KCL) and record a clear verificationNote in finalAnswer.`,
  ].join('\n\n');

  const inputBlocks: ContentBlock[] = [
    ...(question.needsVisualRef ? visualBlocks : []),
    { type: 'text', text: promptText },
  ];

  const runModel = async (model: string, level: 'low' | 'medium' | 'high' | 'minimal', timeoutMs: number) => {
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
    solved = await runModel(
      HEAVY_SOLVE_MODEL,
      primaryLevel,
      primaryLevel === 'high' ? 65000 : primaryLevel === 'medium' ? 50000 : 35000
    );
  } catch {
    solved = await runModel(FAST_SOLVE_MODEL, 'low', 40000);
  }

  const merged: Record<string, unknown> = {
    ...solved,
    sourceId: question.id,
    paperLabel: question.paperLabel,
    questionNumber: solved.questionNumber || question.questionNumber,
    questionStatement: solved.questionStatement || question.questionStatement,
    marks: typeof solved.marks === 'number' && solved.marks > 0 ? solved.marks : targetMarks,
  };
  return sanitizeSolvedQuestion(merged);
}

function sanitizeDiagramObj(diag: unknown): unknown {
  if (!diag || typeof diag !== 'object') return diag;
  const d = diag as Record<string, unknown>;
  const elements = Array.isArray(d.elements)
    ? d.elements.map((el) => {
        if (!el || typeof el !== 'object') return el;
        const e = el as Record<string, unknown>;
        return {
          ...e,
          ...(typeof e.label === 'string' ? { label: latexToReadableUnicode(e.label) } : {}),
          ...(typeof e.value === 'string' ? { value: latexToReadableUnicode(e.value) } : {}),
          ...(typeof e.text === 'string' ? { text: latexToReadableUnicode(e.text) } : {}),
        };
      })
    : d.elements;

  return {
    ...d,
    ...(typeof d.title === 'string' ? { title: normalizeMixedMathText(d.title) } : {}),
    ...(typeof d.caption === 'string' ? { caption: normalizeMixedMathText(d.caption) } : {}),
    ...(elements !== undefined ? { elements } : {}),
  };
}

function sanitizeSolvedQuestion(q: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const givenData = Array.isArray(q.givenData)
    ? q.givenData.map((g) => {
        const item = (g || {}) as Record<string, unknown>;
        return {
          ...item,
          symbol: normalizeMixedMathText(str(item.symbol)),
          value: normalizeMixedMathText(str(item.value)),
          unit: normalizeMixedMathText(str(item.unit)),
          description: normalizeMixedMathText(str(item.description)),
        };
      })
    : q.givenData;

  const requiredFormulas = Array.isArray(q.requiredFormulas)
    ? q.requiredFormulas.map((f) => {
        const item = (f || {}) as Record<string, unknown>;
        const normLatex = normalizeLatexExpression(str(item.latex || item.handwrittenText));
        const normHand = normalizeLatexExpression(str(item.handwrittenText || item.latex));
        return {
          ...item,
          name: normalizeMixedMathText(str(item.name)),
          latex: normLatex,
          handwrittenText: normHand || normLatex,
          variablesNote: normalizeMixedMathText(str(item.variablesNote)),
        };
      })
    : q.requiredFormulas;

  const diagrams = Array.isArray(q.diagrams) ? q.diagrams.map(sanitizeDiagramObj) : q.diagrams;

  const solutionSteps = Array.isArray(q.solutionSteps)
    ? q.solutionSteps.map((s) => {
        const step = (s || {}) as Record<string, unknown>;
        const normLatexEq = str(step.latexEquation)
          ? normalizeLatexExpression(str(step.latexEquation))
          : undefined;
        const normHandEq = str(step.handwrittenEquation)
          ? normalizeLatexExpression(str(step.handwrittenEquation))
          : normLatexEq;
        return {
          ...step,
          stepTitle: normalizeMixedMathText(str(step.stepTitle)),
          explanation: normalizeMixedMathText(str(step.explanation)),
          ...(normLatexEq !== undefined ? { latexEquation: normLatexEq } : {}),
          ...(normHandEq !== undefined ? { handwrittenEquation: normHandEq } : {}),
          ...(typeof step.intermediateResult === 'string'
            ? { intermediateResult: normalizeMixedMathText(step.intermediateResult) }
            : {}),
          ...(step.diagram ? { diagram: sanitizeDiagramObj(step.diagram) } : {}),
        };
      })
    : q.solutionSteps;

  const tables = Array.isArray(q.tables)
    ? q.tables.map((t) => {
        const tbl = (t || {}) as Record<string, unknown>;
        return {
          ...tbl,
          title: normalizeMixedMathText(str(tbl.title)),
          headers: Array.isArray(tbl.headers) ? tbl.headers.map((h) => normalizeMixedMathText(str(h))) : [],
          rows: Array.isArray(tbl.rows)
            ? tbl.rows.map((r) => (Array.isArray(r) ? r.map((c) => normalizeMixedMathText(str(c))) : []))
            : [],
        };
      })
    : q.tables;

  const fa = (q.finalAnswer && typeof q.finalAnswer === 'object' ? q.finalAnswer : {}) as Record<string, unknown>;
  const normFinalLatex = str(fa.latexResult || fa.handwrittenResult)
    ? normalizeLatexExpression(str(fa.latexResult || fa.handwrittenResult))
    : undefined;
  const normFinalHand = normalizeLatexExpression(str(fa.handwrittenResult || fa.latexResult));

  return {
    ...q,
    questionStatement: normalizeMixedMathText(str(q.questionStatement)),
    givenData,
    relevantTheory: normalizeMixedMathText(str(q.relevantTheory)),
    requiredFormulas,
    diagrams,
    solutionSteps,
    tables,
    finalAnswer: {
      ...fa,
      summaryText: normalizeMixedMathText(str(fa.summaryText)),
      ...(normFinalLatex !== undefined ? { latexResult: normFinalLatex } : {}),
      handwrittenResult: normFinalHand || normFinalLatex || str(fa.handwrittenResult),
      ...(typeof fa.verificationNote === 'string'
        ? { verificationNote: normalizeMixedMathText(fa.verificationNote) }
        : {}),
    },
    conclusion: normalizeMixedMathText(str(q.conclusion)),
    examinerMarkingScheme: Array.isArray(q.examinerMarkingScheme)
      ? q.examinerMarkingScheme.map((m) => normalizeMixedMathText(str(m)))
      : q.examinerMarkingScheme,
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
    '- Preserve EVERY question text, number, unit, symbol, superscript, subscript, root, exponent, integral/summation, matrix, and equation EXACTLY as printed in the original copy — do NOT simplify, alter, reword, or convert equations into plain text.',
    '- Wrap mathematical equations/expressions inside questionStatement in $...$ LaTeX delimiters and ALWAYS write fractions in stacked format $\\frac{a}{b}$ (NEVER inline a/b), preserving all superscripts (^{...}), subscripts (_{...}), roots (\\sqrt{...}), and mathematical operators.',
    '- Copy ALL sub-parts, options, and compact table values inside questionStatement so each question can be solved independently without re-reading the PDF.',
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
      questionStatement: normalizeMixedMathText(q.questionStatement || ''),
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
4. For LaTeX fields (latex, latexEquation, latexResult) AND inline math in prose/tables/notes ($...$): write clean valid KaTeX-compatible LaTeX. ALWAYS represent EVERY fraction in stacked format \\frac{numerator}{denominator} (e.g. \\frac{R_1 R_2}{R_1 + R_2}, \\frac{100}{s(s+2)(s+10)}) — NEVER use inline slash notation a/b for algebraic or numerical fractions! Wrap EVERY symbol, subscripted variable ($Z_L$, $Z_0$, $V^+$), Greek letter ($\\Gamma$, $\\omega_n$, $\\zeta$, $\\Omega$), or formula inside tables, variablesNote, summaryText, verificationNote, and givenData in balanced $...$ delimiters — NEVER emit bare unenclosed LaTeX commands in prose or table cells.
5. For handwrittenText / handwrittenEquation / handwrittenResult: write clean LaTeX math without $ delimiters (using stacked \\frac{num}{den} for all fractions, ^{...} superscripts, _{...} subscripts, \\sqrt{...} roots, and \\Rightarrow for implies) so both the handwritten answer sheet and PDF draw true stacked numerator-over-denominator fractions and mathematical notation matching the original copy.
6. Preserve the original questionStatement verbatim (do not add, remove, simplify, or alter any text, numbers, or equations from the original question).
7. Inside diagram.elements[].label, diagram.elements[].text, and diagram.elements[].value, ALWAYS use clean readable symbols (Γ, Ω, ω, β, θ, °, ∠, V⁺, V⁻) instead of raw LaTeX backslashes or $ delimiters.

ENGINEERING DIAGRAMS & MATHEMATICAL CHARTS SPECIFICATION (600 x 340 coordinate grid):
1. MATHEMATICAL PLOTS & CHARTS (ALWAYS USE \`chartSpec\` + \`elements: []\` WHEN REQUIRED):
   - SMITH CHART (\`diagramType: "smith_chart"\`, \`chartSpec.kind: "smith_chart"\`): For RF/Microwave, transmission lines, reflection coefficient Γ, VSWR, normalized load z_L = Z_L/Z₀, admittance y_L = 1/z_L, quarter-wave or single/double stub matching! Provide \`z0\`, \`vswrCircles\`, \`points\` (r, x, label, kind: "z"|"y"|"match"), \`arcs\` (constant_vswr, constant_r, constant_x, inversion), and readout \`annotations\`. Our renderer mathematically plots exact constant-r circles, constant-x arcs, wavelength rim, and trajectories!
   - BODE PLOT (\`diagramType: "bode_plot"\`, \`chartSpec.kind: "bode_plot"\`): For Control Systems, Frequency Response, Filters, Gain Margin (GM), Phase Margin (PM)! Convert G(s)H(s) into standard Bode time-constant form K · ∏(1+s/ωz) / [s^N · ∏(1+s/ωp)] and pass \`kGain\`, \`systemType\` (N), \`zeros\`, \`poles\`, \`showAsymptotic: true\`, plus optional \`gainCrossoverW\`, \`phaseCrossoverW\`, \`gainMarginDb\`, \`phaseMarginDeg\`. Also include a Bode asymptotic slope & corner-frequency table in \`tables\`!
   - NYQUIST / POLAR / PHASOR PLOT (\`diagramType: "nyquist_plot"\`, \`chartSpec.kind: "polar_plot"\`): For Nyquist stability contours (\`markMinusOne: true\`), polar G(jω) loci, AC machine/power phasor diagrams (\`vectors\`), or antenna radiation patterns!
   - POLE-ZERO / ROOT LOCUS (\`diagramType: "pole_zero"\`, \`chartSpec.kind: "pole_zero"\`): For s-plane or z-plane pole-zero maps and Root Locus sketches with poles, zeros, and loci branches!
   - ENGINEERING XY / SEMI-LOG GRAPHS (\`diagramType: "xy_plot"\`, \`chartSpec.kind: "xy_plot"\`): For P-V / T-S thermodynamic cycles, Stress-Strain curves, Torque-Slip curves, Diode/BJT/MOSFET I-V characteristics & load lines (with Q-point \`markers\`), BER vs SNR (\`xLog\`/\`yLog\`), filter/signal magnitude spectra, step responses c(t), and SFD/BMD numeric curves!
2. CIRCUIT / STRUCTURAL / BLOCK SCHEMATICS (USE \`elements\` in x: 60..540, y: 45..290):
   - Keep at least 110px horizontal gap between parallel vertical branches and >= 95px horizontal gap between side-by-side sub-diagrams.
   - Keep labels concise (e.g., "R₁" with value "4 Ω", "24 V", "P = 12 kN", "I_L"). Never repeat the value inside both label and value.
   - Connect circuit wires node-to-node precisely with node dots at junctions!
   - For Beams / FBD / SFD-BMD: draw beam with style: "beam", supports ("pin", "roller", "fixed_left"), force_arrow, udl, and clean dimension lines below beam.
   - For Control Systems / Flowcharts / Logic Gates: space blocks horizontally with >= 55px clear wire gaps for arrows and signal labels.
   - Never place two text labels at the same (x, y) coordinates.
   - STEP-BY-STEP FIGURES: Whenever a question involves progressive circuit reduction, network theorems, beam analysis (FBD, SFD, BMD), Smith chart stub matching stages, Bode/Nyquist sketches, or multi-stage mechanisms, ATTACH a neat step-specific diagram or chart inside that step's \`diagram\` field (labeled Fig. 1.1, Fig. 1.2, Fig. 1.3, etc.) so an IOE examiner awards 100% step marks.`;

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
      } catch (streamErr: unknown) {
        console.error('SSE solve error:', streamErr);
        const msg =
          streamErr instanceof Error
            ? streamErr.message
            : 'Unexpected server error while solving question.';
        sendEvent('error', { error: msg });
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
