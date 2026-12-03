export function studentDemoEnabled(): boolean {
  return process.env.STUDENT_DEMO_ENABLED === 'true';
}
