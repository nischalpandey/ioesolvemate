# Contributing to IOE SolveMate

Thank you for helping improve **IOE SolveMate**! Contributions of all sizes—bug fixes, engineering diagram/chart enhancements, math rendering improvements, and documentation updates—are welcome.

## Development Workflow

1. **Fork & Clone** the repository and create a topic branch:
   ```bash
   git checkout -b fix/your-change-name
   ```
2. **Install Dependencies**:
   ```bash
   npm install
   ```
3. **Configure Local Environment**:
   Copy `.env.example` to `.env` and provide a valid `GEMINI_API_KEY`. Never commit `.env` or any API keys.
4. **Run Locally**:
   ```bash
   npm run dev
   ```
5. **Verify Before Submitting**:
   Make sure TypeScript type checking and the production Vite build pass cleanly:
   ```bash
   npm run lint
   npm run build
   ```

## Contribution Guidelines

- **Keep Secrets Out of Git**: Never commit `.env` files, personal API tokens, or private exam datasets.
- **Preserve Mathematical Formatting**: Equations should remain properly structured LaTeX/KaTeX with stacked fractions (`\frac{a}{b}`) and avoid raw LaTeX leaks in UI or handwritten canvas output.
- **Check Layout & Overlap**: When editing diagrams, charts, or handwritten sheet spacing, verify that labels, fractions, and answer boxes do not overlap.
- **Focused Pull Requests**: Keep PRs focused on a single bug fix or feature and reference any related issue.

## License

By contributing, you agree that your contributions will be licensed under the **Apache License, Version 2.0** (`LICENSE`).
