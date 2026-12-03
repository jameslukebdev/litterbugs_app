import AppleSignInButton from './components/AppleSignInButton';
import SteadyButtonContent from './components/SteadyButtonContent';
import { openSupport } from './lib/support';
import { useProfile } from './lib/profile';
import { useEffect, useState } from 'react';
import { trackSignIn } from './lib/analytics';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform,
  ScrollView, StyleSheet, Text, TextInput, TouchableOpacity,
  TouchableWithoutFeedback, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';

import {
  resendSignupVerification, sendPasswordRecovery, signInWithEmail,
  signInWithProvider, signUpWithEmail,
} from './lib/auth';
import BrandBug from './components/BrandBug';
import { colors, fonts } from './lib/theme';
import SlideUp from './components/SlideUp';

WebBrowser.maybeCompleteAuthSession();

const PROVIDERS = [
  {
    id: 'google',
    label: 'Continue with Google',
    image: require('./assets/google-g-logo.png'),
  },
  {
    id: 'facebook',
    label: 'Continue with Facebook',
    icon: 'logo-facebook',
  },
];

const cleanAddress = (value) => value.trim().toLowerCase();

const isNetworkError = (error) =>
  /network|internet|offline|failed to fetch|network request failed/i.test(error?.message || '');

const isProviderCancellation = (error) =>
  error?.code === 'ERR_REQUEST_CANCELED'
  || /cancelled|canceled|denied|declined|access_denied|permissions error|authentication session.*error 1/i.test(error?.message || '');

const getProviderErrorMessage = (error) => {
  const message = error?.message?.toLowerCase() || '';

  if (isNetworkError(error)) {
    return 'Check your internet connection and try again.';
  }

  if (/another web browser is already open|browser.*already open/.test(message)) {
    return 'Close the current sign-in window, then try again.';
  }

  return 'We couldn’t complete sign in. Please try again.';
};

export default function AuthScreen() {
  const { pendingAction, pendingReportCoordinate } = useProfile();
  // Why this screen opened: a report, a fund or a cleanup in progress, or the person's own choice.
  useEffect(() => {
    trackSignIn('shown', { intent: pendingAction?.kind === 'cleanup' ? 'clean' : pendingAction?.kind === 'fund' ? 'fund' : pendingReportCoordinate ? 'report' : 'none' });
    // Leaving without signing in. Ignored after a success, or while an emailed link is pending.
    return () => trackSignIn('closed');
  }, []);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailMode, setEmailMode] = useState('login');
  const [sentReason, setSentReason] = useState('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingEmail, setLoadingEmail] = useState(false);
  const [loadingProvider, setLoadingProvider] = useState(null);
  const [formError, setFormError] = useState('');

  const resetForm = (mode = 'login') => {
    setEmailMode(mode);
    setPassword('');
    setShowPassword(false);
    setFormError('');
  };

  const openEmail = () => {
    resetForm('login');
    setEmailModalOpen(true);
  };

  const closeEmail = () => {
    if (loadingEmail) return;
    setEmailModalOpen(false);
    resetForm('login');
  };

  const validateEmail = () => {
    const cleanEmail = cleanAddress(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Enter a valid email address.');
      return null;
    }
    return cleanEmail;
  };

  const handleEmailSubmit = async () => {
    if (loadingEmail) return;

    setFormError('');
    const cleanEmail = validateEmail();
    if (!cleanEmail) return;

    if (emailMode === 'login' && !password) {
      setFormError('Enter your password.');
      return;
    }

    if (emailMode === 'signup' && password.length < 8) {
      setFormError('Use at least 8 characters for your new password.');
      return;
    }

    try {
      setLoadingEmail(true);

      if (emailMode === 'login') {
        trackSignIn('submitted', { method: 'email_login' });
        const { error } = await signInWithEmail(cleanEmail, password);
        if (error) {
          const unverified = error.message?.toLowerCase().includes('email not confirmed');
          setFormError(isNetworkError(error)
            ? 'Check your internet connection and try again.'
            : unverified
              ? 'Please verify your email before signing in.'
              : 'That email and password did not match. Try again or reset your password.');
          return;
        }
        setEmailModalOpen(false);
        setPassword('');
        return;
      }

      if (emailMode === 'signup') {
        trackSignIn('submitted', { method: 'email_signup' });
        const { data, error } = await signUpWithEmail(cleanEmail, password);
        const hiddenDuplicate = Array.isArray(data?.user?.identities)
          && data.user.identities.length === 0;
        const duplicate = error?.message?.toLowerCase().includes('already registered')
          || error?.message?.toLowerCase().includes('already been registered')
          || hiddenDuplicate;
        if (error || duplicate) {
          setFormError(duplicate
            ? 'An account may already exist for this email. Try signing in or reset your password.'
            : 'We couldn’t create your account. Check your connection and try again.');
          return;
        }
        if (data?.session) {
          setEmailModalOpen(false);
          setPassword('');
          return;
        }
        trackSignIn('verification_sent', { method: 'email_signup' });
        setSentReason('signup');
        setEmailMode('sent');
        setPassword('');
        return;
      }

      const { error } = await sendPasswordRecovery(cleanEmail);
      if (error) {
        setFormError('We couldn’t send a reset link. Check your connection and try again.');
        return;
      }
      setSentReason('recovery');
      setEmailMode('sent');
    } catch (error) {
      setFormError('Something went wrong. Check your connection and try again.');
    } finally {
      setLoadingEmail(false);
    }
  };

  const handleResend = async () => {
    setFormError('');
    const cleanEmail = validateEmail();
    if (!cleanEmail) return;

    try {
      setLoadingEmail(true);
      const { error } = await resendSignupVerification(cleanEmail);
      if (error) throw error;
      Alert.alert('Email sent', 'We sent a fresh verification link.');
    } catch (error) {
      setFormError('We couldn’t resend the email. Check your connection and try again.');
    } finally {
      setLoadingEmail(false);
    }
  };

  const handleProvider = async (provider) => {
    if (loadingProvider) return;

    try {
      setLoadingProvider(provider);
      trackSignIn('submitted', { method: provider });
      await signInWithProvider(provider);
    } catch (error) {
      if (isProviderCancellation(error)) return;
      const name = provider.charAt(0).toUpperCase() + provider.slice(1);
      Alert.alert(`${name} sign in unavailable`, getProviderErrorMessage(error));
    } finally {
      setLoadingProvider(null);
    }
  };

  const renderProviderButton = ({ id, label, icon, image }) => {
    const loading = loadingProvider === id;
    const disabled = Boolean(loadingProvider);
    const providerName = id.charAt(0).toUpperCase() + id.slice(1);
    const visibleLabel = loading ? `Signing in with ${providerName}…` : label;

    return (
      <TouchableOpacity
        key={id}
        style={[
          styles.providerButton,
          id === 'google' && styles.googleButton,
          id === 'facebook' && styles.facebookButton,
          disabled && !loading && styles.disabled,
        ]}
        onPress={() => handleProvider(id)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={visibleLabel}
        accessibilityState={{ disabled, busy: loading }}
      >
        {image ? (
          <Image source={image} style={styles.googleIcon} resizeMode="contain" />
        ) : (
          <Ionicons name={icon} size={21} color={id === 'facebook' ? '#1877F2' : colors.ink} style={styles.buttonIcon} />
        )}
        <Text style={[
          styles.providerText,
          id === 'google' && styles.googleText,
          id === 'facebook' && styles.facebookText,
        ]}>{visibleLabel}</Text>
        {loading && (
          <ActivityIndicator
            size="small"
            color={colors.ink}
            style={styles.providerSpinner}
          />
        )}
      </TouchableOpacity>
    );
  };

  const title = emailMode === 'signup'
    ? 'Create your account'
    : emailMode === 'forgot' ? 'Reset your password' : 'Sign in with email';

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Image source={require('./assets/LB_Logo_PNG.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>{pendingAction?.kind === 'cleanup' ? 'Sign in to help clean this up' : pendingAction?.kind === 'fund' ? 'Sign in to track your contributions' : pendingReportCoordinate ? 'Sign in to post your report' : 'Create a free account or sign in'}</Text>
        <Text style={styles.subtitle}>{pendingAction ? 'Sign in or create an account to continue with this cleanup.' : pendingReportCoordinate ? 'Your spot is saved. Next you’ll add a photo.' : 'Put litter on the map and earn cash from funded cleanups.'}</Text>

        <View style={styles.actions}>
          <AppleSignInButton onPress={() => handleProvider('apple')} disabled={Boolean(loadingProvider)} loading={loadingProvider === 'apple'} />
          {PROVIDERS.map(renderProviderButton)}
          <View style={styles.dividerRow}>
            <View style={styles.divider} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.divider} />
          </View>
          <TouchableOpacity style={[styles.emailButton, loadingProvider && styles.disabled]} onPress={openEmail} disabled={Boolean(loadingProvider)} accessibilityRole="button" accessibilityLabel="Continue with Email">
            <Ionicons name="mail-outline" size={21} color={colors.white} style={styles.buttonIcon} />
            <Text style={styles.emailText}>Continue with Email</Text>
          </TouchableOpacity>
        </View>
        <View style={{ marginTop: 20, alignItems: 'center', maxWidth: 420 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
            {['Terms', 'Privacy'].map(label => <TouchableOpacity key={label} accessibilityRole="link" onPress={() => Linking.openURL(`https://litterbugs.app/${label === 'Terms' ? 'terms' : 'privacy'}`).catch(() => Alert.alert('Couldn’t open page', 'Visit litterbugs.app for our terms and privacy policy.'))} style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' }}><Text style={{ color: colors.body }}>{label}</Text></TouchableOpacity>)}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={() => openSupport()} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: colors.primary, fontWeight: '600' }}>Get help signing in</Text></TouchableOpacity>
        </View>
      </ScrollView>

      <StatusBar hidden={false} />
      <Modal visible={emailModalOpen} animationType="fade" transparent onRequestClose={closeEmail}>
        <TouchableWithoutFeedback onPress={closeEmail} accessible={false}>
          <View style={emailStyles.backdrop}>
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              keyboardVerticalOffset={0}
              style={emailStyles.kav}
            >
              <TouchableWithoutFeedback accessible={false}>
                <SlideUp style={emailStyles.sheet}>
                  <ScrollView
                    contentContainerStyle={emailStyles.sheetContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                  >
                  <View style={emailStyles.handle} />
                  {emailMode === 'sent' ? (
                    <View style={emailStyles.sentContent}>
                      <Ionicons name="mail-unread-outline" size={42} color={colors.primary} />
                      <Text style={emailStyles.sentTitle}>Check your email</Text>
                      <Text style={emailStyles.sentText}>
                        {sentReason === 'signup'
                          ? `If ${cleanAddress(email)} is new, a verification link is on its way. If you’ve used this email before, sign in or reset your password.`
                          : `If an account exists for ${cleanAddress(email)}, a password-reset link is on its way.`}
                      </Text>
                      {sentReason === 'signup' && (
                        <>
                          <TouchableOpacity style={emailStyles.textButton} onPress={handleResend} disabled={loadingEmail} accessibilityRole="button" accessibilityLabel="Resend verification email">
                            <SteadyButtonContent label="Resend verification email" busy={loadingEmail} busyLabel="Sending…" color={colors.primary} />
                          </TouchableOpacity>
                          <View style={emailStyles.sentLinksRow}>
                            <TouchableOpacity style={emailStyles.sentLinkButton} onPress={() => resetForm('login')} accessibilityRole="button" accessibilityLabel="Sign in instead">
                              <Text style={emailStyles.linkText}>Sign in instead</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={emailStyles.sentLinkButton} onPress={() => resetForm('forgot')} accessibilityRole="button" accessibilityLabel="Reset password">
                              <Text style={emailStyles.linkText}>Reset password</Text>
                            </TouchableOpacity>
                          </View>
                        </>
                      )}
                      {!!formError && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={emailStyles.error}>{formError}</Text>}
                      <TouchableOpacity style={emailStyles.primaryButton} onPress={closeEmail} accessibilityRole="button" accessibilityLabel="Done">
                        <Text style={emailStyles.primaryButtonText}>Done</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      <View style={emailStyles.headingRow}>
                        <View style={emailStyles.headingCopy}>
                          <Text style={emailStyles.title}>{title}</Text>
                          <Text style={emailStyles.subtitle}>
                            {emailMode === 'signup' ? 'We’ll email you a link to verify your account.'
                              : emailMode === 'forgot' ? 'We’ll send a secure link to your email.' : 'Welcome back.'}
                          </Text>
                        </View>
                        <TouchableOpacity onPress={closeEmail} style={emailStyles.closeButton} accessibilityRole="button" accessibilityLabel="Close">
                          <Ionicons name="close" size={24} color={colors.body} />
                        </TouchableOpacity>
                      </View>

                      <Text style={emailStyles.label}>Email</Text>
                      <TextInput
                        editable={!loadingEmail} selectionColor={colors.primary}
                        value={email} onChangeText={setEmail} placeholder="you@example.com"
                        autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
                        textContentType="emailAddress" autoComplete="email" style={emailStyles.input}
                        accessibilityLabel="Email address"
                      />

                      {emailMode !== 'forgot' && (
                        <>
                          <Text style={emailStyles.label}>Password</Text>
                          <View style={emailStyles.passwordRow}>
                            <TextInput
                              editable={!loadingEmail} selectionColor={colors.primary}
                              value={password} onChangeText={setPassword} placeholder={emailMode === 'signup' ? 'At least 8 characters' : 'Your password'}
                              autoCapitalize="none" autoCorrect={false} secureTextEntry={!showPassword}
                              textContentType={emailMode === 'signup' ? 'newPassword' : 'password'}
                              autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                              style={emailStyles.passwordInput} returnKeyType="done"
                              onSubmitEditing={handleEmailSubmit} accessibilityLabel="Password"
                            />
                            <TouchableOpacity onPress={() => setShowPassword((visible) => !visible)} style={emailStyles.eyeButton} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                              <BrandBug kind="bee" size={26} style={{ opacity: showPassword ? 1 : 0.6 }} />
                            </TouchableOpacity>
                          </View>
                        </>
                      )}

                      {emailMode === 'login' && (
                        <TouchableOpacity
                          style={[emailStyles.forgotButton, loadingEmail && styles.disabled]}
                          onPress={() => resetForm('forgot')}
                          disabled={loadingEmail}
                          accessibilityRole="button"
                          accessibilityLabel="Forgot password"
                        >
                          <Text style={emailStyles.linkText}>Forgot password?</Text>
                        </TouchableOpacity>
                      )}
                      {!!formError && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={emailStyles.error}>{formError}</Text>}
                      <TouchableOpacity style={[emailStyles.primaryButton, loadingEmail && styles.disabled]} onPress={handleEmailSubmit} disabled={loadingEmail} accessibilityRole="button" accessibilityLabel={title}>
                        <SteadyButtonContent busy={loadingEmail}
                          label={emailMode === 'signup' ? 'Create account' : emailMode === 'forgot' ? 'Send reset link' : 'Sign in'}
                          busyLabel={emailMode === 'signup' ? 'Creating account…' : emailMode === 'forgot' ? 'Sending reset link…' : 'Signing in…'} />
                      </TouchableOpacity>
                      <View style={emailStyles.switchRow}>
                        <Text style={emailStyles.switchText}>
                          {emailMode === 'login' ? 'New to Litterbugs?' : emailMode === 'signup' ? 'Already have an account?' : 'Remember your password?'}
                        </Text>
                        <TouchableOpacity
                          style={[emailStyles.switchLinkButton, loadingEmail && styles.disabled]}
                          onPress={() => resetForm(emailMode === 'login' ? 'signup' : 'login')}
                          disabled={loadingEmail}
                          accessibilityRole="button"
                          accessibilityLabel={emailMode === 'login' ? 'Create account' : 'Sign in'}
                        >
                          <Text style={emailStyles.switchLink}>{emailMode === 'login' ? 'Create account' : 'Sign in'}</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  )}
                  </ScrollView>
                </SlideUp>
              </TouchableWithoutFeedback>
            </KeyboardAvoidingView>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 24 },
  logo: { width: 112, height: 112, marginBottom: 8 },
  title: { fontSize: 24, lineHeight: 31, fontFamily: fonts.heading, color: colors.ink, marginBottom: 6, textAlign: 'center' },
  subtitle: { fontSize: 15, color: colors.muted, marginBottom: 22, textAlign: 'center' },
  actions: { width: '100%', maxWidth: 420 },
  providerButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14, marginBottom: 11 },
  providerText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  providerSpinner: { position: 'absolute', right: 16 },
  googleButton: { borderColor: colors.line },
  googleText: { color: '#1F1F1F' },
  googleIcon: { width: 20, height: 20, marginRight: 10 },
  // Website sign-in: Facebook is a white button with the blue mark, like Google.
  facebookButton: { borderColor: colors.line },
  facebookText: { color: colors.ink },
  buttonIcon: { marginRight: 10 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  divider: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.lineStrong },
  dividerText: { marginHorizontal: 12, color: colors.muted, fontSize: 13 },
  emailButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 14, marginTop: 7 },
  emailText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.58 },
});

const emailStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.34)', justifyContent: 'flex-end' },
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', backgroundColor: colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' },
  sheetContent: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 34 : 22 },
  handle: { width: 42, height: 5, borderRadius: 3, backgroundColor: colors.lineStrong, alignSelf: 'center', marginBottom: 14 },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start' },
  headingCopy: { flex: 1 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -8, marginRight: -10 },
  title: { fontSize: 22, fontFamily: fonts.heading, color: colors.ink },
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.muted, marginTop: 5, marginBottom: 10 },
  label: { fontSize: 14, fontWeight: '700', color: colors.ink, marginBottom: 7, marginTop: 11 },
  input: { minHeight: 50, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14 },
  passwordRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  passwordInput: { flex: 1, paddingHorizontal: 14 },
  eyeButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  forgotButton: { minHeight: 44, alignSelf: 'flex-end', justifyContent: 'center' },
  linkText: { color: colors.primary, fontSize: 14, fontWeight: '600' },
  error: { color: colors.red, fontSize: 14, lineHeight: 20, marginTop: 9 },
  primaryButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, marginTop: 14, width: '100%' },
  primaryButtonText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  switchRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 6 },
  switchText: { color: colors.muted, fontSize: 14 },
  switchLinkButton: { minHeight: 44, justifyContent: 'center' },
  switchLink: { color: colors.primary, fontSize: 14, fontWeight: '600' },
  sentContent: { alignItems: 'center', paddingTop: 4 },
  sentTitle: { fontSize: 22, fontFamily: fonts.heading, color: colors.ink, marginTop: 12 },
  sentText: { fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: 'center', marginTop: 8 },
  textButton: { minHeight: 44, justifyContent: 'center', marginTop: 5 },
  sentLinksRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 18 },
  sentLinkButton: { minHeight: 44, justifyContent: 'center' },
});
