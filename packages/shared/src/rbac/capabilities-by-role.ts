import {
  ControlCenterCapability,
  ControlCenterRole,
  type ControlCenterCapability as Capability,
  type ControlCenterRole as Role,
} from '../enums/control-center';

const ALL_CAPABILITIES: readonly Capability[] = Object.values(ControlCenterCapability);

export const CAPABILITIES_BY_ROLE: Readonly<Record<Role, readonly Capability[]>> = {
  [ControlCenterRole.USER]: [],
  [ControlCenterRole.ADMIN]: ALL_CAPABILITIES,
  [ControlCenterRole.PROFESSIONAL]: [
    ControlCenterCapability.STUDENTS_READ,
    ControlCenterCapability.STUDENTS_HEALTH_READ,
    ControlCenterCapability.AI_CONFIG_READ,
    ControlCenterCapability.AI_KNOWLEDGE_APPROVE,
    ControlCenterCapability.AI_METHODOLOGY_APPROVE,
    ControlCenterCapability.AI_GUARDRAIL_APPROVE,
    ControlCenterCapability.CONVERSATIONS_WRITE,
    ControlCenterCapability.EXCEPTIONS_READ,
    ControlCenterCapability.EXCEPTIONS_RESOLVE,
    ControlCenterCapability.AGENTS_READ,
  ],
  [ControlCenterRole.MARKETING]: [
    ControlCenterCapability.MARKETING_READ,
    ControlCenterCapability.MARKETING_WRITE,
  ],
  [ControlCenterRole.FINANCE]: [
    ControlCenterCapability.FINANCE_READ,
    ControlCenterCapability.FINANCE_WRITE,
  ],
  [ControlCenterRole.SUPPORT]: [
    ControlCenterCapability.SUPPORT_READ,
    ControlCenterCapability.STUDENTS_READ,
  ],
  [ControlCenterRole.ENGINEERING]: [
    ControlCenterCapability.SYSTEM_READ,
    ControlCenterCapability.SYSTEM_OPERATE,
    ControlCenterCapability.AI_CONFIG_READ,
    ControlCenterCapability.AI_CONFIG_WRITE,
    ControlCenterCapability.AGENTS_READ,
    ControlCenterCapability.MODEL_TIERS_WRITE,
  ],
  [ControlCenterRole.DPO]: [
    ControlCenterCapability.COMPLIANCE_READ,
    ControlCenterCapability.AUDIT_READ,
  ],
};
