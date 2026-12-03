import { Fragment, type CSSProperties, type ReactNode, type Ref } from 'react';
import Image from 'next/image';

import { cn } from '@/lib/utils';

import { MovivoSymbol } from './movivo-logo';
import styles from './whatsapp.module.css';

export type Sender = 'movivo' | 'you';

export type ChatItem =
  | { kind: 'day'; label: string }
  | { kind: 'text'; from: Sender; time: string; text: string }
  | {
      kind: 'doc';
      from: Sender;
      time: string;
      fileName: string;
      meta: string;
      caption?: string;
    }
  | {
      kind: 'image';
      from: Sender;
      time: string;
      src: string;
      alt: string;
      caption?: string;
    };

const TOKEN = /(\*[^*\n]+\*|(?:https?:\/\/)?movivo\.com\.br\/[\w/…-]+)/g;

export function formatWhatsApp(text: string): ReactNode {
  return text.split('\n').map((line, lineIndex, lines) => (
    <Fragment key={lineIndex}>
      {line.split(TOKEN).map((part, index) => {
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return <strong key={index}>{part.slice(1, -1)}</strong>;
        }
        if (/movivo\.com\.br\//.test(part)) {
          return (
            <span key={index} className={styles.link}>
              {part}
            </span>
          );
        }
        return part;
      })}
      {lineIndex < lines.length - 1 ? <br /> : null}
    </Fragment>
  ));
}

function itemFrom(item: ChatItem): Sender | null {
  return item.kind === 'day' ? null : item.from;
}

type WhatsAppScreenProps = {
  items: readonly ChatItem[];
  animateFrom?: number;
  presence?: 'online' | 'digitando…';
  draft?: string;
  pressing?: 'send' | 'camera' | null;
  mode?: 'live' | 'static';
  label: string;
  threadRef?: Ref<HTMLOListElement>;
  className?: string;
};

export function WhatsAppScreen({
  items,
  animateFrom = Infinity,
  presence = 'online',
  draft = '',
  pressing = null,
  mode = 'static',
  label,
  threadRef,
  className,
}: WhatsAppScreenProps) {
  return (
    <div className={cn(styles.app, className)}>
      <header className={styles.nav} aria-hidden="true">
        <ChevronIcon />
        <span className={styles.avatar}>
          <MovivoSymbol className={styles.avatarMark} />
        </span>
        <span className={styles.contact}>
          <span className={styles.name}>MOVIVO</span>
          <span className={cn(styles.presence, presence !== 'online' && styles.typingNow)}>
            {presence}
          </span>
        </span>
        <VideoIcon />
        <PhoneIcon />
      </header>

      <ol ref={threadRef} className={cn(styles.thread, styles[mode])} aria-label={label}>
        {items.map((item, index) => {
          const animated = index >= animateFrom;
          if (item.kind === 'day') {
            return (
              <li key={index} className={cn(styles.day, animated && styles.enter)}>
                <span>{item.label}</span>
              </li>
            );
          }
          const next = items[index + 1];
          const tail = !next || itemFrom(next) !== item.from;
          return (
            <li
              key={index}
              className={cn(
                styles.row,
                item.from === 'you' ? styles.out : styles.in,
                tail && styles.tail,
                animated && styles.enter,
              )}
            >
              <div className={styles.collapse}>
                <Bubble item={item} />
              </div>
            </li>
          );
        })}
      </ol>

      <Composer draft={draft} pressing={pressing} />
    </div>
  );
}

function Bubble({ item }: { item: Exclude<ChatItem, { kind: 'day' }> }) {
  const who = (
    <span className="sr-only">
      {item.from === 'you' ? 'Você' : 'MOVIVO'}, {item.time}:{' '}
    </span>
  );
  const meta = (
    <span className={styles.meta} aria-hidden="true">
      {item.time}
      {item.from === 'you' ? <ReadIcon /> : null}
    </span>
  );

  if (item.kind === 'image') {
    return (
      <div className={cn(styles.bubble, styles.media)}>
        {who}
        <span className={styles.photo}>
          <Image src={item.src} alt={item.alt} fill sizes="240px" className={styles.photoImg} />
          {item.caption ? null : <span className={styles.photoMeta}>{meta}</span>}
        </span>
        {item.caption ? (
          <p className={styles.caption}>
            {formatWhatsApp(item.caption)}
            <span className={styles.metaSpace} aria-hidden="true" />
            {meta}
          </p>
        ) : null}
      </div>
    );
  }

  if (item.kind === 'doc') {
    return (
      <div className={cn(styles.bubble, styles.docBubble)}>
        {who}
        <span className={styles.doc}>
          <PdfIcon />
          <span className={styles.docText}>
            <span className={styles.docName}>{item.fileName}</span>
            <span className={styles.docMeta}>{item.meta}</span>
          </span>
        </span>
        <p className={styles.caption}>
          {item.caption ? formatWhatsApp(item.caption) : null}
          <span className={styles.metaSpace} aria-hidden="true" />
          {meta}
        </p>
      </div>
    );
  }

  return (
    <p className={styles.bubble}>
      {who}
      {formatWhatsApp(item.text)}
      <span className={styles.metaSpace} aria-hidden="true" />
      {meta}
    </p>
  );
}

function Composer({ draft, pressing }: { draft: string; pressing: 'send' | 'camera' | null }) {
  const typing = draft.length > 0;
  return (
    <div className={styles.composer} aria-hidden="true">
      <PlusIcon />
      <span className={cn(styles.field, typing && styles.fieldTyping)}>
        {typing ? (
          <span className={styles.draft}>
            {draft}
            <span className={styles.caret} />
          </span>
        ) : (
          <StickerIcon />
        )}
      </span>
      {typing ? (
        <span className={cn(styles.send, pressing === 'send' && styles.pressed)}>
          <SendIcon />
        </span>
      ) : (
        <>
          <span className={cn(styles.iconButton, pressing === 'camera' && styles.pressed)}>
            <CameraIcon />
          </span>
          <MicIcon />
        </>
      )}
    </div>
  );
}

export function WhatsAppGlyph({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2.2a9.8 9.8 0 0 0-8.4 14.8L2.2 21.8l4.9-1.3A9.8 9.8 0 1 0 12 2.2Zm0 17.9a8.1 8.1 0 0 1-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8.1 8.1 0 1 1 12 20.1Zm4.5-6c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.9 2.3 1 2.5c.1.2 1.7 2.6 4.1 3.7 1.5.7 2.1.7 2.9.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.3Z"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 12 20" className={styles.chevron}>
      <path d="M10 2 2 10l8 8" />
    </svg>
  );
}

function VideoIcon() {
  return (
    <svg viewBox="0 0 26 18" className={styles.navIcon}>
      <rect x="1" y="2" width="16" height="14" rx="3.5" />
      <path d="m17 7.2 6.2-3.6c.8-.4 1.8.1 1.8 1v8.8c0 .9-1 1.4-1.8 1L17 10.8" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 22 22" className={styles.navIcon}>
      <path d="M6.4 1.8 3.6 2.6C2.3 3 1.5 4.3 1.8 5.6c1.6 7.2 7.4 13 14.6 14.6 1.3.3 2.6-.5 3-1.8l.8-2.8c.2-.8-.2-1.6-.9-1.9l-3.6-1.6c-.7-.3-1.5-.1-1.9.5l-1.2 1.6a12 12 0 0 1-5.8-5.8l1.6-1.2c.6-.4.8-1.2.5-1.9L7.3 2.7c-.3-.7-1.1-1.1-1.9-.9Z" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 22 22" className={styles.barIcon}>
      <path d="M11 3v16M3 11h16" />
    </svg>
  );
}

function StickerIcon() {
  return (
    <svg viewBox="0 0 22 22" className={styles.sticker}>
      <path d="M13.5 20.5H7A5.5 5.5 0 0 1 1.5 15V7A5.5 5.5 0 0 1 7 1.5h8A5.5 5.5 0 0 1 20.5 7v6.5l-7 7Z" />
      <path d="M13.5 20.5v-3a4 4 0 0 1 4-4h3" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 26 22" className={styles.barIcon}>
      <path d="M2 7.5A2.5 2.5 0 0 1 4.5 5h3l2-3h7l2 3h3A2.5 2.5 0 0 1 24 7.5v10a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 2 17.5v-10Z" />
      <circle cx="13" cy="12.5" r="4.3" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 18 24" className={styles.barIcon}>
      <rect x="5" y="1.5" width="8" height="14" rx="4" />
      <path d="M1.5 11.5a7.5 7.5 0 0 0 15 0M9 19v3.5" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 20 20" className={styles.sendIcon}>
      <path d="M3 10.2 16.6 3.6c.6-.3 1.2.3 1 .9l-4.9 12.3c-.2.6-1.1.6-1.3 0L9.6 11.6 4.2 11.4c-.7 0-.9-.9-.2-1.2Z" />
    </svg>
  );
}

function ReadIcon() {
  return (
    <svg viewBox="0 0 18 11" className={styles.read}>
      <path d="m1 6 3.2 3.2L11 2.2M7.4 8.6l.6.6L14.8 2.2" />
    </svg>
  );
}

function PdfIcon() {
  return (
    <svg viewBox="0 0 30 38" className={styles.pdfIcon}>
      <path
        d="M3 1h17l9 9v25a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Z"
        fill="#fff"
        stroke="#d9d9d9"
      />
      <path d="M20 1v7a2 2 0 0 0 2 2h7" fill="#eee" stroke="#d9d9d9" />
      <rect x="0" y="20" width="22" height="11" rx="2" fill="#e5252a" />
      <text
        x="11"
        y="28.6"
        textAnchor="middle"
        fontSize="7.6"
        fontWeight="700"
        fill="#fff"
        fontFamily="-apple-system, Helvetica, Arial, sans-serif"
      >
        PDF
      </text>
    </svg>
  );
}
