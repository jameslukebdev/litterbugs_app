// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import FundingContributionScreen from './FundingContributionScreen';
import { Platform } from 'react-native';
import { createCleanupContribution } from './lib/funding';
import { presentPaymentSheet } from '@stripe/stripe-react-native';

vi.mock('react-native', () => {
  const box = ({ children }) => <div>{children}</div>;
  return { View: box, Text: box, KeyboardAvoidingView: box, ScrollView: box, Image: () => null,
    ActivityIndicator: () => null, StyleSheet: { create: value => value }, Platform: { OS: 'ios' },
    TouchableOpacity: ({ children, onPress, disabled, accessibilityLabel }) => <button aria-label={accessibilityLabel} onClick={onPress} disabled={disabled}>{children}</button>,
    TextInput: ({ accessibilityLabel, value, onChangeText }) => <input aria-label={accessibilityLabel} value={value} onChange={event => onChangeText(event.target.value)} />,
    Alert: { alert: (_title, _message, buttons) => buttons?.find(button => button.text === 'Continue to payment')?.onPress() } };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: {} } } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'request-id' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
vi.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('./components/FeeExplanationLabel', () => ({ default: () => null }));
vi.mock('./components/FundingAvailabilityNotice', () => ({ default: () => null }));
vi.mock('./components/DonationPrivacy', () => ({ AnonymousDonationChoice: () => null }));
vi.mock('./components/ui', () => ({ ErrorText: () => null, TextLink: () => null, PrimaryButton: () => null }));
vi.mock('./lib/session', () => ({ useSession: () => ({ user: null, isPermanentUser: false }) }));
vi.mock('./lib/reports', () => {
  const reports = { getReportById: async () => ({ id: 'report', funding_eligibility: 'eligible' }), refreshReports: vi.fn() };
  return { useReports: () => reports };
});
vi.mock('./lib/contributionRecovery', () => ({ loadPaymentAttempt: vi.fn(async () => null), savePaymentAttempt: vi.fn(), clearPaymentAttempt: vi.fn() }));
vi.mock('./lib/supabase', () => ({ supabase: {} }));
vi.mock('./lib/analytics', () => ({ startTiming: () => ({ finish: vi.fn() }), trackParticipation: vi.fn(), trackParticipationFailure: vi.fn() }));
vi.mock('./lib/haptics', () => ({ hapticSuccess: vi.fn() }));
vi.mock('./lib/pendingReportFunding', () => ({ loadPendingReportFunding: vi.fn(async () => '5'), clearPendingReportFunding: vi.fn(async () => {}), savePendingReportFunding: vi.fn() }));
vi.mock('./lib/funding', () => ({
  createCleanupContribution: vi.fn(async () => ({ principalAmountCents: 500, totalAmountCents: 600, platformFeeCents: 100, showContributorName: false, publishableKey: 'pk_test', paymentIntentClientSecret: 'test_secret' })),
  loadContributionQuote: async () => ({ principalAmountCents: 500, totalAmountCents: 600, platformFeeCents: 100, pricingVersion: 2 }),
  loadCleanupFeatureFlags: async () => ({ payments_enabled: true, gemini_financial_review_enabled: true }),
  formatUsd: cents => '$' + (cents / 100).toFixed(2),
}));
vi.mock('@stripe/stripe-react-native', () => ({ initStripe: vi.fn(), initPaymentSheet: async () => ({}), presentPaymentSheet: vi.fn(async () => ({})), retrievePaymentIntent: async () => ({ paymentIntent: { status: 'Succeeded' } }) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
afterEach(async () => { await act(() => root.unmount()); vi.clearAllMocks(); });

it.each(['ios', 'android'])('opens PaymentSheet for a signed-out contributor on %s', async platform => {
  Platform.OS = platform;
  const host = document.createElement('div');
  root = createRoot(host);
  const navigate = vi.fn();
  await act(async () => root.render(<FundingContributionScreen route={{ params: { reportId: 'report' } }} navigation={{ navigate }} />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)); });
  const pay = host.querySelector('[aria-label="Continue to payment"]');
  expect(pay.disabled).toBe(false);
  await act(async () => pay.click());
  expect(createCleanupContribution).not.toHaveBeenCalled();
  const email = host.querySelector('[aria-label="Email for your receipt"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(email, 'guest@example.test');
    email.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => pay.click());
  expect(createCleanupContribution).toHaveBeenCalledWith({ reportId: 'report', principalAmountCents: 500, pricingVersion: 2, clientRequestId: 'request-id', receiptEmail: 'guest@example.test', showContributorName: false });
  expect(presentPaymentSheet).toHaveBeenCalledTimes(1);
  expect(navigate).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Stripe sends your receipt by email.');
});
