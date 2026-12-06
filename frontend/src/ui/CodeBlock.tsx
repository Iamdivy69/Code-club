import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cx } from './utils';

export interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  copyable?: boolean;
  maxHeight?: string;
  className?: string;
  'data-testid'?: string;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  try {
    area.select();
    const copied = document.execCommand('copy');
    if (!copied) throw new Error('Copy is unavailable in this browser.');
  } finally {
    document.body.removeChild(area);
  }
}

/** Theme-aware code surface with a copy affordance and a keyboard-scrollable pre. */
export function CodeBlock({
  code,
  language,
  filename,
  copyable = true,
  maxHeight = '420px',
  className,
  'data-testid': testId,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  async function copy() {
    try {
      await copyText(code);
      setCopied(true);
      setFailed(false);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  }

  return (
    <figure className={cx('cc-codeblock', className)} data-testid={testId}>
      {(filename || language || copyable) && (
        <figcaption className="cc-codeblock__head">
          <span className="cc-codeblock__meta">
            {filename && <span className="cc-codeblock__filename">{filename}</span>}
            {language && <span className="cc-codeblock__language">{language}</span>}
          </span>
          {copyable && (
            <button type="button" className="cc-codeblock__copy" onClick={() => void copy()} aria-label="Copy code">
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </figcaption>
      )}
      <pre className="cc-codeblock__pre" style={{ maxHeight }} tabIndex={0} aria-label={language ? `${language} code` : 'Code'}>
        <code>{code}</code>
      </pre>
      <span className="sr-only" role="status" aria-live="polite">{copied ? 'Code copied to the clipboard.' : failed ? 'Copy failed. Select the code and copy it manually.' : ''}</span>
    </figure>
  );
}
