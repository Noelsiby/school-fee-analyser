// The study helper ("Bob" by default): a child asks a doubt from the syllabus, gets a short answer.
import { useState, useRef, useEffect, useCallback } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform, Alert, Linking } from 'react-native';
import { Stack } from 'expo-router';
import { useLoad } from '../lib/useLoad';
import { useSession } from '../lib/session';
import { api, getServer } from '../lib/api';
import { C } from '../lib/theme';
import { Card, Muted, Loading, ErrorBox } from '../components/ui';
import BotAvatar from '../components/BotAvatar';
import { getItem, setItem } from '../lib/storage';

// Read-aloud uses the phone's own free voice. Missing in older builds → the button simply hides.
let Speech = null;
try { Speech = require('expo-speech'); } catch { Speech = null; }
const speakable = (t) => String(t).replace(/[*_#`>~|]/g, ' ').replace(/\s+/g, ' ').trim(); // no symbols read out
const VOICE = { English: 'en-IN', Telugu: 'te-IN', Hindi: 'hi-IN', Tamil: 'ta-IN', Kannada: 'kn-IN', Malayalam: 'ml-IN' };

export default function Bot() {
  const { child } = useSession();
  const { data: info, error, reload } = useLoad('/bot');
  const [lang, setLang] = useState('');
  const [msgs, setMsgs] = useState([]); // { role:'user'|'assistant', content, subject?, inScope?, confident?, reported? }
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(null);
  const [speaking, setSpeaking] = useState(-1);
  const [voiceOn, setVoiceOn] = useState(true);
  const [noVoice, setNoVoice] = useState(false); // the phone has no voice for the chosen language
  const scroll = useRef(null);

  useEffect(() => { if (info?.enabled) { setLang((l) => l || info.languages[0]); setLeft(info.left); } }, [info]);
  useEffect(() => () => { try { Speech?.stop(); } catch { /* ignore */ } }, []);
  useEffect(() => { getItem('botVoice').then((v) => { if (v === 'off') setVoiceOn(false); }).catch(() => {}); }, []);
  // Does this phone have a voice for the chosen language? (Telugu, Tamil... may need a one-time download)
  useEffect(() => {
    setNoVoice(false);
    if (!Speech?.getAvailableVoicesAsync || !lang) return;
    const code = (VOICE[lang] || 'en-IN').slice(0, 2).toLowerCase();
    Speech.getAvailableVoicesAsync().then((vs) => { if (vs?.length) setNoVoice(!vs.some((v) => String(v.language || '').toLowerCase().startsWith(code))); }).catch(() => {});
  }, [lang]);
  useEffect(() => { setMsgs([]); }, [child?.id]);

  const name = info?.name || 'Study helper';

  const send = useCallback(async (q) => {
    const question = (q ?? text).trim();
    if (!question || busy) return;
    setText(''); setBusy(true);
    const history = msgs.filter((m) => m.inScope !== false).slice(-6).map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: 'user', content: question }]);
    try {
      const r = await api(`/children/${child.id}/bot/ask`, { method: 'POST', body: { question, language: lang, history } });
      setLeft(r.left);
      const at = msgs.length + 1; // the question is msgs.length, the answer comes right after it
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, subject: r.subject, inScope: r.inScope, confident: r.confident, question }]);
      if (voiceOn && !noVoice) speakText(at, r.answer); // Bob says the answer out loud
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: e.message, error: true }]);
    } finally { setBusy(false); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 100); }
  }, [text, busy, msgs, child, lang]);

  const speakText = (i, text) => {
    if (!Speech) return;
    try {
      Speech.stop(); setSpeaking(i);
      Speech.speak(speakable(text), { language: VOICE[lang] || 'en-IN', rate: 0.9, onDone: () => setSpeaking(-1), onStopped: () => setSpeaking(-1), onError: () => setSpeaking(-1) });
    } catch { setSpeaking(-1); }
  };
  const speak = (i, m) => {
    if (!Speech) return;
    if (speaking === i) { try { Speech.stop(); } catch { /* ignore */ } setSpeaking(-1); return; }
    speakText(i, m.content);
  };
  const toggleVoice = () => {
    const next = !voiceOn; setVoiceOn(next); setItem('botVoice', next ? 'on' : 'off').catch(() => {});
    if (!next) { try { Speech?.stop(); } catch { /* ignore */ } setSpeaking(-1); }
  };
  const installVoice = () => {
    if (Platform.OS === 'android') Linking.sendIntent('com.android.settings.TTS_SETTINGS').catch(() => Linking.openSettings());
    else Linking.openSettings();
  };

  const report = async (i, m) => {
    const go = async () => {
      try {
        await api(`/children/${child.id}/bot/report`, { method: 'POST', body: { question: m.question, answer: m.content, subject: m.subject } });
        setMsgs((all) => all.map((x, j) => (j === i ? { ...x, reported: true } : x)));
      } catch (e) { Alert.alert('Could not send', e.message); }
    };
    if (Platform.OS === 'web') { if (window.confirm('Tell the school this answer looks wrong?')) go(); return; }
    Alert.alert('This looks wrong?', 'We will send this question and answer to your school so a teacher can check it.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Send to school', onPress: go },
    ]);
  };

  if (error) return <View style={{ flex: 1, padding: 16, backgroundColor: C.bg }}><ErrorBox message={error} onRetry={reload} /></View>;
  if (!info) return <View style={{ flex: 1, backgroundColor: C.bg }}><Loading /></View>;
  if (!info.enabled) return <View style={{ flex: 1, padding: 16, backgroundColor: C.bg }}><Card><Muted>The study helper is not switched on at your school yet.</Muted></Card></View>;

  const out = left === 0;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior="padding" keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 60}>
      <Stack.Screen options={{ title: name }} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, paddingBottom: 8 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <BotAvatar size={64} busy={busy || speaking >= 0} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>Hi {child?.name?.split(' ')[0]}! I am {name} 👋</Text>
              <Muted style={{ marginTop: 4 }}>Ask me for help with any lesson doubt. Pick your language below, then type your question.</Muted>
            </View>
          </View>
          {info.focus?.length > 0 && (
            <View style={{ marginTop: 10, backgroundColor: C.soft || '#eef2ff', borderRadius: 10, padding: 10 }}>
              <Text style={{ color: C.ink }}>💡 You can get even better in <Text style={{ fontWeight: '800' }}>{info.focus.join(', ')}</Text>. Ask me about them anytime!</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {info.focus.map((f) => (
                  <Pressable key={f} onPress={() => send(`Help me understand ${f}. Where should I start?`)} style={{ backgroundColor: C.navy, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Help me with {f}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </Card>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {info.languages.map((l) => (
            <Pressable key={l} onPress={() => setLang(l)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: C.navy, backgroundColor: lang === l ? C.navy : 'transparent' }}>
              <Text style={{ color: lang === l ? '#fff' : C.navy, fontWeight: '700' }}>{l}</Text>
            </Pressable>
          ))}
        </View>

        {Speech ? (
          <View style={{ marginBottom: 12 }}>
            <Pressable onPress={toggleVoice} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, backgroundColor: voiceOn ? C.navy : '#e5e7eb' }}>
              <Text style={{ color: voiceOn ? '#fff' : C.muted, fontWeight: '700' }}>{voiceOn ? `🔊 ${name} speaks the answer` : '🔇 Voice is off'}</Text>
            </Pressable>
            {voiceOn && noVoice && (
              <View style={{ marginTop: 8, backgroundColor: '#fffbeb', borderRadius: 10, padding: 10 }}>
                <Text style={{ color: '#92400e' }}>This phone has no {lang} voice yet, so {name} cannot speak it. Install it once (about 2 minutes), then come back.</Text>
                <Pressable onPress={installVoice} style={{ marginTop: 6 }}><Text style={{ color: C.navy, fontWeight: '800' }}>Install the {lang} voice ›</Text></Pressable>
              </View>
            )}
          </View>
        ) : (
          <Pressable onPress={() => Linking.openURL(`${getServer()}/app`)} style={{ marginBottom: 12, backgroundColor: '#fffbeb', borderRadius: 10, padding: 10 }}>
            <Text style={{ color: '#92400e' }}>🔇 To hear {name} speak, install the latest version of the app.</Text>
            <Text style={{ color: C.navy, fontWeight: '800', marginTop: 4 }}>Download it now ›</Text>
          </Pressable>
        )}

        {msgs.map((m, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', marginBottom: 10 }}>
            {m.role === 'assistant' && <BotAvatar size={34} />}
            <View style={{ flexShrink: 1 }}>
            <View style={{ backgroundColor: m.role === 'user' ? C.navy : '#fff', borderRadius: 14, padding: 12, borderWidth: m.role === 'user' ? 0 : 1, borderColor: C.line }}>
              <Text style={{ color: m.role === 'user' ? '#fff' : (m.error ? C.red || '#b91c1c' : C.ink), lineHeight: 22, fontSize: 15 }}>{m.content}</Text>
              {m.role === 'assistant' && !m.error && m.inScope && m.confident === false && (
                <Text style={{ color: C.amber || '#b45309', marginTop: 6, fontSize: 13 }}>I am not fully sure about this one. Please check with your teacher.</Text>
              )}
            </View>
            {m.role === 'assistant' && !m.error && m.inScope !== false && (
              <View style={{ flexDirection: 'row', gap: 16, marginTop: 4, marginLeft: 4 }}>
                {Speech && <Pressable onPress={() => speak(i, m)}><Text style={{ color: C.navy, fontWeight: '700' }}>{speaking === i ? '⏹ Stop' : '🔊 Read aloud'}</Text></Pressable>}
                {m.reported ? <Muted>Sent to school ✓</Muted> : <Pressable onPress={() => report(i, m)}><Text style={{ color: C.muted }}>🚩 This looks wrong</Text></Pressable>}
              </View>
            )}
            </View>
          </View>
        ))}
        {busy && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <BotAvatar size={34} busy />
            <Muted>{name} is thinking…</Muted>
          </View>
        )}
      </ScrollView>

      <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#fff' }}>
        {out ? <Muted style={{ textAlign: 'center' }}>You have used all of today's questions. Come back tomorrow! 🌟</Muted> : (
          <>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
              <TextInput value={text} onChangeText={setText} placeholder="Type your doubt…" multiline maxLength={500}
                style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, maxHeight: 110, color: C.ink, fontSize: 16 }} />
              <Pressable onPress={() => send()} disabled={busy || !text.trim()} style={{ backgroundColor: C.navy, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, opacity: busy || !text.trim() ? 0.5 : 1 }}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Ask</Text>
              </Pressable>
            </View>
            {left !== null && <Muted style={{ marginTop: 6 }}>{left} question{left === 1 ? '' : 's'} left today · Tip: tap the 🎤 on your keyboard to speak</Muted>}
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
