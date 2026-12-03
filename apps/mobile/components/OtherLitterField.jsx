import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { addPendingLitterTag, customLitterTags, litterTagName, presetLitterTag, MAX_CUSTOM_LITTER_TAGS, MAX_LITTER_TAG_LENGTH } from '@litterbugs/report-contract';
import styles from '../styles/MapScreen.styles';
import { colors } from '../lib/theme';

export default function OtherLitterField({ form, setForm, disabled, onFocus }) {
  const custom = customLitterTags(form.selectedTypes);
  const name = litterTagName(form.types);
  const canAdd = !disabled && !!name && name.length <= MAX_LITTER_TAG_LENGTH;
  const preset = presetLitterTag(form.types);
  const add = () => setForm(addPendingLitterTag);
  return <View>
    <Text style={styles.wizardFieldLabel}>Other type of litter</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <TextInput accessibilityLabel="Other type of litter" placeholder="Add another type" placeholderTextColor={colors.subtle}
        value={form.types} editable={!disabled && (custom.length < MAX_CUSTOM_LITTER_TAGS || !!form.types)} maxLength={MAX_LITTER_TAG_LENGTH}
        onFocus={onFocus} onChangeText={types => setForm(current => ({ ...current, types }))}
        returnKeyType="done" onSubmitEditing={add} style={[styles.wizardTitleInput, styles.wizardSingleLineDetailsInput, { flex: 1 }]} />
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: !canAdd }} disabled={!canAdd} onPress={add}
        style={{ minHeight: 44, maxWidth: '48%', justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: canAdd ? colors.primary : colors.muted, fontWeight: '700' }}>{preset ? 'Use ' + preset : 'Add'}</Text></TouchableOpacity>
    </View>
    {custom.length > 0 && <View style={[styles.reportReviewChipList, { marginTop: 8 }]}>{custom.map(label =>
      <TouchableOpacity key={label} accessibilityRole="button" accessibilityLabel={'Remove ' + label} disabled={disabled}
        style={[styles.factTag, styles.litterTag]} onPress={() => setForm(current => ({ ...current, selectedTypes: current.selectedTypes.filter(tag => tag !== label) }))}>
        <Text style={[styles.factTagText, styles.litterInk]}>{label} ×</Text>
      </TouchableOpacity>)}</View>}
  </View>;
}
