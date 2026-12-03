import { Text, TouchableOpacity } from 'react-native';
import styles from '../styles/MapScreen.styles';

export default function LitterTagLink({ label, onPress }) {
  return <TouchableOpacity accessibilityRole="link" accessibilityLabel={'Find reports tagged ' + label}
    style={[styles.factTag, styles.litterTag]} onPress={() => onPress(label)}>
    <Text style={[styles.factTagText, styles.litterInk, { textDecorationLine: 'underline' }]}>{label}</Text>
  </TouchableOpacity>;
}
