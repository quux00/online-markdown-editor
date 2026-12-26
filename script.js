function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Each document gets its own localStorage entry, so several copies/tabs don't share notes.
// Name comes from ?doc=NAME, else from the file name (index2.html -> "index2").
// Plain index.html (or a server root) keeps the original key so existing notes are preserved.
function documentName() {
    const fromQuery = new URLSearchParams(location.search).get('doc');
    if (fromQuery) return fromQuery;
    const m = location.pathname.match(/([^\/\\]+?)(?:\.html?)?$/);
    const name = m ? decodeURIComponent(m[1]) : '';
    return name === 'index' ? '' : name;
}

const Editor = {
    config: {
        debounceDelay: 300,
        mathJaxProcessing: false,
        localStorageKey: 'markdownEditorContent' + (documentName() ? ':' + documentName() : ''),
        autosaveInterval: 5000,
    },
    state: {
        currentMathEngine: 'katex',
        currentMarkdownEngine: 'markdown-it',
        customCssVisible: false,
        lastText: '',
        lastRenderedHTML: '',
        mathJaxRunning: false,
        libsReady: {
            mathJax: false,
            katex: false,
            mermaid: false,
            hljs: false,
            markdownIt: false,
            marked: false
        },
        isInitialized: false,
        mathPlaceholders: {},
        isMobileView: false,
        currentMobilePane: 'editor',
        lastSavedTime: null,
        plainPaste: false,
    },
    elements: {
        textarea: null,
        previewContent: null,
        previewPane: null,
        toolbar: null,
        markdownItBtn: null,
        markedBtn: null,
        mathJaxBtn: null,
        kaTeXBtn: null,
        downloadBtn: null,
        downloadPdfBtn: null,
        downloadMdBtn: null,
        downloadTxtBtn: null,
        toggleCssBtn: null,
        customCssContainer: null,
        customCssInput: null,
        applyCssBtn: null,
        closeCssBtn: null,
        customStyleTag: null,
        buffer: null,
        showEditorBtn: null,
        showPreviewBtn: null,
        autosaveIndicator: null,
    },
    markdownItInstance: null,
    markedInstance: null,
    debouncedUpdate: null,
    autosaveTimer: null,

    Init: function () {
        this.getElements();
        this.createBufferElement();
        if (documentName()) document.title = documentName() + ' - ' + document.title;
        this.setupMarkdownRenderers();
        this.InitializeMermaid();
        this.debouncedUpdate = debounce(this.UpdatePreview.bind(this), this.config.debounceDelay);
        this.setupEventListeners();
        this.initializeResponsiveUI();
        this.setupAutosave();
        this.LoadFromLocalStorage();
        this.state.lastText = this.elements.textarea.value;

        // Immediate initial rendering (don't wait for library check)
        if (this.elements.textarea.value) {
            this.UpdatePreview(true); // Force update regardless of lastText comparison
        }

        this.CheckLibraries();
    },

    getElements: function () {
        this.elements.textarea = document.getElementById("markdown-input");
        this.elements.previewContent = document.getElementById("preview-content");
        this.elements.previewPane = document.getElementById("preview-pane");
        this.elements.toolbar = document.querySelector(".toolbar");
        this.elements.markdownItBtn = document.getElementById("btn-markdown-it");
        this.elements.markedBtn = document.getElementById("btn-marked");
        this.elements.mathJaxBtn = document.getElementById("btn-mathjax");
        this.elements.kaTeXBtn = document.getElementById("btn-katex");
        this.elements.downloadBtn = document.getElementById("btn-download");
        this.elements.downloadPdfBtn = document.getElementById("btn-download-pdf");
        this.elements.downloadMdBtn = document.getElementById("btn-download-md");
        this.elements.downloadTxtBtn = document.getElementById("btn-download-txt");
        this.elements.toggleCssBtn = document.getElementById("btn-toggle-css");
        this.elements.customCssContainer = document.getElementById("custom-css-container");
        this.elements.customCssInput = document.getElementById("custom-css-input");
        this.elements.applyCssBtn = document.getElementById("btn-apply-css");
        this.elements.closeCssBtn = document.getElementById("btn-close-css");
        this.elements.customStyleTag = document.getElementById("custom-styles-output");
        this.elements.showEditorBtn = document.getElementById("btn-show-editor");
        this.elements.showPreviewBtn = document.getElementById("btn-show-preview");
        this.elements.autosaveIndicator = document.getElementById("autosave-indicator");

        if (!this.elements.textarea || !this.elements.previewContent || !this.elements.previewPane) {
            console.error("Critical elements not found. Aborting initialization.");
            alert("Error initializing editor: Required elements missing.");
            return false;
        }
        return true;
    },

    createBufferElement: function () {
        this.elements.buffer = document.createElement('div');
        this.elements.buffer.id = "mathjax-buffer";
        this.elements.buffer.style.display = 'none';
        document.body.appendChild(this.elements.buffer);
    },

    setupMarkdownRenderers: function () {
        if (typeof markdownit !== 'function') {
            console.error("markdown-it library not loaded.");
            alert("Error initializing editor: markdown-it library failed to load.");
            return false;
        } else {
            this.state.libsReady.markdownIt = true;
        }

        this.markdownItInstance = window.markdownit({
            html: true,
            linkify: true,
            typographer: false, // true turns '' in math (g'') into curly quotes before KaTeX/MathJax sees it
            highlight: (str, lang) => this.handleCodeHighlighting(str, lang)
        });

        if (typeof markdownitFootnote === 'function') {
            this.markdownItInstance = this.markdownItInstance.use(markdownitFootnote);
        }

        if (typeof marked !== 'undefined') {
            this.state.libsReady.marked = true;
            marked.setOptions({
                renderer: new marked.Renderer(),
                highlight: (code, lang) => this.handleCodeHighlighting(code, lang),
                pedantic: false,
                gfm: true,
                breaks: false,
                sanitize: false,
                smartLists: true,
                smartypants: false,
                xhtml: false
            });
            this.markedInstance = marked;
        }
        return true;
    },

    handleCodeHighlighting: function (code, lang) {
        if (lang && lang === 'mermaid') {
            return `<pre class="mermaid">${this.EscapeHtml(code)}</pre>`;
        }
        if (lang && typeof hljs !== 'undefined' && hljs.getLanguage(lang)) {
            try {
                const highlightedCode = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
                return `<pre class="hljs language-${lang}"><code>${highlightedCode}</code></pre>`;
            } catch (e) {
                console.warn("Highlight.js error:", e);
            }
        }
        return `<pre class="hljs"><code>${this.markdownItInstance?.utils.escapeHtml(code) || code}</code></pre>`;
    },
    // Detect pasted LaTeX that has no delimiters yet and wrap it in single $...$.
    // A multi-line paste is wrapped ONCE around the whole block, not per line.
    // Convert \( ... \) and \[ ... \] (ChatGPT style) to Obsidian-style $...$ and $$...$$.
    // Code fences and inline code are left untouched.
    convertBracketMath: function(text) {
        if (!/\\[(\[]/.test(text)) return text;
        const parts = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/);
        for (let i = 0; i < parts.length; i += 2) {   // even indices = not code
            parts[i] = parts[i]
                // Display math: single-line stays on one line; multi-line gets $$ on its own lines.
                // (?<!\\) avoids matching the LaTeX line break "\\[2pt]".
                .replace(/(?<!\\)\\\[([\s\S]*?)(?<!\\)\\\]/g, (m, inner) => {
                    const body = inner.trim();
                    return body.includes('\n') ? `$$\n${body}\n$$` : `$$${body}$$`;
                })
                // Inline math: trim padding (Obsidian won't render "$ x $") and flatten newlines.
                .replace(/(?<!\\)\\\(([\s\S]*?)(?<!\\)\\\)/g, (m, inner) =>
                    `$${inner.trim().replace(/\s*\n\s*/g, ' ')}$`);
        }
        return parts.join('');
    },
    // Convert a Wolfram-style matrix list, e.g. {{2/21, 8/21}, {-5/21, 1/21}}, into a
    // $$ \begin{bmatrix} ... \end{bmatrix} $$ block. Only fires when the WHOLE paste is
    // one rectangular matrix with at least 2 cells made of simple entries (numbers,
    // symbols, + - * / ^ and parentheses), so JSON / template code is left alone.
    convertWolframMatrix: function(text) {
        const t = text.trim();
        if (!/^\{\s*\{[\s\S]*\}\s*\}$/.test(t)) return text;
        // Brace-aware parse: depth 1 = outer list, depth 2 = a row, deeper = braces inside an
        // entry (e.g. \sqrt{3}). Commas split rows/entries only at depths 1 and 2.
        const rows = [];
        let depth = 0, cur = '', cells = null;
        for (const ch of t) {
            if (ch === '{') {
                depth++;
                if (depth === 2) { cells = []; cur = ''; }
                else if (depth > 2) cur += ch;
            } else if (ch === '}') {
                if (depth === 2) { cells.push(cur.trim()); rows.push(cells); }
                else if (depth > 2) cur += ch;
                depth--;
                if (depth < 0) return text;
            } else if (ch === ',' && depth === 2) {
                cells.push(cur.trim()); cur = '';
            } else if (depth >= 2) {
                cur += ch;
            } else if (!/\s|,/.test(ch)) {
                return text;   // stray text outside the braces
            }
        }
        if (depth !== 0) return text;
        const cell = /^[\w\s+\-*\/^().\\{}]+$/;
        if (rows.some(r => r.some(c => !c || !cell.test(c)))) return text;
        const width = rows[0].length;
        if (rows.some(r => r.length !== width) || rows.length * width < 2) return text;
        const unparen = s => s.trim().replace(/^\((.*)\)$/, '$1');
        const tex = c => {
            c = c.replace(/\bsqrt\(([^()]*)\)/g, '\\sqrt{$1}');
            // Single top-level "/" (outside braces/parens) => \frac, keeping a leading minus out front.
            let d = 0, slash = -1, count = 0;
            for (let i = 0; i < c.length; i++) {
                const ch = c[i];
                if (ch === '{' || ch === '(') d++;
                else if (ch === '}' || ch === ')') d--;
                else if (ch === '/' && d === 0) { slash = i; count++; }
            }
            if (count === 1) {
                let num = c.slice(0, slash).trim(), den = c.slice(slash + 1).trim();
                let sign = '';
                if (num.startsWith('-')) { sign = '-'; num = num.slice(1).trim(); }
                if (num && den) return sign + '\\frac{' + unparen(num) + '}{' + unparen(den) + '}';
            }
            return c.replace(/\*/g, ' ');
        };
        const body = rows.map(r => r.map(tex).join(' & ')).join(' \\\\\n');
        return '$$\n\\begin{bmatrix}\n' + body + '\n\\end{bmatrix}\n$$';
    },
    processLatexPaste: function(text) {
        const matrix = this.convertWolframMatrix(text);
        if (matrix !== text) return matrix;
        const converted = this.convertBracketMath(text);
        if (converted !== text) return converted;
        const trimmed = text.trim();
        if (!trimmed) return text;
        const hasDelimiters =
            trimmed.startsWith('$') ||
            /\\[()\[\]]/.test(trimmed) ||  // \( \) \[ \]
            /\$[^$]*\$/.test(trimmed);     // already contains $...$
        const looksLikeLatex = /\\[a-zA-Z]+\b/.test(trimmed);
        if (hasDelimiters || !looksLikeLatex) return text;
        return `$${trimmed}$`;
    },

    setupEventListeners: function () {
        // Font size controls for the editor and preview panes (persisted in localStorage)
        const fontCfg = {
            editor:  { cssVar: '--editor-font-size', def: 15.4, min: 10,  max: 32, step: 1,    unit: 'px', key: 'markdownEditorFontEditor' },
            preview: { cssVar: '--preview-scale',    def: 1,    min: 0.6, max: 2,  step: 0.05, unit: '',   key: 'markdownEditorFontPreview' },
        };
        const fontValue = {};
        const applyFont = (kind, value, save) => {
            const cfg = fontCfg[kind];
            value = Math.min(cfg.max, Math.max(cfg.min, Math.round(value * 100) / 100));
            fontValue[kind] = value;
            document.documentElement.style.setProperty(cfg.cssVar, value + cfg.unit);
            if (save) {
                try {
                    if (value === cfg.def) localStorage.removeItem(cfg.key);
                    else localStorage.setItem(cfg.key, String(value));
                } catch (e) { /* localStorage unavailable */ }
            }
        };
        Object.keys(fontCfg).forEach((kind) => {
            let v = fontCfg[kind].def;
            try {
                const saved = parseFloat(localStorage.getItem(fontCfg[kind].key));
                if (!isNaN(saved)) v = saved;
            } catch (e) {}
            applyFont(kind, v, false);
        });
        document.querySelectorAll('[data-font]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const kind = btn.dataset.font;
                applyFont(kind, fontValue[kind] + Number(btn.dataset.dir) * fontCfg[kind].step, true);
            });
        });
        document.querySelectorAll('[data-font-reset]').forEach((el) => {
            el.addEventListener('click', () => {
                const kind = el.dataset.fontReset;
                applyFont(kind, fontCfg[kind].def, true);
            });
        });

        // Collapsible toolbar (state persisted in localStorage)
        const toolbarToggle = document.getElementById('btn-toolbar-toggle');
        const applyToolbarCollapsed = (collapsed) => {
            document.body.classList.toggle('toolbar-collapsed', collapsed);
            if (toolbarToggle) toolbarToggle.textContent = collapsed ? '▼' : '▲';
        };
        try {
            applyToolbarCollapsed(localStorage.getItem('markdownEditorToolbarCollapsed') === '1');
        } catch (e) { /* localStorage unavailable */ }
        if (toolbarToggle) {
            toolbarToggle.addEventListener('click', () => {
                const collapsed = !document.body.classList.contains('toolbar-collapsed');
                applyToolbarCollapsed(collapsed);
                try { localStorage.setItem('markdownEditorToolbarCollapsed', collapsed ? '1' : '0'); } catch (e) {}
            });
        }

        this.elements.textarea.addEventListener('input', () => {
            this.SaveToLocalStorage();
            this.debouncedUpdate();
        });

        // Typing $ with text selected wraps the selection in $...$ instead of replacing it.
        // The inner text stays selected, so typing $ again gives $$...$$.
        this.elements.textarea.addEventListener('keydown', (e) => {
            if (e.key !== '$' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
            const ta = this.elements.textarea;
            const start = ta.selectionStart, end = ta.selectionEnd;
            if (start === end) return;
            e.preventDefault();
            // insertText keeps the browser's undo history intact
            document.execCommand('insertText', false, '$' + ta.value.slice(start, end) + '$');
            ta.setSelectionRange(start + 1, end + 1);
        });

        // Ctrl/Cmd+Shift+V = paste as-is (no automatic $ wrapping)
        this.elements.textarea.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
                this.state.plainPaste = true;
            }
        });
        this.elements.textarea.addEventListener('keyup', () => { this.state.plainPaste = false; });

        this.elements.textarea.addEventListener('paste', (e) => {
            const clipboardData = e.clipboardData || window.clipboardData;
            const pastedText = clipboardData.getData('text/plain');
            const processedText = this.state.plainPaste
                ? pastedText
                : this.processLatexPaste(pastedText);
            this.state.plainPaste = false;

            // Prevent default paste and insert modified text
            e.preventDefault();
            document.execCommand('insertText', false, processedText);
            
            // Trigger update
            setTimeout(() => this.UpdatePreview(true), 0);
        });

        // Snippet hotkeys (slots 1-9, persisted in localStorage):
        //   Ctrl+Shift+<digit>  store the selected text in that slot
        //   Alt+Shift+<digit>   insert that slot's text (verbatim, no $ added)
        // Matched on e.code (physical key) because Option+digit types symbols on macOS.
        // Cmd+Shift+3/4/5 are macOS screenshot keys, so Control is used to define.
        const SNIPPET_KEY = 'markdownEditorSnippets';
        const loadSnippets = () => {
            try { return JSON.parse(localStorage.getItem(SNIPPET_KEY)) || {}; } catch (e) { return {}; }
        };
        const toast = (msg) => {
            let el = document.getElementById('snippet-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'snippet-toast';
                document.body.appendChild(el);
            }
            el.textContent = msg;
            el.classList.add('show');
            clearTimeout(toast.timer);
            toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
        };
        this.elements.textarea.addEventListener('keydown', (e) => {
            const m = /^Digit([1-9])$/.exec(e.code);
            if (!m || e.isComposing || e.metaKey || !e.shiftKey) return;
            const slot = m[1];
            const ta = this.elements.textarea;
            if (e.ctrlKey && !e.altKey) {
                e.preventDefault();
                const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
                if (!sel) { toast('Select some text first, then press Ctrl+Shift+' + slot + ' to store it'); return; }
                const snippets = loadSnippets();
                snippets[slot] = sel;
                try { localStorage.setItem(SNIPPET_KEY, JSON.stringify(snippets)); }
                catch (err) { toast('Could not save snippet (localStorage unavailable)'); return; }
                toast('Stored in slot ' + slot + ': ' + (sel.length > 40 ? sel.slice(0, 40) + '…' : sel));
            } else if (e.altKey && !e.ctrlKey) {
                e.preventDefault();
                const text = loadSnippets()[slot];
                if (!text) { toast('Slot ' + slot + ' is empty. Select text and press Ctrl+Shift+' + slot + ' to define it'); return; }
                document.execCommand('insertText', false, text);   // keeps undo history
            }
        });

        this.elements.markdownItBtn.addEventListener('click', () => this.SetMarkdownEngine('markdown-it'));
        this.elements.markedBtn.addEventListener('click', () => this.SetMarkdownEngine('marked'));
        this.elements.mathJaxBtn.addEventListener('click', () => this.SetMathEngine('mathjax'));
        this.elements.kaTeXBtn.addEventListener('click', () => this.SetMathEngine('katex'));
        this.elements.downloadPdfBtn.addEventListener('click', () => this.DownloadAs('pdf'));
        this.elements.downloadMdBtn.addEventListener('click', () => this.DownloadAs('md'));
        this.elements.downloadTxtBtn.addEventListener('click', () => this.DownloadAs('txt'));
        this.elements.toggleCssBtn.addEventListener('click', this.ToggleCustomCSS.bind(this));
        this.elements.applyCssBtn.addEventListener('click', this.ApplyCustomCSS.bind(this));
        this.elements.closeCssBtn.addEventListener('click', this.ToggleCustomCSS.bind(this));
    },

    initializeResponsiveUI: function () {
        this.CheckMobileView();
        window.addEventListener('resize', this.CheckMobileView.bind(this));

        if (this.elements.showEditorBtn && this.elements.showPreviewBtn) {
            this.elements.showEditorBtn.addEventListener('click', () => this.SetMobilePane('editor'));
            this.elements.showPreviewBtn.addEventListener('click', () => this.SetMobilePane('preview'));
        }

        this.ConnectMobileMenuButtons();
    },

    setupAutosave: function () {
        this.autosaveTimer = setInterval(() => {
            if (this.elements.textarea.value !== this.state.lastText) {
                this.SaveToLocalStorage();
                this.state.lastText = this.elements.textarea.value;
            }
        }, this.config.autosaveInterval);

        if (this.elements.autosaveIndicator) {
            this.updateAutosaveIndicator();
        }
    },

    updateAutosaveIndicator: function () {
        if (!this.elements.autosaveIndicator) return;

        const now = new Date();
        if (this.state.lastSavedTime) {
            const secondsAgo = Math.floor((now - this.state.lastSavedTime) / 1000);
            if (secondsAgo < 60) {
                this.elements.autosaveIndicator.textContent = `Saved ${secondsAgo}s ago`;
            } else {
                const minutesAgo = Math.floor(secondsAgo / 60);
                this.elements.autosaveIndicator.textContent = `Saved ${minutesAgo}m ago`;
            }
        } else {
            this.elements.autosaveIndicator.textContent = "Auto-saved";
        }
    },

    CheckLibraries: function () {
        if (typeof MathJax !== 'undefined' && MathJax.Hub) {
            this.state.libsReady.mathJax = true;
        }

        if (typeof katex !== 'undefined' && typeof renderMathInElement === 'function') {
            this.state.libsReady.katex = true;
        }

        if (typeof mermaid !== 'undefined' && typeof mermaid.mermaidAPI !== 'undefined') {
            this.state.libsReady.mermaid = true;
        }

        if (typeof hljs !== 'undefined') {
            this.state.libsReady.hljs = true;
        }

        if (this.AllLibrariesReady() && !this.state.isInitialized) {
            this.state.isInitialized = true;
            this.UpdatePreview(true); // Force update to ensure preview reflects current content
        } else if (!this.state.isInitialized) {
            setTimeout(() => this.CheckLibraries(), 300);
        }
    },

    AllLibrariesReady: function () {
        return (this.state.libsReady.markdownIt || this.state.libsReady.marked) &&
            (this.state.libsReady.mathJax || this.state.libsReady.katex);
    },

    InitializeMermaid: function () {
        if (typeof mermaid !== 'undefined') {
            try {
                mermaid.initialize({
                    startOnLoad: false,
                    theme: 'default',
                    securityLevel: 'strict',
                    fontFamily: 'sans-serif',
                    logLevel: 'fatal',
                });
                this.state.libsReady.mermaid = true;
            } catch (e) {
                console.error("Failed to initialize Mermaid:", e);
            }
        }
    },

    UpdatePreview: function (force = false) {
        const text = this.elements.textarea.value;
        if (!force && text === this.state.lastText && this.state.lastText !== '') return;

        try {
            const scrollPercent = this.elements.previewPane.scrollTop /
                (this.elements.previewPane.scrollHeight - this.elements.previewPane.clientHeight);

            if (this.state.currentMarkdownEngine === 'markdown-it' && this.state.libsReady.markdownIt) {
                this.state.lastRenderedHTML = this.RenderProtected(text, t => this.markdownItInstance.render(t));
                this.elements.previewContent.innerHTML = this.Sanitize(this.state.lastRenderedHTML);
                this.ProcessMath();
                this.ProcessMermaid();
            }
            else if (this.state.currentMarkdownEngine === 'marked' && this.state.libsReady.marked) {
                this.RenderWithMarked(text, scrollPercent);
                return;
            }
            else {
                // Try to use any available engine rather than showing error
                if (this.state.libsReady.markdownIt) {
                    this.state.lastRenderedHTML = this.RenderProtected(text, t => this.markdownItInstance.render(t));
                    this.elements.previewContent.innerHTML = this.Sanitize(this.state.lastRenderedHTML);
                    this.ProcessMath();
                    this.ProcessMermaid();
                } else if (this.state.libsReady.marked) {
                    this.RenderWithMarked(text, scrollPercent);
                    return;
                } else {
                    console.error("No valid markdown engine available");
                    this.elements.previewContent.innerHTML = '<p>Error: No valid markdown renderer available</p>';
                    return;
                }
            }

            this._restoreScrollPosition(scrollPercent);
            this.state.lastText = text;

        } catch (err) {
            console.error("Error during rendering:", err);
            this.elements.previewContent.innerHTML = `<p style='color: red; font-weight: bold;'>Error rendering preview. Check console for details.</p><pre>${this.EscapeHtml(err.stack || err.message)}</pre>`;
        }
    },

    RenderWithMarked: function (text, scrollPercent) {
        if (!this.elements.buffer) {
            this.createBufferElement();
        }

        if (this.state.currentMathEngine === 'mathjax') {
            try {
                if (!this.state.mathJaxRunning) {
                    this.state.mathJaxRunning = true;
                    const escapedText = this.EscapeHtml(text);
                    this.elements.buffer.innerHTML = escapedText;

                    MathJax.Hub.Queue(
                        ["resetEquationNumbers", MathJax.InputJax.TeX],
                        ["Typeset", MathJax.Hub, this.elements.buffer],
                        () => {
                            try {
                                const mathJaxProcessedHtml = this.elements.buffer.innerHTML;
                                const finalHtml = marked.parse(mathJaxProcessedHtml);
                                this.elements.previewContent.innerHTML = this.Sanitize(finalHtml);
                                this.ProcessMermaid();
                                this._restoreScrollPosition(scrollPercent);
                                this.state.lastText = text;
                            } catch (err) {
                                console.error("Error updating preview after MathJax:", err);
                                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error updating preview with MathJax.</p>`;
                            } finally {
                                this.state.mathJaxRunning = false;
                            }
                        }
                    );
                }
            } catch (err) {
                console.error("Error during MathJax+marked rendering:", err);
                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error rendering preview with MathJax.</p>`;
                this.state.mathJaxRunning = false;
            }
        } else {
            try {
                const html = this.RenderProtected(text, t => marked.parse(t));
                this.elements.previewContent.innerHTML = this.Sanitize(html);

                if (this.state.currentMathEngine === 'katex') {
                    this.ProcessMath();
                }

                this.ProcessMermaid();
                this._restoreScrollPosition(scrollPercent);
                this.state.lastText = text;
            } catch (err) {
                console.error("Error during standard marked rendering:", err);
                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error rendering preview with marked.</p>`;
            }
        }
    },

    _restoreScrollPosition: function (scrollPercent) {
        requestAnimationFrame(() => {
            const newScrollHeight = this.elements.previewPane.scrollHeight;
            const newScrollTop = scrollPercent * (newScrollHeight - this.elements.previewPane.clientHeight);
            if (isFinite(scrollPercent) && newScrollHeight > this.elements.previewPane.clientHeight) {
                this.elements.previewPane.scrollTop = newScrollTop;
            } else {
                this.elements.previewPane.scrollTop = 0;
            }
        });
    },

    ProcessMath: function () {
        if (!this.elements.previewContent) return;

        try {
            if (this.state.currentMathEngine === 'katex' && this.state.libsReady.katex) {
                if (typeof renderMathInElement === 'function') {
                    renderMathInElement(this.elements.previewContent, {
                        delimiters: [
                            { left: "$$", right: "$$", display: true },
                            { left: "\\[", right: "\\]", display: true },
                            { left: "$", right: "$", display: false },
                            { left: "\\(", right: "\\)", display: false }
                        ],
                        throwOnError: false
                    });
                }
            } else if (this.state.currentMathEngine === 'mathjax' && this.state.libsReady.mathJax) {
                if (typeof MathJax !== 'undefined' && MathJax.Hub) {
                    if (this.config.mathJaxProcessing) return;
                    this.config.mathJaxProcessing = true;
                    MathJax.Hub.Queue(
                        ["Typeset", MathJax.Hub, this.elements.previewContent],
                        () => { this.config.mathJaxProcessing = false; }
                    );
                }
            }
        } catch (err) {
            console.error(`Error processing math:`, err);
            const errorDiv = document.createElement('div');
            errorDiv.style.color = 'orange';
            errorDiv.textContent = `Math processing error. Check console.`;
            this.elements.previewContent.prepend(errorDiv);
        }
    },

    ProcessMermaid: function () {
        if (typeof mermaid === 'undefined' || !this.elements.previewContent) return;

        const mermaidBlocks = this.elements.previewContent.querySelectorAll('pre.mermaid');
        if (mermaidBlocks.length === 0) return;

        try {
            mermaid.init(undefined, mermaidBlocks);
        } catch (err) {
            console.error("Error initializing mermaid diagrams:", err);
            mermaidBlocks.forEach((block, index) => {
                try {
                    const container = document.createElement('div');
                    container.className = 'mermaid-diagram';
                    const code = this.UnescapeHtml(block.textContent || "").trim();
                    container.textContent = code;

                    if (block.parentNode) {
                        block.parentNode.replaceChild(container, block);
                        mermaid.init(undefined, container);
                    }
                } catch (blockErr) {
                    console.error(`Error rendering mermaid block ${index}:`, blockErr);
                    const errorDiv = document.createElement('div');
                    errorDiv.className = 'mermaid-error';
                    errorDiv.innerHTML = `
                        <strong>Mermaid Diagram Error</strong><br>
                        <p>There was a problem rendering this diagram. Check your syntax.</p>
                        <details>
                            <summary>View Error Details</summary>
                            <pre>${this.EscapeHtml(blockErr.message || String(blockErr))}</pre>
                        </details>
                        <details>
                            <summary>View Diagram Source</summary>
                            <pre>${this.EscapeHtml(block.textContent || "")}</pre>
                        </details>
                    `;
                    if (block.parentNode) {
                        block.parentNode.replaceChild(errorDiv, block);
                    }
                }
            });
        }
    },

    CheckMobileView: function () {
        const wasMobile = this.state.isMobileView;
        this.state.isMobileView = window.innerWidth <= 768;

        if (wasMobile !== this.state.isMobileView) {
            if (this.state.isMobileView) {
                this.SetMobilePane(this.state.currentMobilePane);
            } else {
                if (this.elements.textarea && this.elements.textarea.parentElement) {
                    this.elements.textarea.parentElement.style.display = 'flex';
                }
                if (this.elements.previewPane) {
                    this.elements.previewPane.style.display = 'flex';
                }
            }
        }
    },

    SetMobilePane: function (pane) {
        if (!this.state.isMobileView) return;

        this.state.currentMobilePane = pane;

        if (this.elements.showEditorBtn && this.elements.showPreviewBtn) {
            this.elements.showEditorBtn.classList.toggle('active', pane === 'editor');
            this.elements.showPreviewBtn.classList.toggle('active', pane === 'preview');
        }

        if (this.elements.textarea && this.elements.textarea.parentElement) {
            this.elements.textarea.parentElement.style.display = pane === 'editor' ? 'flex' : 'none';
        }

        if (this.elements.previewPane) {
            this.elements.previewPane.style.display = pane === 'preview' ? 'flex' : 'none';
        }

        if (pane === 'preview') {
            this.UpdatePreview();
        }
    },

    SetMarkdownEngine: function (engine) {
        if (engine !== this.state.currentMarkdownEngine) {
            this.state.currentMarkdownEngine = engine;
            this.elements.markdownItBtn.classList.toggle('active', engine === 'markdown-it');
            this.elements.markedBtn.classList.toggle('active', engine === 'marked');
            
            // Update mobile buttons
            const mobileMarkdownItBtn = document.getElementById('btn-markdown-it-mobile');
            const mobileMarkedBtn = document.getElementById('btn-marked-mobile');
            if (mobileMarkdownItBtn && mobileMarkedBtn) {
                mobileMarkdownItBtn.classList.toggle('active', engine === 'markdown-it');
                mobileMarkedBtn.classList.toggle('active', engine === 'marked');
            }
            
            this.state.lastText = '';
            this.UpdatePreview();
        }
    },

    SetMathEngine: function (engine) {
        if (engine !== this.state.currentMathEngine) {
            this.state.currentMathEngine = engine;
            this.elements.mathJaxBtn.classList.toggle('active', engine === 'mathjax');
            this.elements.kaTeXBtn.classList.toggle('active', engine === 'katex');
            
            // Update mobile buttons
            const mobileMathJaxBtn = document.getElementById('btn-mathjax-mobile');
            const mobileKaTeXBtn = document.getElementById('btn-katex-mobile');
            if (mobileMathJaxBtn && mobileKaTeXBtn) {
                mobileMathJaxBtn.classList.toggle('active', engine === 'mathjax');
                mobileKaTeXBtn.classList.toggle('active', engine === 'katex');
            }
            
            this.state.lastText = '';
            this.UpdatePreview();
        }
    },

    ToggleCustomCSS: function () {
        this.state.customCssVisible = !this.state.customCssVisible;
        this.elements.customCssContainer.style.display = this.state.customCssVisible ? 'flex' : 'none';
        this.elements.toggleCssBtn.textContent = this.state.customCssVisible ? 'Hide CSS' : 'Custom CSS';

        if (this.state.customCssVisible) {
            try {
                const savedCSS = localStorage.getItem('markdownEditorCustomCSS');
                if (savedCSS && this.elements.customCssInput.value === '') {
                    this.elements.customCssInput.value = savedCSS;
                    this.elements.customStyleTag.innerHTML = savedCSS;
                }
            } catch (err) {
                console.error("Error loading custom CSS:", err);
            }
            this.elements.customCssInput.focus();
        }
    },

    ApplyCustomCSS: function () {
        const css = this.elements.customCssInput.value;
        this.elements.customStyleTag.innerHTML = css;
        try {
            localStorage.setItem('markdownEditorCustomCSS', css);
        } catch (err) {
            console.error("Error saving custom CSS:", err);
        }
    },

    DownloadAs: function (format) {
        const text = this.state.lastText;
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `markdown_export_${timestamp}.${format}`;

        if (format === 'txt' || format === 'md') {
            const blob = new Blob([text], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
            this._triggerDownload(blob, filename);
        } else if (format === 'pdf') {
            this._generatePdf(filename);
        }
    },

    _triggerDownload: function (blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 100);
    },

    _generatePdf: async function (filename) {
        if (typeof html2canvas === 'undefined' || typeof jspdf === 'undefined') {
            alert('PDF generation libraries not loaded yet. Please try again in a moment.');
            return;
        }

        const previewContent = this.elements.previewContent;
        if (!previewContent) return;

        const downloadBtn = this.elements.downloadPdfBtn || document.getElementById('btn-download-pdf-mobile');
        if (downloadBtn) {
            downloadBtn.textContent = 'Generating...';
            downloadBtn.disabled = true;
        }

        try {
            const printContainer = document.createElement('div');
printContainer.className = 'pdf-container';
printContainer.innerHTML = previewContent.innerHTML;

// 💥 Force inline span layout for all h1s (PDF workaround)
printContainer.querySelectorAll("h1").forEach(h => {
    const text = h.textContent;
    h.innerHTML = ''; // clear
    text.split(' ').forEach(word => {
        const span = document.createElement('span');
        span.textContent = word + ' ';
        span.style.display = 'inline-block';
        span.style.marginRight = '0.25em';
        h.appendChild(span);
    });
    h.style.fontFamily = "Arial, sans-serif";
    h.style.fontSize = "24pt";
    h.style.fontWeight = "bold";
});
            printContainer.style.width = '650px';
            printContainer.style.backgroundColor = 'white';
            printContainer.style.color = 'black';
            printContainer.style.padding = '40px';
            printContainer.style.fontSize = '12pt';
            printContainer.style.lineHeight = '1.4';
            printContainer.style.position = 'absolute';
            printContainer.style.top = '0';
            printContainer.style.left = '-9999px';
            document.body.appendChild(printContainer);

            if (this.state.currentMathEngine === 'mathjax' && typeof MathJax !== 'undefined') {
                await new Promise((resolve) => {
                    MathJax.Hub.Queue(["Typeset", MathJax.Hub, printContainer], resolve);
                });
                await new Promise(resolve => setTimeout(resolve, 500));
            }

            const codeBlocks = printContainer.querySelectorAll('pre, code');
            codeBlocks.forEach(block => {
                block.style.fontSize = '10pt';
                block.style.overflow = 'hidden';
                block.style.whiteSpace = 'pre-wrap';
                block.style.wordWrap = 'break-word';
                block.style.border = '1px solid #ccc';
                block.style.padding = '8px';
                block.style.borderRadius = '3px';
                block.style.backgroundColor = '#f8f8f8';
            });

            const { jsPDF } = jspdf;
            const pdf = new jsPDF('p', 'pt', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const margin = 40;
            const contentWidth = pageWidth - (margin * 2);
            const pdfOptions = {
                scale: 2,
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                logging: false,
            };

            const canvas = await html2canvas(printContainer, pdfOptions);
            const imgData = canvas.toDataURL('image/jpeg', 0.95);
            const imgWidth = contentWidth;
            const ratio = canvas.height / canvas.width;
            const imgHeight = contentWidth * ratio;

            const pageInnerHeight = pageHeight - (margin * 2);
            let heightLeft = imgHeight;
            let position = margin;
            let pageCount = 1;

            pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
            heightLeft -= pageInnerHeight;

            while (heightLeft > 0) {
                pageCount++;
                position = heightLeft - imgHeight + margin;
                pdf.addPage();
                pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
                heightLeft -= pageInnerHeight;
            }

            pdf.save(filename);
            document.body.removeChild(printContainer);

        } catch (error) {
            console.error("Error generating PDF:", error);
            alert(`Error generating PDF: ${error.message || 'Unknown error'}`);
        } finally {
            if (downloadBtn) {
                downloadBtn.textContent = 'Save as PDF';
                downloadBtn.disabled = false;
            }
        }
    },

    // Markdown processors treat `\\` as an escaped backslash, which destroys LaTeX row
    // separators (e.g. in matrices). Swap math spans for placeholders before the
    // markdown pass and put them back (HTML-escaped) afterwards. Code is left alone.
    RenderProtected: function (text, renderFn) {
        const store = [];
        const re = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\[\s\S]|[^$\\\n]|\n(?!\s*\n))+?(?<!\s)\$(?!\d)/g;
        // alternatives: code (skipped) | $$..$$ | \[..\] | \(..\) | $..$ (no space inside edges, not before a digit)
        const protectedText = text.replace(re, (m) => {
            if (m.startsWith('`') || m.startsWith('~~~')) return m;
            store.push(m);
            return `MDMATH${store.length - 1}MDEND`;
        });
        const html = renderFn(protectedText);
        return html.replace(/MDMATH(\d+)MDEND/g, (_, i) => this.EscapeHtml(store[Number(i)]));
    },

    // Strip scripts, event handlers, etc. from rendered markdown before it hits the DOM.
    Sanitize: function (html) {
        if (typeof DOMPurify === 'undefined') {
            console.error("DOMPurify not loaded; refusing to render unsanitized HTML");
            return '';
        }
        return DOMPurify.sanitize(html);
    },

    EscapeHtml: function (str) {
        if (!str) return "";
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    UnescapeHtml: function (str) {
        if (!str) return "";
        try {
            const doc = new DOMParser().parseFromString(str, 'text/html');
            return doc.documentElement.textContent || "";
        } catch (e) {
            console.error("Error unescaping HTML:", e);
            return str;
        }
    },

    ConnectMobileMenuButtons: function () {
        const mobileButtons = {
            markdownIt: document.getElementById('btn-markdown-it-mobile'),
            marked: document.getElementById('btn-marked-mobile'),
            mathjax: document.getElementById('btn-mathjax-mobile'),
            katex: document.getElementById('btn-katex-mobile'),
            downloadPdf: document.getElementById('btn-download-pdf-mobile'),
            downloadMd: document.getElementById('btn-download-md-mobile'),
            downloadTxt: document.getElementById('btn-download-txt-mobile'),
            toggleCss: document.getElementById('btn-toggle-css-mobile'),
        };

        const mobileMenu = document.getElementById('mobile-menu');
        const hamburgerBtn = document.getElementById('mobile-hamburger');

        const closeMenu = () => {
            if (mobileMenu && hamburgerBtn) {
                mobileMenu.classList.remove('open');
                hamburgerBtn.classList.remove('active');
            }
        };

        if (mobileButtons.markdownIt && mobileButtons.marked) {
            mobileButtons.markdownIt.addEventListener('click', () => {
                this.SetMarkdownEngine('markdown-it');
                closeMenu();
            });

            mobileButtons.marked.addEventListener('click', () => {
                this.SetMarkdownEngine('marked');
                closeMenu();
            });
        }

        if (mobileButtons.mathjax && mobileButtons.katex) {
            mobileButtons.mathjax.addEventListener('click', () => {
                this.SetMathEngine('mathjax');
                closeMenu();
            });

            mobileButtons.katex.addEventListener('click', () => {
                this.SetMathEngine('katex');
                closeMenu();
            });
        }

        if (mobileButtons.downloadPdf) {
            mobileButtons.downloadPdf.addEventListener('click', () => {
                this.DownloadAs('pdf');
                closeMenu();
            });
        }

        if (mobileButtons.downloadMd) {
            mobileButtons.downloadMd.addEventListener('click', () => {
                this.DownloadAs('md');
                closeMenu();
            });
        }

        if (mobileButtons.downloadTxt) {
            mobileButtons.downloadTxt.addEventListener('click', () => {
                this.DownloadAs('txt');
                closeMenu();
            });
        }

        if (mobileButtons.toggleCss) {
            mobileButtons.toggleCss.addEventListener('click', () => {
                this.ToggleCustomCSS();
                closeMenu();
            });
        }
    },

    SaveToLocalStorage: function () {
        try {
            const content = this.elements.textarea.value;
            localStorage.setItem(this.config.localStorageKey, content);
            this.state.lastSavedTime = new Date();
            this.updateAutosaveIndicator();
        } catch (err) {
            console.error("Error saving to localStorage:", err);
        }
    },

    LoadFromLocalStorage: function () {
        try {
            const savedContent = localStorage.getItem(this.config.localStorageKey);
            if (savedContent) {
                this.elements.textarea.value = savedContent;
                // We'll update the preview in Init after setting lastText
            }

            const savedCSS = localStorage.getItem('markdownEditorCustomCSS');
            if (savedCSS && this.elements.customStyleTag) {
                this.elements.customStyleTag.innerHTML = savedCSS;
                if (this.elements.customCssInput) {
                    this.elements.customCssInput.value = savedCSS;
                }
            }
        } catch (err) {
            console.error("Error loading from localStorage:", err);
        }
    },
};

document.addEventListener('DOMContentLoaded', () => {
    Editor.Init();
});

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(() => {
        if (!Editor.state.isInitialized) {
            Editor.Init();
        }
    }, 1);
}
// Draggable divider between the editor and preview panes (desktop only).
(function () {
    const KEY = 'markdownEditorSplitPct';
    const MIN = 10, MAX = 90;
    function setup() {
        const divider = document.getElementById('pane-divider');
        const editor = document.getElementById('editor-pane');
        const container = document.querySelector('.container');
        if (!divider || !editor || !container) return;

        function apply(pct) {
            if (pct === null) {
                editor.style.flex = '';
            } else {
                editor.style.flex = '0 0 ' + pct + '%';
            }
        }
        const saved = parseFloat(localStorage.getItem(KEY));
        if (isFinite(saved) && saved >= MIN && saved <= MAX) apply(saved);

        let pct = null;
        divider.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            divider.setPointerCapture(e.pointerId);
            divider.classList.add('dragging');
            document.body.classList.add('pane-resizing');
        });
        divider.addEventListener('pointermove', (e) => {
            if (!divider.classList.contains('dragging')) return;
            const rect = container.getBoundingClientRect();
            pct = Math.min(MAX, Math.max(MIN, ((e.clientX - rect.left) / rect.width) * 100));
            apply(pct);
        });
        const end = () => {
            if (!divider.classList.contains('dragging')) return;
            divider.classList.remove('dragging');
            document.body.classList.remove('pane-resizing');
            if (pct !== null) localStorage.setItem(KEY, pct.toFixed(2));
        };
        divider.addEventListener('pointerup', end);
        divider.addEventListener('pointercancel', end);
        divider.addEventListener('dblclick', () => {
            pct = null;
            apply(null);
            localStorage.removeItem(KEY);
        });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setup);
    } else {
        setup();
    }
})();
