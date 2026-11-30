'use client';

import { useState } from 'react';
import { FiCheck, FiShare } from 'react-icons/fi';
import styles from '../sweeps.module.css';

/** The phone's own share sheet where there is one; otherwise copies the link. */
export function ShareSweepButton({ path, title }: { path: string; title: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = new URL(path, window.location.origin).toString();
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch { /* Clipboard blocked: nothing else to do. */ }
  }
  return <button type="button" className={styles.shareButton} onClick={share}>
    {copied ? <FiCheck aria-hidden="true" /> : <FiShare aria-hidden="true" />}{copied ? 'Link copied' : 'Share sweep'}
  </button>;
}
