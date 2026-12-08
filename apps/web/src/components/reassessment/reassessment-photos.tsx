'use client';

import { Fragment, useState } from 'react';
import { CircleCheck, ScanEye } from 'lucide-react';
import { CONSENT_TEXTS, type BiologicalSex } from '@movivo/shared';

import { BodyPhotoUploader, type BodyPhotos } from '@/components/onboarding/body-photos';
import { Checkbox, QuestionMeta } from '@/components/onboarding/fields';
import {
  deleteReassessmentPhoto,
  setReassessmentPhotoConsent,
  uploadReassessmentPhoto,
  type ReassessmentAngle,
  type ReassessmentPhotos as PhotosState,
} from '@/lib/reassessment-api';

const TERM = CONSENT_TEXTS.BODY_PHOTOS;

function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('**').map((part, index) =>
        index % 2 === 1 ? (
          <strong key={index} className="font-semibold text-foreground">
            {part}
          </strong>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function PrivacyNote() {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-petroleo/20 bg-accent/60 px-4 py-3">
      <ScanEye aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-petroleo" />
      <p className="text-label text-foreground">
        <strong className="font-semibold">Ninguém da equipe vê as suas fotos.</strong> A análise é
        feita por inteligência artificial com visão computacional, e os profissionais recebem só o
        resultado em texto, nunca a imagem. Só você vê as fotos, no seu relatório mensal.
      </p>
    </div>
  );
}

function Term() {
  return (
    <div className="flex flex-col gap-2.5">
      {TERM.body.map((paragraph) => (
        <p key={paragraph.slice(0, 40)} className="text-label text-muted-foreground">
          <Rich text={paragraph} />
        </p>
      ))}
    </div>
  );
}

const explain = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function ReassessmentPhotos({
  reassessmentId,
  photos,
  sex,
}: {
  reassessmentId: string;
  photos: PhotosState;
  sex: BiologicalSex | null;
}) {
  const [consent, setConsent] = useState(photos.consent);
  const [sent, setSent] = useState<readonly ReassessmentAngle[]>(photos.angles);
  const [files, setFiles] = useState<BodyPhotos>({});
  const [deciding, setDeciding] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [consentError, setConsentError] = useState('');

  async function decide(accepted: boolean) {
    setDeciding(true);
    setConsentError('');
    try {
      const next = await setReassessmentPhotoConsent(reassessmentId, accepted);
      setConsent(next.consent);
      setSent(next.angles);
      if (!accepted) setFiles({});
      setConfirmRevoke(false);
    } catch (caught) {
      setConsentError(
        caught instanceof Error ? caught.message : 'Não foi possível registrar a sua escolha.',
      );
    } finally {
      setDeciding(false);
    }
  }

  async function upload(angle: ReassessmentAngle, file: File) {
    await uploadReassessmentPhoto(reassessmentId, angle, file);
    setFiles((prev) => ({ ...prev, [angle]: file }));
    setSent((prev) => (prev.includes(angle) ? prev : [...prev, angle]));
  }

  async function remove(angle: ReassessmentAngle) {
    await deleteReassessmentPhoto(reassessmentId, angle);
    setFiles((prev) => {
      const next = { ...prev };
      delete next[angle];
      return next;
    });
    setSent((prev) => prev.filter((value) => value !== angle));
  }

  const error = consentError ? (
    <p role="alert" className="text-label text-petroleo">
      {consentError}
    </p>
  ) : null;

  return (
    <section aria-labelledby="reassessment-photos-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2 id="reassessment-photos-title" className="text-body font-semibold text-foreground">
          Fotos do corpo
        </h2>
        <QuestionMeta optional hint="Até 4 fotos" />
      </div>

      {consent === 'BLOCKED' ? (
        <p className="rounded-xl bg-nevoa px-4 py-3 text-label text-muted-foreground">
          As fotos dependem da autorização de dados de saúde, que não está ativa. Se quiser voltar a
          usar, fale com a gente pelo WhatsApp.
        </p>
      ) : (
        <PrivacyNote />
      )}

      {consent === 'NOT_GRANTED' && (
        <div
          role="group"
          aria-labelledby="photo-consent-title"
          className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/40 p-4"
        >
          <h3 id="photo-consent-title" className="text-body font-semibold text-foreground">
            {TERM.title}
          </h3>
          <Term />
          <Checkbox
            id="photo-consent"
            checked={deciding}
            onChange={(checked) => {
              if (checked && !deciding) void decide(true);
            }}
          >
            {TERM.label}
          </Checkbox>
          <p className="text-label text-muted-foreground">
            {deciding
              ? 'Registrando a sua autorização…'
              : 'Se preferir não enviar fotos, é só continuar. Nada muda no seu plano.'}
          </p>
          {error}
        </div>
      )}

      {consent === 'GRANTED' && (
        <>
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-white p-4">
            <p className="flex items-center gap-2 text-label font-semibold text-petroleo">
              <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
              Você autorizou o uso das fotos do corpo.
            </p>
            <details className="group text-label">
              <summary className="cursor-pointer font-semibold text-petroleo underline underline-offset-2">
                Ler o termo de autorização
              </summary>
              <div className="mt-3">
                <Term />
              </div>
            </details>
            {confirmRevoke ? (
              <div
                role="group"
                aria-labelledby="photo-revoke-title"
                className="flex flex-col gap-3 rounded-xl bg-[#fdf0ec] p-4"
              >
                <p id="photo-revoke-title" className="text-label font-semibold text-[#8a2f17]">
                  Revogar a autorização?
                </p>
                <p className="text-label text-foreground">
                  Vamos apagar agora todas as fotos do corpo que você já enviou, inclusive as do
                  cadastro e as de reavaliações anteriores, e não faremos novas análises. Você pode
                  autorizar de novo quando quiser.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => void decide(false)}
                    className="flex min-h-[48px] items-center justify-center rounded-xl bg-[#a8361a] px-4 text-label font-semibold text-white outline-none transition-colors hover:bg-[#8a2f17] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
                  >
                    {deciding ? 'Apagando…' : 'Revogar e apagar as fotos'}
                  </button>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => setConfirmRevoke(false)}
                    className="flex min-h-[48px] items-center justify-center rounded-xl border-[1.5px] border-petroleo bg-white px-4 text-label font-semibold text-petroleo outline-none transition-colors hover:bg-nevoa focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
                  >
                    Manter autorização
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRevoke(true)}
                className="self-start text-label font-semibold text-[#8a2f17] underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Revogar autorização
              </button>
            )}
            {error}
          </div>
        </>
      )}

      {consent !== 'BLOCKED' && (
        <>
          <p className="text-label text-muted-foreground">
            Quanto mais o corpo estiver à mostra, mais precisa é a leitura. Repita as mesmas
            condições das fotos do cadastro para comparar a sua evolução.
          </p>
          <BodyPhotoUploader
            photos={files}
            sentAngles={sent}
            sex={sex}
            enabled={consent === 'GRANTED'}
            disabledHint="Para enviar fotos, marque a autorização acima."
            onUpload={upload}
            onRemove={remove}
            describeError={explain}
          />
        </>
      )}
    </section>
  );
}
