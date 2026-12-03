'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';
import { describeAnamnesisError, sendPhoneCode, verifyPhoneCode } from '@/lib/anamnesis-api';

const CODE_LENGTH = 6;
const RESEND_MAX_ATTEMPTS = 3;

function focusCodeUnlessTypingElsewhere(code: HTMLInputElement | null, anchorId?: string) {
  if (!code) return;
  const active = document.activeElement;
  const typingElsewhere =
    active instanceof HTMLElement &&
    active !== code &&
    active.id !== anchorId &&
    (active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement ||
      active.isContentEditable);
  if (!typingElsewhere) code.focus();
}

export function PhoneOtp({
  sessionRef,
  phoneNumber,
  onVerified,
  anchorId,
}: {
  sessionRef: string;
  phoneNumber: string;
  onVerified: () => void;
  anchorId?: string;
}) {
  const [sent, setSent] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);
  const [resendAvailableAt, setResendAvailableAt] = React.useState<number | null>(null);
  const [resendCount, setResendCount] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const [focused, setFocused] = React.useState(false);
  const [activeSlot, setActiveSlot] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const instructionsId = React.useId();
  const autoSentForRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const sendCode = React.useCallback(async () => {
    setError(null);
    try {
      const res = await sendPhoneCode(sessionRef, phoneNumber);
      setSent(true);
      setResendAvailableAt(new Date(res.resendAvailableAt).getTime());
      setResendCount((c) => c + 1);
      setCode('');
      setActiveSlot(0);
      focusCodeUnlessTypingElsewhere(inputRef.current, anchorId);
    } catch (err) {
      setError(
        describeAnamnesisError(
          err,
          'Não conseguimos enviar o código agora. Tente de novo em instantes.',
          { trustBadRequest: true },
        ),
      );
    }
  }, [sessionRef, phoneNumber, anchorId]);

  React.useEffect(() => {
    if (autoSentForRef.current === phoneNumber) return;
    autoSentForRef.current = phoneNumber;
    void sendCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneNumber]);

  async function verify(candidate: string) {
    if (candidate.length !== CODE_LENGTH || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await verifyPhoneCode(sessionRef, candidate);
      onVerified();
    } catch (err) {
      setError(
        describeAnamnesisError(err, 'Código incorreto. Confira e tente de novo.', {
          trustBadRequest: true,
        }),
      );
      setCode('');
      setActiveSlot(0);
    } finally {
      setVerifying(false);
    }
  }

  function handleCodeChange(event: React.ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
    const caretPosition = Math.min(event.target.selectionStart ?? digits.length, CODE_LENGTH);
    setCode(digits);
    setActiveSlot(Math.min(caretPosition, CODE_LENGTH - 1));
    if (digits.length === CODE_LENGTH) void verify(digits);
  }

  function handlePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    setActiveSlot(Math.min(digits.length, CODE_LENGTH - 1));
    if (digits.length === CODE_LENGTH) void verify(digits);
  }

  function selectSlot(index: number) {
    const input = inputRef.current;
    if (!input || verifying) return;

    if (document.activeElement === input) input.blur();
    input.focus();
    const selectionStart = Math.min(index, code.length);
    const selectionEnd = index < code.length ? selectionStart + 1 : selectionStart;
    input.setSelectionRange(selectionStart, selectionEnd);
    setActiveSlot(index);
  }

  const resendSecondsLeft = resendAvailableAt
    ? Math.max(0, Math.ceil((resendAvailableAt - now) / 1000))
    : 0;
  const canResend = sent && resendSecondsLeft === 0;

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-input p-4">
      <div>
        <p className="text-body font-semibold">Confirme seu WhatsApp</p>
        <p className="text-label text-muted-foreground">
          Enviamos um código de 6 dígitos para {phoneNumber} pelo WhatsApp. É por esse número que
          você vai receber e conversar sobre o seu treino.
        </p>
      </div>

      <p id={instructionsId} className="text-label text-muted-foreground">
        Digite ou cole o código recebido.
      </p>

      <div className="relative mx-auto w-full max-w-sm">
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="Código de verificação de 6 dígitos"
          aria-describedby={instructionsId}
          value={code}
          onChange={handleCodeChange}
          onPaste={handlePaste}
          onFocus={(event) => {
            setFocused(true);
            setActiveSlot(
              Math.min(event.currentTarget.selectionStart ?? code.length, CODE_LENGTH - 1),
            );
          }}
          onSelect={(event) =>
            setActiveSlot(
              Math.min(event.currentTarget.selectionStart ?? code.length, CODE_LENGTH - 1),
            )
          }
          onBlur={() => setFocused(false)}
          disabled={verifying}
          maxLength={CODE_LENGTH}
          className="sr-only"
        />
        <div className="mx-auto grid w-full grid-cols-6 gap-2" aria-hidden="true">
          {Array.from({ length: CODE_LENGTH }, (_, i) => {
            const active = focused && !verifying && i === activeSlot;
            return (
              <div
                key={i}
                data-testid={`otp-slot-${i}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectSlot(i)}
                className={cn(
                  'relative flex h-[52px] min-w-0 cursor-text items-center justify-center rounded-xl border bg-white text-h3 font-semibold',
                  code[i] ? 'border-primary' : 'border-input',
                  active && 'border-petroleo ring-2 ring-petroleo/20',
                )}
              >
                {code[i] ?? ''}
                {active && (
                  <span
                    data-testid="otp-caret"
                    className={cn(
                      'absolute top-1/2 -translate-y-1/2 animate-[pulse_1s_steps(2,end)_infinite] font-normal text-petroleo motion-reduce:animate-none',
                      code[i] ? 'left-[calc(50%+0.4rem)]' : 'left-1/2 -translate-x-1/2',
                    )}
                  >
                    |
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <FieldFeedback verifying={verifying} error={error} />

      <div className="flex items-center gap-3 text-label">
        {canResend ? (
          resendCount >= RESEND_MAX_ATTEMPTS ? (
            <p className="text-muted-foreground">
              Ainda não chegou? Fale com a gente pelo WhatsApp da MOVIVO para continuar.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void sendCode()}
              className="font-semibold text-foreground underline underline-offset-4"
            >
              Reenviar código
            </button>
          )
        ) : sent ? (
          <p className="text-muted-foreground">Reenviar em {resendSecondsLeft}s</p>
        ) : null}
      </div>
    </div>
  );
}

function FieldFeedback({ verifying, error }: { verifying: boolean; error: string | null }) {
  if (verifying) {
    return (
      <p className="text-label text-muted-foreground" role="status">
        Verificando…
      </p>
    );
  }
  if (error) {
    return (
      <p role="alert" className="text-label text-destructive">
        {error}
      </p>
    );
  }
  return null;
}
