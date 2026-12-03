import type { ReactNode } from 'react';

import styles from './safari.module.css';

export function SafariScreen({ domain, children }: { domain: string; children: ReactNode }) {
  return (
    <div className={styles.browser}>
      <div className={styles.page}>{children}</div>
      <div className={styles.chrome} aria-hidden="true">
        <span className={styles.address}>
          <span className={styles.aa}>
            <small>A</small>A
          </span>
          <span className={styles.domain}>
            <LockIcon />
            {domain}
          </span>
          <ReloadIcon />
        </span>
        <span className={styles.toolbar}>
          <BackIcon />
          <ForwardIcon />
          <ShareIcon />
          <BookIcon />
          <TabsIcon />
        </span>
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 12 16" className={styles.lock}>
      <rect x="1" y="7" width="10" height="8" rx="2" />
      <path d="M3.5 7V5a2.5 2.5 0 0 1 5 0v2" className={styles.stroke} />
    </svg>
  );
}

function ReloadIcon() {
  return (
    <svg viewBox="0 0 20 20" className={styles.icon}>
      <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.7h-3.7" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 14 22" className={styles.tool}>
      <path d="M11 2 2.5 11 11 20" />
    </svg>
  );
}

function ForwardIcon() {
  return (
    <svg viewBox="0 0 14 22" className={`${styles.tool} ${styles.disabled}`}>
      <path d="m3 2 8.5 9L3 20" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 20 26" className={styles.tool}>
      <path d="M6.5 9H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2h-2.5M10 16V1.5M5.8 5.6 10 1.5l4.2 4.1" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg viewBox="0 0 26 22" className={styles.tool}>
      <path d="M13 4.5C10.8 2.6 7.4 2 2 2.2v16.3c5.4-.2 8.8.4 11 2.3 2.2-1.9 5.6-2.5 11-2.3V2.2c-5.4-.2-8.8.4-11 2.3Zm0 0v16.3" />
    </svg>
  );
}

function TabsIcon() {
  return (
    <svg viewBox="0 0 24 24" className={styles.tool}>
      <rect x="2" y="6" width="16" height="16" rx="3" />
      <path d="M6 2h13a3 3 0 0 1 3 3v13" />
    </svg>
  );
}
