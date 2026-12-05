// A floating helper at the bottom-left of every tab: the animated robot with a small "Need help?" bubble.
// Only shown when the school has switched the study helper on.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLoad } from '../lib/useLoad';
import { C } from '../lib/theme';
import BotAvatar from './BotAvatar';

export default function BotFab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data } = useLoad('/bot');
  const [hint, setHint] = useState(true);
  useEffect(() => { const t = setTimeout(() => setHint(false), 9000); return () => clearTimeout(t); }, []);
  if (!data?.enabled) return null;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, bottom: 56 + insets.bottom + 12, flexDirection: 'row', alignItems: 'flex-end' }}>
      <Pressable onPress={() => router.push('/bot')} accessibilityRole="button" accessibilityLabel={`Ask ${data.name}`}
        style={({ pressed }) => ({ width: 64, height: 64, borderRadius: 32, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1,
          borderWidth: 2, borderColor: C.navy, ...(Platform.OS === 'web' ? { boxShadow: '0 4px 12px rgba(0,0,0,0.25)' } : { elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } }) })}>
        <BotAvatar size={40} />
      </Pressable>
      {hint && (
        <Pressable onPress={() => router.push('/bot')} style={{ marginLeft: 8, marginBottom: 14, backgroundColor: C.navy, borderRadius: 14, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, maxWidth: 190 }}>
          <Text style={{ color: '#fff', fontWeight: '700' }}>Need help? Ask {data.name} 👋</Text>
        </Pressable>
      )}
    </View>
  );
}
