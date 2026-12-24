export const ControlCenterRole = {
  USER: 'USER',
  ADMIN: 'ADMIN',
  PROFESSIONAL: 'PROFESSIONAL',
  MARKETING: 'MARKETING',
  FINANCE: 'FINANCE',
  SUPPORT: 'SUPPORT',
  ENGINEERING: 'ENGINEERING',
  DPO: 'DPO',
} as const;

export type ControlCenterRole = (typeof ControlCenterRole)[keyof typeof ControlCenterRole];

export const ControlCenterCapability = {
  OVERVIEW_READ: 'control_center.overview.read',
  MARKETING_READ: 'control_center.marketing.read',
  STUDENTS_READ: 'control_center.students.read',
  SYSTEM_READ: 'control_center.system.read',
  FINANCE_READ: 'control_center.finance.read',
  SUPPORT_READ: 'control_center.support.read',
  COMPLIANCE_READ: 'control_center.compliance.read',
  AUDIT_READ: 'control_center.audit.read',
  ADMIN_DESTRUCTIVE_REQUEST: 'control_center.admin.destructive.request',

  STUDENTS_HEALTH_READ: 'control_center.students.health.read',

  FINANCE_WRITE: 'control_center.finance.write',

  PARTNERS_READ: 'control_center.partners.read',
  PARTNERS_WRITE: 'control_center.partners.write',

  MARKETING_WRITE: 'control_center.marketing.write',
  SYSTEM_OPERATE: 'control_center.system.operate',
  SYSTEM_SECRETS_WRITE: 'control_center.system.secrets.write',
  BEHAVIOR_FLAGS_WRITE: 'control_center.system.behavior_flags.write',
  SYSTEM_DEPLOY: 'control_center.system.deploy',
  STAFF_MANAGE: 'control_center.staff.manage',
  AI_CONFIG_READ: 'control_center.ai.config.read',
  AI_CONFIG_WRITE: 'control_center.ai.config.write',

  AI_KNOWLEDGE_WRITE: 'control_center.ai.knowledge.write',
  AI_KNOWLEDGE_APPROVE: 'control_center.ai.knowledge.approve',
  AI_METHODOLOGY_APPROVE: 'control_center.ai.methodology.approve',

  AI_GUARDRAIL_APPROVE: 'control_center.ai.guardrail.approve',

  CONVERSATIONS_WRITE: 'control_center.conversations.write',

  EXCEPTIONS_READ: 'control_center.exceptions.read',
  EXCEPTIONS_RESOLVE: 'control_center.exceptions.resolve',
  AGENTS_READ: 'control_center.agents.read',
  MODEL_TIERS_WRITE: 'control_center.agents.tiers.write',
  AGENT_PROFILES_WRITE: 'control_center.agents.profiles.write',
} as const;

export type ControlCenterCapability =
  (typeof ControlCenterCapability)[keyof typeof ControlCenterCapability];
