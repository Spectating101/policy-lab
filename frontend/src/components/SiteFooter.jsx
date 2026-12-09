import React from 'react';
import { GITHUB_REPO, QUESTION_URL } from '../constants/contracts';

const DOCS = Object.freeze([
  ['Public-interest statement', 'PUBLIC_INTEREST.txt'],
  ['Governance', 'GOVERNANCE.txt'],
  ['Privacy', 'PRIVACY.txt'],
  ['Security', 'SECURITY.txt'],
  ['Code of conduct', 'CODE_OF_CONDUCT.txt'],
  ['Licence (MIT)', 'LICENSE.txt'],
]);

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>
        Policy Lab is open research software. It is not a token, a financial product, or legal or investment advice,
        and it does not hold funds.
      </p>
      <nav aria-label="Project documents">
        <a href="#archive">Earlier tools</a>
        {DOCS.map(([label, file]) => (
          <a key={file} href={`research/project/${file}`} target="_blank" rel="noreferrer">{label}</a>
        ))}
        <a href="third-party-notices.txt" target="_blank" rel="noreferrer">Font licences</a>
        <a href={GITHUB_REPO} target="_blank" rel="noreferrer">Source code</a>
        <a href={QUESTION_URL} target="_blank" rel="noreferrer">Ask a question or send data</a>
      </nav>
    </footer>
  );
}
