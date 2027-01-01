# IOE SolveMate

> **Prepare smarter. Write like a topper.**  
> University-grade engineering examination solver built for **Institute of Engineering (IOE), Tribhuvan University, Nepal** — turning typed questions, textbook photos, scanned PDFs, Word (`.docx`) question papers, and public Google Drive links into complete step-by-step academic solutions, precision engineering diagrams & charts, and realistic handwritten ruled answer sheets ready for single-PDF export.

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-React_19-3178C6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Bundler-Vite-646CFF.svg)](https://vite.dev/)

---

## Description

Engineering students preparing for IOE (B.E.) board examinations often struggle not only with solving numerical and theoretical problems accurately, but also with **exam-hall presentation**—structuring *Given* data in SI units, boxing governing formulas, drawing neat labelled figures and plots, and pacing depth according to marks weightage (`2M` to `16M`) under the **60-mark new syllabus** or **80-mark old syllabus**.

**IOE SolveMate** bridges that gap by combining multimodal question extraction and parallel step-by-step solving with:
- **Realistic Handwritten Answer Sheets**: Renders solutions onto ruled TU/IOE-style answer sheets with black-pen derivations, stacked fractions, double-underlined final answers, and left-margin question numbering.
- **Clean Academic View**: Interactive typeset KaTeX display with stacked vertical fractions (`\frac{a}{b}`), real `⇒` implication steps, structured *Given* tables, and concise verification checks.
- **Precision Engineering Diagrams & Mathematical Plots**: Automatically renders non-overlapping vector/canvas schematics alongside quantitative **Smith Charts**, **Bode Plots**, **Pole-Zero / s-plane plots**, **Polar/Nyquist plots**, and **XY / Semi-Log engineering curves**.
- **Full-Booklet Single-PDF Export**: Download individual PNG answer sheets or bundle all loaded questions (`Q.1, Q.2, Q.3, ...`) into one compiled multi-page PDF booklet via `jsPDF`.

---

## Key Features

- **Multimodal Paper & Question Ingestion**
  - Paste typed questions directly, upload up to 6 files (`PNG`, `JPG`, `WebP`, `PDF`, or Microsoft Word `.docx`), or import from a public Google Drive link (`/api/fetch-drive`).
  - Extracts embedded circuit diagrams and figures inside `.docx` files automatically via `mammoth`.
- **Two-Stage Smart Indexing & Streaming Solver**
  - Fast paper scan extracts individual questions, marks tags (`[4]`, `(4)`, `[4+6]`, etc.), and sub-parts into an interactive **Question Picker**, then streams solutions via Server-Sent Events (`/api/solve` & `/api/solve-question`).
- **Auto-Detected IOE Branch & Marks Scaling**
  - Supports **Civil (BCE)**, **Electrical (BEL)**, **Electronics & Communication (BEX / BEI)**, **Computer (BCT)**, **Mechanical (BME)**, **Automobile (BAM)**, **Chemical**, **Control & Instrumentation**, and **Mechatronics**.
  - Adapts solution depth across `2`, `4`, `5`, `6`, `8`, `10`, `12`, and `16` marks—plus an interactive **IOE Marking Guide** for both 60-mark and 80-mark 3-hour exams.
- **Mathematical Fidelity**
  - Preserves verbatim equations, stacked fractions, superscripts, subscripts, roots, and symbols across KaTeX (`MathBlock.tsx`) and handwritten canvas math (`handwrittenMath.ts`) without raw LaTeX leaks.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, KaTeX, jsPDF
- **Backend**: Node.js, Express, `tsx`, `@google/genai`, Mammoth (`.docx` parsing)

---

## Getting Started

### Prerequisites

- **Node.js** `>= 20.0.0`
- **npm** (or Bun/pnpm)
- A Google **Gemini API Key** (`GEMINI_API_KEY`)

### 1. Clone the repository

```bash
git clone https://github.com/<your-username>/ioe-solvemate.git
cd ioe-solvemate
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy `.env.example` to `.env` and add your API key:

```bash
cp .env.example .env
```

Edit `.env`:

```env
GEMINI_API_KEY="your-gemini-api-key"
APP_URL="http://localhost:3000"
PORT=3000
```

> **Security Note:** Never commit `.env` or expose `GEMINI_API_KEY` in client-side code. All Gemini requests are proxied server-side through Express (`/api/*`).

### 4. Run in development

```bash
npm run dev
```

The app and API server run together on **`http://localhost:3000`**.

### 5. Build and run for production

```bash
npm run build
NODE_ENV=production npm start
```

---

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Starts Express + Vite middleware dev server on port `3000` |
| `npm run build` | Builds the React frontend bundle into `dist/` |
| `npm start` | Starts the production Node/Express server (`server.ts`) |
| `npm run preview` | Previews the Vite production bundle |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run clean` | Removes `dist/` and compiled temporary files |

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `GEMINI_API_KEY` | Yes | — | Server-side API key used by `@google/genai` |
| `PORT` | No | `3000` | HTTP server port |
| `APP_URL` | No | `http://localhost:3000` | Public base URL of the running app |

---

## API Overview

- `GET /api/health` — Returns `{ "status": "ok" }` health status.
- `POST /api/solve` — Streams paper indexing and question solutions over Server-Sent Events (`text/event-stream`).
- `POST /api/solve-question` — Solves or re-solves a single indexed question into structured steps, equations, diagrams, and charts.
- `POST /api/fetch-drive` — Fetches publicly shared Google Drive PDFs/images/documents for ingestion.

---

## Project Structure

```text
.
├── .github/                  # Issue & PR templates
├── public/                   # Static public assets
├── src/
│   ├── components/           # UI views (Academic view, Sheet viewer, Question picker, Diagrams, KaTeX)
│   ├── types/                # TypeScript domain types for exam questions, diagrams & charts
│   ├── utils/                # Handwritten math/canvas renderer, PDF export, chart engines, layout solver
│   ├── App.tsx               # Main application shell & state orchestration
│   └── main.tsx              # React entry point
├── server.ts                 # Express API server + Gemini multimodal pipeline + Vite dev integration
├── index.html                # HTML entry with SEO & structured metadata
├── package.json              # Scripts, dependencies, and package metadata
├── .env.example              # Environment variable template
├── CONTRIBUTING.md           # Contribution workflow
├── CODE_OF_CONDUCT.md        # Community standards
├── SECURITY.md               # Vulnerability reporting policy
└── LICENSE                   # Apache License 2.0
```

---

## Contributing

Contributions, bug reports, and diagram/chart improvements are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) before opening an issue or pull request.

---

## License

Licensed under the **Apache License, Version 2.0** — see the [LICENSE](./LICENSE) file for full terms and conditions.
