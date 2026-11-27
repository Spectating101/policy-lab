import React, { useState } from 'react';

/** Commands or code, wrapped so nothing is clipped, with a copy button that reports its result. */
export default function CodeBlock({ code, label }) {
  const [state, setState] = useState('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2000);
  };
  return (
    <figure className="pg-codeblock" aria-label={label}>
      <button type="button" className="pg-copy" onClick={copy}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed: select the text' : 'Copy'}
      </button>
      <span className="visually-hidden" role="status" aria-live="polite">
        {state === 'copied' ? `${label} copied` : state === 'failed' ? 'Copy failed' : ''}
      </span>
      <pre className="pg-code"><code>{code}</code></pre>
    </figure>
  );
}
