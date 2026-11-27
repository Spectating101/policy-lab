import React from 'react';

export const CHECK_NAMES = Object.freeze({
  CLAIM_WITHIN_FILE: 'The amount is in the file',
  NOT_CLAIMED_ELSEWHERE: 'Not claimed anywhere else',
  MATCHES_INDEPENDENT_RECORD: 'Agrees with a second record',
  PHYSICALLY_POSSIBLE: 'The panels could make it',
  SITE_RECORDS: 'Installed before it produced',
});

export const STAMP_WORDS = Object.freeze({
  PASS: 'Passed',
  WARNING: 'Check',
  MISSING_EVIDENCE: 'Missing',
  BLOCK: 'Blocked',
});

export const OVERALL_WORDS = Object.freeze({
  PASS: 'Ready',
  WARNING: 'Check first',
  MISSING_EVIDENCE: 'Not ready',
  BLOCK: 'Does not balance',
});

/** A rubber-stamp result. The word always carries the meaning; colour only repeats it. */
export default function Stamp({ status, large = false, children }) {
  const tone = String(status || '').toLowerCase().replace('_evidence', '');
  return (
    <span className={`lg-stamp lg-stamp-${tone}${large ? ' lg-stamp-large' : ''}`}>
      {children || STAMP_WORDS[status] || status}
    </span>
  );
}
