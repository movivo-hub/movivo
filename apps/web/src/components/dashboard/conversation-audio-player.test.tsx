import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { audioClock, ConversationAudioPlayer } from './conversation-audio-player';

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { configurable: true, value: false });
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { configurable: true, value: true });
    this.dispatchEvent(new Event('pause'));
  });
});

afterEach(() => vi.restoreAllMocks());

const player = (id = 'a1', label = 'Ana Souza') => (
  <ConversationAudioPlayer
    id={id}
    src={`/media/${id}`}
    seconds={65}
    label={label}
    outbound={false}
    onError={() => {}}
  />
);

describe('ConversationAudioPlayer', () => {
  it('formata o tempo como no WhatsApp', () => {
    expect(audioClock(0)).toBe('0:00');
    expect(audioClock(7.9)).toBe('0:07');
    expect(audioClock(65)).toBe('1:05');
  });

  it('não baixa o arquivo antes do play e alterna entre reproduzir e pausar', async () => {
    const { container } = render(player());
    expect(container.querySelector('audio')).toHaveAttribute('preload', 'none');
    const group = screen.getByRole('group', { name: 'Áudio de Ana Souza, 1:05' });

    await userEvent.click(within(group).getByRole('button', { name: 'Reproduzir áudio' }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    const pause = within(group).getByRole('button', { name: 'Pausar áudio' });
    expect(pause).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(pause);
    expect(within(group).getByRole('button', { name: 'Reproduzir áudio' })).toBeInTheDocument();
  });

  it('troca a velocidade 1× → 1,5× → 2× → 1×', async () => {
    const { container } = render(player());
    const audio = container.querySelector('audio') as HTMLAudioElement;
    await userEvent.click(screen.getByRole('button', { name: 'Velocidade 1×' }));
    expect(audio.playbackRate).toBe(1.5);
    await userEvent.click(screen.getByRole('button', { name: 'Velocidade 1,5×' }));
    expect(audio.playbackRate).toBe(2);
    await userEvent.click(screen.getByRole('button', { name: 'Velocidade 2×' }));
    expect(audio.playbackRate).toBe(1);
  });

  it('mostra o tempo decorrido enquanto toca', () => {
    const { container } = render(player());
    const audio = container.querySelector('audio') as HTMLAudioElement;
    Object.defineProperty(audio, 'currentTime', { configurable: true, value: 12 });
    fireEvent.timeUpdate(audio);
    expect(screen.getByText('0:12')).toBeInTheDocument();
  });

  it('só um áudio toca por vez', async () => {
    render(
      <>
        {player('a1', 'Ana Souza')}
        {player('a2', 'Bruno Lima')}
      </>,
    );
    const first = screen.getByRole('group', { name: /Ana Souza/ });
    const second = screen.getByRole('group', { name: /Bruno Lima/ });
    await userEvent.click(within(first).getByRole('button', { name: 'Reproduzir áudio' }));
    await userEvent.click(within(second).getByRole('button', { name: 'Reproduzir áudio' }));
    expect(within(first).getByRole('button', { name: 'Reproduzir áudio' })).toBeInTheDocument();
    expect(within(second).getByRole('button', { name: 'Pausar áudio' })).toBeInTheDocument();
  });
});
