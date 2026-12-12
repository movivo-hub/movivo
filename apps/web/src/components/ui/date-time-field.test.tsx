import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DateField,
  DateTimeField,
  TimeField,
  isoToBr,
  toIsoDate,
  todayIso,
} from './date-time-field';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

function ControlledDate(props: {
  initial?: string;
  min?: string;
  max?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(props.initial ?? '');
  return (
    <>
      <DateField
        aria-label="Data"
        value={value}
        min={props.min}
        max={props.max}
        required={props.required}
        onChange={(next) => {
          setValue(next);
          props.onChange?.(next);
        }}
      />
      <button type="button" onClick={() => setValue('2026-01-05')}>
        Trocar por fora
      </button>
      <span data-testid="valor">{value}</span>
    </>
  );
}

describe('funções de data', () => {
  it('formata e monta datas', () => {
    expect(toIsoDate(2026, 0, 5)).toBe('2026-01-05');
    expect(todayIso()).toBe('2026-12-12');
    expect(isoToBr('2026-12-12')).toBe('12/12/2026');
    expect(isoToBr('2026-02-31')).toBe('');
    expect(isoToBr('')).toBe('');
  });
});

describe('DateField', () => {
  it('abre o calendário no mês da data e escolhe um dia', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledDate initial="2026-08-10" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Data' });
    expect(input).toHaveValue('10/08/2026');

    await user.click(input);
    expect(screen.getByRole('dialog', { name: 'Escolher data' })).toBeVisible();
    expect(screen.getByText('agosto de 2026')).toBeVisible();
    expect(screen.getByRole('button', { name: '10 de agosto de 2026' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: '21 de agosto de 2026' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-08-21');
    expect(input).toHaveValue('21/08/2026');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(input).toHaveFocus();
  });

  it('navega entre meses, inclusive na virada do ano', async () => {
    const user = userEvent.setup();
    render(<ControlledDate />);
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    expect(screen.getByText('dezembro de 2026')).toBeVisible();
    expect(screen.getByRole('button', { name: '12 de dezembro de 2026' })).toHaveAttribute(
      'aria-current',
      'date',
    );
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(screen.getByText('janeiro de 2027')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(screen.getByText('novembro de 2026')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('respeita o mínimo e o máximo', async () => {
    const user = userEvent.setup();
    render(<ControlledDate min="2026-10-05" max="2026-11-20" />);
    await user.click(screen.getByRole('textbox', { name: 'Data' }));
    expect(screen.getByText('novembro de 2026')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '21 de novembro de 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hoje' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(screen.getByRole('button', { name: 'Mês anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '4 de outubro de 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '5 de outubro de 2026' })).toBeEnabled();
  });

  it('escolhe hoje e limpa a data', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledDate onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Data' });

    await user.click(input);
    expect(screen.queryByRole('button', { name: 'Limpar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Hoje' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-12');

    await user.click(input);
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('');
  });

  it('não oferece limpar quando o campo é obrigatório', async () => {
    const user = userEvent.setup();
    render(<ControlledDate initial="2026-12-01" required />);
    await user.click(screen.getByRole('textbox', { name: 'Data' }));
    expect(screen.queryByRole('button', { name: 'Limpar' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Data' })).toBeRequired();
  });

  it('aceita a data digitada com máscara e marca a inválida', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledDate initial="2026-08-10" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Data' });

    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith('');
    await user.type(input, '25122026');
    expect(input).toHaveValue('25/12/2026');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-25');

    await user.clear(input);
    await user.type(input, '31022026');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('valor')).toHaveTextContent('');
  });

  it('desfaz texto incompleto ao sair do campo', async () => {
    const user = userEvent.setup();
    render(<ControlledDate initial="2026-08-10" />);
    const input = screen.getByRole('textbox', { name: 'Data' });
    await user.type(input, '{Backspace}');
    expect(input).toHaveValue('10/08/202');
    fireEvent.blur(input);
    expect(input).toHaveValue('');
  });

  it('mantém o texto completo ao sair do campo', async () => {
    const user = userEvent.setup();
    render(<ControlledDate initial="2026-08-10" />);
    const input = screen.getByRole('textbox', { name: 'Data' });
    fireEvent.blur(input);
    expect(input).toHaveValue('10/08/2026');
    await user.click(document.body);
  });

  it('acompanha a data trocada por fora', async () => {
    const user = userEvent.setup();
    render(<ControlledDate initial="2026-08-10" />);
    await user.click(screen.getByRole('button', { name: 'Trocar por fora' }));
    expect(screen.getByRole('textbox', { name: 'Data' })).toHaveValue('05/01/2026');
  });

  it('fecha com Esc sem deixar a tecla chegar ao diálogo de fora', async () => {
    const user = userEvent.setup();
    const outside = vi.fn();
    document.addEventListener('keydown', outside, true);
    render(<ControlledDate />);
    await user.click(screen.getByRole('textbox', { name: 'Data' }));
    await user.keyboard('a');
    expect(outside).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(outside).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', outside, true);
  });

  it('fecha ao clicar fora, mas não ao clicar dentro', async () => {
    const user = userEvent.setup();
    render(<ControlledDate />);
    await user.click(screen.getByRole('textbox', { name: 'Data' }));
    fireEvent.pointerDown(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toBeVisible();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('não abre quando desabilitado e aceita o modo sem moldura', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <DateField
        aria-label="Data"
        value=""
        onChange={vi.fn()}
        disabled
        bare
        align="end"
        inputClassName="font-mono"
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Data' });
    expect(input).toBeDisabled();
    expect(input).toHaveClass('font-mono');
    expect(container.querySelector('.opacity-60')).not.toBeNull();
    fireEvent.click(input);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('alinha o calendário à direita quando pedido', async () => {
    const user = userEvent.setup();
    render(<DateField aria-label="Data" value="" onChange={vi.fn()} align="end" bare />);
    await user.click(screen.getByRole('textbox', { name: 'Data' }));
    expect(screen.getByRole('dialog')).toHaveClass('right-0');
  });
});

function ControlledTime({
  initial = '',
  onChange,
}: {
  initial?: string;
  onChange?: (v: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <TimeField
        aria-label="Hora do post"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button type="button" onClick={() => setValue('07:15')}>
        Trocar hora
      </button>
    </>
  );
}

describe('TimeField', () => {
  it('escolhe hora e minuto na lista', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledTime onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Hora do post' });

    await user.click(input);
    expect(screen.getByRole('dialog', { name: 'Escolher horário' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '18 h' }));
    expect(onChange).toHaveBeenLastCalledWith('18:00');
    expect(screen.getByRole('dialog')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '45 min' }));
    expect(onChange).toHaveBeenLastCalledWith('18:45');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(input).toHaveValue('18:45');
  });

  it('usa meio-dia quando o minuto vem antes da hora', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledTime onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));
    await user.click(screen.getByRole('button', { name: '30 min' }));
    expect(onChange).toHaveBeenLastCalledWith('12:30');
  });

  it('marca o horário atual ao abrir e fecha pelo botão', async () => {
    const user = userEvent.setup();
    render(<ControlledTime initial="09:30" />);
    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));
    expect(screen.getByRole('button', { name: '09 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('aceita o horário digitado e marca o inválido', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledTime initial="09:30" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Hora do post' });
    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith('');
    await user.type(input, '0745');
    expect(input).toHaveValue('07:45');
    expect(onChange).toHaveBeenLastCalledWith('07:45');
    await user.clear(input);
    await user.type(input, '2599');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('desfaz texto incompleto ao sair e acompanha a hora trocada por fora', async () => {
    const user = userEvent.setup();
    render(<ControlledTime initial="09:30" />);
    const input = screen.getByRole('textbox', { name: 'Hora do post' });
    await user.type(input, '{Backspace}{Backspace}');
    fireEvent.blur(input);
    expect(input).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Trocar hora' }));
    expect(input).toHaveValue('07:15');
    fireEvent.blur(input);
    expect(input).toHaveValue('07:15');
  });

  it('não abre quando desabilitado', async () => {
    const user = userEvent.setup();
    render(<TimeField aria-label="Hora" value="" onChange={vi.fn()} disabled />);
    fireEvent.click(screen.getByRole('textbox', { name: 'Hora' }));
    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

function ControlledDateTime({
  initial = '',
  onChange,
}: {
  initial?: string;
  onChange: (v: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="quando">Data e hora</label>
      <DateTimeField
        id="quando"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button type="button" onClick={() => setValue('2026-03-01T08:20')}>
        Trocar tudo
      </button>
      <button type="button" onClick={() => setValue('')}>
        Esvaziar
      </button>
    </>
  );
}

describe('DateTimeField', () => {
  it('junta a data escolhida com o horário', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledDateTime onChange={onChange} />);
    const time = screen.getByRole('textbox', { name: 'Horário' });
    expect(time).toHaveValue('12:00');

    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));
    await user.click(screen.getByRole('button', { name: '20 h' }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Abrir horários' }));

    await user.click(screen.getByLabelText('Data e hora'));
    await user.click(screen.getByRole('button', { name: '15 de dezembro de 2026' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-15T20:00');

    await user.click(time);
    await user.click(screen.getByRole('button', { name: '10 min' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-15T20:10');
  });

  it('volta para meio-dia se o horário estiver vazio e limpa tudo sem data', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ControlledDateTime initial="2026-12-15T20:10" onChange={onChange} />);
    const date = screen.getByLabelText('Data e hora');
    const time = screen.getByRole('textbox', { name: 'Horário' });

    await user.clear(time);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(date);
    await user.click(screen.getByRole('button', { name: '16 de dezembro de 2026' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-16T12:00');

    await user.click(date);
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('acompanha o valor trocado por fora', async () => {
    const user = userEvent.setup();
    render(<ControlledDateTime initial="2026-12-15T20:10" onChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Trocar tudo' }));
    expect(screen.getByLabelText('Data e hora')).toHaveValue('01/03/2026');
    expect(screen.getByRole('textbox', { name: 'Horário' })).toHaveValue('08:20');
    await user.click(screen.getByRole('button', { name: 'Esvaziar' }));
    expect(screen.getByLabelText('Data e hora')).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Horário' })).toHaveValue('08:20');
  });
});
