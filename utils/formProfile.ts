export function getFormProfile(code?: string | null) {
  return {
    isProcurement: code === 'PD',
    requiresExpectedBehavior: code !== 'SP' && code !== 'PD',
    requiresIncidentFields: code !== 'PD',
  };
}
