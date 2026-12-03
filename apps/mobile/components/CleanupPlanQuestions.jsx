import { Text, View, Pressable, TextInput, StyleSheet } from 'react-native';
import { gearOptions, liftOptions, planFields } from '@litterbugs/report-contract';

export default function CleanupPlanQuestions({answers, equipment, change}) {
  function choice(key, label, selected, update) {
    return <Pressable key={key} accessibilityRole="button" accessibilityState={{selected}} onPress={update} style={[s.chip, selected && s.chosen]}>
      <Text style={s.text}>{label}</Text>
    </Pressable>;
  }
  return <View style={s.form}>{planFields(answers,equipment).map(field => <View key={field.key || field.kind} style={s.field}>
    <Text style={s.title}>{field.title}</Text>
    {field.hint && <Text style={s.hint}>{field.hint}</Text>}
    {field.kind === 'input' ? <TextInput accessibilityLabel={field.title} inputMode={field.mode} maxLength={field.limit}
      style={[s.input,field.mode === 'text' && {width:'100%'}]} placeholder="—" value={answers[field.key]}
      onChangeText={value => change({...answers,[field.key]:value})}/> :
      <View style={s.row}>{field.kind === 'lift' ? liftOptions.map(([key,label]) => choice(key,label,answers.lift === key,() => change({...answers,lift:key}))) :
        gearOptions.map(({key,label}) => choice(key,label,answers[key],() => change({...answers,[key]:!answers[key]})))}</View>}
  </View>)}</View>;
}
const s = StyleSheet.create({
  form:{gap:20,marginBottom:12}, field:{gap:8}, title:{fontSize:17,lineHeight:23,fontWeight:'700',color:'#282633'},
  hint:{fontSize:14,lineHeight:20,color:'#686476'}, row:{flexDirection:'row',gap:8,flexWrap:'wrap'},
  chip:{minHeight:44,borderRadius:10,borderColor:'#d4cfdf',borderWidth:1,paddingHorizontal:12,justifyContent:'center'},
  chosen:{backgroundColor:'#efedff',borderColor:'#5042de'}, text:{fontSize:14,color:'#282633'},
  input:{width:100,minHeight:44,paddingHorizontal:12,borderWidth:1,borderRadius:10,borderColor:'#cbc6d7',color:'#282633',fontSize:16},
});
