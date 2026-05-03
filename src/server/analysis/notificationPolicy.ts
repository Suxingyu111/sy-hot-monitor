import type { Confidence, NotificationLevel, SpoofRisk } from '../../shared/types.js';

export interface NotificationPolicyInput {
  isRelevant: boolean;
  confidence: Confidence;
  heatScore: number;
  spoofRisk: SpoofRisk;
  shouldNotify: boolean;
}

export function decideNotificationLevel(input: NotificationPolicyInput): NotificationLevel {
  if (!input.isRelevant || !input.shouldNotify || input.spoofRisk === 'high') {
    return 'none';
  }

  if (input.confidence === 'high' && input.heatScore >= 70 && input.spoofRisk === 'low') {
    return 'immediate';
  }

  if (input.confidence !== 'low' && input.heatScore >= 50) {
    return 'digest';
  }

  return 'none';
}
