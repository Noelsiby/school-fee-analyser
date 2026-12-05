// First screen on a new phone: the parent types their school's web address, the app checks it,
// shows the school's name and logo, and remembers it. One app works for every school this way.
import { useState } from 'react';
import { View, Text, TextInput, Pressable, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { findSchool, setServer } from '../lib/api';
import { C } from '../lib/theme';
import { Button } from '../components/ui';


export default function ChooseSchool() {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState(null); // { server, school }

  const check = async () => {
    setError(''); setFound(null);
    if (address.trim().length < 3) return setError("Type your school's web address.");
    setBusy(true);
    const r = await findSchool(address);
    setBusy(false);
    if (!r) return setError("We could not find a school at that address. Check it with the school office and make sure you are online.");
    setFound(r);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
          {!!found?.school?.logo && <Image source={{ uri: found.school.logo }} style={st.logo} />}
          <Text style={[st.title, { color: C.navy }]}>{found ? found.school.name : 'Find your school'}</Text>
          <Text style={st.sub}>{found ? [found.school.place, found.server.replace(/^https?:\/\//, '')].filter(Boolean).join(' · ') : "Type your school's web address. The school office can tell you, it is on the notice or WhatsApp message."}</Text>

          {!found ? (
            <View style={st.form}>
              <Text style={st.label}>School web address</Text>
              <TextInput style={st.input} value={address} onChangeText={(v) => { setAddress(v); setError(''); }} autoCapitalize="none" autoCorrect={false}
                keyboardType="url" placeholder="for example yourschool.in" placeholderTextColor={C.faint} onSubmitEditing={check} accessibilityLabel="School web address" />
              {!!error && <Text style={st.error}>⚠ {error}</Text>}
              <Button title={busy ? 'Looking…' : 'Find my school'} onPress={check} disabled={busy} style={{ marginTop: 14 }} />
            </View>
          ) : (
            <View style={st.form}>
              <Text style={st.ask}>Is this your school?</Text>
              <Button title="Yes, continue" onPress={() => setServer(found.server)} />
              <Pressable onPress={() => setFound(null)} style={st.switch} accessibilityRole="button"><Text style={[st.switchText, { color: C.navy }]}>No, try another address</Text></Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 24, alignItems: 'center' },
  emoji: { fontSize: 72, marginTop: 24 },
  logo: { width: 96, height: 96, marginTop: 24, resizeMode: 'contain' },
  title: { fontSize: 22, fontWeight: '800', color: C.navy, textAlign: 'center', marginTop: 12 },
  sub: { fontSize: 14, color: C.muted, marginTop: 6, marginBottom: 20, textAlign: 'center', maxWidth: 360 },
  form: { width: '100%', maxWidth: 420 },
  label: { fontSize: 13, color: C.muted, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, color: C.ink, backgroundColor: '#fff' },
  error: { color: C.red, marginTop: 12 },
  ask: { textAlign: 'center', color: C.ink, fontSize: 16, marginBottom: 14 },
  switch: { alignItems: 'center', paddingVertical: 16 },
  switchText: { color: C.navy, fontWeight: '700', fontSize: 15 },
});
