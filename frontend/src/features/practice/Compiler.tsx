import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Code2, Play, RotateCcw, Terminal } from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import Editor from '@monaco-editor/react';
import type { CompilerResult, LanguageChoice, PracticeLanguage } from '../../../../shared/src/types/practice';
import { api, errorMessage } from '../../app/api';
import { useTheme } from '../../app/theme';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Tabs } from '../../ui/Tabs';
import { Spinner } from '../../ui/Spinner';
import { editorTheme } from './monaco';
import './practice.css';

const templates: Record<PracticeLanguage, string> = {
  javascript: 'console.log("Hello, world!");\n',
  typescript: 'const message: string = "Hello, world!";\nconsole.log(message);\n',
  python: 'print("Hello, world!")\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, world!");\n    }\n}\n',
  cpp: '#include <iostream>\n\nint main() {\n    std::cout << "Hello, world!\\n";\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    puts("Hello, world!");\n    return 0;\n}\n',
};

export default function Compiler() {
  const { theme } = useTheme();
  const [languages, setLanguages] = useState<LanguageChoice[]>([]);
  const [language, setLanguage] = useState<PracticeLanguage>('javascript');
  const [drafts, setDrafts] = useState<Partial<Record<PracticeLanguage, string>>>({});
  const [stdin, setStdin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CompilerResult | null>(null);
  const [error, setError] = useState('');
  const [languageError, setLanguageError] = useState('');
  const [revision, setRevision] = useState(0);
  const [consoleTab, setConsoleTab] = useState<'input' | 'output'>('input');

  useEffect(() => {
    const controller = new AbortController();
    setLanguageError('');
    api.get<{ languages: LanguageChoice[] }>('/practice/languages', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setLanguages(data.languages); })
      .catch((reason) => {
        if (!controller.signal.aborted) setLanguageError(errorMessage(reason, 'Could not load compiler languages.'));
      });
    return () => controller.abort();
  }, [revision]);

  const choice = languages.find((item) => item.key === language);
  const code = drafts[language] ?? templates[language];
  async function runProgram() {
    if (busy || !choice || !code.trim()) return;
    setBusy(true);
    setError('');
    setResult(null);
    setConsoleTab('output');
    try {
      const { data } = await api.post<CompilerResult>('/practice/compiler/run', { language, code, stdin }, { timeout: 100_000 });
      setResult(data);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not run your program. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const runRef = useRef(runProgram);
  runRef.current = runProgram;
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      // Monaco owns Ctrl/Cmd+Enter inside the editor and is bound through onMount below.
      const target = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || target?.closest('.monaco-editor')) return;
      event.preventDefault();
      void runRef.current();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const outputStatus = result?.status === 'Finished'
    ? <strong className="is-ok">Finished</strong>
    : result ? <strong className="is-bad">{result.status}</strong> : null;

  return (
    <main className="compiler-workspace" data-testid="compiler-page">
      <header className="compiler-workspace__header">
        <div className="compiler-workspace__heading">
          <h1>Compiler</h1>
          <p>A scratchpad for quick programs. Standard input goes to your process; stdout and diagnostics land below.</p>
        </div>
        <div className="compiler-workspace__actions">
          <Button
            variant="primary"
            type="submit"
            form="compiler-form"
            icon={<Play size={15} />}
            loading={busy}
            disabled={!choice || !code.trim()}
            aria-keyshortcuts="Control+Enter"
          >
            Run code
          </Button>
        </div>
      </header>
      <form id="compiler-form" className="compiler-workspace__body" onSubmit={(event) => { event.preventDefault(); void runProgram(); }}>
        <Group orientation="vertical" className="compiler-panels">
          <Panel id="compiler-editor" defaultSize="68%" minSize="30%">
            <section className="compiler-pane" aria-label="Code editor">
              <div className="editor-toolbar">
                <div className="editor-toolbar__group">
                  <Code2 size={16} aria-hidden="true" className="muted" />
                  <span className="editor-language-wrap">
                    <select
                      className="editor-language"
                      aria-label="Compiler language"
                      disabled={busy || !languages.length}
                      value={language}
                      onChange={(event) => {
                        setLanguage(event.target.value as PracticeLanguage);
                        setResult(null);
                        setError('');
                      }}
                    >
                      {languages.length ? languages.map((item) => <option key={item.key} value={item.key}>{item.label}</option>) : <option value="javascript">JavaScript</option>}
                    </select>
                    <ChevronDown size={13} aria-hidden="true" />
                  </span>
                </div>
                <div className="editor-toolbar__group">
                  <IconButton
                    label="Reset program"
                    size="sm"
                    disabled={busy || !choice}
                    onClick={() => {
                      setDrafts((items) => ({ ...items, [language]: templates[language] }));
                      setResult(null);
                      setError('');
                    }}
                  >
                    <RotateCcw size={16} />
                  </IconButton>
                </div>
              </div>
              <div className="editor-container">
                <Editor
                  height="100%"
                  language={choice?.editor ?? 'javascript'}
                  path={'compiler:' + language}
                  value={code}
                  theme={editorTheme(theme)}
                  onChange={(value) => setDrafts((items) => ({ ...items, [language]: value ?? '' }))}
                  onMount={(editor, monaco) => {
                    // Override Monaco's default insertLineAfter binding instead of racing it from window.
                    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void runRef.current());
                  }}
                  options={{
                    automaticLayout: true,
                    minimap: { enabled: false },
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: 14,
                    tabSize: choice?.indentSize ?? 2,
                    padding: { top: 14 },
                    readOnly: busy,
                    ariaLabel: 'Program source',
                    scrollBeyondLastLine: false,
                    smoothScrolling: true,
                    cursorBlinking: 'smooth',
                    cursorSmoothCaretAnimation: 'on',
                    renderLineHighlight: 'line',
                    lineNumbersMinChars: 3,
                    glyphMargin: false,
                    overviewRulerBorder: false,
                    hideCursorInOverviewRuler: true,
                    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
                  }}
                />
              </div>
            </section>
          </Panel>
          <Separator className="resize-handle horizontal" aria-label="Resize editor and output" />
          <Panel id="compiler-console" minSize="18%">
            <section className="compiler-pane" aria-label="Program input and output">
              {languageError && (
                <div className="compiler-output" role="alert">
                  <p className="error">{languageError}</p>
                  <Button size="sm" variant="secondary" onClick={() => setRevision((value) => value + 1)}>Retry languages</Button>
                </div>
              )}
              <Tabs
                ariaLabel="Compiler console"
                value={consoleTab}
                onChange={(id) => setConsoleTab(id as 'input' | 'output')}
                items={[
                  {
                    id: 'input',
                    label: <><Terminal size={14} aria-hidden="true" /> Input</>,
                    content: (
                      <div className="compiler-stdin">
                        <label htmlFor="compiler-stdin">Standard input</label>
                        <textarea
                          id="compiler-stdin"
                          spellCheck={false}
                          rows={5}
                          maxLength={20_000}
                          disabled={busy}
                          value={stdin}
                          onChange={(event) => setStdin(event.target.value)}
                          placeholder="Anything you want to send to the program’s stdin."
                        />
                      </div>
                    ),
                  },
                  {
                    id: 'output',
                    label: <><Terminal size={14} aria-hidden="true" /> Output</>,
                    content: (
                      <div className="compiler-output" data-testid="compiler-output" aria-live="polite">
                        {busy && <p className="console-busy" role="status"><Spinner size={16} /> Running your program…</p>}
                        {!busy && !result && !error && <p className="compiler-output__empty">Run code to see its output.</p>}
                        {error && (
                          <div className={'verdict ' + (/runner|unavailable|not configured|not available/i.test(error) ? 'verdict--warning' : 'verdict--danger')} role="alert">
                            <div className="verdict__copy">
                              <h3 className="verdict__title">{/runner|unavailable|not configured|not available/i.test(error) ? 'Code runner unavailable' : 'Could not run'}</h3>
                              <p className="verdict__sub">{error}</p>
                            </div>
                          </div>
                        )}
                        {result && (
                          <>
                            <div className="compiler-output__status">
                              {outputStatus}
                              {result.time !== null && <span className="compiler-output__meta">{Math.round(result.time * 1000)} ms</span>}
                              {result.memory !== null && <span className="compiler-output__meta">{result.memory.toLocaleString()} KB</span>}
                            </div>
                            {(result.stdout || result.status === 'Finished') && (
                              <>
                                <h3>Standard output</h3>
                                <pre aria-label="Standard output">{result.stdout || 'No output'}</pre>
                              </>
                            )}
                            {result.stderr && (
                              <>
                                <h3>Standard error</h3>
                                <pre className="is-error">{result.stderr}</pre>
                              </>
                            )}
                            {result.compileOutput && (
                              <>
                                <h3>Compiler diagnostics</h3>
                                <pre className="is-error">{result.compileOutput}</pre>
                              </>
                            )}
                            {result.truncated && <p className="result-footnote">Output exceeded the display limit.</p>}
                          </>
                        )}
                      </div>
                    ),
                  },
                ]}
                panelClassName="compiler-console-panel"
                data-testid="compiler-console-tabs"
              />
            </section>
          </Panel>
        </Group>
      </form>
    </main>
  );
}
