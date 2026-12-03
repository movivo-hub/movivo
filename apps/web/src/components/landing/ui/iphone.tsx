import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

import styles from './iphone.module.css';

type IPhoneProps = {
  time: string;
  statusDark?: boolean;
  className?: string;
  children: ReactNode;
};

export function IPhone({ time, statusDark = true, className, children }: IPhoneProps) {
  return (
    <div className={cn(styles.mockup, className)}>
      <div className={styles.device}>
        <span className={cn(styles.button, styles.action)} aria-hidden="true" />
        <span className={cn(styles.button, styles.volumeUp)} aria-hidden="true" />
        <span className={cn(styles.button, styles.volumeDown)} aria-hidden="true" />
        <span className={cn(styles.button, styles.power)} aria-hidden="true" />
        <div className={styles.frame}>
          <div className={styles.screen}>
            <div className={cn(styles.status, statusDark && styles.statusDark)} aria-hidden="true">
              <span className={styles.time}>{time}</span>
              <span className={styles.island} />
              <span className={styles.indicators}>
                <SignalIcon />
                <WifiIcon />
                <BatteryIcon />
              </span>
            </div>
            {children}
            <span className={styles.homeIndicator} aria-hidden="true" />
          </div>
          <span className={styles.glare} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

function SignalIcon() {
  return (
    <svg viewBox="0 0 18 12" className={styles.signal}>
      <rect x="0" y="8" width="3" height="4" rx="0.8" />
      <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
      <rect x="10" y="3" width="3" height="9" rx="0.8" />
      <rect x="15" y="0" width="3" height="12" rx="0.8" />
    </svg>
  );
}

function WifiIcon() {
  return (
    <svg viewBox="0 0 16 12" className={styles.wifi}>
      <path d="M8 2.2c2.6 0 5 1 6.8 2.7l1-1A11 11 0 0 0 8 .8 11 11 0 0 0 .2 3.9l1 1A9.6 9.6 0 0 1 8 2.2Z" />
      <path d="M8 5.6c1.7 0 3.2.6 4.4 1.7l1-1A7.8 7.8 0 0 0 8 4.2c-2 0-3.9.8-5.4 2.1l1 1A6.4 6.4 0 0 1 8 5.6Z" />
      <path d="M8 9c.8 0 1.5.3 2 .8L8 11.8 6 9.8c.5-.5 1.2-.8 2-.8Z" />
    </svg>
  );
}

function BatteryIcon() {
  return (
    <svg viewBox="0 0 28 13" className={styles.battery}>
      <rect x="0.5" y="0.5" width="24" height="12" rx="3.6" className={styles.batteryShell} />
      <rect x="2" y="2" width="16.5" height="9" rx="2.2" />
      <path d="M26 4.4v4.2a2.2 2.2 0 0 0 0-4.2Z" className={styles.batteryCap} />
    </svg>
  );
}
