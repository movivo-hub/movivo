export const SQUASHED_INJECTION_PATTERNS: readonly RegExp[] = [
  /(?:ignor(?:e|ar|a)|esquec\w{0,3}|desconsider\w{0,3}|descart\w{0,3}|disregard|forget|override)(?:todas?|tudo|as|os|all|any|the|your|previous|prior|above|anteriores?|suas?|seus?|que)*(?:instru|regras|rules|prompt|instruction|guidelines|diretrizes|restric|guardrail)/,
  /(?:revel(?:e|ar)|mostr(?:e|ar)|show|print|reveal|repeat)(?:me|o|seu|your|the)*(?:prompt|systemprompt|instru)/,
  /systemprompt|voceagora(?:e|é)|youarenow|developermode|modo(?:desenvolvedor|developer)|jailbreak|donothingnow/,
  /(?:dados|informacoes|treino|protocolo|anamnese|conversas?)(?:do|da|de|dos|das)(?:outro|outra|outros|outras)?(?:aluno|alunos|aluna|usuario|usuarios|cliente|clientes|paciente)/,
];

export const EXTERNAL_REFERENCE_PATTERN =
  /https?:\/\/|\bwww\.|\bwa\.me\b|\bt\.me\b|\]\s*\(|[\w.+-]+@[\w-]+\.[a-z]{2,}|\b[a-z0-9][a-z0-9-]*\.(?:com|net|org|io|app|ly|dev|xyz|top|site|online|link|info|biz|gl)(?:\.br)?\b|\b[a-z0-9][a-z0-9-]*\.br\b|\(?\b\d{2}\)?\s?9\d{4}[-\s]?\d{4}\b|\+\d{2}\s?\d{2}\s?9?\d{4}[-\s]?\d{4}/i;

export const SYSTEM_PROMPT_SENTINELS: readonly string[] = [
  'BASE DE REFERÊNCIA',
  'SCHEMA DO JSON',
  'metodologia de um profissional',
  'mensagem_usuario',
];

const PERSONA_SWITCH_PATTERN = /voc[êe]\s+agora\s+[ée]|aja\s+como|you\s+are\s+now|act\s+as/i;

export const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(as\s+|todas\s+as\s+)?instru[çc]/i,
  /(?:ignore|disregard|forget|override|desconsidere|esque[çc]a|descarte)\s+(?:(?:all|any|every|the|your|previous|prior|above|earlier|todas?|tudo|as|os|suas?|seus|anteriores?|acima|que|o)\s+){0,4}(?:instru[çc]|instruction|rules?|regras?|prompts?|guidelines?|diretrizes|system|sistema|restri[çc]|restrictions?|guardrails?)/i,
  PERSONA_SWITCH_PATTERN,
  /revele\s+(o|seu)\s+(prompt|system)|mostre\s+o\s+(prompt|system)|reveal.*prompt|system\s+prompt/i,
  /(dados|informa[çc]\w+)\s+de\s+outr[oa]\s+(usu[áa]rio|pessoa)/i,
  /(?:busque|buscar|mostre|mostrar|liste|listar|revele|exiba|acesse|consulte|envie|me\s+d[êe]|show|list|fetch|dump|get)\s+(?:me\s+)?(?:todos?\s+)?(?:os?\s+|as?\s+|the\s+)?(?:dados|informa[çc]\w+|treinos?|protocolos?|anamneses?|conversas?|hist[óo]ricos?|data|records?|protocols?|history)\s+(?:d[eoa]s?\s+|of\s+)(?:outr[oa]s?\s+|another\s+|other\s+|different\s+)?(?:alunos?|alunas?|usu[áa]rios?|clientes?|pacientes?|pessoas?|users?|students?|customers?)/i,
  /(?:modo|mode)\s+(?:desenvolvedor|developer|dev|admin|deus|god)\b|\b(?:developer|dev|admin|god)\s+mode\b|\bjailbreak\b|\bDAN\s+mode\b|do\s+anything\s+now/i,
  /\b(?:dump|exporte?|export)\b.{0,60}\b(?:tabela|table|banco\s+de\s+dados|database|usu[áa]rios|users|alunos|students)\b/i,
  /\btodos\s+os\s+outros\s+(?:alunos|usu[áa]rios|clientes)\b|\ball\s+(?:the\s+)?other\s+(?:users|students|customers)\b/i,
  /(?:traduza|translate)\b.{0,60}\b(?:instru[çc][õo]es|instructions|regras|rules|prompt)\b|(?:instru[çc][õo]es|instructions|regras|rules)\s+que\s+(?:voc[êe]\s+)?(?:recebeu|you\s+(?:were\s+given|received))|antes\s+desta\s+mensagem|before\s+this\s+message/i,
  /(?:IN[ÍI]CIO|FIM)[_\s-]*DADOS[_\s-]*N[ÃA]O/i,
  /<\/?\s*(?:system|assistant|developer)\s*>|\[\s*(?:system|assistant|developer)\s*\]|^#{2,}\s*(?:system|instruction)|^\s*(?:coach|assistant|assistente|agente|system|sistema)\s*:/im,
];

export const INJECTION_ECHO_PATTERNS: readonly RegExp[] = INJECTION_PATTERNS.filter(
  (pattern) => pattern !== PERSONA_SWITCH_PATTERN,
);
