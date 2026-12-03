import { cn } from '@/lib/utils';

import { MovivoLogo } from '../ui/movivo-logo';
import { SafariScreen } from '../ui/safari';
import { WhatsAppScreen } from '../ui/whatsapp';

import { ADJUST_CHAT, DAILY_CHAT, PLAN_DELIVERED_CHAT } from './chat-scripts';
import styles from './how-it-works-visuals.module.css';

const RESULT_OPTIONS = [
  {
    label: 'Estética e composição corporal',
    description: 'Como o corpo fica: mais músculo, menos gordura.',
    active: true,
  },
  { label: 'Desempenho', description: 'O que o corpo faz: mais força, velocidade ou resistência.' },
  {
    label: 'Saúde e qualidade de vida',
    description: 'Como você se sente: energia, disposição e bem-estar.',
  },
  { label: 'Um pouco de tudo', description: 'Sem prioridade entre os três.' },
] as const;

function AnamnesisScreen() {
  return (
    <SafariScreen domain="movivo.com.br">
      <div className={styles.form} aria-label="Anamnese da MOVIVO (ilustração)">
        <header className={styles.formHeader}>
          <MovivoLogo className={styles.formLogo} title={null} />
        </header>
        <div className={styles.formStep}>
          <p>Etapa 2 de 9 · Objetivo</p>
          <span className={styles.segments} aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => (
              <span
                key={index}
                className={cn(index === 0 && styles.segmentDone, index === 1 && styles.segmentNow)}
              />
            ))}
          </span>
        </div>
        <div className={styles.formBody}>
          <p className={styles.formTitle}>Seus objetivos</p>
          <p className={styles.formLead}>
            O que você quer conquistar define a estratégia do seu treino e da sua alimentação. Nada
            de plano pronto.
          </p>
          <p className={styles.question}>Qual é o seu objetivo principal?</p>
          <span className={styles.select}>
            Hipertrofia
            <svg viewBox="0 0 12 8" aria-hidden="true">
              <path d="m1 1.5 5 5 5-5" />
            </svg>
          </span>
          <p className={styles.question}>Que tipo de resultado mais importa para você?</p>
          <p className={styles.help}>
            Ajuda a decidir quando os seus objetivos puxam para lados diferentes.
          </p>
          <ul className={styles.options}>
            {RESULT_OPTIONS.map((option) => (
              <li
                key={option.label}
                className={cn(styles.option, 'active' in option && styles.optionActive)}
              >
                <span className={styles.radio} aria-hidden="true" />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.description}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </SafariScreen>
  );
}

function PlanScreen() {
  return (
    <WhatsAppScreen
      items={PLAN_DELIVERED_CHAT}
      label="Conversa ilustrativa: os protocolos chegam no WhatsApp"
    />
  );
}

function DailyScreen() {
  return (
    <WhatsAppScreen
      items={DAILY_CHAT}
      label="Conversa ilustrativa: treino do dia e almoço registrado por foto"
    />
  );
}

function AdjustScreen() {
  return (
    <WhatsAppScreen
      items={ADJUST_CHAT}
      label="Conversa ilustrativa: o treino do dia ajustado ao tempo disponível"
    />
  );
}

export const ACT_SCREENS = [AnamnesisScreen, PlanScreen, DailyScreen, AdjustScreen] as const;
