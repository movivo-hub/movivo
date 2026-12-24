const MARK = String.raw`<encaminhar(?:\s+motivo="[^"]*")?\s*\/>`;
const REFERRAL_MARK = new RegExp(MARK, 'i');
const ALL_REFERRAL_MARKS = new RegExp(String.raw`[ \t]*${MARK}`, 'gi');
const EXTRA_BLANK_LINES = /\n{3,}/g;

export const REFERRAL_MARK_EXAMPLE = '<encaminhar motivo="o motivo em poucas palavras"/>';

export interface ReferralSplit {
  text: string;
  referred: boolean;
}

export function splitReferral(text: string): ReferralSplit {
  return {
    text: text.replace(ALL_REFERRAL_MARKS, '').replace(EXTRA_BLANK_LINES, '\n\n').trim(),
    referred: REFERRAL_MARK.test(text),
  };
}
